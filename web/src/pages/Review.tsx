import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, label, useApi } from '../lib/api';
import { useToast } from '../lib/context';
import { Action, Empty, ErrorBox, Field, JsonEditor, Loading, Page, Panel, SpecTable, StatusPill } from '../components/ui';

/** Human-in-the-loop queue: AI never creates verified data, a person accepts or corrects every suggestion. */
export const ReviewQueue = () => {
  const [status, setStatus] = useState('pending_review');
  const { data, error, loading, reload } = useApi<any[]>(`/v1/categorizations?status=${status}&limit=100`);
  return (
    <Page title="AI review" sub="Suggestions from the parser and AI model. Accept a catalog match, correct and create a new part, or reject.">
      <div className="filters">
        <div className="seg" role="group" aria-label="Show">
          {['pending_review', 'auto_accepted', 'accepted', 'rejected'].map((s) => <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>{label(s)}</button>)}
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : !data?.length ? <Empty>{status === 'pending_review' ? 'Nothing waiting. Strip a donor bike with “Describe each part” to fill this queue.' : 'Nothing here.'}</Empty>
        : data.map((r) => <RunCard key={r.id} run={r} onDone={reload} />)}
    </Page>
  );
};

const flat = (o: any, p = ''): Record<string, string> =>
  Object.entries(o ?? {}).reduce<Record<string, string>>((a, [k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...a, ...flat(v, `${p}${k}.`) } : { ...a, [`${p}${k}`]: JSON.stringify(v) }), {});

/** A catalog variant agrees with the extraction when every extracted value is present and equal. */
const agrees = (extracted: any, catalog: any) => {
  const e = flat(extracted), c = flat(catalog);
  const keys = Object.keys(e);
  return keys.length > 0 && keys.every((k) => c[k] === e[k]);
};

