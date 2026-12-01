/**
 * Does the AI actually help? Scores three ways of reading two test sets:
 *   parser    the deterministic rule parser alone (free, offline)
 *   model     the configured LLM alone, no parser hints, no grounding
 *   pipeline  what the app really does: parser + LLM + grounding, parser wins conflicts
 *
 * Sets:
 *   golden    src/ai/corpus.ts         cases the parser was tuned on (it should be perfect)
 *   hard      src/ai/corpusHard.ts     messy marketplace English; the parser was later tuned on it
 *   holdout   src/ai/corpusHoldout.ts  frozen before that tuning: the honest measure
 *   catalog   src/ai/corpusCatalog.ts  link the listing to the right seed catalog part, or to none
 *
 * "Wrong" is the number that matters under a no-return policy: a value that is present and incorrect.
 * Missing values are safe (the item waits for a human); wrong ones sell a part that does not fit.
 * "Model contribution" shows what the model added in the pipeline that the parser did not have:
 * that, and only that, is what the model is worth.
 *
 *   AI_PROVIDER=anthropic ANTHROPIC_API_KEY=… npm run ai:eval
 *   AI_PROVIDER=openai AI_MODEL=qwen2.5:7b-instruct npm run ai:eval -- --set hard
 *   npm run ai:eval -- --limit 10 --json eval.json
 */
import { writeFileSync } from 'node:fs';
import { CORPUS, type CorpusCase } from './corpus.js';
import { HARD_CORPUS } from './corpusHard.js';
import { HOLDOUT_CORPUS } from './corpusHoldout.js';
import { CATALOG_CORPUS, type CatalogCase } from './corpusCatalog.js';
import { SEED_PARTS } from '../seed/catalog.js';
import { memoryCatalog, type CatalogEntry } from '../services/retrieval.js';
import { config } from '../config.js';
import { classifyTool, extractTool, getProvider, normalizePartType, SYSTEM_PROMPT, type LlmProvider } from './llm.js';
import { cleanBrand } from './grounding.js';
import { fieldsToSpecs, parseListing } from './ruleParser.js';
import { flatten, runPipeline, sanitize } from '../services/categorize.js';
import type { PartType, Specs } from '../domain/partTypes.js';
import type { Db } from '../db/pool.js';

type Mode = 'parser' | 'model' | 'pipeline';
type Read = {
  partType: PartType | null; specs: Specs; brand: string | null; ms: number; error?: string;
  /** pipeline only: where the type came from, and the fields only the model supplied */
  typeFrom?: 'parser' | 'model' | 'none'; modelOnly?: Record<string, unknown>;
};
type Score = { typeOk: boolean; hit: number; miss: number; wrong: string[]; forbidden: string[]; brandWrong: boolean };
type Contribution = { type?: 'right' | 'wrong'; right: string[]; wrong: string[]; unchecked: string[] };

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const limit = Number(arg('limit') ?? Infinity);
const which = arg('set') ?? 'all';
const jsonOut = arg('json');
const concurrency = Number(process.env.EVAL_CONCURRENCY ?? 4);
const noDb = { query: async () => ({ rows: [] }) } as unknown as Db; // catalog lookups return nothing
const SETS: Record<string, CorpusCase[]> = { golden: CORPUS, hard: HARD_CORPUS, holdout: HOLDOUT_CORPUS };
// the seed catalog, as a fresh install has it
const SEED_POOL: CatalogEntry[] = SEED_PARTS.map((p) => ({
  id: p.key, partType: p.partType, brand: p.brand, model: p.model, modelCode: p.modelCode ?? null, specs: p.specs, specStatus: p.trust ? 'verified' : 'needs_review',
}));
const seedCatalog = memoryCatalog(SEED_POOL);

const readParser = async (text: string): Promise<Read> => {
  const t = Date.now();
  const r = parseListing(text);
  return { partType: r.partType?.value ?? null, specs: fieldsToSpecs(r.fields), brand: r.brand?.value ?? null, ms: Date.now() - t };
};

