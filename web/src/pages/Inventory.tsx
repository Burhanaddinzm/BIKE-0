import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, currencyCode, label, lower, money, qs, useApi, years } from '../lib/api';
import { useRegistry, useToast } from '../lib/context';
import { Action, Empty, ErrorBox, Field, Loading, Modal, Page, Panel, SpecTable, StatusPill } from '../components/ui';
import { FitCell } from '../components/SlotBoard';
import { EstNote, EstPrice, PricePanel } from '../components/price';
import { Pager, PartTypeSelect } from './Catalog';

const STATUSES = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold', 'scrapped'];
const FLOW = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold'];
/** Mirrors the server's transition table so the UI only offers legal moves; the server still enforces the gates. */
const NEXT: Record<string, string[]> = {
  intake: ['scrapped'], // identifying it moves it on by itself
  categorized: ['measured', 'verified', 'scrapped'], measured: ['verified', 'scrapped'],
  verified: ['listed', 'measured', 'scrapped'], listed: ['reserved', 'verified', 'scrapped'], reserved: ['sold', 'listed', 'measured'], sold: [], scrapped: [],
};
/** New parts from a maker or distributor skip the bench; used and unbranded ones cannot. A reserved part goes back to it only when something is wrong. */
const nextMoves = (it: any, blocked: boolean): string[] => (NEXT[it.status] ?? []).filter((to) =>
  it.status === 'categorized' ? to !== (['used', 'new_china'].includes(it.source) ? 'verified' : 'measured')
    : it.status === 'reserved' ? to !== (blocked ? 'listed' : 'measured') : true);
/** What a move is called depends on where the item is now: "verified" is a check on the way up and "off sale" on the way back. */
const moveText = (from: string, to: string) => ({
  'verified>measured': 'Reopen for changes', 'listed>verified': 'Take off sale',
  'reserved>listed': 'Cancel reservation', 'reserved>measured': 'Back to the bench',
} as Record<string, string>)[`${from}>${to}`] ?? ({
  measured: 'Mark measured', verified: 'Verify item', listed: 'List for sale', reserved: 'Reserve', sold: 'Mark sold', scrapped: 'Scrap',
} as Record<string, string>)[to] ?? label(to);

/** One line under "Next step" once nothing stands in the way. */
const READY: Record<string, string> = {
  measured: 'All checks pass: verify it.', verified: 'Ready to list.', listed: 'For sale.', reserved: 'Held for a buyer.', sold: 'Sold.', scrapped: 'Scrapped.',
};

