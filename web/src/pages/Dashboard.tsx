import { Link } from 'react-router-dom';
import { label, money, useApi } from '../lib/api';
import { Empty, ErrorBox, Loading, Page, Panel } from '../components/ui';
import { STATUS_HELP } from '../lib/glossary';
import { useExpert } from '../lib/view';
import { TASKS } from './Help';

type Stats = {
  catalog: { key: string; n: number }[];
  inventory: { key: string; n: number; value: number }[];
  pendingReview: number;
  donors: { key: string; n: number; cost: number }[];
  builds: number;
  bikes: { key: string; n: number }[];
  recent: { entity: string; entity_id: string; action: string; actor: string | null; at: string }[];
};

const FLOW = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold'];
const GATES = new Set(['verified']);
const sum = (rows: { n: number }[]) => rows.reduce((s, r) => s + r.n, 0);
const entityLink = (e: string, id: string) =>
  ({ inventory_item: `/inventory/${id}`, catalog_part: `/catalog/${id}`, donor_bike: `/intake/${id}`, build: `/builds/${id}`, bike_model: `/bikes/${id}`, categorization_run: '/review' } as Record<string, string>)[e];

export const Dashboard = () => {
  const { data, error, loading } = useApi<Stats>('/v1/stats');
  const expert = useExpert();
  if (loading && !data) return <Page title="Overview"><Loading /></Page>;
  if (error) return <Page title="Overview"><ErrorBox error={error} /></Page>;
  const s = data!;
  const inv = Object.fromEntries(s.inventory.map((r) => [r.key, r]));
  const cat = Object.fromEntries(s.catalog.map((r) => [r.key, r.n]));
  const listedValue = s.inventory.reduce((t, r) => t + (r.value ?? 0), 0);
  const spent = s.donors.reduce((t, r) => t + (r.cost ?? 0), 0);
  return (
    <Page
      title="Overview"
      sub="Every part moves left to right. Nothing reaches a customer without passing the verification gate."
      actions={<><Link className="btn btn-primary" to="/intake">Register a donor bike</Link><Link className="btn btn-secondary" to="/builds">Start a build</Link></>}
    >
      {!expert && (
        <Panel title="What do you want to do?" actions={<Link to="/help" className="small">All help</Link>}>
          <div className="tasks">
            {TASKS.slice(0, 6).map((t) => <Link key={t.to} to={t.to} className="task"><strong>{t.title}</strong><span>{t.text}</span></Link>)}
          </div>
        </Panel>
      )}

      <div className="counters">
        <div className="counter"><div className="counter-n">{sum(s.inventory)}</div><div className="counter-l">Items in the system</div></div>
        <div className="counter"><div className="counter-n">{money(listedValue)}</div><div className="counter-l">Listed for sale</div></div>
        <div className="counter"><div className="counter-n">{money(spent)}</div><div className="counter-l">Spent on donor bikes</div></div>
        <div className="counter"><Link to="/review"><div className="counter-n">{s.pendingReview}</div><div className="counter-l">Waiting for AI review</div></Link></div>
        <div className="counter"><Link to="/catalog?specStatus=needs_review"><div className="counter-n">{cat.needs_review ?? 0}</div><div className="counter-l">Catalog parts to verify</div></Link></div>
      </div>

      <Panel title="Inventory pipeline">
        <div className="pipeline">
          {FLOW.map((st) => (
            <div key={st} className={`pipe-step${GATES.has(st) ? ' is-gate' : ''}`}>
              <Link to={`/inventory?status=${st}`}><b>{inv[st]?.n ?? 0}</b><span title={STATUS_HELP[st]}>{label(st)}{GATES.has(st) ? ' (gate)' : ''}</span></Link>
            </div>
          ))}
        </div>
        {(inv.scrapped?.n ?? 0) > 0 && <p className="muted small">{inv.scrapped!.n} scrapped.</p>}
      </Panel>

      <div className="grid-2">
        <Panel title="Catalog">
          <dl className="kv">
            <dt>Verified</dt><dd>{cat.verified ?? 0}</dd>
            <dt>Needs review</dt><dd>{cat.needs_review ?? 0}</dd>
            <dt>Draft (incomplete)</dt><dd>{cat.draft ?? 0}</dd>
            <dt>Bike models</dt><dd>{sum(s.bikes)} ({s.bikes.map((b) => `${b.n} ${b.key}`).join(', ')})</dd>
            <dt>Builds</dt><dd>{s.builds}</dd>
          </dl>
        </Panel>
        <Panel title="Recent activity">
          {s.recent.length === 0 ? <Empty>No activity yet. Register a donor bike to get started.</Empty> : (
            <ul className="activity">
              {s.recent.map((r, i) => {
                const to = entityLink(r.entity, r.entity_id);
                return (
                  <li key={i}>
                    <time>{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                    <span>{label(r.action)} {to ? <Link to={to}>{label(r.entity)}</Link> : label(r.entity)}</span>
                    <span className="muted">{r.actor ?? ''}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </Page>
  );
};
