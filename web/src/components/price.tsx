import { useState } from 'react';
import { api, currencyCode, lower, money, useApi } from '../lib/api';
import { useToast } from '../lib/context';
import { useExpert } from '../lib/view';
import { Action, ErrorBox, Loading, Panel } from './ui';

export type Estimate = { average: number; low: number; high: number; currency: string; shops: number; basis: 'exact' | 'similar'; confidence: 'high' | 'medium' | 'low'; fetchedAt: string; outdated: boolean };
export type BikeValue = {
  currency: string; total: number; low: number; high: number; priced: number; parts: number; unpriced: string[];
  roughParts: number; outdatedParts: number; oldest: string | null; slots: Record<string, number>; asking: { total: number; items: number } | null;
};
type PartPrice = {
  estimate: Estimate | null; reason: string | null; searchedFor: string | null; checkedAt: string | null; canRefresh: boolean; disclaimer: string; leftOut: number;
  offers: { title: string; shop: string; price: number; currency: string; url: string | null }[];
};

/** No cents above ten: an average of shop prices isn't that exact. */
export const approx = (minor: number, currency = currencyCode()) => {
  if (minor < 1000) return money(minor, currency);
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / 100); } catch { return `${Math.round(minor / 100)} ${currency}`; }
};
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const CONFIDENCE = { high: 'Several shops agree', medium: 'A few shops, prices vary', low: 'Rough guess' };

/** The short form for tables. Always marked as an estimate, never shown like a real price. */
export const EstPrice = ({ e }: { e?: Estimate | null }) => e ? (
  <span className={`est${e.outdated ? ' is-old' : ''}`} title={`Estimate, not a price you can rely on. Average of ${e.shops} online shops for ${e.basis === 'exact' ? 'this part' : 'similar parts'}, new, checked ${day(e.fetchedAt)}${e.outdated ? ' (out of date)' : ''}.`}>
    ≈ {approx(e.average, e.currency)} <small>est.</small>
  </span>
) : <span className="muted" title="No estimate yet">—</span>;

export const EstNote = () => <p className="muted small" style={{ marginBottom: 0 }}>Est. prices are averages from online shops for new parts. Use them as a guide only.</p>;

const Warning = ({ children }: { children: React.ReactNode }) => <p className="est-warning"><strong>Estimate only.</strong> {children}</p>;

/** On a catalog part: the average, how sure it is, and the shops behind it so anyone can check. */
export const PricePanel = ({ partId }: { partId: string }) => {
  const { data: p, error, setData } = useApi<PartPrice>(`/v1/catalog-parts/${partId}/price`);
  const expert = useExpert();
  const toast = useToast();
  const [err, setErr] = useState<unknown>(null);
  if (error) return <Panel title="Estimated price"><ErrorBox error={error} /></Panel>;
  if (!p) return <Panel title="Estimated price"><Loading /></Panel>;
  const e = p.estimate;
  return (
    <Panel title="Estimated price" actions={p.canRefresh ? <Action onRun={async () => {
      try { setData(await api.post<PartPrice>(`/v1/catalog-parts/${partId}/price/refresh`)); setErr(null); toast('ok', 'Price checked'); } catch (x) { setErr(x); }
    }}>Check price now</Action> : undefined}>
      <ErrorBox error={err} />
      {e ? <>
        <p className="est-big">≈ {approx(e.average, e.currency)} <small>average of {e.shops} shops, new</small></p>
        <dl className="kv small">
          <dt>Shops ask</dt><dd>{approx(e.low, e.currency)} to {approx(e.high, e.currency)}</dd>
          <dt>How sure</dt><dd>{CONFIDENCE[e.confidence]}</dd>
          <dt>Checked</dt><dd>{day(e.fetchedAt)}{e.outdated && <span className="est-old"> out of date</span>}</dd>
        </dl>
        {e.basis === 'similar' && <p className="small" style={{ margin: '8px 0 0' }}>This part has no part number, so the average comes from similar parts. Quality and price vary a lot.</p>}
        <Warning>Don't rely on it fully: shipping, tax and condition are not included, and used parts sell for less.</Warning>
      </> : <p className="small" style={{ marginTop: 0 }}>{p.reason}{p.checkedAt && ` Checked ${day(p.checkedAt)}.`}</p>}
      {p.offers.length > 0 && (
        <details className="small" style={{ marginTop: 10 }}>
          <summary>{e ? 'See the shops behind this number' : `See the ${p.offers.length === 1 ? 'one offer' : `${p.offers.length} offers`} found`}</summary>
          <table><tbody>{p.offers.map((o, i) => (
            <tr key={i}><td>{o.url ? <a href={o.url} target="_blank" rel="noopener noreferrer nofollow">{o.shop}</a> : o.shop}<div className="cell-sub">{o.title}</div></td><td className="num">{money(o.price, o.currency)}</td></tr>
          ))}</tbody></table>
        </details>
      )}
      {expert && p.searchedFor && <p className="muted small" style={{ marginBottom: 0 }}>Searched for <code>{p.searchedFor}</code>{p.checkedAt && (p.leftOut ? `, ${p.leftOut} ${p.leftOut === 1 ? 'result' : 'results'} left out (other parts, bundles, used, outliers)` : ', no results left out')}.</p>}
    </Panel>
  );
};

