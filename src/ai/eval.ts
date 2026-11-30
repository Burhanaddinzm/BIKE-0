/**
 * Does the AI actually help? Scores three ways of reading the golden corpus (src/ai/corpus.ts):
 *   parser    the deterministic rule parser alone (free, offline)
 *   model     the configured LLM alone, no parser hints
 *   pipeline  what the app really does: parser + LLM, parser wins conflicts
 *
 * "Wrong" is the number that matters under a no-return policy: a value that is present and incorrect.
 * Missing values are safe (the item waits for a human); wrong ones sell a part that does not fit.
 *
 *   AI_PROVIDER=anthropic ANTHROPIC_API_KEY=… npm run ai:eval
 *   AI_PROVIDER=openai AI_MODEL=qwen2.5:7b-instruct npm run ai:eval -- --limit 20
 *   npm run ai:eval -- --json eval.json
 */
import { writeFileSync } from 'node:fs';
import { CORPUS, type CorpusCase } from './corpus.js';
import { classifyTool, extractTool, getProvider, normalizePartType, SYSTEM_PROMPT, type LlmProvider } from './llm.js';
import { cleanBrand } from './grounding.js';
import { fieldsToSpecs, parseListing } from './ruleParser.js';
import { flatten, runPipeline, sanitize } from '../services/categorize.js';
import type { PartType, Specs } from '../domain/partTypes.js';
import type { Db } from '../db/pool.js';

type Mode = 'parser' | 'model' | 'pipeline';
type Read = { partType: PartType | null; specs: Specs; brand: string | null; ms: number; error?: string };
type Score = { typeOk: boolean; hit: number; miss: number; wrong: string[]; forbidden: string[]; brandWrong: boolean };

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const limit = Number(arg('limit') ?? CORPUS.length);
const jsonOut = arg('json');
const concurrency = Number(process.env.EVAL_CONCURRENCY ?? 4);
const noDb = { query: async () => ({ rows: [] }) } as unknown as Db; // catalog lookups return nothing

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
  try {
    const { suggestion: s } = await runPipeline({ text }, noDb, p);
    return { partType: s.partType, specs: s.specs, brand: s.brand, ms: Date.now() - t, error: s.llm.error };
  } catch (err) {
    return { partType: null, specs: {}, brand: null, ms: Date.now() - t, error: (err as Error).message };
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

const pool = async <T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!, i); }
  }));
  return out;
};

const main = async () => {
  const provider = getProvider();
  const cases = CORPUS.slice(0, limit);
  const modes: Mode[] = provider ? ['parser', 'model', 'pipeline'] : ['parser'];
  if (!provider) console.log('No AI provider configured (AI_PROVIDER=anthropic|openai): scoring the parser only.\n');
  else console.log(`Provider: ${provider.name} / ${provider.model}${provider.output ? ` (${provider.output} output)` : ''}, vision ${provider.vision ? 'on' : 'off'}, ${cases.length} cases, concurrency ${concurrency}\n`);

  const results = await pool(cases, concurrency, async (c) => {
    const reads: Partial<Record<Mode, Read>> = { parser: await readParser(c[0]) };
    if (provider) {
      reads.model = await readModel(provider, c[0]);
      reads.pipeline = await readPipeline(provider, c[0]);
    }
    const scores = Object.fromEntries(Object.entries(reads).map(([m, r]) => [m, score(c, r!)])) as Record<Mode, Score>;
    process.stdout.write('.');
    return { text: c[0], expectedType: c[1], reads, scores };
  });
  console.log('\n');

  const typed = results.filter((r) => r.expectedType !== null);
  const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-');
  console.log('mode       type ok   fields found   WRONG values   forbidden   brand wrong   errors   avg ms');
  for (const m of modes) {
    const s = results.map((r) => r.scores[m]);
    const hit = s.reduce((a, x) => a + x.hit, 0), miss = s.reduce((a, x) => a + x.miss, 0);
    const wrong = s.reduce((a, x) => a + x.wrong.length, 0), forb = s.reduce((a, x) => a + x.forbidden.length, 0);
    const errors = results.filter((r) => r.reads[m]?.error).length;
    const ms = Math.round(results.reduce((a, r) => a + (r.reads[m]?.ms ?? 0), 0) / results.length);
    console.log(`${m.padEnd(10)} ${pct(typed.filter((r) => r.scores[m].typeOk).length, typed.length).padStart(7)}   ${pct(hit, hit + miss + wrong).padStart(12)}   ${String(wrong).padStart(12)}   ${String(forb).padStart(9)}   ${String(s.filter((x) => x.brandWrong).length).padStart(11)}   ${String(errors).padStart(6)}   ${String(ms).padStart(6)}`);
  }

  console.log('\nWrong values and wrong types (each is a potential bad sale if a reviewer misses it):');
  let any = false;
  for (const r of results) for (const m of modes) {
    const s = r.scores[m], rd = r.reads[m]!;
    const issues = [
      ...(r.expectedType !== null && !s.typeOk ? [`type ${rd.partType ?? 'none'} (want ${r.expectedType})`] : []),
      ...s.wrong, ...s.forbidden.map((f) => `${f} should not be read`), ...(s.brandWrong ? [`brand ${rd.brand}`] : []),
      ...(rd.error ? [`error: ${rd.error.slice(0, 120)}`] : []),
    ];
    if (issues.length) { any = true; console.log(`  [${m}] ${r.text}\n      ${issues.join('\n      ')}`); }
  }
  if (!any) console.log('  none');

  if (jsonOut) { writeFileSync(jsonOut, JSON.stringify({ provider: provider && { name: provider.name, model: provider.model }, results }, null, 2)); console.log(`\nDetails: ${jsonOut}`); }
};

main().catch((e) => { console.error(e); process.exit(1); });
