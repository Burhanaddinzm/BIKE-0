import { config } from '../config.js';
import { getPool, type Db } from '../db/pool.js';
import { AppError, notFound } from '../lib/errors.js';
import { estimate } from '../pricing/average.js';
import { getProvider, priceCountry, ProviderError } from '../pricing/providers.js';
import { priceQuery, type PriceQuery } from '../pricing/query.js';

/**
 * Estimated market prices. An estimate is the average of what online shops ask for the part NEW, right now.
 * It is never copied into inventory_items.price, marketplace listings or any verdict.
 */
export const DISCLAIMER = 'Estimate only: the average of current online shop prices for new parts. Condition, shipping and tax are not included. Check before you buy or sell.';

const DAY = 86_400_000;
const REFRESH_COOLDOWN_MS = 3_600_000;
/** Kept back from the background refresh so "Check price now" still works late in the month. */
const RESERVE = 0.1;
const BATCH = 5; // per poll: 30 an hour at the default 10 minutes, under SerpApi's free limit of 50

const month = () => new Date().toISOString().slice(0, 7);
const toPart = (r: any) => ({ partType: r.part_type, brand: r.brand, model: r.model, modelCode: r.model_code, specs: r.specs });

const PRICE_COLS = `pe.status as pe_status, pe.currency as pe_currency, pe.country as pe_country, pe.query as pe_query, pe.basis as pe_basis, pe.confidence as pe_confidence,
  pe.average as pe_average, pe.low as pe_low, pe.high as pe_high, pe.shops as pe_shops, pe.fetched_at as pe_fetched_at`;

/** A stored row still describes this part: same search, same currency and market. An edited part starts over. */
const isCurrent = (r: any, q: PriceQuery | null) => !!r.pe_status && !!q && r.pe_query === q.q && r.pe_currency === config.defaultCurrency && r.pe_country === priceCountry();

export type EstimateDto = { average: number; low: number; high: number; currency: string; shops: number; basis: 'exact' | 'similar'; confidence: 'high' | 'medium' | 'low'; fetchedAt: string; outdated: boolean };
const toDto = (r: any): EstimateDto | null => {
  if (r.pe_status !== 'ok' || !isCurrent(r, priceQuery(toPart(r)))) return null;
  return {
    average: r.pe_average, low: r.pe_low, high: r.pe_high, currency: r.pe_currency, shops: r.pe_shops, basis: r.pe_basis, confidence: r.pe_confidence,
    fetchedAt: r.pe_fetched_at, outdated: Date.now() - new Date(r.pe_fetched_at).getTime() > config.pricing.maxAgeDays * DAY,
  };
};

export const estimatesFor = async (db: Db, partIds: string[]): Promise<Map<string, EstimateDto>> => {
  const ids = [...new Set(partIds)];
  if (!ids.length) return new Map();
  const rows = (await db.query(`select c.*, ${PRICE_COLS} from catalog_parts c join price_estimates pe on pe.catalog_part_id = c.id where c.id = any($1::uuid[])`, [ids])).rows;
  return new Map(rows.flatMap((r) => { const d = toDto(r); return d ? [[r.id, d] as const] : []; }));
};

/** Adds `estimate` (or null) to each row, looked up by its catalog part. */
export const withEstimates = async <T>(db: Db, rows: T[], partId: (r: T) => string | null | undefined): Promise<(T & { estimate: EstimateDto | null })[]> => {
  const m = await estimatesFor(db, rows.map(partId).filter((x): x is string => !!x));
  return rows.map((r) => ({ ...r, estimate: m.get(partId(r) ?? '') ?? null }));
};

// ───────────────────────────── value of a whole bike ─────────────────────────────

export type BikeValue = {
  currency: string; total: number; low: number; high: number;
  /** Parts with an estimate, out of all parts counted. The total covers only the priced ones. */
  priced: number; parts: number; unpriced: string[];
  roughParts: number; outdatedParts: number; oldest: string | null;
  slots: Record<string, number>;
  /** Your own prices on the stock items in the build, in the shop currency. Not an estimate. */
  asking: { total: number; items: number } | null;
};