/** Table form for a whole bike: "≈ $310 est.", with what the sum leaves out. */
export const EstValue = ({ v }: { v?: BikeValue | null }) => v && v.priced > 0 ? (
  <span className="est" title={`Estimate: online shop averages for new parts, ${v.priced} of ${v.parts} parts priced.`}>
    ≈ {approx(v.total, v.currency)} <small>est.</small>
    {v.priced < v.parts && <div className="cell-sub">{v.priced} of {v.parts} parts</div>}
  </span>
) : <span className="muted" title="No part has an estimate yet">—</span>;

/** On a build or stock bike: the parts' estimates added up, and plainly what is not in the sum. */
export const ValuePanel = ({ v, what }: { v?: BikeValue | null; what: 'build' | 'bike' }) => {
  if (!v || !v.parts) return null;
  return (
    <Panel title="Estimated value">
      {v.priced === 0 ? <p className="small" style={{ margin: 0 }}>{v.parts === 1 ? 'The one part in it has no price estimate yet.' : `None of the ${v.parts} parts has a price estimate yet.`}</p> : <>
        <p className="est-big">≈ {approx(v.total, v.currency)} <small>{v.priced === v.parts ? (v.parts === 1 ? 'one part, bought new' : `all ${v.parts} parts, bought new`) : `${v.priced} of ${v.parts} parts, bought new`}</small></p>
        <dl className="kv small">
          <dt>Range</dt><dd>{approx(v.low, v.currency)} to {approx(v.high, v.currency)}</dd>
          {v.asking && <><dt>Your own prices</dt><dd>{money(v.asking.total, v.currency)} for {v.asking.items} stock {v.asking.items === 1 ? 'part' : 'parts'}</dd></>}
          {v.oldest && <><dt>Oldest price from</dt><dd>{day(v.oldest)}{v.outdatedParts > 0 && <span className="est-old"> {v.outdatedParts} out of date</span>}</dd></>}
        </dl>
        {v.unpriced.length > 0 && <p className="small" style={{ margin: '8px 0 0' }}><strong>Not in the total:</strong> {v.unpriced.map(lower).join(', ')}. The full cost is higher.</p>}
        <Warning>
          Parts added up at online shop averages{v.roughParts > 0 && `, ${v.roughParts} of them ${v.roughParts === 1 ? 'a rough guess' : 'rough guesses'}`}. A complete or used {what === 'bike' ? 'bike' : 'build'} usually sells for less than its parts bought new.
        </Warning>
      </>}
    </Panel>
  );
};

type Status = {
  on: boolean; reason: string | null; provider: string | null; country: string | null; currency: string; total: number; priceable: number; checked: number; estimated: number; due: number;
  lastChecked: string | null; searches: { used: number; limit: number }; refreshDays: { stock: number; rest: number }; lastError: { message: string; at: string } | null;
};

export const PriceStatus = () => {
  const { data: s, error } = useApi<Status>('/v1/prices/status');
  return (
    <Panel title="Price estimates">
      <ErrorBox error={error} />
      {s && (s.on ? <>
        <dl className="kv small">
          <dt>Parts with an estimate</dt><dd>{s.estimated} of {s.total}</dd>
          <dt>Waiting to be checked</dt><dd>{s.due === 0 ? 'None' : `${s.due} searches`}</dd>
          <dt>Searches this month</dt><dd>{s.searches.used} of {s.searches.limit}</dd>
          <dt>Last checked</dt><dd>{s.lastChecked ? new Date(s.lastChecked).toLocaleString() : 'Never'}</dd>
          <dt>Market</dt><dd>{s.country?.toUpperCase()}, {s.currency}, via {s.provider}</dd>
        </dl>
        <p className="small muted">Parts in stock or in a build are checked every {s.refreshDays.stock} days, the rest every {s.refreshDays.rest}, as far as the monthly searches allow.</p>
        {s.searches.used >= Math.floor(s.searches.limit * 0.9) && s.due > 0 && <p className="est-warning">This month's automatic searches are used up. Prices stay as they are until next month, or raise PRICE_MONTHLY_SEARCHES.</p>}
        {s.lastError && <p className="est-warning">Last search failed: {s.lastError.message}.</p>}
      </> : <p className="small" style={{ margin: 0 }}>{s.reason} <a href="https://github.com/Burhanaddinzm/BIKE-0#8-price-estimates" target="_blank" rel="noreferrer">How it works and how to set it up</a></p>)}
    </Panel>
  );
};
