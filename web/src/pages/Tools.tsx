import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, label } from '../lib/api';
import { useRegistry } from '../lib/context';
import { Action, Checks, ErrorBox, Field, JsonEditor, Page, Panel, SpecTable, StatusPill } from '../components/ui';
import { CatalogPicker } from './Inventory';
import { PartTypeSelect } from './Catalog';

type Side = { partType: string; slot: string; specText: string; specs: any; name?: string };
const blank = (partType: string, slot: string): Side => ({ partType, slot, specText: '{}', specs: {} });

const SideEditor = ({ title, side, onChange }: { title: string; side: Side; onChange: (s: Side) => void }) => {
  const reg = useRegistry();
  const slots = reg?.partTypes.find((t) => t.type === side.partType)?.slots ?? [];
  const [picking, setPicking] = useState(false);
  return (
    <Panel title={title} actions={<button className="btn btn-ghost" onClick={() => setPicking(!picking)}>{picking ? 'Type specs instead' : 'Load from catalog'}</button>}>
      {picking ? <CatalogPicker onPick={(p) => {
        const s = reg?.partTypes.find((t) => t.type === p.partType)?.slots ?? [];
        onChange({ partType: p.partType, slot: s[0] ?? p.partType, specText: JSON.stringify(p.specs, null, 2), specs: p.specs, name: `${p.brand} ${p.model}` });
        setPicking(false);
      }} /> : (
        <div className="stack">
          {side.name && <p style={{ margin: 0 }}><strong>{side.name}</strong> <span className="muted small">(edit the specs to experiment)</span></p>}
          <div className="form-grid">
            <Field label="Part type"><PartTypeSelect value={side.partType} onChange={(v) => { const s = reg?.partTypes.find((t) => t.type === v)?.slots ?? []; onChange({ ...side, partType: v, slot: s[0] ?? v, name: undefined }); }} /></Field>
            <Field label="Slot on the bike">
              <select value={side.slot} onChange={(e) => onChange({ ...side, slot: e.target.value })}>{slots.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            </Field>
          </div>
          <Field label="Specs (JSON)"><JsonEditor value={side.specText} rows={10} onChange={(t, p) => onChange({ ...side, specText: t, specs: p })} /></Field>
        </div>
      )}
    </Panel>
  );
};

export const CompatTool = () => {
  const [a, setA] = useState<Side>({ ...blank('frame', 'frame'), specText: '{\n  "seatTubeIdMm": 27.2\n}', specs: { seatTubeIdMm: 27.2 } });
  const [b, setB] = useState<Side>({ ...blank('seatpost', 'seatpost'), specText: '{\n  "diameterMm": 27.0,\n  "dropper": false\n}', specs: { diameterMm: 27.0, dropper: false } });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Page title="Check two parts" sub="Ask the rule engine directly. Nothing is saved — load real catalog parts or type specs to try what-ifs.">
      <div className="grid-2">
        <SideEditor title="First part" side={a} onChange={setA} />
        <SideEditor title="Second part" side={b} onChange={setB} />
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <Action kind="primary" disabled={a.specs === undefined || b.specs === undefined} onRun={async () => {
          try {
            setRes(await api.post('/v1/compat/check', { a: { slot: a.slot, partType: a.partType, specs: a.specs }, b: { slot: b.slot, partType: b.partType, specs: b.specs } }));
            setErr(null);
          } catch (e) { setErr(e); setRes(null); }
        }}>Check fit</Action>
      </div>
      <ErrorBox error={err} />
      {res && <Panel title="Result"><Checks checks={res.results} /></Panel>}
    </Page>
  );
};

export const SuggestionView = ({ s, confidence }: { s: any; confidence: number }) => (
  <div className="grid-2">
    <div>
      <dl className="kv">
        <dt>Part type</dt><dd>{label(s.partType)}</dd>
        <dt>Brand</dt><dd>{s.brand ?? '—'}</dd>
        <dt>Model</dt><dd>{s.model ?? '—'}</dd>
        <dt>Part number</dt><dd>{s.modelCode ?? '—'}</dd>
        <dt>Confidence</dt><dd>{Math.round(confidence * 100)}%</dd>
        <dt>Recommendation</dt><dd>{label(s.recommendation)}</dd>
        <dt>Read by</dt><dd>{s.llm?.used ? `${s.llm.provider} ${s.llm.model}` : 'Offline parser only'}</dd>
      </dl>
      {s.catalogMatches?.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Catalog matches</h3>
          <ul className="small">{s.catalogMatches.map((m: any) => <li key={m.id}><Link to={`/catalog/${m.id}`}>{m.brand} {m.model}</Link> <StatusPill s={m.specStatus} /> {m.exactCodeMatch ? 'exact' : 'variant'}</li>)}</ul>
        </>
      )}
      {s.llm?.error && <p className="small" style={{ color: 'var(--no)' }}>AI call failed: {s.llm.error}</p>}
    </div>
    <div>
      <h3 style={{ marginBottom: 6 }}>Extracted specs</h3>
      <SpecTable specs={s.specs ?? {}} highlight={s.missingFields ?? []} />
      {Object.keys(s.evidence ?? {}).length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="small muted">Where each value came from</summary>
          <dl className="kv small">{Object.entries(s.evidence).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd style={{ fontWeight: 400 }}>{String(v)}</dd></Fragment>)}</dl>
        </details>
      )}
    </div>
  </div>
);

const EXAMPLES = ['Shimano Deore RD-M591 9 speed rear derailleur', 'Schwalbe Marathon 37-622 tyre', 'Shimano BB-UN300 68mm 122.5mm square taper bottom bracket BSA', 'SRAM GX Eagle rear derailleur', 'Shimano Nexus 3 coaster brake hub wheel 28', 'Bafang BBS02 36V 500W mid drive', '30.9 dropper post 125mm travel internal cable'];

export const CategorizeTool = () => {
  const [text, setText] = useState(EXAMPLES[0]!);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Page title="Identify a part" sub="Preview what the parser (and AI model, if configured) reads from a description. Nothing is saved.">
      <Panel>
        <div className="stack">
          <Field label="What's written on the part"><input value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="row small">
            <span className="muted">Try:</span>
            {EXAMPLES.map((e) => <button key={e} className="btn btn-ghost" onClick={() => setText(e)}>{e.split(' ').slice(0, 3).join(' ')}</button>)}
          </div>
          <div><Action kind="primary" disabled={text.trim().length < 3} onRun={async () => { try { setRes(await api.post('/v1/categorize', { text })); setErr(null); } catch (e) { setErr(e); } }}>Identify</Action></div>
        </div>
      </Panel>
      <ErrorBox error={err} />
      {res && <Panel title="Suggestion"><SuggestionView s={res.suggestion} confidence={res.confidence} /></Panel>}
    </Page>
  );
};