const VALUE_SQL = {
  build: `select s.build_id as owner, s.slot, s.inventory_item_id as item_id, i.price as item_price, i.currency as item_currency, c.*, ${PRICE_COLS}
    from build_slots s left join inventory_items i on i.id = s.inventory_item_id
    join catalog_parts c on c.id = coalesce(i.catalog_part_id, s.catalog_part_id)
    left join price_estimates pe on pe.catalog_part_id = c.id where s.build_id = any($1::uuid[]) order by s.slot`,
  bike: `select b.bike_model_id as owner, b.slot, null as item_id, null as item_price, null as item_currency, c.*, ${PRICE_COLS}
    from bike_model_components b join catalog_parts c on c.id = b.catalog_part_id
    left join price_estimates pe on pe.catalog_part_id = c.id where b.bike_model_id = any($1::uuid[]) order by b.slot`,
};

/** Sum of the part estimates. A combined brake/shift lever fills two slots but is one part, so it counts once. */
export const bikeValues = async (db: Db, kind: 'build' | 'bike', ids: string[]): Promise<Map<string, BikeValue>> => {
  const out = new Map<string, BikeValue>();
  if (!ids.length) return out;
  const seen = new Set<string>();
  for (const r of (await db.query(VALUE_SQL[kind], [ids])).rows) {
    const v = out.get(r.owner) ?? { currency: config.defaultCurrency, total: 0, low: 0, high: 0, priced: 0, parts: 0, unpriced: [], roughParts: 0, outdatedParts: 0, oldest: null, slots: {}, asking: null };
    out.set(r.owner, v);
    const side = r.slot.split('_').at(-1);
    const unit = `${r.owner}|${r.item_id ?? (r.part_type === 'integrated_lever' ? `${r.id}|${side}` : `${r.id}|${r.slot}`)}`;
    const e = toDto(r);
    if (e) v.slots[r.slot] = e.average;
    if (seen.has(unit)) continue;
    seen.add(unit);
    v.parts++;
    if (r.item_price != null && r.item_currency === config.defaultCurrency) v.asking = { total: (v.asking?.total ?? 0) + r.item_price, items: (v.asking?.items ?? 0) + 1 };
    if (!e) { v.unpriced.push(r.slot); continue; }
    v.priced++; v.total += e.average; v.low += e.low; v.high += e.high;
    if (e.confidence === 'low') v.roughParts++;
    if (e.outdated) v.outdatedParts++;
    const at = new Date(e.fetchedAt).toISOString();
    if (!v.oldest || at < v.oldest) v.oldest = at;
  }
  return out;
};

export const withValues = async <T extends { id: string }>(db: Db, kind: 'build' | 'bike', rows: T[]) => {
  const m = await bikeValues(db, kind, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, value: m.get(r.id) ?? null }));
};

// ───────────────────────────── fetching ─────────────────────────────

/** Take one search from this month's allowance before spending it; two processes can't both take the last one. */
const takeSearch = async (db: Db, limit: number) =>
  !!(limit >= 1 && (await db.query(
    `insert into price_usage (month, searches) values ($1, 1) on conflict (month) do update set searches = price_usage.searches + 1 where price_usage.searches < $2 returning searches`,
    [month(), limit])).rowCount);
const giveBack = (db: Db) => db.query('update price_usage set searches = greatest(searches - 1, 0) where month = $1', [month()]);

let lastError: { message: string; at: string; fatal: boolean } | null = null;

type Wanted = { row: any; query: PriceQuery };

/** One search, stored for every part that asked the same question (a 6-bolt and a Center Lock 29" wheel, say). */
const fetchPrice = async (db: Db, wanted: Wanted[], limit: number): Promise<boolean> => {
  const q = wanted[0]!.query.q;
  const { provider, reason } = getProvider();
  if (!provider) throw new AppError(409, 'PRICES_OFF', reason!);
  if (!(await takeSearch(db, limit))) return false;
  const country = priceCountry(), currency = config.defaultCurrency;
  let offers;
  try { offers = await provider.search(q, country, currency); }
  catch (e) {
    await giveBack(db);
    lastError = { message: (e as Error).message, at: new Date().toISOString(), fatal: e instanceof ProviderError && e.fatal };
    throw e;
  }
  lastError = null;
  for (const { row, query } of wanted) await store(db, row.id, query, estimate(offers, query, currency), { country, currency, provider: provider.name });
  return true;
};

