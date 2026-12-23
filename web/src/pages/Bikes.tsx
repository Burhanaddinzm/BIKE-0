import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, label, useApi } from '../lib/api';
import { useToast } from '../lib/context';
import { Action, ErrorBox, Loading, Page, Panel, StatusPill, VerdictTag } from '../components/ui';
import { SlotBoard } from '../components/SlotBoard';
import { BikeNotes, parseBikeNotes } from '../components/BikeNotes';
import { useExpert } from '../lib/view';
import { EstValue } from '../components/price';

export const BikeList = () => {
  const { data, error, loading } = useApi<any[]>('/v1/bike-models');
  const nav = useNavigate();
  const groups = [['retail', 'Retail bikes'], ['archetype', 'Donor archetypes']] as const;
  return (
    <Page
      title="Bike models"
      sub="Stock builds of known bikes. Use them to answer “what fits my bike?” and as templates when stripping donors."
      actions={<Link className="btn btn-secondary" to="/bikes/import">Import bikes</Link>}
    >
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : groups.map(([kind, title]) => (
        <Panel key={kind} title={title}>
          <table>
            <thead><tr><th>Model</th><th>Years</th><th>Category</th><th className="num">Components</th><th className="num">Est. parts value</th><th>Data</th></tr></thead>
            <tbody>
              {(data ?? []).filter((b) => b.kind === kind).map((b) => (
                <tr key={b.id} className="clickable" onClick={() => nav(`/bikes/${b.id}`)}>
                  <td><Link to={`/bikes/${b.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{b.brand} {b.model}</Link></td>
                  <td>{b.year_from ? `${b.year_from}${b.year_to ? `–${b.year_to}` : '+'}` : <span className="muted">—</span>}</td>
                  <td>{label(b.category)}</td>
                  <td className="num">{b.component_count}</td>
                  <td className="num"><EstValue v={b.value} /></td>
                  <td><StatusPill s={b.spec_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ))}
    </Page>
  );
};

export const BikeDetail = () => {
  const { id } = useParams();
  const { data, error } = useApi<any>(`/v1/bike-models/${id}`);
  const nav = useNavigate();
  const toast = useToast();
  const expert = useExpert();
  if (error) return <Page title="Bike model"><ErrorBox error={error} /></Page>;
  if (!data) return <Page title="Bike model"><Loading /></Page>;
  return (
    <Page
      title={`${data.brand} ${data.model}`}
      sub={parseBikeNotes(data.notes).summary}
      actions={<Action kind="primary" onRun={async () => {
        const b = await api.post(`/v1/bike-models/${id}/builds`, {});
        toast('ok', 'Build started from this bike');
        nav(`/builds/${b.id}`);
      }}>Start a build from this bike</Action>}
    >
      <BikeNotes notes={parseBikeNotes(data.notes)} />
      <p className="row small muted" style={{ marginTop: 8 }}>{expert ? 'Stock build check:' : 'How the stock parts fit together:'} <VerdictTag v={data.consistency.verdict} small /> Click any part on the bike to see what in stock could replace it.</p>
      <SlotBoard display={data.components} report={data.consistency} value={data.value} what="bike" candidatesUrl={`/v1/bike-models/${id}/fits`} />
    </Page>
  );
};
