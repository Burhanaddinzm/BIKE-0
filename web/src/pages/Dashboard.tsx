import { Link } from 'react-router-dom';
import { label, lower, money, useApi } from '../lib/api';
import { Empty, ErrorBox, Loading, Page, Panel } from '../components/ui';
import { STATUS_HELP } from '../lib/glossary';
import { useExpert } from '../lib/view';
import { TASKS } from './Help';

type Stats = {
  catalog: { key: string; n: number }[];
  currency: string;
  /** value and cost add up the shop currency only; other_currency counts the amounts left out */
  inventory: { key: string; n: number; value: number; other_currency: number }[];
  pendingReview: number;
  donors: { key: string; n: number; cost: number; other_currency: number }[];
  builds: number;
  bikes: { key: string; n: number }[];
  recent: { entity: string; entity_id: string; action: string; actor: string | null; at: string }[];
};

const FLOW = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold'];
const GATES = new Set(['verified']);
const sum = (rows: { n: number }[]) => rows.reduce((s, r) => s + r.n, 0);
const entityLink = (e: string, id: string) =>
  ({ inventory_item: `/inventory/${id}`, catalog_part: `/catalog/${id}`, donor_bike: `/intake/${id}`, build: `/builds/${id}`, bike_model: `/bikes/${id}`, categorization_run: '/review' } as Record<string, string>)[e];

const ENTITY: Record<string, string> = { inventory_item: 'stock item', categorization_run: 'suggestion' };
/** Audit actions in the words of the buttons that cause them. */
const ACTION: Record<string, string> = {
  create: 'Added', update: 'Changed', delete: 'Deleted', verify: 'Verified', strip: 'Stripped', set_slot: 'Filled a slot in', clear_slot: 'Emptied a slot in',
  create_from_model: 'Copied a stock bike into', transition: 'Changed the status of', measure: 'Measured', link_catalog: 'Identified', photo_add: 'Added a photo to', photo_delete: 'Removed a photo from',
  accept: 'Accepted', auto_accept: 'Accepted automatically:', reject: 'Rejected', import: 'Imported', reverify_downgrade: 'Sent back for review:',
};
type Row = Stats['recent'][number];
/** One line per thing done: "Filled a slot in build (5 times)", not five equal lines. */
const folded = (rows: Row[]) => rows.reduce<{ row: Row; n: number; ids: Set<string> }[]>((out, r) => {
  const last = out.at(-1);
  const alike = !!last && last.row.action === r.action && last.row.entity === r.entity && last.row.actor === r.actor;
  const again = alike && last.ids.size === 1 && last.ids.has(r.entity_id); // the same thing once more
  const another = alike && last.ids.size === last.n && !last.ids.has(r.entity_id); // one more of the same kind
  if (again || another) { last.n++; last.ids.add(r.entity_id); } else out.push({ row: r, n: 1, ids: new Set([r.entity_id]) });
  return out;
}, []);
const listLink: Record<string, string> = { inventory_item: '/inventory', catalog_part: '/catalog', donor_bike: '/intake', build: '/builds', bike_model: '/bikes', categorization_run: '/review' };
/** Today: the time. Earlier: the day. */
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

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
  const gone = new Set(s.recent.filter((r) => r.action === 'delete').map((r) => r.entity_id)); // nothing left to open
  const others = (rows: { other_currency: number }[]) => { const n = rows.reduce((t, r) => t + r.other_currency, 0); return n ? `, plus ${n} in another currency` : ''; };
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
        <div className="counter"><div className="counter-n">{sum(s.inventory)}</div><div className="counter-l">Parts in the system</div></div>
        <div className="counter"><div className="counter-n">{money(listedValue, s.currency)}</div><div className="counter-l">Listed for sale{others(s.inventory)}</div></div>
        <div className="counter"><div className="counter-n">{money(spent, s.currency)}</div><div className="counter-l">Spent on donor bikes{others(s.donors)}</div></div>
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
            <dt>Bike models</dt><dd>{sum(s.bikes)} ({s.bikes.map((b) => `${b.n} ${b.key === 'archetype' ? 'archetypes' : b.key}`).join(', ')})</dd>
            <dt>Builds</dt><dd>{s.builds}</dd>
          </dl>
        </Panel>
        <Panel title="Recent activity">
          {s.recent.length === 0 ? <Empty>No activity yet. Register a donor bike to get started.</Empty> : (
            <ul className="activity">
              {folded(s.recent).slice(0, 12).map(({ row: r, n, ids }) => {
                const one = ids.size === 1;
                const to = !one ? listLink[r.entity] : gone.has(r.entity_id) ? undefined : entityLink(r.entity, r.entity_id);
                const what = `${one ? '' : `${n} `}${lower(ENTITY[r.entity] ?? r.entity)}${one ? '' : 's'}`;
                return (
                  <li key={`${r.at}${r.entity_id}${r.action}`}>
                    <time dateTime={r.at} title={new Date(r.at).toLocaleString()}>{when(r.at)}</time>
                    <span>{ACTION[r.action] ?? label(r.action)} {to ? <Link to={to}>{what}</Link> : what}{one && n > 1 && ` (${n} times)`}</span>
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
