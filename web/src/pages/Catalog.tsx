import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, label, qs, specLabel, useApi } from '../lib/api';
import { useRegistry, useToast } from '../lib/context';
import { Action, Empty, ErrorBox, Field, Hint, JsonEditor, Loading, Modal, Page, Panel, SpecTable, StatusPill, useSpecName, VerdictTag } from '../components/ui';
import { EstNote, EstPrice, PricePanel, type Estimate } from '../components/price';
import { specHelp } from '../lib/glossary';
import { useExpert } from '../lib/view';

export type CatalogPart = {
  id: string; partType: string; brand: string; model: string; modelCode: string | null; specs: Record<string, any>;
  specStatus: string; source: string; origin: string | null; missingFields: string[]; verifiedBy: string | null; notes: string | null; estimate?: Estimate | null;
};

const SOURCE: Record<string, string> = { seed: 'Came with Bike[0].', manual: 'Added by hand.', import: 'Imported with a bike.', ai: 'Created from a reviewed suggestion.' };

export const PartTypeSelect = ({ value, onChange, allowAll, allowEmpty }: { value: string; onChange: (v: string) => void; allowAll?: boolean; allowEmpty?: boolean }) => {
  const reg = useRegistry();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Part type">
      {allowAll && <option value="">All part types</option>}
      {allowEmpty && <option value="">Choose a part type</option>}
      {[...(reg?.partTypes ?? [])].sort((a, b) => label(a.type).localeCompare(label(b.type))).map((t) => <option key={t.type} value={t.type}>{label(t.type)}</option>)}
    </select>
  );
};

