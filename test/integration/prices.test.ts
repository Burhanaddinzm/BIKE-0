import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { config } from '../../src/config.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { seed } from '../../src/seed/run.js';
import { refreshDue } from '../../src/services/prices.js';

let app: FastifyInstance;
let shop: Server;
let searches: URLSearchParams[] = [];
let reply: (q: string) => { status?: number; body: unknown };
const initial = { ...config.pricing };

const call = async (method: string, url: string, payload?: unknown) => {
  const r = await app.inject({ method: method as any, url, payload: payload as any });
  return { status: r.statusCode, body: r.json() };
};
/** Four shops listing exactly what was searched for, at the given dollar prices. */
const listings = (title: string, prices: number[]) => ({ body: { shopping_results: prices.map((p, i) => ({ title, source: `Shop ${i}`, price: `$${p.toFixed(2)}`, extracted_price: p, product_link: `https://shop${i}.example/p` })) } });
const partId = async (search: string) => (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(search)}`)).body.items[0].id as string;
const age = (id: string, days: number) => getPool().query(`update price_estimates set fetched_at = now() - make_interval(days => $2) where catalog_part_id = $1`, [id, days]);

beforeAll(async () => {
  shop = createServer((req, res) => {
    const p = new URL(req.url!, 'http://x').searchParams;
    searches.push(p);
    const r = reply(p.get('q')!);
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json' }).end(JSON.stringify(r.body));
  });
  await new Promise<void>((ok) => shop.listen(0, '127.0.0.1', ok));
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => { Object.assign(config.pricing, initial); await app?.close(); await closePool(); shop.close(); });
beforeEach(async () => {
  Object.assign(config.pricing, initial, { provider: 'serpapi', apiKey: 'secret-key', baseUrl: `http://127.0.0.1:${(shop.address() as AddressInfo).port}`, monthlySearches: 250 });
  searches = [];
  reply = (q) => listings(`${q} rear derailleur`, [18, 20, 22, 24]);
  await getPool().query('truncate price_estimates, price_usage');
});