const RunCard = ({ run, onDone }: { run: any; onDone: () => void }) => {
  const s = run.suggestion;
  const best = (s.catalogMatches ?? []).find((m: any) => m.exactCodeMatch)
    ?? (s.catalogPick && (s.catalogMatches ?? []).find((m: any) => m.id === s.catalogPick.id))
    ?? (s.catalogMatches ?? []).find((m: any) => agrees(s.specs, m.specs));
  const pickedBy: Record<string, string> = { part_number: 'exact part number', retrieval: 'catalog match', model: `AI pick (${s.llm?.model ?? 'model'})` };
  const toast = useToast();
  const [err, setErr] = useState<unknown>(null);
  const [editing, setEditing] = useState(false);
  const [o, setO] = useState({ partType: s.partType ?? '', brand: s.brand ?? '', model: s.model ?? '', modelCode: s.modelCode ?? '' });
  const [specText, setSpecText] = useState(JSON.stringify(s.specs ?? {}, null, 2));
  const [specs, setSpecs] = useState<any>(s.specs ?? {});
  const pending = run.status === 'pending_review';
  const accept = async (body: any) => {
    try { await api.post(`/v1/categorizations/${run.id}/accept`, body); toast('ok', 'Suggestion accepted'); onDone(); } catch (e) { setErr(e); }
  };
  return (
    <Panel
      title={<>“{run.input.text || 'Photos only'}”</>}
      actions={<><span className="muted small">confidence {Math.round(run.confidence * 100)}%</span><StatusPill s={run.status} /></>}
    >
      <ErrorBox error={err} />
      <div className="grid-2">
        <div>
          <dl className="kv">
            <dt>Part type</dt><dd>{label(s.partType)}</dd>
            <dt>Brand</dt><dd>{s.brand ?? '—'}</dd>
            <dt>Model</dt><dd>{s.model ?? '—'}</dd>
            <dt>Part number</dt><dd>{s.modelCode ?? '—'}</dd>
            <dt>Read by</dt><dd>{s.llm?.used ? `${s.llm.provider} ${s.llm.model}${s.llm.images ? ` with ${s.llm.images} photo(s)` : ''}` : 'Offline parser only'}</dd>
            {s.catalogPick && <><dt>Likely part</dt><dd>{best ? `${best.brand} ${best.model}` : s.catalogPick.id}, {pickedBy[s.catalogPick.by]}, {Math.round(s.catalogPick.confidence * 100)}%</dd></>}
            {run.inventoryItemId && <><dt>Item</dt><dd><Link to={`/inventory/${run.inventoryItemId}`}>Open item</Link></dd></>}
          </dl>
          {s.conflicts?.length > 0 && <p className="small" style={{ color: 'var(--kit-ink)' }}><strong>Parser and AI disagree:</strong> {s.conflicts.map((c: any) => `${c.path} (${JSON.stringify(c.parser)} vs ${JSON.stringify(c.llm)})`).join('; ')}</p>}
          {s.llm?.error && <p className="small" style={{ color: 'var(--no)' }}>AI call failed: {s.llm.error}</p>}
          {s.llm?.imagesIgnored && <p className="small">{s.llm.imagesIgnored}</p>}
        </div>
        <div>
          <h3 style={{ marginBottom: 6 }}>Extracted specs</h3>
          <SpecTable specs={s.specs ?? {}} highlight={s.missingFields ?? []} />
        </div>
      </div>
      {pending && (
        <div className="stack" style={{ marginTop: 14 }}>
          {s.catalogMatches?.length > 0 && (
            <div>
              <h3>Catalog matches</h3>
              <table><tbody>{s.catalogMatches.map((m: any) => (
                <tr key={m.id}>
                  <td>
                    <Link to={`/catalog/${m.id}`} className="cell-main">{m.brand} {m.model}</Link>
                    <div className="cell-sub">
                      {m.modelCode}{m.exactCodeMatch ? ', exact part number' : m.strong ? ', strong match' : ', possible match'}
                      {s.catalogPick?.id === m.id && <span className="match-note">, {pickedBy[s.catalogPick.by]}</span>}
                      {!m.exactCodeMatch && m.reasons?.length > 0 && <div>Why: {m.reasons.join('; ')}</div>}
                      {!m.exactCodeMatch && m.identified === false && m.missing?.length > 0 && <div>The listing does not say: {m.missing.join(', ')}</div>}
                    </div>
                  </td>
                  <td><StatusPill s={m.specStatus} /></td>
                  <td><Action kind={best?.id === m.id ? 'primary' : 'secondary'} onRun={() => accept({ catalogPartId: m.id })}>Link to this part</Action></td>
                </tr>
              ))}</tbody></table>
            </div>
          )}
          {editing ? (
            <div className="stack">
              <div className="form-grid">
                <Field label="Part type"><input value={o.partType} onChange={(e) => setO({ ...o, partType: e.target.value })} /></Field>
                <Field label="Brand"><input value={o.brand} onChange={(e) => setO({ ...o, brand: e.target.value })} /></Field>
                <Field label="Model"><input value={o.model} onChange={(e) => setO({ ...o, model: e.target.value })} /></Field>
                <Field label="Part number"><input value={o.modelCode} onChange={(e) => setO({ ...o, modelCode: e.target.value })} /></Field>
              </div>
              <Field label="Specs (JSON)"><JsonEditor value={specText} rows={8} onChange={(t, p) => { setSpecText(t); setSpecs(p); }} /></Field>
              <div className="row">
                <Action kind="primary" disabled={specs === undefined} onRun={() => accept({ overrides: { ...o, modelCode: o.modelCode || null, specs } })}>Create catalog part and link</Action>
                <button className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button className="btn btn-secondary" onClick={() => setEditing(true)}>Correct and create new part</button>
              <Action kind="danger" onRun={async () => { try { await api.post(`/v1/categorizations/${run.id}/reject`, {}); toast('ok', 'Suggestion rejected'); onDone(); } catch (e) { setErr(e); } }}>Reject</Action>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
};
