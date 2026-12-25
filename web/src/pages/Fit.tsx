import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, label, money } from '../lib/api';
import { Action, Empty, ErrorBox, Field, Page, Panel } from '../components/ui';
import { CatalogPicker } from './Inventory';

/** Same colours as a compatibility verdict, but nobody sells a kit for being short on standover. */
const FIT_WORDS: Record<string, string> = { compatible: 'Suits', conditional: 'Tight', unknown: 'Size not known', incompatible: 'Too big or small' };
const ORDER = ['compatible', 'conditional', 'unknown', 'incompatible'];
const FitTag = ({ v }: { v: string }) => <span className={`tag tag-sm tag-${v}`}><span className="tag-hole" aria-hidden />{FIT_WORDS[v] ?? v}</span>;

export const FitPage = () => {
  const [rider, setRider] = useState({ inseamCm: '84', saddleHeightMm: '' });
  const [discipline, setDiscipline] = useState('mtb');
  const [scope, setScope] = useState<'inventory' | 'catalog'>('catalog');
  const [frames, setFrames] = useState<any[] | null>(null);
  const [check, setCheck] = useState<any>(null);
  const [frame, setFrame] = useState<any>(null);
  const [post, setPost] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const r = () => ({ inseamCm: Number(rider.inseamCm), ...(rider.saddleHeightMm ? { saddleHeightMm: Number(rider.saddleHeightMm) } : {}) });
  const runCheck = async (f: any, p: any) => {
    try {
      setCheck(await api.post('/v1/fit/check', { rider: r(), discipline, frame: f.inventoryItemId ? { inventoryItemId: f.inventoryItemId } : { catalogPartId: f.catalogPartId }, ...(p ? { seatpost: { catalogPartId: p.id } } : {}) }));
      setErr(null);
    } catch (e) { setErr(e); }
  };
  return (
    <Page title="Rider fit" sub="Mechanical feasibility only: standover clearance and whether a seatpost can reach the saddle height safely. Reach and handling preference are a fitting decision.">
      <Panel title="Rider">
        <div className="form-grid">
          <Field label="Inseam (cm)"><input type="number" value={rider.inseamCm} onChange={(e) => setRider({ ...rider, inseamCm: e.target.value })} /></Field>
          <Field label="Known saddle height (mm)" hint="Optional. Without it: inseam × 0.883."><input type="number" value={rider.saddleHeightMm} onChange={(e) => setRider({ ...rider, saddleHeightMm: e.target.value })} /></Field>
          <Field label="Riding">
            <select value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="mtb">Mountain</option><option value="road">Road</option><option value="gravel">Gravel</option><option value="hybrid">Hybrid</option><option value="city">City</option>
            </select>
          </Field>
          <Field label="Search">
            <div className="seg" role="group" aria-label="Search in" style={{ alignSelf: 'flex-start' }}><button aria-pressed={scope === 'catalog'} onClick={() => setScope('catalog')}>Catalog</button><button aria-pressed={scope === 'inventory'} onClick={() => setScope('inventory')}>In stock</button></div>
          </Field>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <Action kind="primary" disabled={!rider.inseamCm} onRun={async () => {
            try {
              const found = await api.post<any[]>('/v1/fit/frames', { rider: r(), discipline, scope, includeUnknown: true });
              setFrames(found.sort((x, y) => ORDER.indexOf(x.verdict) - ORDER.indexOf(y.verdict))); setFrame(null); setCheck(null); setErr(null);
            } catch (e) { setErr(e); }
          }}>Find frames</Action>
        </div>
      </Panel>
      <ErrorBox error={err} />
      {frames && (
        <div className="grid-main">
          <Panel title="Frames">
            {!frames.length ? <Empty>{scope === 'inventory' ? 'No frame in stock suits this rider. Try the whole catalog.' : 'No frame in the catalog suits this rider.'}</Empty> : (
              <table><tbody>{frames.map((f) => (
                <tr key={f.inventoryItemId ?? f.catalogPartId} className="clickable" onClick={() => { setFrame(f); runCheck(f, post); }}>
                  <td><button className="link-button cell-main" onClick={(e) => { e.stopPropagation(); setFrame(f); runCheck(f, post); }}>{f.label}</button>{(f.sizeLabel || f.sku) && <div className="cell-sub">{[f.sizeLabel && `size ${f.sizeLabel}`, f.sku, f.price && money(f.price)].filter(Boolean).join(', ')}</div>}</td>
                  <td><FitTag v={f.verdict} /></td>
                  <td className="small">{f.checks.map((c: any) => c.message).join('; ')}</td>
                </tr>
              ))}</tbody></table>
            )}
          </Panel>
          <Panel title={frame ? frame.label : 'Pick a frame'}>
            {!frame ? <Empty>Click a frame to check it with a specific seatpost.</Empty> : (
              <div className="stack">
                {check && (
                  <>
                    <FitTag v={check.verdict} />
                    <ul className="small">{check.checks.map((c: any) => <li key={c.check}><strong>{label(c.check)}:</strong> {c.message}</li>)}</ul>
                    <p className="small muted">Saddle height {check.saddleHeightMm}mm. Assumptions: {check.assumptions.join('; ')}.</p>
                  </>
                )}
                <h3>Seatpost</h3>
                {post ? <p>{post.brand} {post.model} <button className="btn btn-ghost" onClick={() => { setPost(null); runCheck(frame, null); }}>Remove</button></p>
                  : <CatalogPicker partType="seatpost" onPick={(p) => { setPost(p); runCheck(frame, p); }} />}
                {frame.catalogPartId && <Link to={`/catalog/${frame.catalogPartId}`}>Open frame</Link>}
              </div>
            )}
          </Panel>
        </div>
      )}
    </Page>
  );
};
