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
    // The list is capped, so shim fits may sit past the cap.
    expect(l.fits.length).toBeLessThanOrEqual(12);
    const all = await buildListing(getPool(), item.id, { maxBikes: 100 });
    expect(all.fits.find((f) => f.bike.includes('Triban'))).toMatchObject({ bike: 'Decathlon Triban RC 120, 2019 on', note: 'direct fit' });
    expect(all.fits.find((f) => f.bike.includes('Escape'))!.note).toMatch(/shim 27\.2→30\.9/); // smaller post fits a larger seat tube only with a shim
    expect(all.fits.some((f) => f.bike.includes('Marlin'))).toBe(true); // 31.6 seat tube, shim
  });

  it('tells the buyer which bikes are confirmed and which they have to check, by whether a person verified the bike', async () => {
    const item = (await call('GET', '/v1/inventory?status=listed&partType=seatpost')).body.items[0];
    const url = `/v1/inventory/${item.id}`;
    const triban = async () => (await call('GET', `${url}/compatible-bikes`)).body.find((b: any) => b.bikeModel.model.includes('Triban'));
    // the frame's seat tube came from general knowledge: nobody checked it, so nobody can guarantee it
    expect(await triban()).toMatchObject({ verdict: 'compatible', guaranteedFit: false, unverified: ['frame'] });
    const before = (await call('GET', `${url}/listing?format=text`)).raw;
    expect(before).not.toMatch(/^Fits these bikes/m);
    expect(before).toMatch(/Should fit these bikes \(compare the sizes above/);
    expect(before).toMatch(/Not sure it fits\?/);
    expect(before).not.toMatch(/guarantee|no guesswork/i);

    const frame = (await call('GET', '/v1/catalog-parts?search=Triban%20frame&partType=frame')).body.items[0];
    expect((await call('POST', `/v1/catalog-parts/${frame.id}/verify`, { reference: 'measured' })).body.specStatus).toBe('verified');
    expect(await triban()).toMatchObject({ guaranteedFit: true, unverified: [] });
    const after = (await call('GET', `${url}/listing?format=text`)).raw;
    expect(after).toMatch(/^Fits these bikes\n- Decathlon Triban RC 120, 2019 on \(seatpost\) — direct fit$/m);
    // an archetype is not a bike anyone owns: never confirmed, whatever its data says
    const l = (await call('GET', `${url}/listing`)).body;
    expect(l.fits.filter((f: any) => f.confirmed).map((f: any) => f.bike)).toEqual(['Decathlon Triban RC 120, 2019 on']);
  });

  it('writes titles buyers search for, without internal notes or repeated sizes', async () => {
    const title = async (search: string, partType: string) => {
      const it = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: await catalogId(search, partType) })).body;
      return (await call('GET', `/v1/inventory/${it.id}/listing`)).body;
    };
    expect((await title('CS-HG31-8 11-32', 'cassette')).title).toBe('Shimano CS-HG31-8 11-32 8-speed cassette (used)');
    expect((await title('Saddle, 7mm', 'saddle')).title).toBe('Saddle, 7mm round rails (used)');
    expect((await title('DPC-18', 'ebike_display')).title).toBe('Bafang DPC-18 colour display (used)'); // the catalog name says "(verify model)"
    const bb = await title('BB-UN300 68 x 122.5', 'bottom_bracket');
    expect(bb.specs).toContainEqual({ label: 'Crank interface', value: 'Square taper (JIS)' }); // not SQUARE_TAPER_JIS
    for (const p of (await call('GET', '/v1/catalog-parts?limit=300')).body.items) {
      const it = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: p.id })).body;
      const l = (await call('GET', `/v1/inventory/${it.id}/listing`)).body;
      expect(l.title.length, l.title).toBeLessThanOrEqual(70);
      expect(l.title, l.title).toMatch(/\(used\)$/);
      expect(l.text, l.title).not.toMatch(/undefined|null|\?mm|verify model|[A-Z]+_[A-Z]+/);
    }
  });

  it('serves ready-to-paste text and markdown', async () => {
    const item = (await call('GET', '/v1/inventory?status=listed&partType=seatpost')).body.items[0];
    const text = await call('GET', `/v1/inventory/${item.id}/listing?format=text`);
    expect(text.headers['content-type']).toMatch(/^text\/plain/);
    expect(text.raw).toContain('Should fit these bikes');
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
    expect(l.fits[0].slot).toBe('front tyre / rear tyre');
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
