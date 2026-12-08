import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, label } from '../lib/api';
import { useRegistry } from '../lib/context';
import { Action, Advanced, Checks, ErrorBox, Field, JsonEditor, Page, Panel, SpecTable } from '../components/ui';
import { likelyMatch, LikelyPart, MatchList, readBy, SpecsColumn } from '../components/suggestion';
import { useExpert } from '../lib/view';
import { CatalogPicker } from './Inventory';
import { PartTypeSelect } from './Catalog';

type Side = { partType: string; slot: string; specText: string; specs: any; name?: string; custom?: boolean };
const blank = (partType: string, slot: string): Side => ({ partType, slot, specText: '{}', specs: {} });

const SideEditor = ({ title, side, onChange }: { title: string; side: Side; onChange: (s: Side) => void }) => {
  const reg = useRegistry();
  const expert = useExpert();
  const slots = reg?.partTypes.find((t) => t.type === side.partType)?.slots ?? [];
  // Simple view starts from the catalog: picking a real part beats typing specs.
  const [picking, setPicking] = useState(!expert && !side.name);
  return (
    <Panel title={title} actions={<button className="btn btn-ghost" onClick={() => setPicking(!picking)}>{picking ? (expert ? 'Type specs instead' : 'Describe it by hand') : (side.name ? 'Pick a different part' : 'Load from catalog')}</button>}>
      {picking ? <CatalogPicker onPick={(p) => {
        const s = reg?.partTypes.find((t) => t.type === p.partType)?.slots ?? [];
        onChange({ partType: p.partType, slot: s[0] ?? p.partType, specText: JSON.stringify(p.specs, null, 2), specs: p.specs, name: `${p.brand} ${p.model}` });
        setPicking(false);
      }} /> : (
        <div className="stack">
          {side.name && <p style={{ margin: 0 }}><strong>{side.name}</strong>{expert && <span className="muted small"> (edit the specs to experiment)</span>}</p>}
          {!expert && side.specs && Object.keys(side.specs).length > 0 && (
            <details className="advanced"><summary>Its specs ({Object.keys(side.specs).length})</summary><div className="advanced-body"><SpecTable specs={side.specs} /></div></details>
          )}
          <Advanced summary="Change the part type or edit the raw specs">
          <div className="form-grid">
            <Field label="Part type"><PartTypeSelect value={side.partType} onChange={(v) => { const s = reg?.partTypes.find((t) => t.type === v)?.slots ?? []; onChange({ ...side, partType: v, slot: s[0] ?? v, name: undefined }); }} /></Field>
            <Field label="Slot on the bike">
              <select value={side.slot} onChange={(e) => onChange({ ...side, slot: e.target.value })}>{slots.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            </Field>
          </div>
          <Field label="Specs (JSON)"><JsonEditor value={side.specText} rows={10} onChange={(t, p) => onChange({ ...side, specText: t, specs: p, custom: true })} /></Field>
          </Advanced>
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
  const expert = useExpert();
  return (
    <Page title="Check two parts" sub={expert ? 'Ask the rule engine directly. Nothing is saved — load real catalog parts or type specs to try what-ifs.' : 'Pick two parts and find out whether they fit together, and what extra part you’d need. Nothing is saved.'}>
      <div className="grid-2">
        <SideEditor title="First part" side={a} onChange={setA} />
        <SideEditor title="Second part" side={b} onChange={setB} />
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <Action kind="primary" disabled={a.specs === undefined || b.specs === undefined || (!expert && (!(a.name || a.custom) || !(b.name || b.custom)))} onRun={async () => {
          try {
            setRes(await api.post('/v1/compat/check', { a: { slot: a.slot, partType: a.partType, specs: a.specs }, b: { slot: b.slot, partType: b.partType, specs: b.specs } }));
            setErr(null);
          } catch (e) { setErr(e); setRes(null); }
        }}>Check fit</Action>
        {!expert && !(a.name || a.custom) && !(b.name || b.custom) && <span className="muted small">Pick both parts first.</span>}
      </div>
      <ErrorBox error={err} />
      {res && <Panel title="Result"><Checks checks={res.results} /></Panel>}
    </Page>
  );
};

const sureness = (c: number) => (c >= 0.85 ? 'We’re confident.' : c >= 0.6 ? 'Fairly sure: give it a quick check.' : 'Not sure: a person should check this.');
const NEXT: Record<string, string> = {
  link_existing: 'It matches a part we already have in the catalog.',
  choose_variant: 'It could be one of several catalog parts. Pick the right one when you add it.',
  create_new: 'We don’t have this part in the catalog yet. It can be added as a new one.',
  manual: 'Not enough to go on. Add details (part number, size) or identify it by hand.',
};

/** Simple view: one plain answer, then the specs that apply. */
const SuggestionSimple = ({ s, confidence }: { s: any; confidence: number }) => {
  const m = s.catalogPick ? likelyMatch(s) : null;
  const what = m ? `${m.brand} ${m.model}` : [s.brand, s.model].filter(Boolean).join(' ');
  return (
    <div className="stack">
      <div className="summary summary-plain">
        <p>
          {s.partType ? <>Looks like a <strong>{label(s.partType).toLowerCase()}</strong>{what ? <>: <strong>{what}</strong></> : ''}.</> : 'We couldn’t tell what kind of part this is.'}{' '}
          {sureness(confidence)}
        </p>
        <p className="muted small" style={{ margin: 0 }}>{NEXT[s.recommendation] ?? ''}</p>
      </div>
      <SpecsColumn s={s} />
      <Advanced>
        <SuggestionView s={s} confidence={confidence} />
      </Advanced>
    </div>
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
        <dt>Read by</dt><dd>{readBy(s)}</dd>
        <LikelyPart s={s} />
      </dl>
      <MatchList s={s} />
      {s.conflicts?.length > 0 && <p className="small" style={{ color: 'var(--kit-ink)' }}><strong>Parser and AI disagree:</strong> {s.conflicts.map((c: any) => `${c.path} (${JSON.stringify(c.parser)} vs ${JSON.stringify(c.llm)})`).join('; ')}</p>}
      {s.llm?.error && <p className="small" style={{ color: 'var(--no)' }}>AI call failed: {s.llm.error}</p>}
    </div>
    <div>
      <SpecsColumn s={s} />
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
  const expert = useExpert();
  return (
    <Page title="Identify a part" sub={expert ? 'Preview what the parser (and AI model, if configured) reads from a description. Nothing is saved.' : 'Type what’s printed on the part, or how a seller described it. We’ll say what it is and what we still don’t know. Nothing is saved.'}>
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
      {res && <Panel title={expert ? 'Suggestion' : 'What we found'}>{expert ? <SuggestionView s={res.suggestion} confidence={res.confidence} /> : <SuggestionSimple s={res.suggestion} confidence={res.confidence} />}</Panel>}
    </Page>
  );
};