export const InventoryList = () => {
  const [sp, setSp] = useSearchParams();
  const f = { status: sp.get('status') ?? '', partType: sp.get('partType') ?? '', search: sp.get('search') ?? '', offset: Number(sp.get('offset') ?? 0) };
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); n.delete('offset'); setSp(n, { replace: true }); };
  const { data, error, loading } = useApi<{ total: number; items: any[] }>(`/v1/inventory${qs({ ...f, limit: 50 })}`);
  const [adding, setAdding] = useState(false);
  const nav = useNavigate();
  return (
    <Page title="Inventory" sub="Physical parts on the shelf. An item can only be listed after it passes the verification gate."
      actions={<button className="btn btn-primary" onClick={() => setAdding(true)}>Add an item</button>}>
      <div className="filters">
        <input type="search" placeholder="Search SKU, part, part number or bin" value={f.search} onChange={(e) => set('search', e.target.value)} />
        <select value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <PartTypeSelect value={f.partType} onChange={(v) => set('partType', v)} allowAll />
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (
        <Panel>
          {!data.items.length ? <Empty>No items here. Strip a donor bike or add an item.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>SKU</th><th>Part</th><th>Source</th><th>Grade</th><th>Status</th><th>Bin</th><th className="num">Est. new</th><th className="num">Your price</th></tr></thead>
                <tbody>
                  {data.items.map((i) => (
                    <tr key={i.id} className="clickable" onClick={() => nav(`/inventory/${i.id}`)}>
                      <td><Link to={`/inventory/${i.id}`} className="cell-main nowrap" onClick={(e) => e.stopPropagation()}>{i.sku}</Link></td>
                      <td>{i.catalogPart ? `${i.catalogPart.brand} ${i.catalogPart.model}` : <span className="muted">{i.rawDescription ?? 'Not identified'}</span>}<div className="cell-sub">{i.partType ? label(i.partType) : 'Not identified yet'}</div></td>
                      <td>{label(i.source)}</td>
                      <td>{i.conditionGrade ?? '—'}</td>
                      <td><StatusPill s={i.status} /></td>
                      <td className="nowrap">{i.locationBin ?? '—'}</td>
                      <td className="num"><EstPrice e={i.estimate} /></td>
                      <td className="num">{money(i.price, i.currency)}</td>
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
      <Modal open={adding} onClose={() => setAdding(false)} title="Add an item">
        <NewItem onSaved={(i) => { setAdding(false); nav(`/inventory/${i.id}`); }} />
      </Modal>
    </Page>
  );
};

/** Search-as-you-type catalog picker. */
export const CatalogPicker = ({ onPick, partType }: { onPick: (p: any) => void; partType?: string }) => {
  const [q, setQ] = useState('');
  const { data } = useApi<{ items: any[] }>(q.length >= 2 ? `/v1/catalog-parts${qs({ search: q, partType, limit: 12 })}` : null);
  return (
    <div className="stack">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a brand, model or part number" aria-label="Search catalog" autoFocus />
      {data?.items.length === 0 && <Empty>No catalog part matches “{q}”. Add it in the Parts catalog first.</Empty>}
      {!!data?.items.length && (
        <table><tbody>{data.items.map((p) => (
          <tr key={p.id}>
            <td><span className="cell-main">{p.brand} {p.model}</span><div className="cell-sub">{label(p.partType)}{p.modelCode ? `, ${p.modelCode}` : ''}</div></td>
            <td><StatusPill s={p.specStatus} /></td>
            <td><button className="btn btn-secondary" onClick={() => onPick(p)}>Choose</button></td>
          </tr>
        ))}</tbody></table>
      )}
    </div>
  );
};

const NewItem = ({ onSaved }: { onSaved: (i: any) => void }) => {
  const toast = useToast();
  const [source, setSource] = useState('used');
  const [part, setPart] = useState<any>(null);
  const [desc, setDesc] = useState('');
  const [cost, setCost] = useState('');
  const [err, setErr] = useState<unknown>(null);
  return (
    <div className="stack">
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Source">
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="used">Used</option><option value="new_china">New, China generic</option><option value="new_oem">New, OEM</option><option value="new_aftermarket">New, aftermarket</option>
          </select>
        </Field>
        <Field label={`Cost (${currencyCode()})`}><input type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
      </div>
      <Field label="Description" hint="Used for AI identification if you don't pick a catalog part."><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Shimano Deore RD-M591 9 speed" /></Field>
      {part ? (
        <p className="row">Catalog part: <strong>{part.brand} {part.model}</strong> <button className="btn btn-ghost" onClick={() => setPart(null)}>Change</button></p>
      ) : <><h3>Catalog part (optional)</h3><CatalogPicker onPick={setPart} /></>}
      <div className="row">
        <Action kind="primary" disabled={!part && desc.trim().length < 3} onRun={async () => {
          try {
            const i = await api.post('/v1/inventory', { source, catalogPartId: part?.id ?? null, rawDescription: desc || null, cost: Math.round(Number(cost || 0) * 100) });
            toast('ok', `Item ${i.sku} added`);
            onSaved(i);
          } catch (e) { setErr(e); }
        }}>Add item</Action>
      </div>
    </div>
  );
};

export const ItemDetail = () => {
  const { id } = useParams();
  const reg = useRegistry();
  const toast = useToast();
  const nav = useNavigate();
  const { data: it, error, reload } = useApi<any>(`/v1/inventory/${id}`);
  const sell = useApi<any>(`/v1/inventory/${id}/sellability`);
  const bikes = useApi<any[]>(it?.catalogPart ? `/v1/inventory/${id}/compatible-bikes` : null);
  const [err, setErr] = useState<unknown>(null);
  const [linking, setLinking] = useState(false);
  const refresh = async () => { await Promise.all([reload(), sell.reload()]); };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast('ok', ok); setErr(null); await refresh(); } catch (e) { setErr(e); toast('bad', (e as Error).message); }
  };
  if (error) return <Page title="Item"><ErrorBox error={error} /></Page>;
  if (!it) return <Page title="Item"><Loading /></Page>;
  const measures = reg?.partTypes.find((t) => t.type === it.partType)?.measurements ?? [];
  const locked = !['intake', 'categorized', 'measured'].includes(it.status);
  const stepIdx = FLOW.indexOf(it.status);
  return (
    <Page
      title={<>{it.sku} <span className="muted" style={{ fontWeight: 500 }}>{it.catalogPart ? `${it.catalogPart.brand} ${it.catalogPart.model}` : 'Not identified'}</span></>}
      sub={<>{label(it.source)}{it.donorBikeId && <> from a <Link to={`/intake/${it.donorBikeId}`}>donor bike</Link></>}. {it.rawDescription}</>}
    >
      <div className="lifecycle" aria-label="Lifecycle">
        {FLOW.map((s, i) => <span key={s} className={`lc-step${s === it.status ? ' lc-now' : i < stepIdx ? ' lc-done' : ''}`}>{label(s)}</span>)}
        {it.status === 'scrapped' && <span className="lc-step lc-now">Scrapped</span>}
      </div>
      <ErrorBox error={err} />
      <div className="grid-main">
        <div>
          {!it.catalogPart && (
            <Panel title="Identify this part">
              <p className="small muted" style={{ marginTop: 0 }}>Link it to a catalog part, or let AI suggest one from the description and photos.</p>
              <div className="row">
                <button className="btn btn-primary" onClick={() => setLinking(true)}>Choose catalog part</button>
                <Action onRun={() => run(async () => { await api.post(`/v1/inventory/${id}/categorize`, {}); nav('/review'); }, 'Sent to AI review')}>Ask AI to identify</Action>
              </div>
            </Panel>
          )}
          {it.catalogPart && (
            <Panel title="Specifications" actions={<Link className="btn btn-ghost" to={`/catalog/${it.catalogPart.id}`}>Open catalog part</Link>}>
              <SpecTable specs={it.effectiveSpecs} />
            </Panel>
          )}
          {it.catalogPart && measures.length > 0 && (
            <Measurements item={it} measures={measures} checks={sell.data?.measurementChecks ?? []} locked={locked}
              onSave={(m) => run(() => api.post(`/v1/inventory/${id}/measurements`, m), 'Measurements saved')} />
          )}
          <Photos item={it} canRemove={!locked} canAdd={!['sold', 'scrapped'].includes(it.status)} onChange={refresh} />
          {it.catalogPart && (
            <Panel title="Fits these bikes">
              {sell.data?.measurementChecks?.some((c: any) => c.ok === false) && <p className="small" style={{ marginTop: 0, color: 'var(--no)' }}>This list uses the catalog specs, and the measurements disagree with them. Fix the catalog link before trusting it.</p>}
              {!bikes.data ? <Loading /> : bikes.data.length === 0 ? <Empty>No known bike model accepts this part as-is.</Empty> : (
                <table><tbody>{bikes.data.map((b, i) => (
                  <tr key={i}>
                    <td><Link to={`/bikes/${b.bikeModel.id}`}>{b.bikeModel.brand} {b.bikeModel.model}</Link><div className="cell-sub">{[years(b.bikeModel.yearFrom, b.bikeModel.yearTo), label(b.slot)].filter(Boolean).join(', ')}</div></td>
                    <td className="nowrap"><FitCell verdict={b.verdict} guaranteed={b.guaranteedFit} unverified={b.unverified} own={b.slot} /></td>
                    <td className="small">{b.requires.join('; ')}</td>
                  </tr>
                ))}</tbody></table>
              )}
            </Panel>
          )}
        </div>
        <div>
          <Panel title="Next step">
            {it.usedIn && <p className="small" style={{ marginTop: 0 }}>Used in the build <Link to={`/builds/${it.usedIn.buildId}`}>{it.usedIn.name}</Link> ({it.usedIn.slots.map(lower).join(' and ')}). Take it out there before you sell it on its own.</p>}
            {it.status === 'sold' || it.status === 'scrapped' ? <p className="small" style={{ margin: 0 }}>{READY[it.status]}</p>
              : sell.data && (sell.data.blockers.length === 0
                ? <p className="ok-line">{READY[it.status] ?? 'Nothing in the way.'}</p>
                : <><p className="small" style={{ marginTop: 0 }}>Before this can be sold:</p><ul className="blockers">{sell.data.blockers.map((b: string) => <li key={b}>{b.charAt(0).toUpperCase() + b.slice(1)}</li>)}</ul></>)}
            <div className="row" style={{ marginTop: 12 }}>
              {nextMoves(it, !!sell.data?.blockers.length).map((to) => (
                <Action key={to} kind={to === 'scrapped' ? 'danger' : FLOW.indexOf(to) > stepIdx ? 'primary' : 'secondary'}
                  onRun={() => run(() => api.post(`/v1/inventory/${id}/transition`, { to }), it.status === 'listed' && to === 'verified' ? 'Taken off sale' : label(to))}>{moveText(it.status, to)}</Action>
              ))}
            </div>
          </Panel>
          {it.catalogPart && <ListingPanel itemId={it.id} version={`${it.status}|${it.price}|${it.photos.length}|${JSON.stringify(it.measurements)}`} />}
          {it.catalogPart && <PricePanel key={it.catalogPart.id} partId={it.catalogPart.id} />}
          <ItemFields item={it} onSave={(patch) => run(() => api.patch(`/v1/inventory/${id}`, patch), 'Item saved')} />
          {it.catalogPart && !locked && <div className="row"><button className="btn btn-ghost" onClick={() => setLinking(true)}>Link to a different catalog part</button></div>}
        </div>
      </div>
      <Modal open={linking} onClose={() => setLinking(false)} title="Choose catalog part" wide>
        <CatalogPicker onPick={(p) => { setLinking(false); run(() => api.post(`/v1/inventory/${id}/link`, { catalogPartId: p.id }), `Linked to ${p.brand} ${p.model}`); }} />
      </Modal>
    </Page>
  );
};

const Measurements = ({ item, measures, checks, locked, onSave }: { item: any; measures: { key: string; label: string; kind: string }[]; checks: any[]; locked: boolean; onSave: (m: Record<string, number>) => void }) => {
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => { setVals(Object.fromEntries(Object.entries(item.measurements ?? {}).map(([k, v]) => [k, String(v)]))); }, [item.measurements]);
  const byKey = Object.fromEntries(checks.map((c) => [c.key, c]));
  return (
    <Panel title="Measurements" actions={locked ? <span className="muted small">Locked after verification</span> : undefined}>
      <p className="small muted" style={{ marginTop: 0 }}>Measure with calipers. A value that disagrees with the catalog spec blocks the sale: either the catalog link is wrong or the part is mislabelled.</p>
      <table>
        <tbody>
          {measures.map((m) => {
            const c = byKey[m.key];
            return (
              <tr key={m.key}>
                <td style={{ width: '45%' }}>{m.label}<div className="cell-sub">{m.kind === 'matches' ? 'must match spec' : m.kind === 'record' ? 'recorded' : m.kind === 'max' ? 'wear limit (max)' : 'wear limit (min)'}</div></td>
                <td><input type="number" step="any" value={vals[m.key] ?? ''} disabled={locked} onChange={(e) => setVals({ ...vals, [m.key]: e.target.value })} aria-label={m.label} style={{ width: 110 }} /></td>
                <td className="small">{c && (c.ok === true ? <span style={{ color: 'var(--fit)' }}>{c.message}</span> : c.ok === false ? <span style={{ color: 'var(--no)' }}>{c.message}</span> : <span className="muted">{c.message}</span>)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!locked && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn btn-primary" onClick={() => onSave(Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== '' && !Number.isNaN(Number(v))).map(([k, v]) => [k, Number(v)])))}>Save measurements</button>
        </div>
      )}
    </Panel>
  );
};

/** Photos can always be added. They stop being removable once a person has verified the part with them. */
const Photos = ({ item, canRemove, canAdd, onChange }: { item: any; canRemove: boolean; canAdd: boolean; onChange: () => void }) => {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      for (const f of Array.from(files)) await api.upload(`/v1/inventory/${item.id}/photos`, f);
      toast('ok', `${files.length} photo${files.length > 1 ? 's' : ''} uploaded`);
      setErr(null);
      onChange();
    } catch (e) { setErr(e); }
  };
  return (
    <Panel title="Photos" actions={<span className="muted small">{item.photos.length} uploaded</span>}>
      <ErrorBox error={err} />
      {item.photos.length > 0 && (
        <div className="photos" style={{ marginBottom: 10 }}>
          {item.photos.map((url: string) => (
            <div key={url} className="photo">
              <img src={url} alt={`${item.sku} photo`} loading="lazy" />
              {canRemove && url.startsWith('/v1/photos/') && <button onClick={async () => { try { await api.del(url); onChange(); } catch (e) { setErr(e); } }}>Remove</button>}
            </div>
          ))}
        </div>
      )}
      {canAdd && (
        <div className={`drop${over ? ' is-over' : ''}`} role="button" tabIndex={0}
          onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click())}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}>
          Drop photos here or click to choose.{!item.catalogPart && ' Include the label or part number: it helps to identify the part.'}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={async (e) => { const el = e.currentTarget; await upload(el.files); el.value = ''; }} />
        </div>
      )}
    </Panel>
  );
};