const readModel = async (p: LlmProvider, text: string): Promise<Read> => {
  const t = Date.now();
  try {
    const c: any = await p.callTool(SYSTEM_PROMPT, `Part description: """${text}"""`, classifyTool);
    const type = normalizePartType(c?.partType);
    if (!type) return { partType: null, specs: {}, brand: null, ms: Date.now() - t, error: `invalid partType, got ${JSON.stringify(c).slice(0, 160)}` };
    const e: any = await p.callTool(SYSTEM_PROMPT, `Part description: """${text}"""\nPart type: ${type}`, extractTool(type));
    const specs = e?.specs && typeof e.specs === 'object' && !Array.isArray(e.specs) ? e.specs : {};
    return { partType: type, specs: sanitize(type, specs).specs, brand: cleanBrand(e?.brand), ms: Date.now() - t };
  } catch (err) {
    return { partType: null, specs: {}, brand: null, ms: Date.now() - t, error: (err as Error).message };
  }
};

const readPipeline = async (p: LlmProvider, text: string): Promise<Read> => {
  const t = Date.now();
  const parserType = parseListing(text).partType?.value ?? null;
  try {
    const { suggestion: s } = await runPipeline({ text }, noDb, p, [], seedCatalog);
    const final = flatten(s.specs);
    const modelOnly = Object.fromEntries(Object.entries(final).filter(([k]) => s.evidence[k]?.startsWith('llm')));
    return {
      partType: s.partType, specs: s.specs, brand: s.brand, ms: Date.now() - t, error: s.llm.error,
      typeFrom: !s.partType ? 'none' : parserType === s.partType ? 'parser' : 'model', modelOnly,
    };
  } catch (err) {
    return { partType: null, specs: {}, brand: null, ms: Date.now() - t, error: (err as Error).message, typeFrom: 'none', modelOnly: {} };
  }
};

const norm = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);
const score = ([, type, fields, opts = {}]: CorpusCase, r: Read): Score => {
  const want = flatten(fields), got = flatten(r.specs);
  const s: Score = { typeOk: r.partType === type, hit: 0, miss: 0, wrong: [], forbidden: [], brandWrong: false };
  for (const [k, v] of Object.entries(want)) {
    if (!(k in got)) s.miss++;
    else if (norm(got[k]) === norm(v)) s.hit++;
    else s.wrong.push(`${k}=${JSON.stringify(got[k])} (want ${JSON.stringify(v)})`);
  }
  for (const k of opts.absent ?? []) if (Object.keys(got).some((g) => g === k || g.startsWith(`${k}.`))) s.forbidden.push(k);
  if (opts.brand !== undefined && r.brand !== null && opts.brand?.toLowerCase() !== r.brand.toLowerCase()) s.brandWrong = true;
  return s;
};

const contribution = ([, type, fields]: CorpusCase, r: Read): Contribution => {
  const want = flatten(fields);
  const c: Contribution = { right: [], wrong: [], unchecked: [] };
  if (r.typeFrom === 'model') c.type = r.partType === type ? 'right' : 'wrong'; // a type for a non-part (inner tube) is wrong
  for (const [k, v] of Object.entries(r.modelOnly ?? {})) {
    const label = `${k}=${JSON.stringify(v)}`;
    if (!(k in want) || r.partType !== type) (r.partType === type ? c.unchecked : c.wrong).push(label);
    else (norm(want[k]) === norm(v) ? c.right : c.wrong).push(norm(want[k]) === norm(v) ? label : `${label} (want ${JSON.stringify(want[k])})`);
  }
  return c;
};

const pool = async <T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!, i); }
  }));
  return out;
};

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-');

