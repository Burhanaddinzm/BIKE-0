import type { Db } from '../db/pool.js';
import type { ParseResult } from '../ai/ruleParser.js';
import { fieldsToSpecs } from '../ai/ruleParser.js';
import type { PartType, Specs } from '../domain/partTypes.js';

/**
 * Catalog retrieval: find the existing catalog parts a messy listing most likely is.
 *
 * Linking to an existing (ideally verified) catalog part is the zero-fault path: every spec then comes
 * from a record a human checked, not from parsing or generation. Two kinds of evidence:
 *   - identity: part number, brand, distinctive model words ("Deore", "Marathon")       → branded parts
 *   - specs:    the listing states every spec that tells this part apart from its siblings → generic parts
 *                 ("seatpost 27.2" IS the generic 27.2mm seatpost; "180 rotor 6-bolt" IS the 180mm 6-bolt rotor)
 * A candidate that contradicts anything the parser read (other brand, other part type, other speeds,
 * other diameter) is never offered.
 */

export type CatalogEntry = {
  id: string; partType: PartType; brand: string; model: string; modelCode: string | null; specs: Specs; specStatus: string;
};
/**
 * identified: the listing names this exact part: a part or model number, or EVERY word and number of the
 * catalog model name ("giant escape 3" names "Escape 3"; "shimano deore" does not name "Deore RD-M591 SGS",
 * whose cage variant it leaves open). Only identified candidates are offered to a model to pick from.
 */
export type Candidate = CatalogEntry & { score: number; strong: boolean; identified: boolean; missing: string[]; reasons: string[]; fullCode?: boolean };
/** Returns the pool to rank: every part of the type when it is known, otherwise the nearest by name. */
export type CatalogSource = (q: { text: string; partType: PartType | null }) => Promise<CatalogEntry[]>;

const GENERIC = 'generic';
const STOP = new Set([
  'the', 'and', 'for', 'with', 'used', 'new', 'pair', 'set', 'kit', 'verify', 'model', 'speed', 'rear', 'front', 'left', 'right',
  'alloy', 'steel', 'black', 'silver', 'mm', 'inch', 'in', 'x', 'of', 'to', 'a',
  // part-type nouns say nothing about WHICH part it is
  'chain', 'tyre', 'tire', 'frame', 'fork', 'wheel', 'derailleur', 'cassette', 'seatpost', 'saddle', 'stem', 'rotor', 'brake', 'lever',
  'shifter', 'bar', 'handlebar', 'crank', 'crankset', 'headset', 'battery', 'display', 'caliper', 'bracket', 'bottom', 'freewheel', 'hub',
]);
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const stem = (t: string) => (t.length > 4 ? t.replace(/(?<![us])s$/, '') : t); // levers → lever; not nexus, altus, brass
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9.]+/).map(stem).filter((t) => t.length >= 2 && !STOP.has(t));

const flat = (o: Specs, p = ''): Record<string, unknown> =>
  Object.entries(o ?? {}).reduce<Record<string, unknown>>((a, [k, v]) =>
    v && typeof v === 'object' && !Array.isArray(v) ? { ...a, ...flat(v as Specs, `${p}${k}.`) } : { ...a, [`${p}${k}`]: v }, {});

/** Parsed value agrees with the catalog value. A parsed list must be covered by the catalog list ([7] fits a 6/7-speed part). */
const agrees = (parsed: unknown, catalog: unknown) => {
  if (Array.isArray(parsed) && Array.isArray(catalog)) return parsed.every((x) => catalog.some((y) => JSON.stringify(y) === JSON.stringify(x)));
  if (Array.isArray(catalog) && !Array.isArray(parsed)) return catalog.some((y) => JSON.stringify(y) === JSON.stringify(parsed));
  return JSON.stringify(parsed) === JSON.stringify(catalog);
};

