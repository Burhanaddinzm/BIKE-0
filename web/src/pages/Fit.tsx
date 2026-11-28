import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../lib/api';
import { Action, Empty, ErrorBox, Field, Page, Panel, VerdictTag } from '../components/ui';
import { CatalogPicker } from './Inventory';

export const FitPage = () => {
  const [rider, setRider] = useState({ inseamCm: '84', heightCm: '178', saddleHeightMm: '' });
  const [discipline, setDiscipline] = useState('mtb');
  const [scope, setScope] = useState<'inventory' | 'catalog'>('catalog');
  const [frames, setFrames] = useState<any[] | null>(null);
  const [check, setCheck] = useState<any>(null);
  const [frame, setFrame] = useState<any>(null);
  const [post, setPost] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const r = () => ({ inseamCm: Number(rider.inseamCm), ...(rider.heightCm ? { heightCm: Number(rider.heightCm) } : {}), ...(rider.saddleHeightMm ? { saddleHeightMm: Number(rider.saddleHeightMm) } : {}) });
  const runCheck = async (f: any, p: any) => {
    try {
      setCheck(await api.post('/v1/fit/check', { rider: r(), discipline, frame: f.inventoryItemId ? { inventoryItemId: f.inventoryItemId } : { catalogPartId: f.catalogPartId }, ...(p ? { seatpost: { catalogPartId: p.id } } : {}) }));
      setErr(null);
    } catch (e) { setErr(e); }
  };
  return (
    <Page title="Rider fit" sub="Mechanical feasibility only: standover clearance and whether a seatpost can reach the saddle height safely. Reach and handling preference are a fitting decision.">
      <Panel title="Rider">
        <div className="form-grid" style={{ alignItems: 'end' }}>
          <Field label="Inseam (cm)"><input type="number" value={rider.inseamCm} onChange={(e) => setRider({ ...rider, inseamCm: e.target.value })} /></Field>
          <Field label="Height (cm)"><input type="number" value={rider.heightCm} onChange={(e) => setRider({ ...rider, heightCm: e.target.value })} /></Field>
          <Field label="Known saddle height (mm)" hint="Optional; otherwise inseam × 0.883"><input type="number" value={rider.saddleHeightMm} onChange={(e) => setRider({ ...rider, saddleHeightMm: e.target.value })} /></Field>
          <Field label="Riding">
            <select value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="mtb">Mountain</option><option value="road">Road</option><option value="gravel">Gravel</option><option value="hybrid">Hybrid</option><option value="city">City</option>
            </select>
          </Field>
          <Field label="Search">
            <div className="seg" role="group"><button aria-pressed={scope === 'catalog'} onClick={() => setScope('catalog')}>Catalog</button><button aria-pressed={scope === 'inventory'} onClick={() => setScope('inventory')}>In stock</button></div>
          </Field>
          <div><Action kind="primary" disabled={!rider.inseamCm} onRun={async () => { try { setFrames(await api.post('/v1/fit/frames', { rider: r(), discipline, scope, includeUnknown: true })); setCheck(null); setErr(null); } catch (e) { setErr(e); } }}>Find frames</Action></div>
        </div>
      </Panel>
      <ErrorBox error={err} />
      {frames && (
        <div className="grid-main">
          <Panel title="Frames">
            {!frames.length ? <Empty>No frame suits this rider. Try the whole catalog.</Empty> : (
              <table><tbody>{frames.map((f) => (
                <tr key={f.inventoryItemId ?? f.catalogPartId} className="clickable" onClick={() => { setFrame(f); runCheck(f, post); }}>
                  <td><span className="cell-main">{f.label}</span><div className="cell-sub">{f.sku ?? ''} {f.price ? money(f.price) : ''}</div></td>
                  <td><VerdictTag v={f.verdict} small /></td>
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
                    <VerdictTag v={check.verdict} />
                    <ul className="small">{check.checks.map((c: any) => <li key={c.check}><strong>{c.check.replace('_', ' ')}:</strong> {c.message}</li>)}</ul>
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