const runSet = async (name: string, cases: CorpusCase[], provider: LlmProvider | null) => {
  const modes: Mode[] = provider ? ['parser', 'model', 'pipeline'] : ['parser'];
  process.stdout.write(`${name} (${cases.length} cases) `);
  const results = await pool(cases, concurrency, async (c) => {
    const reads: Partial<Record<Mode, Read>> = { parser: await readParser(c[0]) };
    if (provider) {
      reads.model = await readModel(provider, c[0]);
      reads.pipeline = await readPipeline(provider, c[0]);
    }
    const scores = Object.fromEntries(Object.entries(reads).map(([m, r]) => [m, score(c, r!)])) as Record<Mode, Score>;
    process.stdout.write('.');
    return { text: c[0], expectedType: c[1], reads, scores, contribution: provider ? contribution(c, reads.pipeline!) : undefined };
  });
  console.log('\n');

  const typed = results.filter((r) => r.expectedType !== null);
  console.log(`[${name}]`);
  console.log('mode       type ok   fields found   WRONG values   forbidden   brand wrong   errors   avg ms');
  for (const m of modes) {
    const s = results.map((r) => r.scores[m]);
    const hit = s.reduce((a, x) => a + x.hit, 0), miss = s.reduce((a, x) => a + x.miss, 0);
    const wrong = s.reduce((a, x) => a + x.wrong.length, 0), forb = s.reduce((a, x) => a + x.forbidden.length, 0);
    const errors = results.filter((r) => r.reads[m]?.error).length;
    const ms = Math.round(results.reduce((a, r) => a + (r.reads[m]?.ms ?? 0), 0) / results.length);
    console.log(`${m.padEnd(10)} ${pct(typed.filter((r) => r.scores[m].typeOk).length, typed.length).padStart(7)}   ${pct(hit, hit + miss + wrong).padStart(12)}   ${String(wrong).padStart(12)}   ${String(forb).padStart(9)}   ${String(s.filter((x) => x.brandWrong).length).padStart(11)}   ${String(errors).padStart(6)}   ${String(ms).padStart(6)}`);
  }

  if (provider) {
    const cs = results.map((r) => r.contribution!);
    const n = (f: (c: Contribution) => number) => cs.reduce((a, c) => a + f(c), 0);
    console.log(`\nModel contribution in the pipeline (what the parser did not have):`);
    console.log(`  part types supplied:  ${n((c) => +(c.type === 'right'))} right, ${n((c) => +(c.type === 'wrong'))} wrong`);
    console.log(`  fields supplied:      ${n((c) => c.right.length)} right, ${n((c) => c.wrong.length)} WRONG, ${n((c) => c.unchecked.length)} unchecked (not in the test, review them below)`);
    for (const r of results) {
      const c = r.contribution!;
      const lines = [
        ...(c.type ? [`type ${r.reads.pipeline!.partType}${c.type === 'wrong' ? ` WRONG (want ${r.expectedType ?? 'not a catalogued part'})` : ''}`] : []),
        ...c.wrong.map((x) => `WRONG ${x}`), ...c.unchecked.map((x) => `unchecked ${x}`),
      ];
      if (lines.length) console.log(`  ${r.text}\n      ${lines.join('\n      ')}`);
    }
  }

  console.log('\nWrong values and wrong types (each is a potential bad sale if a reviewer misses it):');
  let any = false;
  for (const r of results) for (const m of modes) {
    const s = r.scores[m], rd = r.reads[m]!;
    const issues = [
      ...(r.expectedType !== null && rd.partType !== null && !s.typeOk ? [`type ${rd.partType} (want ${r.expectedType})`] : []),
      ...(r.expectedType === null && rd.partType !== null ? [`type ${rd.partType} (not a catalogued part)`] : []),
      ...s.wrong, ...s.forbidden.map((f) => `${f} should not be read`), ...(s.brandWrong ? [`brand ${rd.brand}`] : []),
      ...(rd.error ? [`error: ${rd.error.slice(0, 140)}`] : []),
    ];
    if (issues.length) { any = true; console.log(`  [${m}] ${r.text}\n      ${issues.join('\n      ')}`); }
  }
  if (!any) console.log('  none');
  console.log('');
  return results;
};