export const rankCatalog = (q: { text: string; parsed: ParseResult; partType: PartType | null }, pool: CatalogEntry[], limit = 5): Candidate[] => {
  const text = q.text.toLowerCase();
  const qs = squash(text);
  const qTokens = new Set(tokens(text));
  const parsedSpecs = flat(fieldsToSpecs(q.parsed.fields));
  const parsedBrand = q.parsed.brand?.value.toLowerCase() ?? null;

  // Keys that tell parts of one type apart: the ones whose values differ within the pool.
  // Generic parts are told apart from other generic parts of the type, branded ones from all of the type.
  const distinguishing = new Map<string, string[]>();
  const keyOf = (e: CatalogEntry) => `${e.partType}:${e.brand.toLowerCase() === GENERIC ? 'g' : 'all'}`;
  for (const k of new Set(pool.map(keyOf))) {
    const [t, kind] = k.split(':');
    const vals = new Map<string, Set<string>>();
    for (const e of pool.filter((x) => x.partType === t && (kind === 'all' || x.brand.toLowerCase() === GENERIC))) {
      for (const [f, v] of Object.entries(flat(e.specs))) (vals.get(f) ?? vals.set(f, new Set()).get(f)!).add(JSON.stringify(v));
    }
    distinguishing.set(k, [...vals].filter(([, s]) => s.size > 1).map(([f]) => f));
  }

  const out: Candidate[] = [];
  for (const e of pool) {
    if (q.partType && e.partType !== q.partType) continue;
    const generic = e.brand.toLowerCase() === GENERIC;
    if (parsedBrand && !generic && e.brand.toLowerCase() !== parsedBrand) continue; // the listing names another brand
    const reasons: string[] = [];

    // contradictions exclude; agreements count
    const es = flat(e.specs);
    let contradiction = false;
    const agreed: string[] = [];
    for (const [k, v] of Object.entries(parsedSpecs)) {
      if (!(k in es)) continue;
      if (agrees(v, es[k])) agreed.push(k);
      else { contradiction = true; break; }
    }
    if (contradiction) continue;

    const full = e.modelCode ? squash(e.modelCode) : '';
    const code = !!full && ((full.length >= 4 && qs.includes(full)) || (full.length >= 2 && /\d/.test(full) && /[a-z]/.test(full) && qTokens.has(full))
      || (!!q.parsed.modelCode && squash(q.parsed.modelCode) === full));
    // a part number segment also counts: "m771" for RD-M771, "hg31" for CS-HG31-8
    const segment = !code && e.modelCode ? e.modelCode.split(/[-\s]+/).slice(e.modelCode.includes('-') ? 1 : 0).find((g) => /\d/.test(g) && /[a-z]/i.test(g) && g.length >= 3 && qTokens.has(squash(g))) : undefined;
    const coreHit = !!segment;
    if (code) reasons.push(`part number ${e.modelCode}`);
    else if (segment) reasons.push(`part number ${segment}`);
    // a model number inside the name: "rc120" for "Triban RC 120"
    const nameNumber = !code && !segment ? [...qTokens].find((t) => t.length >= 4 && /\d/.test(t) && /[a-z]/.test(t) && squash(e.model).includes(t)) : undefined;
    if (nameNumber) reasons.push(`model number ${nameNumber}`);

    const brandHit = !generic && (text.includes(e.brand.toLowerCase()) || parsedBrand === e.brand.toLowerCase());
    if (brandHit) reasons.push(`brand ${e.brand}`);

    // model words: the name without brand, numbers and part-number fragments (the part number is scored on its own)
    // the name without notes in brackets ("(verify model)", "(29\" sizes)") and without the part number
    const name = e.model.replace(/\([^)]*\)/g, ' ');
    const codeBits = new Set(tokens(e.modelCode ?? '').flatMap((t) => [t, ...t.split(/(?<=\D)(?=\d)/)]));
    const modelTokens = [...new Set(tokens(name))].filter((t) => !e.brand.toLowerCase().split(' ').includes(t) && !/\d/.test(t) && !codeBits.has(t));
    const nameNums = [...new Set(name.match(/\d+(?:\.\d+)?/g) ?? [])].filter((n) => !squash(e.modelCode ?? '').includes(n));
    const qNums = new Set(text.match(/\d+(?:\.\d+)?/g) ?? []);
    const hitTokens = modelTokens.filter((t) => qTokens.has(t));
    const tokenRatio = modelTokens.length ? hitTokens.length / modelTokens.length : 0;
    if (hitTokens.length) reasons.push(`words ${hitTokens.join(', ')}`);

    const dist = (distinguishing.get(keyOf(e)) ?? []).filter((k) => k in es);
    const covered = dist.filter((k) => agreed.includes(k));
    const specScore = dist.length ? covered.length / dist.length : 0;
    if (agreed.length) reasons.push(`specs agree: ${agreed.join(', ')}`);

    const score = Math.min(1, (code ? 0.6 : coreHit ? 0.45 : nameNumber ? 0.3 : 0) + (brandHit ? 0.15 : 0) + 0.3 * tokenRatio + (generic ? 0.6 : 0.3) * specScore);
    // strong = enough evidence to propose linking without a choice: a part number, or every spec that tells it
    // apart from its siblings. Brand + model words ("Shimano Deore") is a candidate, not strong: one series has
    // several variants (cage length, speeds) that a name does not separate.
    const strong = code || coreHit || (dist.length > 0 && covered.length === dist.length && (generic || brandHit));
    const missing = [...modelTokens.filter((t) => !qTokens.has(t)), ...nameNums.filter((n) => !qNums.has(n))];
    const identified = generic ? strong : code || coreHit || !!nameNumber || (modelTokens.length > 0 && missing.length === 0);
    if (score >= 0.25) out.push({ ...e, score: Math.round(score * 100) / 100, strong, identified, missing, reasons, fullCode: code });
  }
  // A full part number beats a shared segment: "SL-M315-8R" is not also "SL-M315-2L" because both contain M315.
  if (out.some((c) => c.fullCode)) for (const c of out) if (!c.fullCode && c.reasons.some((r) => r.startsWith('part number'))) c.strong = false;
  return out.sort((a, b) => Number(b.strong) - Number(a.strong) || b.score - a.score).slice(0, limit);
};

const toEntry = (r: any): CatalogEntry => ({
  id: r.id, partType: r.part_type, brand: r.brand, model: r.model, modelCode: r.model_code, specs: r.specs ?? {}, specStatus: r.spec_status,
});

/** Postgres source. With a known part type: all parts of that type. Without: nearest names by trigram distance (pg_trgm). */
export const dbCatalog = (db: Db): CatalogSource => async ({ text, partType }) => {
  if (partType) return (await db.query('select * from catalog_parts where part_type = $1 limit 2000', [partType])).rows.map(toEntry);
  try {
    return (await db.query(
      `select * from catalog_parts order by lower(brand || ' ' || model || ' ' || coalesce(model_code, '')) <-> lower($1) limit 200`, [text],
    )).rows.map(toEntry);
  } catch {
    return (await db.query('select * from catalog_parts limit 2000')).rows.map(toEntry); // pg_trgm unavailable
  }
};

/** In-memory source (tests, eval). */
export const memoryCatalog = (entries: CatalogEntry[]): CatalogSource => async ({ partType }) =>
  partType ? entries.filter((e) => e.partType === partType) : entries;