const store = async (db: Db, id: string, query: PriceQuery, e: ReturnType<typeof estimate>, at: { country: string; currency: string; provider: string }) => {
  const ok = e.average !== null;
  await db.query(
    `insert into price_estimates (catalog_part_id, status, currency, country, provider, query, basis, confidence, average, low, high, shops, offers, rejected, fetched_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
     on conflict (catalog_part_id) do update set status=excluded.status, currency=excluded.currency, country=excluded.country, provider=excluded.provider, query=excluded.query,
       basis=excluded.basis, confidence=excluded.confidence, average=excluded.average, low=excluded.low, high=excluded.high, shops=excluded.shops, offers=excluded.offers,
       rejected=excluded.rejected, fetched_at=now()`,
    [id, ok ? 'ok' : 'no_offers', at.currency, at.country, at.provider, query.q, query.basis, ok ? e.confidence : null, e.average, ok ? e.low : null, ok ? e.high : null,
      e.offers.length, JSON.stringify(e.offers.slice(0, 25)), e.rejected]);
};

const loadPart = async (db: Db, id: string) => {
  const r = (await db.query(`select c.*, ${PRICE_COLS}, pe.offers as pe_offers, pe.rejected as pe_rejected from catalog_parts c left join price_estimates pe on pe.catalog_part_id = c.id where c.id = $1`, [id])).rows[0];
  if (!r) throw notFound('Catalog part', id);
  return r;
};

/** One part's estimate with the offers behind it, or why there is none. */
export const partPrice = async (db: Db, id: string) => {
  const r = await loadPart(db, id);
  const q = priceQuery(toPart(r));
  const current = isCurrent(r, q);
  const { provider, reason } = getProvider();
  const estimateDto = toDto(r);
  return {
    estimate: estimateDto,
    reason: estimateDto ? null
      : !q ? 'This entry describes a type of part, not one a shop lists, so there is nothing to look up.'
      : current ? `Checked, but fewer than three shops list this part${r.pe_basis === 'exact' ? '' : ' or one like it'}. No estimate is better than a wrong one.`
      : provider ? 'Not checked yet. It is in the queue.' : reason!,
    searchedFor: q?.q ?? null,
    checkedAt: current ? r.pe_fetched_at : null,
    offers: current ? r.pe_offers : [],
    leftOut: current ? r.pe_rejected : 0,
    canRefresh: !!provider && !!q,
    disclaimer: DISCLAIMER,
  };
};

export const refreshPart = async (db: Db, id: string) => {
  const r = await loadPart(db, id);
  const q = priceQuery(toPart(r));
  if (!q) throw new AppError(422, 'NOT_PRICEABLE', 'This entry describes a type of part, not one a shop lists.');
  const { provider, reason } = getProvider();
  if (!provider) throw new AppError(409, 'PRICES_OFF', reason!);
  // The search service answers from its own cache for an hour, so asking again sooner returns the same offers.
  if (!(isCurrent(r, q) && Date.now() - new Date(r.pe_fetched_at).getTime() < REFRESH_COOLDOWN_MS)) {
    try {
      if (!(await fetchPrice(db, [{ row: r, query: q }], config.pricing.monthlySearches))) throw new AppError(429, 'PRICE_BUDGET', `All ${config.pricing.monthlySearches} price searches for this month are used. Raise PRICE_MONTHLY_SEARCHES if your plan allows more.`);
    } catch (e) { if (e instanceof ProviderError) throw new AppError(502, 'PRICE_SEARCH', e.message); throw e; }
  }
  return partPrice(db, id);
};

