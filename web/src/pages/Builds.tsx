import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, label, useApi } from '../lib/api';
import { useToast } from '../lib/context';
import { Action, Empty, ErrorBox, Field, Loading, Page, Panel } from '../components/ui';
import { SlotBoard } from '../components/SlotBoard';
import { EstValue } from '../components/price';

export const BuildList = () => {
  const { data, error, loading } = useApi<any[]>('/v1/builds');
  const bikes = useApi<any[]>('/v1/bike-models');
  const [name, setName] = useState('');
  const [bike, setBike] = useState('');
  const nav = useNavigate();
  const toast = useToast();
  return (
    <Page title="Builds" sub="Frankenstein bikes assembled from stock, checked slot by slot. A build is a guaranteed fit only when it is complete, needs no adapters and every part is verified.">
      <Panel title="Start a build">
        <div className="form-grid" style={{ alignItems: 'end' }}>
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Commuter from blue hardtail frame" /></Field>
          <Field label="Start from a stock bike (optional)">
            <select value={bike} onChange={(e) => setBike(e.target.value)}>
              <option value="">Empty build</option>
              {bikes.data?.map((b) => <option key={b.id} value={b.id}>{b.brand} {b.model}</option>)}
            </select>
          </Field>
          <div>
            <Action kind="primary" disabled={!bike && !name.trim()} onRun={async () => {
              const b = bike ? await api.post(`/v1/bike-models/${bike}/builds`, { name: name || undefined }) : await api.post('/v1/builds', { name });
              toast('ok', 'Build created');
              nav(`/builds/${b.id}`);
            }}>Create build</Action>
          </div>
        </div>
      </Panel>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <Panel title="All builds">
          {!data?.length ? <Empty>No builds yet. Start one above — pick a frame first, then let the slots tell you what fits.</Empty> : (
            <table>
              <thead><tr><th>Name</th><th>Type</th><th>Based on</th><th className="num">Slots filled</th><th className="num">Est. value</th><th>Created</th></tr></thead>
              <tbody>
                {data.map((b) => (
                  <tr key={b.id} className="clickable" onClick={() => nav(`/builds/${b.id}`)}>
                    <td><Link to={`/builds/${b.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{b.name}</Link></td>
                    <td>{label(b.kind)}</td>
                    <td>{b.model_brand ? `${b.model_brand} ${b.model_name}` : <span className="muted">—</span>}</td>
                    <td className="num">{b.slot_count}</td>
                    <td className="num"><EstValue v={b.value} /></td>
                    <td>{new Date(b.created_at).toLocaleDateString()}</td>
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

export const BuildDetail = () => {
  const { id } = useParams();
  const { data, error, reload } = useApi<any>(`/v1/builds/${id}`);
  const toast = useToast();
  const [err, setErr] = useState<unknown>(null);
  if (error) return <Page title="Build"><ErrorBox error={error} /></Page>;
  if (!data) return <Page title="Build"><Loading /></Page>;
  return (
    <Page title={data.build.name} sub={<>Pick a slot on the bike, then use a part from stock or the catalog. Stock parts are reserved to this build once used.</>}>
      <ErrorBox error={err} />
      <SlotBoard
        display={data.slots}
        report={data.report}
        value={data.value}
        what="build"
        candidatesUrl={`/v1/builds/${id}/candidates`}
        onPick={async (slot, c) => {
          try {
            await api.put(`/v1/builds/${id}/slots/${slot}`, c.item ? { inventoryItemId: c.item.id } : { catalogPartId: c.catalogPart.id });
            toast('ok', `${label(slot)} filled`);
            setErr(null);
            await reload();
          } catch (e) { setErr(e); }
        }}
        onClear={async (slot) => {
          await api.del(`/v1/builds/${id}/slots/${slot}`);
          toast('ok', `${label(slot)} cleared`);
          await reload();
        }}
      />
    </Page>
  );
};
