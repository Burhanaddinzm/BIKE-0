import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_PARTS } from '../../src/seed/catalog.js';
import { parseListing } from '../../src/ai/ruleParser.js';
import { memoryCatalog, rankCatalog, type CatalogEntry } from '../../src/services/retrieval.js';
import { runPipeline } from '../../src/services/categorize.js';
import { openaiProvider } from '../../src/ai/llm.js';
import type { Db } from '../../src/db/pool.js';

const POOL: CatalogEntry[] = SEED_PARTS.map((p) => ({
  id: p.key, partType: p.partType, brand: p.brand, model: p.model, modelCode: p.modelCode ?? null, specs: p.specs, specStatus: p.trust ? 'verified' : 'needs_review',
}));
const rank = (text: string) => {
  const parsed = parseListing(text);
  return rankCatalog({ text, parsed, partType: parsed.partType?.value ?? null }, POOL);
};
const top = (text: string) => rank(text)[0];

describe('catalog retrieval', () => {
  it('a part number is decisive, with or without its prefix', () => {
    expect(top('rd-m591 derailleur')).toMatchObject({ id: 'rd_m591', strong: true });
    expect(top('used shimano altus m310 rear mech')).toMatchObject({ id: 'rd_m310', strong: true });
    expect(top('shimano hg31 cassette 11-34')).toMatchObject({ id: 'cs_hg31_1134', strong: true });
    expect(top('kmc x9 chain silver')).toMatchObject({ id: 'chain_x9', strong: true });
    expect(top('tektro mdm280 brake')).toMatchObject({ id: 'brake_md_m280', strong: true });
  });
  it('a generic part is identified by the specs that tell it apart from other generics', () => {
    expect(top('tyre 38-622')).toMatchObject({ id: 'tire_38_622', strong: true });
    expect(top('180 rotor 6-bolt')).toMatchObject({ id: 'rotor_180_6b', strong: true });
  });
  it('brand and model words make a candidate, not a decision (series have variants)', () => {
    const r = rank('shimano deore rear mech 9 speed');
    expect(r[0]).toMatchObject({ id: 'rd_m591', strong: false, identified: false, missing: ['sgs'] });
  });
  it('identified = the listing names every word and number of the model name, or its part/model number', () => {
    expect(top('giant escape 3 frame')).toMatchObject({ id: 'frame_escape3', identified: true, strong: false });
    expect(top('giant escape 2 frame')).toMatchObject({ id: 'frame_escape3', identified: false, missing: ['3'] });
    expect(top('trek marlin 5 gen 2 frame')).toMatchObject({ identified: true });
    expect(top('nexus 3 grip shifter')).toMatchObject({ id: 'sl_nexus3', identified: true });
    expect(top('shimano hg50 cassette 11-34')).toMatchObject({ id: 'cs_hg31_1134', identified: false });
  });
  it('never offers a part that contradicts the listing', () => {
    expect(rank('deore rear derailleur 10 speed').map((c) => c.id)).not.toContain('rd_m591'); // 9-speed part
    expect(rank('schwalbe tyre 37-622')).toEqual([]);                                         // no 37-622 tyre catalogued
    expect(rank('sram rear derailleur 9 speed').every((c) => c.brand === 'SRAM' || c.brand === 'Generic')).toBe(true);
    expect(rank('shimano 9 speed chain').map((c) => c.id)).not.toContain('chain_hg40');       // 6/7/8-speed chain
  });
  it('a full part number beats a shared segment', () => {
    const r = rank('altus sl-m315-8r shifter');
    expect(r[0]).toMatchObject({ id: 'sl_m315_8r', strong: true });
    expect(r.filter((c) => c.strong).map((c) => c.id)).toEqual(['sl_m315_8r']); // not the -2L / -3L left shifters
  });
  it('a model number inside the name is a candidate, not a decision', () => {
    const r = rank('triban rc120 frame');
    expect(r[0]).toMatchObject({ id: 'frame_rc120', strong: false });
    expect(r[0]!.reasons).toContain('model number rc120');
  });
  it('a similar part number is not the part number', () => {
    expect(rank('tektro hd-m285 brake').some((c) => c.id === 'brake_m275' && c.strong)).toBe(false);
    expect(rank('shimano deore xt rd-m771 rear derailleur').some((c) => c.strong)).toBe(false);
  });
});

