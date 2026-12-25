import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, currencyCode, label, money, useApi, years } from '../lib/api';
import { useToast } from '../lib/context';
import { Action, Empty, ErrorBox, Field, Loading, Page, Panel, StatusPill } from '../components/ui';

export const DonorList = () => {
  const { data, error, loading, reload } = useApi<any[]>('/v1/donor-bikes');
  const bikes = useApi<any[]>('/v1/bike-models');
  const [f, setF] = useState({ bikeModelId: '', description: '', cost: '', notes: '' });
  const [err, setErr] = useState<unknown>(null);
  const nav = useNavigate();
  const toast = useToast();
  return (
    <Page title="Donor bikes" sub="End-of-life bikes bought cheap and stripped for parts. Pick the closest bike model and every part arrives already identified.">
      <Panel title="Register a donor bike">
        <ErrorBox error={err} />
        <div className="form-grid">
          <Field label="Closest bike model" hint="Leave empty if unknown: you will describe each part instead.">
            <select value={f.bikeModelId} onChange={(e) => setF({ ...f, bikeModelId: e.target.value })}>
              <option value="">Unknown model</option>
              {bikes.data?.map((b) => <option key={b.id} value={b.id}>{b.brand} {b.model}{b.year_from ? `, ${years(b.year_from, b.year_to)}` : ''}</option>)}
            </select>
          </Field>
          <Field label="Description"><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Blue hardtail, bent rear wheel, seized seatpost" /></Field>
          <Field label={`Paid (${currencyCode()})`}><input type="number" min={0} step="0.01" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} placeholder="150" /></Field>
          <Field label="Notes"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Bought at a flea market" /></Field>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <Action kind="primary" disabled={!f.description.trim()} onRun={async () => {
            try {
              const d = await api.post('/v1/donor-bikes', { bikeModelId: f.bikeModelId || null, description: f.description, acquisitionCost: Math.round(Number(f.cost || 0) * 100), notes: f.notes || null });
              toast('ok', 'Donor bike registered');
              reload();
              nav(`/intake/${d.id}`);
            } catch (e) { setErr(e); }
          }}>Register donor bike</Action>
        </div>
      </Panel>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <Panel title="All donors">
          {!data?.length ? <Empty>No donor bikes yet.</Empty> : (
            <table>
              <thead><tr><th>Bike</th><th>Model</th><th className="num">Paid</th><th className="num">Items</th><th>Status</th><th>Acquired</th></tr></thead>
              <tbody>
                {data.map((d) => (
                  <tr key={d.id} className="clickable" onClick={() => nav(`/intake/${d.id}`)}>
                    <td><Link to={`/intake/${d.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{d.description}</Link></td>
                    <td>{d.model_brand ? `${d.model_brand} ${d.model_name}` : <span className="muted">Unknown</span>}</td>
                    <td className="num">{money(d.acquisition_cost, d.currency)}</td>
                    <td className="num">{d.item_count}</td>
                    <td><StatusPill s={d.status} /></td>
                    <td>{new Date(d.acquired_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </Page>
  );
};

export const DonorDetail = () => {
  const { id } = useParams();
  const { data: d, error, reload } = useApi<any>(`/v1/donor-bikes/${id}`);
  const model = useApi<any>(d?.bike_model_id ? `/v1/bike-models/${d.bike_model_id}` : null);
  if (error) return <Page title="Donor bike"><ErrorBox error={error} /></Page>;
  if (!d) return <Page title="Donor bike"><Loading /></Page>;
  const stripped = d.status === 'stripped' || d.status === 'scrapped';
  return (
    <Page title={d.description} sub={model.data ? <>Based on <Link to={`/bikes/${d.bike_model_id}`}>{model.data.brand} {model.data.model}</Link>.</> : 'Model unknown: parts are identified one by one.'}>
      <div className="grid-main">
        <div>
          {!stripped && <StripPanel donor={d} model={model.data} onDone={reload} />}
          <Panel title="Recovered parts" actions={<span className="muted small">{d.items.length} items</span>}>
            {!d.items.length ? <Empty>Nothing recovered yet. Strip the bike to create inventory items.</Empty> : (
              <table>
                <thead><tr><th>SKU</th><th>Part</th><th>Status</th><th className="num">Cost share</th><th className="num">Price</th></tr></thead>
                <tbody>
                  {d.items.map((i: any) => (
                    <tr key={i.id}>
                      <td><Link to={`/inventory/${i.id}`} className="cell-main nowrap">{i.sku}</Link></td>
                      <td>{i.brand ? `${i.brand} ${i.model}` : <span className="muted">Not identified yet</span>}{i.part_type && <div className="cell-sub">{label(i.part_type)}</div>}</td>
                      <td><StatusPill s={i.status} /></td>
                      <td className="num">{money(i.cost, i.currency)}</td>
                      <td className="num">{money(i.price, i.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
        <div>
          <Panel title="Economics">
            <dl className="kv">
              <dt>Paid</dt><dd>{money(d.economics.acquisitionCost, d.currency)}</dd>
              <dt>Listed for sale</dt><dd>{money(d.economics.listedValue, d.currency)}</dd>
              <dt>Sold</dt><dd>{money(d.economics.soldValue, d.currency)}</dd>
              <dt>Status</dt><dd><StatusPill s={d.status} /></dd>
            </dl>
            {d.notes && <p className="small muted">{d.notes}</p>}
          </Panel>
        </div>
      </div>
    </Page>
  );
};

const StripPanel = ({ donor, model, onDone }: { donor: any; model: any; onDone: () => void }) => {
  const toast = useToast();
  const slots = useMemo(() => Object.keys(model?.components ?? {}), [model]);
  const [mode, setMode] = useState<'from_model' | 'manual'>(donor.bike_model_id ? 'from_model' : 'manual');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const chosen = picked ?? new Set(slots);
  const [lines, setLines] = useState('Shimano Altus RD-M310 8 speed rear derailleur\n27.2mm alloy seatpost\nKenda 26 x 2.10 tyre\nTektro V-brake front');
  const [auto, setAuto] = useState(true);
  const [bin, setBin] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const toggle = (s: string) => { const n = new Set(chosen); n.has(s) ? n.delete(s) : n.add(s); setPicked(n); };
  return (
    <Panel title="Strip this bike" actions={
      <div className="seg" role="group" aria-label="Strip mode">
        <button aria-pressed={mode === 'from_model'} disabled={!donor.bike_model_id} onClick={() => setMode('from_model')}>From bike model</button>
        <button aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>Describe each part</button>
      </div>
    }>
      <ErrorBox error={err} />
      {mode === 'from_model' ? (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>Untick anything broken or missing. Each ticked part becomes an inventory item linked to its catalog entry, ready to measure.</p>
          <div className="checkbox-grid">
            {slots.map((s) => (
              <label key={s} className="check-inline"><input type="checkbox" checked={chosen.has(s)} onChange={() => toggle(s)} />{label(s)}</label>
            ))}
          </div>
        </>
      ) : (
        <>
          <Field label="One part per line" hint="Write what is printed on the part: brand, part number, size, speeds.">
            <textarea rows={6} value={lines} onChange={(e) => setLines(e.target.value)} />
          </Field>
          <label className="check-inline" style={{ marginTop: 8 }}><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Send each line to AI identification</label>
        </>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <input value={bin} onChange={(e) => setBin(e.target.value)} placeholder="Storage bin, e.g. A-03" aria-label="Storage bin" />
        <Action kind="primary" onRun={async () => {
          try {
            const body = mode === 'from_model'
              ? { mode, slots: [...chosen], locationBin: bin || undefined }
              : { mode, parts: lines.split('\n').map((l) => l.trim()).filter((l) => l.length >= 3).map((description) => ({ description })), autoCategorize: auto, locationBin: bin || undefined };
            const r = await api.post(`/v1/donor-bikes/${donor.id}/strip`, body);
            toast('ok', `${r.items.length} items created${r.categorizationRuns.length ? `, ${r.categorizationRuns.length} sent to AI review` : ''}`);
            onDone();
          } catch (e) { setErr(e); }
        }}>Strip into inventory</Action>
      </div>
    </Panel>
  );
};