export const CatalogList = () => {
  const [sp, setSp] = useSearchParams();
  const f = { search: sp.get('search') ?? '', partType: sp.get('partType') ?? '', specStatus: sp.get('specStatus') ?? '', offset: Number(sp.get('offset') ?? 0) };
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); n.delete('offset'); setSp(n, { replace: true }); };
  const { data, error, loading } = useApi<{ total: number; items: CatalogPart[] }>(`/v1/catalog-parts${qs({ ...f, limit: 50 })}`);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  return (
    <Page title="Parts catalog" sub="Product definitions. Specs are checked against the standards registry; only verified parts can back a sale."
      actions={<button className="btn btn-primary" onClick={() => setCreating(true)}>Add a catalog part</button>}>
      <div className="filters">
        <input type="search" placeholder="Search brand, model or part number" value={f.search} onChange={(e) => set('search', e.target.value)} />
        <PartTypeSelect value={f.partType} onChange={(v) => set('partType', v)} allowAll />
        <select value={f.specStatus} onChange={(e) => set('specStatus', e.target.value)} aria-label="Spec status">
          <option value="">Any status</option><option value="verified">Verified</option><option value="needs_review">Needs review</option><option value="draft">Draft</option>
        </select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        <Panel>
          {data.items.length === 0 ? <Empty>No parts match. Clear the filters or add a catalog part.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Part</th><th>Type</th><th>Part number</th><th>Origin</th><th>Status</th><th className="num">Est. price</th><th className="num">Missing</th></tr></thead>
                <tbody>
                  {data.items.map((p) => (
                    <tr key={p.id} className="clickable" onClick={() => nav(`/catalog/${p.id}`)}>
                      <td><Link to={`/catalog/${p.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{p.brand} {p.model}</Link></td>
                      <td>{label(p.partType)}</td>
                      <td>{p.modelCode ?? <span className="muted">—</span>}</td>
                      <td>{label(p.origin)}</td>
                      <td><StatusPill s={p.specStatus} /></td>
                      <td className="num"><EstPrice e={p.estimate} /></td>
                      <td className="num">{p.missingFields.length || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager total={data.total} offset={f.offset} limit={50} onPage={(o) => { const n = new URLSearchParams(sp); n.set('offset', String(o)); setSp(n); }} />
          <EstNote />
        </Panel>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="Add a catalog part" wide>
        <CatalogForm onSaved={(p) => { setCreating(false); nav(`/catalog/${p.id}`); }} />
      </Modal>
    </Page>
  );
};

export const Pager = ({ total, offset, limit, onPage }: { total: number; offset: number; limit: number; onPage: (o: number) => void }) =>
  total <= limit ? <p className="muted small">{total} total</p> : (
    <div className="row small" style={{ marginTop: 10 }}>
      <span className="muted">{offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
      <button className="btn btn-secondary" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - limit))}>Previous</button>
      <button className="btn btn-secondary" disabled={offset + limit >= total} onClick={() => onPage(offset + limit)}>Next</button>
    </div>
  );

/** Create or edit. Specs are JSON; required fields for the chosen type are listed beside the editor. */
export const CatalogForm = ({ initial, onSaved }: { initial?: Partial<CatalogPart>; onSaved: (p: CatalogPart) => void }) => {
  const reg = useRegistry();
  const toast = useToast();
  const editing = !!initial?.id;
  const [partType, setPartType] = useState(initial?.partType ?? 'seatpost');
  const [brand, setBrand] = useState(initial?.brand ?? '');
  const [model, setModel] = useState(initial?.model ?? '');
  const [modelCode, setModelCode] = useState(initial?.modelCode ?? '');
  const [origin, setOrigin] = useState(initial?.origin ?? '');
  const [specText, setSpecText] = useState(JSON.stringify(initial?.specs ?? {}, null, 2));
  const [specs, setSpecs] = useState<any>(initial?.specs ?? {});
  const [err, setErr] = useState<unknown>(null);
  const req = reg?.partTypes.find((t) => t.type === partType)?.requiredFields ?? [];
  const save = async () => {
    if (specs === undefined) { setErr(new Error('Specs are not valid JSON')); return; }
    const body = { partType, brand, model, modelCode: modelCode || null, origin: origin || null, specs };
    try {
      const p = editing ? await api.patch<CatalogPart>(`/v1/catalog-parts/${initial!.id}`, body) : await api.post<CatalogPart>('/v1/catalog-parts', body);
      toast('ok', editing ? 'Catalog part saved' : 'Catalog part added');
      onSaved(p);
    } catch (e) { setErr(e); }
  };
  return (
    <div className="stack">
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Part type"><PartTypeSelect value={partType} onChange={setPartType} /></Field>
        <Field label="Brand"><input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Shimano" /></Field>
        <Field label="Model"><input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Deore 9-speed rear derailleur" /></Field>
        <Field label="Part number"><input value={modelCode} onChange={(e) => setModelCode(e.target.value)} placeholder="RD-M591" /></Field>
        <Field label="Origin">
          <select value={origin} onChange={(e) => setOrigin(e.target.value)}>
            <option value="">Unknown</option><option value="oem">OEM</option><option value="aftermarket">Aftermarket</option><option value="china_generic">China generic</option>
          </select>
        </Field>
      </div>
      <div className="grid-main">
        <Field label="Specs (JSON, millimetres and teeth)" hint={editing ? 'Changing the specs, brand or part number sends a verified part back to review, and its stock back to the bench.' : undefined}>
          <JsonEditor value={specText} rows={16} onChange={(t, p) => { setSpecText(t); setSpecs(p); }} />
        </Field>
        <div className="stack">
          <div>
            <h3>Required for verification</h3>
            <p className="muted small">Missing fields block verification and every sale built on this part.</p>
            <ul className="small">{req.map((r) => <li key={r}><Hint text={specHelp(r)}>{specLabel(r)}</Hint> <code>{r}</code></li>)}</ul>
          </div>
          <StandardsLookup />
        </div>
      </div>
      <div className="row"><Action kind="primary" onRun={save}>{editing ? 'Save changes' : 'Add catalog part'}</Action></div>
    </div>
  );
};

/** Quick reference for allowed standard values. */
export const StandardsLookup = () => {
  const reg = useRegistry();
  const [which, setWhich] = useState('BB_SHELL_FAMILY');
  const entries = useMemo(() => Object.entries(reg?.standards[which] ?? {}), [reg, which]);
  if (!reg) return null;
  return (
    <div>
      <h3>Allowed values</h3>
      <select value={which} onChange={(e) => setWhich(e.target.value)} aria-label="Standard" style={{ width: '100%', margin: '6px 0' }}>
        {Object.keys(reg.standards).map((k) => <option key={k} value={k}>{label(k.toLowerCase())}</option>)}
      </select>
      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
        <dl className="kv">{entries.map(([k, v]) => <Fragment key={k}><dt><code>{k}</code></dt><dd style={{ fontWeight: 400 }}>{v}</dd></Fragment>)}</dl>
      </div>
    </div>
  );
};

export const CatalogDetail = () => {
  const { id } = useParams();
  const { data: p, error, reload } = useApi<CatalogPart>(`/v1/catalog-parts/${id}`);
  const nb = useApi<any[]>(`/v1/catalog-parts/${id}/neighbours`);
  const stock = useApi<{ items: any[] }>(`/v1/inventory${qs({ catalogPartId: id, limit: 50 })}`);
  const [mode, setMode] = useState<'edit' | 'copy' | null>(null);
  const [verifyErr, setVerifyErr] = useState<unknown>(null);
  const [ref, setRef] = useState('');
  const toast = useToast();
  const nav = useNavigate();
  const nameOf = useSpecName();
  const expert = useExpert();
  // One group per place on the bike. A part that meets this one twice (a bar and both brake levers) is listed once.
  const groups = useMemo(() => {
    const g: Record<string, any[]> = {};
    (nb.data ?? []).forEach((n) => { const at = (g[n.neighbour_slot] ??= []); if (!at.some((x) => x.id === n.id)) at.push(n); });
    return Object.entries(g).sort(([a], [b]) => label(a).localeCompare(label(b)));
  }, [nb.data]);
  const fitCount = new Set((nb.data ?? []).map((n) => n.id)).size;
  if (error) return <Page title="Catalog part"><ErrorBox error={error} /></Page>;
  if (!p) return <Page title="Catalog part"><Loading /></Page>;
  return (
    <Page
      title={`${p.brand} ${p.model}`}
      sub={<>{label(p.partType)}{p.modelCode && <>, part number <strong>{p.modelCode}</strong></>}. {SOURCE[p.source] ?? `Source: ${p.source}.`}</>}
      actions={<>
        <button className="btn btn-secondary" onClick={() => setMode('copy')}>Duplicate</button>
        <button className="btn btn-secondary" onClick={() => setMode('edit')}>Edit</button>
      </>}
    >
      <div className="grid-main">
        <div>
          <Panel title="Specifications" actions={<StatusPill s={p.specStatus} />}>
            <SpecTable specs={p.specs} highlight={p.missingFields} />
          </Panel>
          <Panel title="Fits with" actions={<span className="muted small">{fitCount} part{fitCount === 1 ? '' : 's'}</span>}>
            {!nb.data ? <Loading /> : groups.length === 0 ? <Empty>{p.missingFields.length > 0 ? 'Fill in the missing specs to see what fits.' : 'Nothing in the catalog is known to fit this part.'}</Empty> : <>
              <p className="small muted" style={{ marginTop: 0 }}>Every check between the two parts passes. That says nothing yet about the rest of the bike: use a build for that.</p>
              {groups.map(([slot, list]) => (
                <details key={slot} style={{ marginBottom: 8 }}>
                  <summary><strong>{label(slot)}</strong> <span className="muted small">({list.length})</span></summary>
                  <div className="table-wrap">
                    <table>
                      <tbody>
                        {list.map((n) => (
                          <tr key={n.id}>
                            <td><Link to={`/catalog/${n.id}`}>{n.brand} {n.model}</Link>{n.spec_status !== 'verified' && <div className="cell-sub">specs not checked yet</div>}</td>
                            <td><VerdictTag v={n.verdict} small /></td>
                            <td className="small">{n.requires?.join('; ')}</td>
                            <td className="num small">{n.in_stock ? `${n.in_stock} in stock` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ))}
            </>}
          </Panel>
        </div>
        <div>
          <PricePanel key={`${p.id}|${p.brand}|${p.model}|${p.modelCode}`} partId={p.id} />
          <Panel title="Verification">
            {p.specStatus === 'verified' ? <p className="ok-line">Verified by {p.verifiedBy}.</p> : (
              <div className="stack">
                {p.missingFields.length > 0
                  ? <><p className="small">This part cannot be verified until these are filled in:</p><ul className="blockers">{p.missingFields.map((m) => <li key={m}>{nameOf(m)}{expert && <> <code>{m}</code></>}</li>)}</ul></>
                  : <p className="small">Check every value against the manufacturer's spec sheet, then sign off.</p>}
                <Field label="Reference (spec sheet URL or note)"><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="si.shimano.com/…" /></Field>
                <ErrorBox error={verifyErr} />
                <Action kind="primary" disabled={p.missingFields.length > 0} onRun={async () => {
                  try { await api.post(`/v1/catalog-parts/${p.id}/verify`, { reference: ref || undefined }); toast('ok', 'Part verified'); setVerifyErr(null); reload(); } catch (e) { setVerifyErr(e); }
                }}>Verify part</Action>
              </div>
            )}
          </Panel>
          <Panel title="Stock of this part">
            {!stock.data?.items.length ? <Empty>None in inventory.</Empty> : (
              <table><tbody>{stock.data.items.map((i) => (
                <tr key={i.id}><td><Link to={`/inventory/${i.id}`}>{i.sku}</Link></td><td><StatusPill s={i.status} /></td><td>{label(i.source)}</td></tr>
              ))}</tbody></table>
            )}
          </Panel>
          {p.notes && <Panel title="Notes"><p className="small" style={{ margin: 0 }}>{p.notes}</p></Panel>}
        </div>
      </div>
      <Modal open={!!mode} onClose={() => setMode(null)} title={mode === 'edit' ? 'Edit catalog part' : 'Duplicate catalog part'} wide>
        <CatalogForm
          initial={mode === 'edit' ? p : { ...p, id: undefined, model: `${p.model} (copy)`, modelCode: p.modelCode ? `${p.modelCode}-COPY` : null }}
          onSaved={(np) => { setMode(null); if (mode === 'edit') { reload(); nb.reload(); } else nav(`/catalog/${np.id}`); }}
        />
      </Modal>
    </Page>
  );
};
