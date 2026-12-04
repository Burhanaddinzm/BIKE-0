import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { seed } from '../../src/seed/run.js';
import { buildListing, tyreTradeSize } from '../../src/services/listing.js';

let app: FastifyInstance;
const call = async (method: string, url: string, payload?: unknown) => {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': 'tester' } });
  return { status: r.statusCode, headers: r.headers, raw: r.body, body: r.headers['content-type']?.toString().includes('json') ? JSON.parse(r.body) : null };
};
const catalogId = async (search: string, partType: string) => (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(search)}&partType=${partType}`)).body.items[0].id;
const listed = async (catalogPartId: string, measurements: Record<string, number>, price: number) => {
  const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId, conditionGrade: 'B', photos: ['/p/1.jpg', '/p/2.jpg'], measurements, price })).body;
  for (const to of ['measured', 'verified', 'listed']) expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to })).status).toBe(200);
  return item;
};

beforeAll(async () => {
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => { await app?.close(); await closePool(); });

describe('marketplace listing', () => {
  it('builds a publishable listing with specs, measurements and the bikes it fits', async () => {
    const item = await listed(await catalogId('27.2mm alloy seatpost', 'seatpost'), { diameterMm: 27.2 }, 2500);
    const l = (await call('GET', `/v1/inventory/${item.id}/listing`)).body;
    expect(l.publishable).toBe(true);
    expect(l.warnings).toEqual([]);
    expect(l.title).toMatch(/27\.2mm alloy seatpost/);
    expect(l.title.length).toBeLessThanOrEqual(70);
    expect(l.price).toBe(2500);
    expect(l.currency).toBe('USD');
    expect(l.measured).toEqual([{ label: 'Post diameter', value: '27.2' }]);
    const triban = l.fits.find((f: any) => f.bike.includes('Triban'));
    expect(triban.note).toBe('direct fit');
    const escape = l.fits.find((f: any) => f.bike.includes('Escape'));
    expect(escape.note).toMatch(/shim 27\.2→30\.9/); // smaller post fits a larger seat tube only with a shim
    // Direct fits come first and the list is capped, so shim fits may sit past the cap.
    expect(l.fits.length).toBeLessThanOrEqual(12);
    const all = await buildListing(getPool(), item.id, { maxBikes: 100 });
    expect(all.fits.some((f) => f.bike.includes('Marlin'))).toBe(true); // 31.6 seat tube, shim
    expect(all.fits.findIndex((f) => f.note === 'direct fit')).toBe(0);
  });

  it('serves ready-to-paste text and markdown', async () => {
    const item = (await call('GET', '/v1/inventory?status=listed&partType=seatpost')).body.items[0];
    const text = await call('GET', `/v1/inventory/${item.id}/listing?format=text`);
    expect(text.headers['content-type']).toMatch(/^text\/plain/);
    expect(text.raw).toContain('Fits these bikes');
    expect(text.raw).toContain(`Ref: ${item.sku}`);
    expect(text.raw).toContain('25.00 USD');
    const md = await call('GET', `/v1/inventory/${item.id}/listing?format=markdown`);
    expect(md.headers['content-type']).toMatch(/^text\/markdown/);
    expect(md.raw).toMatch(/^# /);
    expect(md.raw).toContain('![Photo 1](/p/1.jpg)');
  });

  it('lists a tyre that fits front and rear once per bike, with the trade size', async () => {
    const item = await listed(await catalogId('Tyre 54-559', 'tire'), { treadRemainingPercent: 80 }, 3000);
    const l = (await call('GET', `/v1/inventory/${item.id}/listing`)).body;
    expect(l.title).toContain('26" x 2.1');
    const bikes = l.fits.map((f: any) => f.bike);
    expect(new Set(bikes).size).toBe(bikes.length);
    expect(l.fits[0].slot).toBe('tire front / tire rear');
  });

  it('refuses to call unverified or mismatched items publishable, and says why', async () => {
    const unknownItem = (await call('POST', '/v1/inventory', { source: 'used', rawDescription: 'mystery part' })).body;
    const u = (await call('GET', `/v1/inventory/${unknownItem.id}/listing`)).body;
    expect(u.publishable).toBe(false);
    expect(u.warnings[0]).toMatch(/not identified/);

    const post = await catalogId('30.9mm alloy seatpost', 'seatpost');
    const bad = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: post, conditionGrade: 'B', photos: ['/a', '/b'], measurements: { diameterMm: 31.6 } })).body;
    await call('POST', `/v1/inventory/${bad.id}/transition`, { to: 'measured' });
    const b = (await call('GET', `/v1/inventory/${bad.id}/listing`)).body;
    expect(b.publishable).toBe(false);
    expect(b.warnings.join('|')).toMatch(/only verified or listed/);
    expect(b.warnings.join('|')).toMatch(/No price set/);
    expect(b.warnings.join('|')).toMatch(/measurement failed.*31\.6/);
    expect(b.measured).toEqual([]); // a failed measurement is never advertised
  });

  it('maps ETRTO sizes to the trade sizes buyers search for', () => {
    expect(tyreTradeSize(54, 559)).toBe('26" x 2.1');
    expect(tyreTradeSize(50, 559)).toBe('26" x 1.95');
    expect(tyreTradeSize(38, 622)).toBe('700x38c');
    expect(tyreTradeSize(56, 622)).toBe('29" x 2.2');
    expect(tyreTradeSize(57, 584)).toBe('27.5" x 2.25');
  });
});
