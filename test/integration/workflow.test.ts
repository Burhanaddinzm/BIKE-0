import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { seed } from '../../src/seed/run.js';
import { runPipeline } from '../../src/services/categorize.js';
import type { LlmProvider } from '../../src/ai/llm.js';

let app: FastifyInstance;
const call = async (method: string, url: string, payload?: unknown, actor = 'tester') => {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': actor } });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
};
const findCatalog = async (search: string, partType?: string) => {
  const r = await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(search)}${partType ? `&partType=${partType}` : ''}`);
  expect(r.body.items.length, `catalog ${search}`).toBeGreaterThan(0);
  return r.body.items[0];
};
const bikeId = async (search: string) => (await call('GET', `/v1/bike-models?search=${encodeURIComponent(search)}`)).body[0].id;

/** Take an item all the way to listed, the zero-fault way. */
const makeListed = async (catalogPartId: string, measurements: Record<string, number>, price = 5000) => {
  const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId, conditionGrade: 'B', photos: ['/p/1.jpg', '/p/2.jpg'], measurements, price })).body;
  expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' })).status).toBe(200);
  expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' })).status).toBe(200);
  expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'listed' })).status).toBe(200);
  return item.id as string;
};

beforeAll(async () => {
  const pool = getPool();
  await pool.query('drop schema public cascade; create schema public;');
  await seed(pool);
  app = await buildApp({ logger: false });
});
afterAll(async () => {
  await app?.close();
  await closePool();
});

describe('registry & stateless checks', () => {
  it('exposes registry', async () => {
    const r = await call('GET', '/v1/registry');
    expect(r.body.slots).toContain('bottom_bracket');
    expect(r.body.connections.length).toBeGreaterThan(30);
  });
  it('checks a pair without touching the DB', async () => {
    const r = await call('POST', '/v1/compat/check', {
      a: { slot: 'frame', partType: 'frame', specs: { seatTubeIdMm: 27.2 } },
      b: { slot: 'seatpost', partType: 'seatpost', specs: { diameterMm: 27.0, dropper: false } },
    });
    expect(r.body.results[0].verdict).toBe('conditional');
  });
  it('rejects invalid specs', async () => {
    const r = await call('POST', '/v1/compat/check', { a: { slot: 'frame', partType: 'frame', specs: { seatTubeIdMm: 99 } }, b: { slot: 'seatpost', partType: 'seatpost', specs: { diameterMm: 27.2 } } });
    expect(r.status).toBe(400);
  });
});

describe('graph', () => {
  it('lists parts on an interface node', async () => {
    const r = await call('GET', `/v1/graph/interfaces/seatpost/${encodeURIComponent('30.9')}`);
    expect(r.body.map((p: any) => p.part_type)).toEqual(expect.arrayContaining(['frame', 'seatpost']));
  });
  it('neighbours of a frame include its seatpost with a compatible edge', async () => {
    const frame = await findCatalog('Escape 3 frame', 'frame');
    const n = (await call('GET', `/v1/catalog-parts/${frame.id}/neighbours?connection=frame-seatpost`)).body;
    const p309 = n.find((x: any) => x.model.startsWith('30.9'));
    const p272 = n.find((x: any) => x.model.startsWith('27.2'));
    expect(p309.verdict).toBe('compatible');
    expect(p272.verdict).toBe('conditional');
    expect(p272.requires[0]).toMatch(/shim 27.2→30.9/);
    expect(n.find((x: any) => x.model.startsWith('31.6'))).toBeUndefined();
  });
  it('exports nodes and edges', async () => {
    const g = (await call('GET', '/v1/graph/export?compat=true')).body;
    expect(g.nodes.some((n: any) => n.kind === 'interface')).toBe(true);
    expect(g.edges.some((e: any) => e.kind === 'fits')).toBe(true);
  });
});

describe('catalog verification gate', () => {
  it('refuses to verify an incomplete part; spec edits reset verification', async () => {
    const created = (await call('POST', '/v1/catalog-parts', { partType: 'rear_derailleur', brand: 'Test', model: 'RD half-known', specs: { speeds: [9] } })).body;
    expect(created.specStatus).toBe('draft');
    const v = await call('POST', `/v1/catalog-parts/${created.id}/verify`, {});
    expect(v.status).toBe(422);
    expect(v.body.details.blockers).toEqual(expect.arrayContaining(['missing actuation', 'missing maxCog']));
    await call('PATCH', `/v1/catalog-parts/${created.id}`, { specs: { speeds: [9], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 45, mount: 'hanger' } });
    expect((await call('POST', `/v1/catalog-parts/${created.id}/verify`, {})).body.specStatus).toBe('verified');
    const edited = (await call('PATCH', `/v1/catalog-parts/${created.id}`, { specs: { speeds: [9], actuation: 'SHIMANO_LEGACY', maxCog: 36, capacityTeeth: 45, mount: 'hanger' } })).body;
    expect(edited.specStatus).toBe('needs_review');
  });
});

describe('zero-fault inventory lifecycle', () => {
  it('blocks verification on wrong measurement, missing photos and unverified catalog data', async () => {
    const post = await findCatalog('30.9mm alloy seatpost', 'seatpost');
    const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: post.id })).body;
    expect(item.status).toBe('categorized');
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' })).status).toBe(422); // must measure first
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' })).status).toBe(422); // no measurements
    const m = (await call('POST', `/v1/inventory/${item.id}/measurements`, { diameterMm: 31.6 })).body;
    expect(m.checks[0].ok).toBe(false); // labelled 30.9, actually 31.6
    await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' });
    const fail = await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' });
    expect(fail.status).toBe(422);
    expect(fail.body.details.blockers.join('|')).toMatch(/measurement failed.*31.6.*30.9/);
    expect(fail.body.details.blockers.join('|')).toMatch(/condition grade/);
    expect(fail.body.details.blockers.join('|')).toMatch(/photos/);
    // fix it
    await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'categorized' });
    await call('POST', `/v1/inventory/${item.id}/measurements`, { diameterMm: 30.88 });
    await call('PATCH', `/v1/inventory/${item.id}`, { conditionGrade: 'A', photos: ['/p/a.jpg', '/p/b.jpg'] });
    await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' });
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' })).body.status).toBe('verified');
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'listed' })).status).toBe(422); // no price
    await call('PATCH', `/v1/inventory/${item.id}`, { price: 3500 });
    expect((await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'listed' })).body.status).toBe('listed');
    expect((await call('POST', `/v1/inventory/${item.id}/measurements`, { diameterMm: 30.9 })).status).toBe(400); // locked
  });

  it('worn chain fails verification', async () => {
    const chain = await findCatalog('Z8.3', 'chain');
    const item = (await call('POST', '/v1/inventory', { source: 'used', catalogPartId: chain.id, conditionGrade: 'C', photos: ['/a', '/b'], measurements: { wearPercent: 0.9 } })).body;
    await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'measured' });
    const r = await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' });
    expect(r.body.details.blockers.join()).toMatch(/Chain elongation.*worn out/);
  });

  it('parts linked to unverified catalog data cannot be sold', async () => {
    const rd = await findCatalog('RD-M310', 'rear_derailleur');
    expect(rd.specStatus).toBe('needs_review');
    const item = (await call('POST', '/v1/inventory', { source: 'new_oem', catalogPartId: rd.id, photos: ['/a', '/b'] })).body;
    const r = await call('POST', `/v1/inventory/${item.id}/transition`, { to: 'verified' });
    expect(r.body.details.blockers[0]).toMatch(/catalog part must be verified first \(it is waiting for review\)/);
  });
});

describe('donor bike intake', () => {
  it('strips a known bike into categorised items with cost spread', async () => {
    const donor = (await call('POST', '/v1/donor-bikes', { bikeModelId: await bikeId('2000s alloy hardtail'), description: 'Blue hardtail, bent rear wheel', acquisitionCost: 15000 })).body;
    const r = await call('POST', `/v1/donor-bikes/${donor.id}/strip`, { mode: 'from_model', slots: ['frame', 'fork', 'seatpost', 'crankset', 'bottom_bracket', 'rear_derailleur', 'brake_front', 'brake_rear'] });
    expect(r.status).toBe(201);
    expect(r.body.items).toHaveLength(8); // front+rear V-brake are two physical items
    expect(r.body.items.every((i: any) => i.status === 'categorized')).toBe(true);
    expect(r.body.items.reduce((s: number, i: any) => s + i.cost, 0)).toBe(15000);
    expect((await call('POST', `/v1/donor-bikes/${donor.id}/strip`, { mode: 'from_model' })).status).toBe(400); // already stripped
  });

  it('manual strip queues rule-based categorisation for review', async () => {
    const donor = (await call('POST', '/v1/donor-bikes', { description: 'Unknown silver MTB', acquisitionCost: 8000 })).body;
    const r = await call('POST', `/v1/donor-bikes/${donor.id}/strip`, { mode: 'manual', parts: [{ description: 'Shimano Deore RD-M591 9 speed rear derailleur' }, { description: '27.2mm seatpost alloy 350mm' }] });
    expect(r.body.categorizationRuns).toHaveLength(2);
    const rd = r.body.categorizationRuns[0];
    expect(rd.status).toBe('pending_review');
    expect(rd.suggestion.partType).toBe('rear_derailleur');
    expect(rd.suggestion.modelCode).toBe('RD-M591');
    expect(rd.suggestion.specs).toMatchObject({ speeds: [9], actuation: 'SHIMANO_LEGACY' });
    expect(rd.suggestion.catalogMatches[0].modelCode).toBe('RD-M591');
    const acc = await call('POST', `/v1/categorizations/${rd.id}/accept`, { catalogPartId: rd.suggestion.catalogMatches[0].id }, 'reviewer');
    expect(acc.body.status).toBe('accepted');
    expect((await call('GET', `/v1/inventory/${rd.inventoryItemId}`)).body.status).toBe('categorized');

    const sp = r.body.categorizationRuns[1];
    expect(sp.suggestion.specs.diameterMm).toBe(27.2);
    const acc2 = await call('POST', `/v1/categorizations/${sp.id}/accept`, { overrides: { brand: 'Generic', model: '27.2 seatpost 350mm (donor)', specs: { diameterMm: 27.2, railClamps: ['ROUND_7'] } } }, 'reviewer');
    expect(acc2.status).toBe(200);
  });
});

describe('AI pipeline with an LLM', () => {
  it('drops invalid LLM fields, parser wins conflicts, never fabricates verification', async () => {
    const fake: LlmProvider = {
      name: 'fake', model: 'fake-1', vision: false,
      callTool: async () => ({ brand: 'Shimano', model: 'Deore RD-M591', modelCode: 'RD-M591', confidence: 0.9, specs: { speeds: [10], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 45, mount: 'hanger', colour: 'black', minCog: 3 } }),
    };
    // RD-M592 is not in the catalog, so nothing is picked and the model's extraction runs
    const { suggestion, confidence } = await runPipeline({ text: 'Shimano RD-M592 9-speed rear mech' }, getPool(), fake, [], undefined, { extract: true });
    expect(suggestion.catalogPick).toBeNull();
    expect(suggestion.specs.speeds).toEqual([9]); // parser's 9 beats LLM's 10
    expect(suggestion.conflicts.map((c) => c.path)).toContain('speeds');
    expect(suggestion.specs.colour).toBeUndefined();
    expect(suggestion.specs.minCog).toBeUndefined();
    expect(suggestion.dropped.length).toBeGreaterThan(0);
    expect(confidence).toBeLessThan(0.95);
  });

  it('a catalogued part number is picked without asking the model to extract anything', async () => {
    const calls: string[] = [];
    const fake: LlmProvider = { name: 'fake', model: 'fake-1', vision: false, callTool: async (_s, _u, tool) => { calls.push(tool.name); return { choice: 'none', confidence: 0.9 }; } };
    const { suggestion } = await runPipeline({ text: 'Shimano RD-M591 9-speed rear mech' }, getPool(), fake);
    expect(suggestion.catalogPick).toMatchObject({ by: 'part_number' });
    expect(suggestion.recommendation).toBe('link_existing');
    expect(calls).toEqual([]); // decisive without the model: no pick call, no classify, no extract
  });
});

describe('frankenstein builds & retail fit', () => {
  it('finds stock parts that fit a build, ranks guaranteed fits first, and checks the whole build', async () => {
    const post309 = await findCatalog('30.9mm alloy seatpost', 'seatpost');
    const post272 = await findCatalog('27.2mm alloy seatpost', 'seatpost');
    const listed309 = await makeListed(post309.id, { diameterMm: 30.9 }, 4000);
    await makeListed(post272.id, { diameterMm: 27.2 }, 2500);

    const frame = await findCatalog('2000s alloy hardtail frame', 'frame');
    const build = (await call('POST', '/v1/builds', { name: 'Frankenstein #1' })).body;
    expect((await call('PUT', `/v1/builds/${build.id}/slots/frame`, { catalogPartId: frame.id })).status).toBe(200);

    // Nobody has verified the frame's seat tube yet, so a verified post in it is a fit but not a guarantee.
    const c0 = (await call('GET', `/v1/builds/${build.id}/candidates?slot=seatpost`)).body.candidates[0];
    expect(c0).toMatchObject({ verdict: 'compatible', guaranteedFit: false, unverified: ['frame'] });
    await call('POST', `/v1/catalog-parts/${frame.id}/verify`, {});
    const c = (await call('GET', `/v1/builds/${build.id}/candidates?slot=seatpost`)).body;
    expect(c.candidates[0]).toMatchObject({ guaranteedFit: true, unverified: [] });
    expect(c.candidates[0].item.effectiveSpecs.diameterMm).toBe(30.9);
    expect(c.candidates.map((x: any) => x.item.id)).toContain(listed309);
    const shimmed = c.candidates.find((x: any) => x.item.effectiveSpecs.diameterMm === 27.2);
    expect(shimmed.verdict).toBe('conditional');
    expect(c.candidates.some((x: any) => x.item.effectiveSpecs.diameterMm === 31.6)).toBe(false);

    const strict = (await call('GET', `/v1/builds/${build.id}/candidates?slot=seatpost&includeConditional=false`)).body;
    expect(strict.candidates.every((x: any) => x.verdict === 'compatible')).toBe(true);

    await call('PUT', `/v1/builds/${build.id}/slots/seatpost`, { inventoryItemId: listed309 });
    const report = (await call('GET', `/v1/builds/${build.id}`)).body.report;
    expect(report.complete).toBe(false);
    expect(report.missingSlots).toContain('fork');
    expect(report.guaranteedFit).toBe(false);

    // allocated items are not offered to other builds
    const other = (await call('POST', '/v1/builds', { name: 'Other' })).body;
    await call('PUT', `/v1/builds/${other.id}/slots/frame`, { catalogPartId: frame.id });
    const oc = (await call('GET', `/v1/builds/${other.id}/candidates?slot=seatpost`)).body;
    expect(oc.candidates.some((x: any) => x.item.id === listed309)).toBe(false);
  });

  it('rejects a part in the wrong slot', async () => {
    const wheel = await findCatalog('29" disc front', 'wheel');
    const b = (await call('POST', '/v1/builds', { name: 'Slot test' })).body;
    expect((await call('PUT', `/v1/builds/${b.id}/slots/wheel_rear`, { catalogPartId: wheel.id })).status).toBe(400);
  });

  it('retail bike: what in stock fits as a replacement, and reverse lookup', async () => {
    const rotor = await findCatalog('160mm 6-bolt rotor', 'rotor');
    const rotorItem = await makeListed(rotor.id, { diameterMm: 160, thicknessMm: 1.8 }, 3000);
    const marlin = await bikeId('Marlin 5');
    const fits = (await call('GET', `/v1/bike-models/${marlin}/fits?slot=rotor_front`)).body;
    expect(fits.candidates.map((c: any) => c.item.id)).toContain(rotorItem);

    const escape = await bikeId('Escape 3');
    const none = (await call('GET', `/v1/bike-models/${escape}/fits?slot=rotor_front`)).body;
    expect(none.count).toBe(0); // V-brake bike: no disc mount

    const rev = (await call('GET', `/v1/inventory/${rotorItem}/compatible-bikes`)).body;
    const names = rev.map((r: any) => r.bikeModel.model);
    expect(names.some((n: string) => n.includes('Marlin'))).toBe(true);
    expect(names.some((n: string) => n.includes('Escape'))).toBe(false);
  });

  it('catalog scope suggests what to source, even when out of stock', async () => {
    const escape = await bikeId('Escape 3');
    const r = (await call('GET', `/v1/bike-models/${escape}/fits?slot=seatpost&scope=catalog`)).body;
    expect(r.candidates[0].catalogPart.specs.diameterMm).toBe(30.9);
  });
});