describe('model picks among candidates', () => {
  let server: Server, base = '';
  let answer: (body: any) => unknown = () => ({});
  const calls: string[] = [];
  beforeAll(async () => {
    server = createServer(async (req, res) => {
      let raw = ''; for await (const c of req) raw += c;
      const b = JSON.parse(raw);
      calls.push(b.response_format.json_schema.name);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer(b)) } }] }));
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }));

  const noDb = { query: async () => ({ rows: [] }) } as unknown as Db;
  const provider = () => openaiProvider({ model: 'm', baseUrl: base, apiKey: 'k', timeoutMs: 2000, vision: false, output: 'json' });
  const run = (text: string, extract = false) => runPipeline({ text }, noDb, provider(), [], memoryCatalog(POOL), { extract });

  it('an ambiguous listing: one short closed-choice call, and a pick skips extraction', async () => {
    calls.length = 0;
    answer = (b) => {
      expect(b.messages[1].content).toContain('c1: Giant Escape 3 frame');
      expect(b.response_format.json_schema.schema.properties.choice.enum).toEqual(['c1', 'none']);
      return { choice: 'c1', confidence: 0.8 };
    };
    const { suggestion } = await run('giant escape 3 frame');
    expect(suggestion.catalogPick).toEqual({ id: 'frame_escape3', by: 'model', confidence: 0.8 });
    expect(suggestion.catalogMatches[0]!.id).toBe('frame_escape3');
    expect(calls).toEqual(['select_catalog_part']);
  });
  it('a series name alone is never offered to the model (the eval trap qwen2.5:7b fell for)', async () => {
    calls.length = 0;
    answer = (b) => (b.response_format.json_schema.name === 'select_catalog_part' ? { choice: 'c1', confidence: 0.9 }
      : b.response_format.json_schema.name === 'classify_part' ? { partType: 'rear_derailleur', confidence: 0.9 }
      : { brand: 'Shimano', model: 'Deore', confidence: 0.6, specs: {} });
    const { suggestion } = await run('shimano deore rear mech 9 speed', true);
    expect(suggestion.catalogPick).toBeNull();
    expect(calls).not.toContain('select_catalog_part');
    expect(suggestion.catalogMatches[0]).toMatchObject({ id: 'rd_m591', identified: false }); // still shown to the reviewer
  });
  it('"none" with AI_EXTRACT off: the parser reading goes to review, no further model calls', async () => {
    calls.length = 0;
    answer = () => ({ choice: 'none', confidence: 0.9 });
    const { suggestion } = await run('giant escape 3 frame');
    expect(suggestion).toMatchObject({ catalogPick: null, partType: 'frame', recommendation: 'choose_variant' });
    expect(calls).toEqual(['select_catalog_part']);
  });
  it('"none" with AI_EXTRACT on falls through to classification and extraction', async () => {
    calls.length = 0;
    answer = (b) => (b.response_format.json_schema.name === 'select_catalog_part' ? { choice: 'none', confidence: 0.9 }
      : b.response_format.json_schema.name === 'classify_part' ? { partType: 'rear_derailleur', confidence: 0.9 }
      : { brand: 'Shimano', model: 'Deore', confidence: 0.6, specs: {} });
    const { suggestion } = await run('giant escape 3 frame', true);
    expect(suggestion.catalogPick).toBeNull();
    expect(calls).toEqual(['select_catalog_part', 'classify_part', 'record_part']);
  });
  it('a choice outside the candidates, or a low confidence, is no pick', async () => {
    answer = (b) => (b.response_format.json_schema.name === 'select_catalog_part' ? { choice: 'c9', confidence: 0.9 } : { partType: 'rear_derailleur', confidence: 0.9 });
    expect((await run('giant escape 3 frame')).suggestion.catalogPick).toBeNull();
    answer = (b) => (b.response_format.json_schema.name === 'select_catalog_part' ? { choice: 'c1', confidence: 0.3 } : { partType: 'frame', confidence: 0.9 });
    expect((await run('giant escape 3 frame')).suggestion.catalogPick).toBeNull();
  });
  it('a decisive match needs no model at all', async () => {
    calls.length = 0;
    const { suggestion } = await run('tyre 38-622');
    expect(suggestion.catalogPick).toMatchObject({ id: 'tire_38_622', by: 'retrieval' });
    expect(calls).toEqual([]);
  });
  it('AI_EXTRACT off and no candidate: no model call at all', async () => {
    calls.length = 0;
    const { suggestion } = await run('shimano deore xt rd-m771 rear derailleur');
    expect(calls).toEqual([]);
    expect(suggestion).toMatchObject({ partType: 'rear_derailleur', llm: { used: false } });
    expect(suggestion.specs).toMatchObject({ speeds: [9], actuation: 'SHIMANO_LEGACY' }); // the parser's reading
  });
  it('without a model, retrieval still proposes decisive matches', async () => {
    const { suggestion } = await runPipeline({ text: 'bb un300 68 x 113' }, noDb, null, [], memoryCatalog(POOL));
    expect(suggestion).toMatchObject({ partType: 'bottom_bracket', catalogPick: { id: 'bb_un300_68_113', by: 'retrieval' }, recommendation: 'link_existing' });
  });
});