const ItemFields = ({ item, onSave }: { item: any; onSave: (patch: any) => void }) => {
  const [grade, setGrade] = useState(item.conditionGrade ?? '');
  const [price, setPrice] = useState(item.price != null ? String(item.price / 100) : '');
  const [bin, setBin] = useState(item.locationBin ?? '');
  const [notes, setNotes] = useState(item.notes ?? '');
  useEffect(() => { setGrade(item.conditionGrade ?? ''); setPrice(item.price != null ? String(item.price / 100) : ''); setBin(item.locationBin ?? ''); setNotes(item.notes ?? ''); }, [item]);
  const gradeLocked = ['verified', 'listed', 'reserved'].includes(item.status);
  return (
    <Panel title="Details">
      <div className="stack">
        <Field label="Condition" hint={gradeLocked ? 'Locked after verification.' : 'A: like new. B: normal wear. C: works, cosmetic damage.'}>
          <select value={grade} disabled={gradeLocked} onChange={(e) => setGrade(e.target.value)}>
            <option value="">Not graded</option><option value="new">New</option><option value="A">A</option><option value="B">B</option><option value="C">C</option>
          </select>
        </Field>
        <Field label={`Your price (${item.currency ?? currencyCode()})`} hint="What you ask for this item. The estimate never changes it."><input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Storage bin"><input value={bin} onChange={(e) => setBin(e.target.value)} /></Field>
        <Field label="Notes"><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <dl className="kv small">
          <dt>{item.donorBikeId ? 'Cost share' : 'Cost'}</dt><dd>{item.cost ? money(item.cost, item.currency) : 'not recorded'}</dd>
          {item.verifiedBy && <><dt>Verified by</dt><dd>{item.verifiedBy}</dd></>}
        </dl>
        <div><button className="btn btn-primary" onClick={() => onSave({
          ...(gradeLocked || !grade ? {} : { conditionGrade: grade }),
          price: price ? Math.round(Number(price) * 100) : null,
          locationBin: bin || null,
          notes: notes || null,
        })}>Save details</button></div>
      </div>
    </Panel>
  );
};