describe('price estimates', () => {
  it('are off without a key, and say so', async () => {
    config.pricing.provider = 'none';
    const id = await partId('RD-M310');
    expect((await call('GET', `/v1/catalog-parts/${id}/price`)).body).toMatchObject({ estimate: null, canRefresh: false, reason: expect.stringMatching(/are off/) });
    expect((await call('POST', `/v1/catalog-parts/${id}/price/refresh`)).body.error).toBe('PRICES_OFF');
    expect(await refreshDue()).toBe(0);
    expect((await call('GET', '/v1/prices/status')).body.on).toBe(false);
  });

  it('average the shops and carry the offers, the date and the disclaimer', async () => {
    const id = await partId('RD-M310');
    const r = (await call('POST', `/v1/catalog-parts/${id}/price/refresh`)).body;
    expect(r.estimate).toMatchObject({ average: 2100, low: 1800, high: 2400, currency: 'USD', shops: 4, basis: 'exact', outdated: false });
    expect(r.offers[0]).toMatchObject({ shop: 'Shop 0', price: 1800, url: 'https://shop0.example/p' });
    expect(r.disclaimer).toMatch(/Estimate only/);
    expect(searches[0]!.get('engine')).toBe('google_shopping');
    expect(searches[0]!.get('gl')).toBe('us');
    expect((await call('GET', `/v1/catalog-parts/${id}`)).body.estimate.average).toBe(2100);
    expect((await call('GET', '/v1/catalog-parts?search=RD-M310')).body.items[0].estimate.average).toBe(2100);
    // asked again within the hour: stored answer, no second search
    await call('POST', `/v1/catalog-parts/${id}/price/refresh`);
    expect(searches).toHaveLength(1);
  });

  it('show no number when too few shops list the part', async () => {
    reply = (q) => listings(q, [18, 20]);
    const id = await partId('RD-M310');
    const r = (await call('POST', `/v1/catalog-parts/${id}/price/refresh`)).body;
    expect(r.estimate).toBeNull();
    expect(r.reason).toMatch(/fewer than three shops/);
  });

  it('are dropped when the part is edited into something else, and flagged when old', async () => {
    const id = await partId('RD-M310');
    await call('POST', `/v1/catalog-parts/${id}/price/refresh`);
    await age(id, 31);
    expect((await call('GET', `/v1/catalog-parts/${id}`)).body.estimate.outdated).toBe(true);
    await call('PATCH', `/v1/catalog-parts/${id}`, { modelCode: 'RD-M311' });
    expect((await call('GET', `/v1/catalog-parts/${id}`)).body.estimate).toBeNull();
    await call('PATCH', `/v1/catalog-parts/${id}`, { modelCode: 'RD-M310' });
  });

  it('keep the last good value when the search fails, refund the search and never leak the key', async () => {
    const id = await partId('RD-M310');
    await call('POST', `/v1/catalog-parts/${id}/price/refresh`);
    await age(id, 2);
    reply = () => ({ status: 500, body: { error: 'boom secret-key' } });
    const r = await call('POST', `/v1/catalog-parts/${id}/price/refresh`);
    expect(r.status).toBe(502);
    expect(JSON.stringify(r.body)).not.toContain('secret-key');
    expect((await call('GET', `/v1/catalog-parts/${id}`)).body.estimate.average).toBe(2100);
    const s = (await call('GET', '/v1/prices/status')).body;
    expect(s.searches.used).toBe(1);
    expect(s.lastError.message).toMatch(/HTTP 500/);
    expect(JSON.stringify(s)).not.toContain('secret-key');
  });

  it('refresh in the background: parts in stock first, one search per distinct question', async () => {
    config.pricing.monthlySearches = 5000; // one full pass, however many bikes the catalog grows by
    const id = await partId('SL-M315-8R');
    await call('POST', '/v1/inventory', { source: 'used', catalogPartId: id });
    await refreshDue(1);
    expect(searches.map((s) => s.get('q'))).toEqual(['Shimano SL-M315-8R']);
    await refreshDue(400);
    const qs = searches.map((s) => s.get('q'));
    expect(new Set(qs).size).toBe(qs.length);
    const s = (await call('GET', '/v1/prices/status')).body;
    expect(s).toMatchObject({ due: 0, dueParts: 0 });
    expect(s.checked).toBe(s.priceable);
    expect(s.checked).toBeGreaterThan(qs.length); // shared answers
    // a week later only what is in stock is due again
    reply = (q) => listings(`${q} shifter`, [30, 31, 32]);
    await call('GET', '/v1/prices/status');
    searches = [];
    await getPool().query(`update price_estimates set fetched_at = now() - interval '8 days', status = 'ok', average = 1, low = 1, high = 1, confidence = 'low'`);
    await refreshDue(400);
    expect(searches.map((x) => x.get('q'))).toEqual(['Shimano SL-M315-8R']);
  });

  it('stop at the monthly allowance, keeping some for manual checks', async () => {
    config.pricing.monthlySearches = 10;
    await refreshDue(50);
    expect(searches).toHaveLength(9);
    const id = await partId('ST-R2000-R');
    expect((await call('POST', `/v1/catalog-parts/${id}/price/refresh`)).status).toBe(200);
    const other = await partId('ST-R2000-L');
    expect((await call('POST', `/v1/catalog-parts/${other}/price/refresh`)).body.error).toBe('PRICE_BUDGET');
    expect(searches).toHaveLength(10);
  });

  it('add up to a bike value that counts a brake/shift lever once and names what is missing', async () => {
    const bike = (await call('GET', '/v1/bike-models?search=Big.Nine 20')).body[0];
    const detail = (await call('GET', `/v1/bike-models/${bike.id}`)).body;
    expect(detail.value).toMatchObject({ total: 0, priced: 0 });
    // price every part at $10 directly: this is about the sum, not the search
    for (const [, c] of Object.entries<any>(detail.components)) {
      if (c.part.partType === 'frame') continue;
      reply = () => ({ body: { shopping_results: [] } });
      await call('POST', `/v1/catalog-parts/${c.part.id}/price/refresh`);
    }
    await getPool().query(`update price_estimates set status = 'ok', average = 1000, low = 800, high = 1200, confidence = 'low', shops = 3`);
    const v = (await call('GET', `/v1/bike-models/${bike.id}`)).body.value;
    const slots = Object.keys(detail.components);
    // ST-EF505 right and left each fill a shifter and a brake lever slot
    expect(v.parts).toBe(slots.length - 2);
    expect(v.unpriced).toEqual(['frame']);
    expect(v.priced).toBe(v.parts - 1);
    expect(v.total).toBe(v.priced * 1000);
    expect([v.low, v.high]).toEqual([v.priced * 800, v.priced * 1200]);
    expect(v.roughParts).toBe(v.priced);
    expect((await call('GET', '/v1/bike-models?search=Big.Nine 20')).body[0].value.total).toBe(v.total);

    const b = (await call('POST', `/v1/bike-models/${bike.id}/builds`, {})).body;
    expect((await call('GET', `/v1/builds/${b.id}`)).body.value).toMatchObject({ total: v.total, asking: null });
    // swap in a stock saddle with its own price: the estimate stays, your price is reported separately
    const saddle = detail.components.saddle.part.id;
    const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: saddle, price: 500 })).body;
    await call('PUT', `/v1/builds/${b.id}/slots/saddle`, { inventoryItemId: item.id });
    const w = (await call('GET', '/v1/builds')).body.find((x: any) => x.id === b.id).value;
    expect(w).toMatchObject({ total: v.total, asking: { total: 500, items: 1 } });
    expect((await call('GET', `/v1/inventory/${item.id}`)).body.price).toBe(500);
  });

  it('stop retrying a refused key', async () => {
    reply = () => ({ status: 401, body: {} });
    await expect(refreshDue()).rejects.toThrow(/refused the API key/);
    expect(await refreshDue()).toBe(0);
    expect(searches).toHaveLength(1);
  });
});
