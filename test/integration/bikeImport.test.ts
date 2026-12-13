import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { seed } from '../../src/seed/run.js';
import { SEED_BIKES } from '../../src/seed/catalog.js';

let app: FastifyInstance;
const call = async (method: string, url: string, payload?: unknown) => {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': 'tester' } });
  return { status: r.statusCode, headers: r.headers, raw: r.body, body: r.headers['content-type']?.toString().includes('json') ? JSON.parse(r.body) : null };
};
const tpl = (f: string) => readFileSync(new URL(`../../catalog/templates/${f}`, import.meta.url), 'utf8');

beforeAll(async () => {
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => { await app?.close(); await closePool(); });

describe('bike packs', () => {
  it('seeds the bikes in catalog/bikes', async () => {
    const names = SEED_BIKES.map((b) => b.model);
    expect(names).toEqual(expect.arrayContaining(['Big.Seven 20 (3x8)', 'Big.Nine 15 (3x8)', 'Crossway 20']));
    const list = (await call('GET', '/v1/bike-models?search=Crossway')).body;
    expect(list).toHaveLength(1);
    const m = (await call('GET', `/v1/bike-models/${list[0].id}`)).body;
    expect(m.notes).toMatch(/Sources:\n- https:\/\/www\.merida-bikes\.com/);
  });

  it('serves the templates', async () => {
    for (const name of ['bike-pack.json', 'bikes.csv', 'parts.csv']) {
      const r = await call('GET', `/v1/bike-models/import/templates/${name}`);
      expect(r.status).toBe(200);
      expect(r.headers['content-disposition']).toContain(name);
    }
    expect((await call('GET', '/v1/bike-models/import/templates/secrets.env')).status).toBe(400);
  });

  it('dry-runs a JSON pack without writing anything', async () => {
    const before = (await call('GET', '/v1/bike-models')).body.length;
    const r = (await call('POST', '/v1/bike-models/import', { json: JSON.parse(tpl('bike-pack.json')) })).body;
    expect(r.ok).toBe(true);
    expect(r.dryRun).toBe(true);
    expect(r.newParts.map((p: any) => p.key)).toEqual(['frame_example_hybrid']);
    expect(r.bikes[0].verdict).not.toMatch(/unknown|incompatible/);
    expect(r.bikes[0].components.frame.existing).toBe(false);
    expect(r.bikes[0].components.rear_derailleur).toMatchObject({ ref: 'RD-M310', existing: true });
    expect((await call('GET', '/v1/bike-models')).body.length).toBe(before);
  });

  it('imports a CSV pack as needs_review, then refuses the same bike twice', async () => {
    const body = { bikesCsv: tpl('bikes.csv'), partsCsv: tpl('parts.csv'), dryRun: false };
    const r = (await call('POST', '/v1/bike-models/import', body)).body;
    expect(r.ok).toBe(true);
    expect(r.created.bikes).toHaveLength(1);
    expect(r.created.parts).toBe(1);
    const m = (await call('GET', `/v1/bike-models/${r.created.bikes[0].id}`)).body;
    expect(m.spec_status).toBe('needs_review');
    expect(m.notes).toMatch(/Not on the spec sheet \(verify first\):\n- /);
    expect(m.consistency.missingSlots).toEqual([]);
    expect(['compatible', 'conditional']).toContain(m.consistency.verdict);
    const frame = (await call('GET', '/v1/catalog-parts?search=Hybrid%201%20alloy&partType=frame')).body.items[0];
    expect(frame.specStatus).toBe('needs_review');
    expect(frame.source).toBe('import');

    const again = (await call('POST', '/v1/bike-models/import', body)).body;
    expect(again.ok).toBe(false);
    expect(again.created).toBeNull();
    expect(again.reusedParts.map((p: any) => p.key)).toEqual(['frame_example_hybrid']);
    expect(again.bikes[0].issues[0].message).toMatch(/already in the catalog/);
  });

  it('explains mistakes in words and writes nothing', async () => {
    const pack = JSON.parse(tpl('bike-pack.json'));
    pack.bikes[0].model = 'Broken 1';
    pack.bikes[0].sources = [];
    pack.bikes[0].components.crankset = 'FC-DOES-NOT-EXIST';
    pack.bikes[0].components.saddle = 'seatpost_27.2';
    pack.bikes[0].components.wheels = 'wh_700_disc_20_f';
    pack.parts[0].key = 'frame_example_broken';
    pack.parts[0].model = 'Broken frame';
    delete pack.parts[0].specs.bbShell;
    const r = (await call('POST', '/v1/bike-models/import', { json: pack, dryRun: false })).body;
    expect(r.ok).toBe(false);
    expect(r.created).toBeNull();
    const msgs = [...r.issues, ...r.bikes.flatMap((b: any) => b.issues)].map((i: any) => i.message).join('\n');
    expect(msgs).toMatch(/source link/);
    expect(msgs).toMatch(/No part "FC-DOES-NOT-EXIST"/);
    expect(msgs).toMatch(/cannot go in saddle/);
    expect(msgs).toMatch(/"wheels" is not a slot/);
    expect(msgs).toMatch(/draft/);
    expect((await call('GET', '/v1/catalog-parts?search=Broken%20frame&partType=frame')).body.items).toHaveLength(0);
  });

  it('reports CSV errors by spreadsheet row', async () => {
    const bad = tpl('bikes.csv').replace(',hybrid,', ',trike,');
    const r = (await call('POST', '/v1/bike-models/import', { bikesCsv: bad })).body;
    expect(r.ok).toBe(false);
    expect(r.issues[0].where).toMatch(/bikes sheet row 2/);
  });
});