/** Marketplace listing generated by the API, with the reasons it can't be published yet. */
const ListingPanel = ({ itemId, version }: { itemId: string; version: string }) => {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<'text' | 'markdown'>('text');
  const { data, error, reload } = useApi<any>(open ? `/v1/inventory/${itemId}/listing` : null);
  useEffect(() => { if (open) reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast('ok', `${what} copied`); } catch { toast('bad', 'The clipboard is not available. Select the text and copy it'); }
  };
  return (
    <Panel title="Marketplace listing" actions={<button className="btn btn-secondary" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Generate listing'}</button>}>
      {!open ? <p className="small muted" style={{ margin: 0 }}>Ready-to-paste title and description for OLX, Allegro, eBay or Facebook Marketplace, including which bikes it fits.</p> : (
        <div className="stack">
          <ErrorBox error={error} />
          {!data ? <Loading /> : (
            <>
              {data.publishable ? <p className="ok-line" style={{ margin: 0 }}>Ready to publish.</p> : (
                <div><p className="small" style={{ margin: '0 0 4px' }}>Don't publish yet:</p><ul className="blockers">{data.warnings.map((w: string) => <li key={w}>{w}</li>)}</ul></div>
              )}
              <Field label="Title"><div className="row"><input readOnly value={data.title} style={{ flex: 1 }} /><button className="btn btn-secondary" onClick={() => copy(data.title, 'Title')}>Copy</button></div></Field>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="field-label">Description</span>
                <div className="seg" role="group" aria-label="Format">
                  <button aria-pressed={format === 'text'} onClick={() => setFormat('text')}>Plain text</button>
                  <button aria-pressed={format === 'markdown'} onClick={() => setFormat('markdown')}>Markdown</button>
                </div>
              </div>
              <textarea readOnly rows={14} value={data[format]} aria-label="Listing description" style={{ fontSize: 'var(--t-sm)' }} />
              <div className="row"><button className="btn btn-primary" disabled={!data.publishable} title={data.publishable ? undefined : 'Resolve the items above first'} onClick={() => copy(data[format], 'Description')}>Copy description</button></div>
            </>
          )}
        </div>
      )}
    </Panel>
  );
};
