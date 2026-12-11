import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { seed } from '../../src/seed/run.js';
import { reverifyAudit } from '../../src/services/graph.js';
import { runPipeline } from '../../src/services/categorize.js';
import { dbCatalog } from '../../src/services/retrieval.js';
import type { ImageInput, LlmProvider } from '../../src/ai/llm.js';

let app: FastifyInstance;
const call = async (method: string, url: string, payload?: unknown) => {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': 'tester' } });
  return { status: r.statusCode, body: r.body && r.headers['content-type']?.toString().includes('json') ? JSON.parse(r.body) : r.rawPayload };
};
const catalog = async (search: string, partType?: string) => (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(search)}${partType ? `&partType=${partType}` : ''}`)).body.items[0];
// 1x1 PNG
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082', 'hex');
const upload = (itemId: string, body: Buffer, filename = 'a.png') => {
  const boundary = '----bike0test';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`),
    body, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({ method: 'POST', url: `/v1/inventory/${itemId}/photos`, payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
};

beforeAll(async () => {
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => { await app?.close(); await closePool(); });

describe('catalog retrieval on Postgres', () => {
  it('catalog search matches every word in any order', async () => {
    const r = (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent('11-32 hg31')}`)).body;
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.every((p: any) => /hg31/i.test(`${p.model} ${p.modelCode ?? ''}`) && /11-32/.test(`${p.model} ${p.modelCode ?? ''}`))).toBe(true);
    expect((await call('GET', `/v1/catalog-parts?search=${encodeURIComponent('100%_')}`)).body.total).toBe(0); // wildcards are literal
  });

  it('pg_trgm is installed and the name index exists', async () => {
    const ext = await getPool().query("select 1 from pg_extension where extname = 'pg_trgm'");
    expect(ext.rowCount).toBe(1);
    const idx = await getPool().query("select 1 from pg_indexes where indexname = 'catalog_parts_name_trgm'");
    expect(idx.rowCount).toBe(1);
  });
  it('unknown part type: nearest names by trigram distance', async () => {
    const pool = await dbCatalog(getPool())({ text: 'tektro mdm280 brake', partType: null });
    expect(pool.length).toBeGreaterThan(10);
    expect(pool.slice(0, 20).map((e) => e.model)).toContain('MD-M280 mechanical disc');
  });
  it('end to end, no model: a listing without a part type keyword is linked by its part number', async () => {
    const { suggestion } = await runPipeline({ text: 'tektro mdm280 brake' }, getPool(), null);
    expect(suggestion).toMatchObject({ partType: 'brake', catalogPick: { by: 'retrieval' }, recommendation: 'link_existing' });
    expect(suggestion.catalogMatches[0]).toMatchObject({ model: 'MD-M280 mechanical disc', strong: true });
  });
});

describe('currency', () => {
  it('new donors and items default to USD (DEFAULT_CURRENCY); explicit currency is kept', async () => {
    expect((await call('GET', '/v1/registry')).body.currency).toBe('USD');
    const d = (await call('POST', '/v1/donor-bikes', { description: 'currency test', acquisitionCost: 5000 })).body;
    expect(d.currency).toBe('USD');
    const i = (await call('POST', '/v1/inventory', { source: 'used', rawDescription: 'currency test item' })).body;
    expect(i.currency).toBe('USD');
    const e = (await call('POST', '/v1/inventory', { source: 'used', rawDescription: 'euro item', currency: 'eur' })).body;
    expect(e.currency).toBe('EUR');
  });
});

describe('photos', () => {
  it('uploads, serves, counts towards the gate, rejects non-images, locks after verification', async () => {
    const post = await catalog('27.2mm alloy seatpost', 'seatpost');
    const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: post.id, conditionGrade: 'A', measurements: { diameterMm: 27.2 } })).body;
    const bad = await upload(item.id, Buffer.from('not an image'));
    expect(bad.statusCode).toBe(400);
    const r1 = await upload(item.id, PNG);
    expect(r1.statusCode).toBe(201);
    const photo = JSON.parse(r1.body);
    expect(photo.contentType).toBe('image/png');
    const served = await app.inject({ method: 'GET', url: photo.url });
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.rawPayload.equals(PNG)).toBe(true);
    await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' });
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' })).body.details.blockers.join()).toMatch(/photos \(has 1\)/);
    await upload(item.id, PNG);
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' })).body.status).toBe('verified');
    expect((await call('DELETE', photo.url)).status).toBe(400); // locked
  });
});

describe('vision categorisation', () => {
  it('passes photos to the model and matches the part number it reads off the label', async () => {
    let seen: ImageInput[] = [];
    const fake: LlmProvider = {
      name: 'fake', model: 'vision-1', vision: true,
      callTool: async (_s, _u, tool, images = []) => {
        seen = images;
        return tool.name === 'classify_part' ? { partType: 'rear_derailleur', confidence: 0.9 } : { brand: 'Shimano', model: 'Deore', modelCode: 'RD-M591', specs: {}, confidence: 0.8 };
      },
    };
    const { suggestion } = await runPipeline({ text: '' }, getPool(), fake, [{ mediaType: 'image/png', base64: PNG.toString('base64') }]);
    expect(seen).toHaveLength(1);
    expect(suggestion.partType).toBe('rear_derailleur');
    expect(suggestion.catalogMatches[0]!.modelCode).toBe('RD-M591');
    expect(suggestion.recommendation).toBe('link_existing');
  });
  it('photo-only without an AI provider is refused', async () => {
    await expect(runPipeline({ text: '' }, getPool(), null, [])).rejects.toThrow(/text description/);
  });
});

describe('rider fit', () => {
  it('finds catalog frames for an 86cm-inseam MTB rider and checks a seatpost', async () => {
    const frames = (await call('POST', '/v1/fit/frames', { rider: { inseamCm: 86 }, discipline: 'mtb', scope: 'catalog' })).body;
    expect(frames.some((f: any) => f.label.includes('Marlin'))).toBe(true);
    expect(frames.find((f: any) => f.label.includes('steel road frame')).verdict).toBe('conditional'); // 820 standover → 40mm, tight for MTB
    const marlin = await catalog('Marlin 5 Gen 2 frame', 'frame');
    const dropper = await catalog('cable dropper', 'seatpost');
    const r = (await call('POST', '/v1/fit/check', { rider: { inseamCm: 86 }, discipline: 'mtb', frame: { catalogPartId: marlin.id }, seatpost: { catalogPartId: dropper.id } })).body;
    expect(r.checks.map((c: any) => c.check)).toEqual(['standover', 'seatpost_reach']);
    expect(r.assumptions.length).toBeGreaterThan(2);
  });
});

describe('e-bike conversion build', () => {
  it('converts a 2000s hardtail with a Bafang BBS02 kit', async () => {
    const id = async (s: string, t?: string) => (await catalog(s, t)).id;
    const b = (await call('POST', '/v1/builds', { name: 'BBS02 conversion' })).body;
    for (const [slot, search, type] of [
      ['frame', '2000s alloy hardtail frame', 'frame'], ['drive_unit', 'BBS02B', 'drive_unit'], ['crankset', 'BBS crank arms', 'crankset'],
      ['battery', 'Hailong', 'battery'], ['ebike_display', 'DPC-18', 'ebike_display'], ['handlebar', 'Flat bar 25.4', 'handlebar'],
    ] as const) expect((await call('PUT', `/v1/builds/${b.id}/slots/${slot}`, { catalogPartId: await id(search, type) })).status).toBe(200);
    const rep = (await call('GET', `/v1/builds/${b.id}`)).body.report;
    const byId = Object.fromEntries(rep.connections.map((c: any) => [c.connection, c.verdict]));
    expect(byId['frame-drive_unit']).toBe('conditional'); // clearance test-fit
    expect(byId['drive_unit-crankset']).toBe('compatible');
    expect(byId['drive_unit-battery']).toBe('conditional'); // generic battery
    expect(byId['frame-battery']).toBe('conditional'); // bottle bosses
    expect(byId['drive_unit-ebike_display']).toBe('compatible');
    expect(rep.missingSlots).not.toContain('bottom_bracket');
    expect(rep.requires.join('|')).toMatch(/test fit|connector/);
    const c = (await call('GET', `/v1/builds/${b.id}/candidates?slot=battery&scope=catalog&includeUnverified=true`)).body;
    expect(c.scanned).toBeGreaterThan(0);
    expect(c.truncated).toBe(false);
  });
});

describe('settings & re-verification', () => {
  it('tyre/rim table can be replaced and restored', async () => {
    expect((await call('PUT', '/v1/settings/tire-rim-table', { rows: [[15, 40, 20], [20, 30, 50]] })).status).toBe(400);
    const def = (await call('GET', '/v1/settings/tire-rim-table')).body.default;
    const r = await call('PUT', '/v1/settings/tire-rim-table', { rows: def });
    expect(r.status).toBe(200);
    expect(r.body.graph.edges).toBeGreaterThan(0);
  });
  it('verified parts that fail a grown completeness gate are downgraded and their items unlisted', async () => {
    const pool = getPool();
    const p = (await pool.query(`insert into catalog_parts (part_type, brand, model, specs, spec_status) values ('rotor', 'Old', 'legacy 160 rotor', '{"diameterMm":160,"mount":"six_bolt"}', 'verified') returning id`)).rows[0];
    const it = (await pool.query(`insert into inventory_items (catalog_part_id, part_type, source, status, price) values ($1, 'rotor', 'used', 'listed', 1000) returning id`, [p.id])).rows[0];
    const r = await reverifyAudit(pool);
    expect(r.downgradedParts).toBeGreaterThanOrEqual(1);
    expect((await pool.query('select spec_status from catalog_parts where id = $1', [p.id])).rows[0].spec_status).toBe('draft');
    expect((await pool.query('select status from inventory_items where id = $1', [it.id])).rows[0].status).toBe('measured');
  });
});

describe('retail fit for new drivetrains', () => {
  it('city bike: only Nexus-spline sprockets fit; fixie: freewheel ok, cassette not', async () => {
    const bikes = (await call('GET', '/v1/bike-models')).body;
    const city = bikes.find((b: any) => b.model.includes('Nexus 3')).id;
    const fix = bikes.find((b: any) => b.model.includes('Fixed-gear')).id;
    const c = (await call('GET', `/v1/bike-models/${city}/fits?slot=cassette&scope=catalog`)).body;
    expect(c.candidates.map((x: any) => x.catalogPart.specs.mount)).toEqual(['NEXUS_SPROCKET']);
    const f = (await call('GET', `/v1/bike-models/${fix}/fits?slot=cassette&scope=catalog`)).body;
    expect(f.candidates.map((x: any) => x.catalogPart.model)).toEqual(expect.arrayContaining(['Single-speed freewheel 18T 1/8"', 'Track cog 16T 1/8"']));
    expect(f.candidates.some((x: any) => x.catalogPart.specs.speeds > 1)).toBe(false);
  });
});
