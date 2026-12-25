/** The promises the shop makes to a buyer, and the ways they used to be broken. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { config } from '../../src/config.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { checkPair } from '../../src/domain/engine.js';
import { worst } from '../../src/domain/rules.js';
import { demo } from '../../src/seed/demo.js';
import { seed } from '../../src/seed/run.js';

let app: FastifyInstance;
const call = async (method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) => {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': 'tester', ...headers } });
  return { status: r.statusCode, body: r.body && r.headers['content-type']?.toString().includes('json') ? JSON.parse(r.body) : r.body };
};
const part = async (search: string, partType: string) => (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(search)}&partType=${partType}`)).body.items[0];
const move = (id: string, to: string) => call('POST', `/v1/inventory/${id}/transition`, { to });
const stock = async (catalogPartId: string, measurements: Record<string, number> = {}, upTo = 'listed') => {
  const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId, conditionGrade: 'B', photos: ['/p/1.jpg', '/p/2.jpg'], measurements, price: 3000 })).body;
  for (const to of ['measured', 'verified', 'listed', 'reserved']) {
    expect((await move(item.id, to)).body.status, `${item.sku} → ${to}`).toBe(to);
    if (to === upTo) break;
  }
  return item;
};
const newBuild = async (name: string) => (await call('POST', '/v1/builds', { name })).body.id as string;
const fill = (build: string, slot: string, ref: object) => call('PUT', `/v1/builds/${build}/slots/${slot}`, ref);

beforeAll(async () => {
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => { await app?.close(); await closePool(); });

describe('"fits with" lists only parts that pass every check', () => {
  it('no 26" wheel for a 29" frame, whatever the coaster-arm check says', async () => {
    const frame = await part('Marlin 5 Gen 2', 'frame');
    const wheels = (await call('GET', `/v1/catalog-parts/${frame.id}/neighbours`)).body.filter((n: any) => n.part_type === 'wheel');
    expect(wheels.length).toBeGreaterThan(3);
    expect(wheels.every((w: any) => w.slot === 'frame' && w.neighbour_slot === 'wheel_rear')).toBe(true);
    for (const w of wheels) {
      const specs = (await call('GET', `/v1/catalog-parts/${w.id}`)).body.specs;
      expect(worst(checkPair('frame', frame.specs, 'wheel_rear', specs).map((r) => r.verdict)), w.model).toBe(w.verdict);
    }
    // …and no wheel it could not brake: this frame takes disc brakes only
    expect(wheels.filter((w: any) => /rim-brake/.test(w.model))).toEqual([]);
    // the same question from the wheel's side
    const small = await part('26" rim-brake rear, HG', 'wheel');
    const frames = (await call('GET', `/v1/catalog-parts/${small.id}/neighbours?connection=frame-wheel_rear_hub`)).body;
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.map((f: any) => f.id)).not.toContain(frame.id);
  });
  it('leaves out parts there is nothing to check against: a bar-mounted shifter does not "fit" a frame', async () => {
    const frame = await part('Marlin 5 Gen 2', 'frame');
    const nb = (await call('GET', `/v1/catalog-parts/${frame.id}/neighbours`)).body;
    const shifters = nb.filter((n: any) => n.part_type === 'shifter');
    expect(shifters.every((s: any) => /down-tube/i.test(s.model))).toBe(true);
    const sl = await part('SL-M2010-9R', 'shifter');
    const r = (await call('POST', '/v1/compat/check', { a: { slot: 'frame', partType: 'frame', specs: frame.specs }, b: { slot: 'shifter_rear', partType: 'shifter', specs: sl.specs } })).body.results;
    expect(r).toMatchObject([{ verdict: 'compatible', applies: false, findings: [] }]);
  });
});

describe('a physical part is in one place at a time', () => {
  it('one tyre cannot be front and rear; a combined lever is one shifter and one brake lever', async () => {
    const tyre = await stock((await part('Tyre 54-559', 'tire')).id, { treadRemainingPercent: 80 });
    const b = await newBuild('One tyre');
    expect((await fill(b, 'tire_front', { inventoryItemId: tyre.id })).status).toBe(200);
    expect((await call('GET', `/v1/builds/${b}/candidates?slot=tire_rear`)).body.candidates.map((c: any) => c.item.id)).not.toContain(tyre.id);
    expect((await call('GET', `/v1/builds/${b}/candidates?slot=tire_front`)).body.candidates.map((c: any) => c.item.id)).toContain(tyre.id);
    const twice = await fill(b, 'tire_rear', { inventoryItemId: tyre.id });
    expect(twice.status).toBe(400);
    expect(twice.body.message).toMatch(new RegExp(`${tyre.sku} is already fitted as the front tyre`));

    const lever = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: (await part('ST-EF500 EZ-Fire 7R', 'integrated_lever')).id })).body;
    expect((await fill(b, 'shifter_rear', { inventoryItemId: lever.id })).status).toBe(200);
    expect((await fill(b, 'brake_lever_rear', { inventoryItemId: lever.id })).status).toBe(200);
    expect((await fill(b, 'brake_lever_front', { inventoryItemId: lever.id })).status).toBe(400); // a third place
  });

  it('deleting a build puts its stock back on the shelf', async () => {
    const post = await stock((await part('30.9mm alloy seatpost', 'seatpost')).id, { diameterMm: 30.9 });
    const [a, b] = [await newBuild('First'), await newBuild('Second')];
    await fill(a, 'seatpost', { inventoryItemId: post.id });
    expect((await call('GET', `/v1/inventory/${post.id}`)).body.usedIn).toEqual({ buildId: a, name: 'First', slots: ['seatpost'] });
    expect((await fill(b, 'seatpost', { inventoryItemId: post.id })).body.message).toMatch(/already used in the build “First”/);
    // still for sale by its status, so the listing has to say it is spoken for
    const l = (await call('GET', `/v1/inventory/${post.id}/listing`)).body;
    expect(l.publishable).toBe(false);
    expect(l.warnings.join()).toMatch(/Used in the build “First”/);

    expect((await call('DELETE', `/v1/builds/${a}`)).status).toBe(204);
    expect((await call('GET', `/v1/builds/${a}`)).status).toBe(404);
    expect((await call('DELETE', `/v1/builds/${a}`)).status).toBe(404);
    expect((await call('GET', `/v1/inventory/${post.id}`)).body).toMatchObject({ usedIn: null, status: 'listed' });
    expect((await fill(b, 'seatpost', { inventoryItemId: post.id })).status).toBe(200);
    // a scrapped part is gone, and the build shows the hole
    await move(post.id, 'scrapped');
    expect((await call('GET', `/v1/builds/${b}`)).body.report.missingSlots).toContain('seatpost');
  });
});

describe('verified means verified, until the sale', () => {
  it('a reserved part whose catalog data turns out wrong cannot be sold, but can go back to the bench', async () => {
    const cat = await part('31.6mm alloy seatpost', 'seatpost');
    const item = await stock(cat.id, { diameterMm: 31.6 }, 'reserved');
    await call('PATCH', `/v1/catalog-parts/${cat.id}`, { specs: { ...cat.specs, diameterMm: 30.9 } });
    const sold = await move(item.id, 'sold');
    expect(sold.status).toBe(422);
    expect(sold.body.details.blockers.join('|')).toMatch(/must be verified.*measurement failed.*31\.6/);
    expect((await move(item.id, 'measured')).body).toMatchObject({ status: 'measured', verifiedBy: null });
    await call('PATCH', `/v1/catalog-parts/${cat.id}`, { specs: cat.specs });
    await call('POST', `/v1/catalog-parts/${cat.id}/verify`, {});
    for (const to of ['verified', 'listed', 'reserved', 'sold']) expect((await move(item.id, to)).body.status).toBe(to);
  });

  it('photos and price cannot be taken away from a listed item, and photos are links, not anything', async () => {
    const item = await stock((await part('27.2mm alloy seatpost', 'seatpost')).id, { diameterMm: 27.2 });
    expect((await call('PATCH', `/v1/inventory/${item.id}`, { photos: [] })).body.message).toMatch(/Photos cannot be replaced/);
    expect((await call('PATCH', `/v1/inventory/${item.id}`, { price: null })).body.message).toMatch(/needs a price/);
    expect((await call('PATCH', `/v1/inventory/${item.id}`, { price: 2900, notes: 'cheaper' })).body.price).toBe(2900);
    const loose = (await call('POST', '/v1/inventory', { source: 'used', rawDescription: 'box of bits' })).body;
    for (const bad of ['javascript:alert(1)', '//evil.example/x.jpg', 'x']) expect((await call('PATCH', `/v1/inventory/${loose.id}`, { photos: [bad] })).status, bad).toBe(400);
    expect((await call('PATCH', `/v1/inventory/${loose.id}`, { photos: ['https://cdn.example/x.jpg'] })).status).toBe(200);
  });

  it('saving a catalog part without changing it keeps its verification; a new part number does not', async () => {
    const cat = await part('Saddle, 7mm', 'saddle');
    const item = await stock(cat.id);
    const same = { partType: cat.partType, brand: cat.brand, model: cat.model, modelCode: cat.modelCode, origin: cat.origin, specs: cat.specs };
    expect((await call('PATCH', `/v1/catalog-parts/${cat.id}`, { ...same, model: `${cat.model} (black)`, notes: 'tidied' })).body.specStatus).toBe('verified');
    expect((await call('GET', `/v1/inventory/${item.id}`)).body.status).toBe('listed');
    expect((await call('PATCH', `/v1/catalog-parts/${cat.id}`, { ...same, modelCode: 'SDL-1' })).body.specStatus).toBe('needs_review');
    expect((await call('GET', `/v1/inventory/${item.id}`)).body.status).toBe('measured');
    const rd = await part('RD-M591', 'rear_derailleur');
    expect(await call('PATCH', `/v1/catalog-parts/${rd.id}`, { modelCode: 'RD-M310' })).toMatchObject({ status: 409, body: { message: expect.stringMatching(/Another rear derailleur/) } });
  });

  it('a used frame made for a motor has no bottom bracket shell to measure', async () => {
    const specs = {
      rearSuspension: 'none', motorMount: 'BOSCH_GEN4', batteryMounts: ['BOSCH_POWERTUBE'], headTube: { upper: 'ZS44', lower: 'ZS56' }, seatTubeIdMm: 31.6,
      rearAxle: { kind: 'thru', olnMm: 148, diameterMm: 12 }, rearDropout: 'vertical', wheelBsds: [622], maxTireWidthMm: 60, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 180 }],
      frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'hanger', geometry: { designForkA2CMm: 530 },
    };
    const f = (await call('POST', '/v1/catalog-parts', { partType: 'frame', brand: 'Test', model: 'E-hardtail', specs })).body;
    await call('POST', `/v1/catalog-parts/${f.id}/verify`, {});
    const item = await stock(f.id, { seatTubeIdMm: 31.6, rearOlnMm: 148, headTubeLengthMm: 120 });
    expect((await call('GET', `/v1/inventory/${item.id}/sellability`)).body).toMatchObject({ listable: true, blockers: [] });
    const b = await newBuild('E-bike');
    await fill(b, 'frame', { inventoryItemId: item.id });
    const { missingSlots } = (await call('GET', `/v1/builds/${b}`)).body.report;
    expect(missingSlots).toEqual(expect.arrayContaining(['drive_unit', 'battery', 'ebike_display']));
    expect(missingSlots).not.toContain('bottom_bracket');
  });
});

describe('finding things', () => {
  it('stock and bikes: every word, any order, part numbers and bins included', async () => {
    const rd = await part('RD-M310', 'rear_derailleur');
    const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: rd.id, locationBin: 'Z-99' })).body;
    for (const q of ['RD-M310', 'm310 altus', 'z-99', 'rear derailleur altus']) {
      expect((await call('GET', `/v1/inventory?search=${encodeURIComponent(q)}`)).body.items.map((i: any) => i.id), q).toContain(item.id);
    }
    expect((await call('GET', '/v1/inventory?search=%25')).body.total).toBe(0); // a wildcard is just a character
    expect((await call('GET', `/v1/bike-models?search=${encodeURIComponent('gen 3 trek marlin')}`)).body.map((b: any) => b.model)).toEqual(['Marlin 5 Gen 3']);
  });

  it('the overview adds up money in the shop currency only', async () => {
    const before = (await call('GET', '/v1/stats')).body;
    const spent = (s: any) => s.donors.reduce((t: number, d: any) => t + d.cost, 0);
    await call('POST', '/v1/donor-bikes', { description: 'dollars', acquisitionCost: 1000 });
    await call('POST', '/v1/donor-bikes', { description: 'zloty', acquisitionCost: 5000, currency: 'PLN' });
    const after = (await call('GET', '/v1/stats')).body;
    expect(after.currency).toBe('USD');
    expect(spent(after) - spent(before)).toBe(1000);
    expect(after.donors.reduce((t: number, d: any) => t + d.other_currency, 0)).toBe(1);
  });

  it('replacing the tyre table answers with the new table, and a bad one changes nothing', async () => {
    const def = (await call('GET', '/v1/settings/tire-rim-table')).body.default;
    const mine = [[13, 18, 28], [45, 52, 120]];
    expect((await call('PUT', '/v1/settings/tire-rim-table', { rows: mine })).body.rows).toEqual(mine);
    expect((await call('PUT', '/v1/settings/tire-rim-table', { rows: [[15, 40, 20], [20, 30, 50]] })).status).toBe(400);
    expect((await call('GET', '/v1/settings/tire-rim-table')).body.rows).toEqual(mine);
    expect((await call('PUT', '/v1/settings/tire-rim-table', { rows: def })).body.rows).toEqual(def);
  });
});

describe('the server', () => {
  it('names a wrong request instead of answering "internal error"', async () => {
    const send = (url: string, payload: string, type: string) => app.inject({ method: 'POST', url, payload, headers: { 'content-type': type } });
    expect((await send('/v1/builds', '<a/>', 'application/xml')).statusCode).toBe(415);
    expect((await send('/v1/builds', `{"name":"${'x'.repeat(1_100_000)}"}`, 'application/json')).statusCode).toBe(413);
    expect((await send('/v1/builds', '{"name":', 'application/json')).statusCode).toBe(400);
    expect((await call('POST', '/v1/donor-bikes', { description: 'x', acquisitionCost: 99_999_999_999 })).status).toBe(400);
    // a big spreadsheet is a normal request
    const rows = `brand,model,category,notes\n${`A,B,road,${'n'.repeat(1000)}\n`.repeat(2000)}`;
    expect((await call('POST', '/v1/bike-models/import', { bikesCsv: rows })).body.ok).toBe(false);
  });

  it('records names in any alphabet', async () => {
    const id = await newBuild('named');
    await call('DELETE', `/v1/builds/${id}`, undefined, { 'x-actor': encodeURIComponent('Əli Łukasz') });
    await call('POST', '/v1/builds', { name: 'plain' }, { 'x-actor': '100% Ali' });
    const actors = (await call('GET', '/v1/stats')).body.recent.map((r: any) => r.actor);
    expect(actors).toEqual(expect.arrayContaining(['Əli Łukasz', '100% Ali']));
  });

  it('with API keys: everything asks for one except the pages and photos, and demo data still loads', async () => {
    config.apiKeys.push('s3cret');
    try {
      const get = (url: string, key?: string) => app.inject({ method: 'GET', url, headers: key ? { 'x-api-key': key } : {} }).then((r) => r.statusCode);
      expect(await get('/v1/inventory')).toBe(401);
      expect(await get('/v1/inventory', 'wrong')).toBe(401);
      expect(await get('/v1/inventory', 's3cret')).toBe(200);
      expect(await get('/health')).toBe(200);
      const before = (await getPool().query('select count(*)::int as n from photos')).rows[0].n;
      const s = await demo();
      expect(s.pendingReview).toBe(5);
      const photo = (await getPool().query('select id, inventory_item_id from photos limit 1')).rows[0];
      expect((await getPool().query('select count(*)::int as n from photos')).rows[0].n - before).toBe(14);
      expect(await get(`/v1/photos/${photo.id}`)).toBe(200); // an <img> cannot send a key
      expect(await get(`/v1/inventory/${photo.inventory_item_id}`)).toBe(401);
      expect((await app.inject({ method: 'DELETE', url: `/v1/photos/${photo.id}` })).statusCode).toBe(401);
    } finally { config.apiKeys.length = 0; }
  });

  it('survives Postgres dropping its idle connections', async () => {
    const pool = getPool();
    await pool.query('select 1');
    await pool.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()');
    await new Promise((r) => setTimeout(r, 100));
    expect((await call('GET', '/health')).body.ok).toBe(true);
  });
});