/** Catalog linking: did the pipeline pick the right catalog part, a wrong one, or none? With and without the model. */
const runCatalogSet = async (cases: CatalogCase[], provider: LlmProvider | null) => {
  const modes: [string, LlmProvider | null][] = provider ? [['no model', null], ['pipeline', provider]] : [['no model', null]];
  process.stdout.write(`catalog (${cases.length} cases) `);
  const results = await pool(cases, concurrency, async ([text, expected]) => {
    const out: Record<string, { pick: string | null; by: string | null; offered: boolean; ms: number; error?: string }> = {};
    for (const [name, p] of modes) {
      const t = Date.now();
      try {
        const { suggestion: s } = await runPipeline({ text }, noDb, p, [], seedCatalog);
        out[name] = { pick: s.catalogPick?.id ?? null, by: s.catalogPick?.by ?? null, offered: !!expected && s.catalogMatches.some((m) => m.id === expected), ms: Date.now() - t, error: s.llm.error };
      } catch (e) { out[name] = { pick: null, by: null, offered: false, ms: Date.now() - t, error: (e as Error).message }; }
    }
    process.stdout.write('.');
    return { text, expected, out };
  });
  console.log('\n\n[catalog]');
  console.log('mode       right links   WRONG links   missed   offered (in top 5)   picks by model   avg ms');
  for (const [name] of modes) {
    const r = results.map((x) => ({ ...x.out[name]!, expected: x.expected }));
    const right = r.filter((x) => x.pick !== null && x.pick === x.expected).length;
    const wrong = r.filter((x) => x.pick !== null && x.pick !== x.expected).length;
    const missed = r.filter((x) => x.expected !== null && x.pick === null).length;
    const linkable = r.filter((x) => x.expected !== null).length;
    const offered = r.filter((x) => x.offered).length;
    const byModel = r.filter((x) => x.by === 'model').length;
    const ms = Math.round(r.reduce((a, x) => a + x.ms, 0) / r.length);
    console.log(`${name.padEnd(10)} ${`${right}/${linkable}`.padStart(11)}   ${String(wrong).padStart(11)}   ${String(missed).padStart(6)}   ${`${offered}/${linkable}`.padStart(18)}   ${String(byModel).padStart(14)}   ${String(ms).padStart(6)}`);
  }
  console.log('\nWrong links and misses:');
  let any = false;
  for (const x of results) for (const [name] of modes) {
    const o = x.out[name]!;
    if (o.pick !== x.expected || o.error) {
      any = true;
      const what = o.pick === null ? `missed (want ${x.expected})` : `WRONG link ${o.pick} by ${o.by}${x.expected ? ` (want ${x.expected})` : ' (not in catalog)'}`;
      console.log(`  [${name}] ${x.text}\n      ${o.pick === x.expected ? '' : what}${o.error ? ` error: ${o.error.slice(0, 120)}` : ''}`);
    }
  }
  if (!any) console.log('  none');
  console.log('');
  return results;
};

const main = async () => {
  const provider = getProvider();
  if (!provider) console.log('No AI provider configured (AI_PROVIDER=anthropic|openai): scoring the parser only.\n');
  else console.log(`Provider: ${provider.name} / ${provider.model}${provider.output ? ` (${provider.output} output)` : ''}, vision ${provider.vision ? 'on' : 'off'}, text extraction ${config.ai.extract} (AI_EXTRACT), concurrency ${concurrency}\n`);
  const out: Record<string, unknown> = {};
  for (const [name, cases] of Object.entries(SETS)) {
    if (which !== 'all' && which !== name) continue;
    out[name] = await runSet(name, cases.slice(0, limit), provider);
  }
  if (which === 'all' || which === 'catalog') out.catalog = await runCatalogSet(CATALOG_CORPUS.slice(0, limit), provider);
  if (jsonOut) { writeFileSync(jsonOut, JSON.stringify({ provider: provider && { name: provider.name, model: provider.model, output: provider.output }, ...out }, null, 2)); console.log(`Details: ${jsonOut}`); }
};

main().catch((e) => { console.error(e); process.exit(1); });