/** Parts to check next: in stock or in a build first, then stock bikes, then the rest; never checked before oldest. */
const queue = async (db: Db) => {
  const rows = (await db.query(
    `select c.*, ${PRICE_COLS},
       (exists (select 1 from inventory_items i where i.catalog_part_id = c.id and i.status not in ('sold','scrapped')) or exists (select 1 from build_slots s where s.catalog_part_id = c.id)) as in_use,
       exists (select 1 from bike_model_components b where b.catalog_part_id = c.id) as on_bike
     from catalog_parts c left join price_estimates pe on pe.catalog_part_id = c.id`)).rows;
  const now = Date.now();
  let priceable = 0, estimated = 0, checked = 0;
  const due = rows.flatMap((r) => {
    const q = priceQuery(toPart(r));
    if (!q) return [];
    priceable++;
    const current = isCurrent(r, q);
    if (current) checked++;
    if (current && r.pe_status === 'ok') estimated++;
    const at = current ? new Date(r.pe_fetched_at).getTime() : 0;
    // A part no shop lists is not worth a weekly search, in stock or not.
    const days = r.in_use && r.pe_status === 'ok' ? config.pricing.stockAgeDays : config.pricing.maxAgeDays;
    if (current && now - at < days * DAY) return [];
    return [{ row: r, query: q, rank: r.in_use ? 0 : r.on_bike ? 1 : 2, at }];
  }).sort((a, b) => a.rank - b.rank || a.at - b.at);
  const groups = new Map<string, Wanted[]>();
  for (const d of due) groups.set(d.query.q, [...(groups.get(d.query.q) ?? []), d]);
  return { due: [...groups.values()], dueParts: due.length, priceable, checked, estimated, total: rows.length };
};

const FATAL_PAUSE_MS = 6 * 3_600_000;
/** One background round. Stops at the first failure; a refused key or used-up plan is retried after six hours. */
export const refreshDue = async (batch = BATCH, stopped = () => false): Promise<number> => {
  if (!getProvider().provider || (lastError?.fatal && Date.now() - Date.parse(lastError.at) < FATAL_PAUSE_MS)) return 0;
  const pool = getPool();
  const lock = await pool.connect();
  let done = 0, locked = false;
  try {
    locked = (await lock.query(`select pg_try_advisory_lock(hashtext('bike0.prices')) as ok`)).rows[0].ok;
    if (!locked) return 0;
    const limit = Math.floor(config.pricing.monthlySearches * (1 - RESERVE));
    for (const wanted of (await queue(pool)).due.slice(0, batch)) {
      if (stopped() || !(await fetchPrice(pool, wanted, limit))) break;
      done += wanted.length;
    }
    return done;
  } finally {
    if (locked) await lock.query(`select pg_advisory_unlock(hashtext('bike0.prices'))`);
    lock.release();
  }
};

export const priceStatus = async (db: Db) => {
  const { provider, reason } = getProvider();
  const { due, ...counts } = await queue(db);
  const used = (await db.query('select searches from price_usage where month = $1', [month()])).rows[0]?.searches ?? 0;
  const dates = (await db.query('select max(fetched_at) as latest from price_estimates')).rows[0];
  return {
    on: !!provider, reason: reason ?? null, provider: provider?.name ?? null, country: priceCountry() || null, currency: config.defaultCurrency,
    ...counts, due: due.length, lastChecked: dates.latest, searches: { used, limit: config.pricing.monthlySearches, month: month() },
    refreshDays: { stock: config.pricing.stockAgeDays, rest: config.pricing.maxAgeDays }, lastError, disclaimer: DISCLAIMER,
  };
};

/** How long a shutdown waits for a search that is already under way. Docker kills the container after ten seconds. */
const STOP_WAIT_MS = 5_000;

/** Keeps estimates fresh while the server runs. Returns a stop function. */
export const startPriceRefresh = (log: { info: (o: unknown, m: string) => void; warn: (o: unknown, m: string) => void }) => {
  if (!getProvider().provider) return async () => {};
  let stopped = false;
  const round = () => refreshDue(BATCH, () => stopped)
    .then((n) => { if (n) log.info({ parts: n }, 'Price estimates refreshed'); })
    .catch((e) => { if (!stopped) log.warn({ err: (e as Error).message }, 'Price refresh failed'); });
  let running: Promise<void> | null = null;
  const tick = () => { running ??= round().finally(() => { running = null; }); };
  const first = setTimeout(tick, 5_000);
  const timer = setInterval(tick, Math.max(1, config.pricing.pollMinutes) * 60_000);
  return async () => {
    stopped = true;
    clearTimeout(first); clearInterval(timer);
    if (running) await Promise.race([running, new Promise((r) => setTimeout(r, STOP_WAIT_MS))]);
  };
};
