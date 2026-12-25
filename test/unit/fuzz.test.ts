/**
 * Fuzzing the rule engine. The invariants in invariants.test.ts hold for complete, known parts; these hold for parts
 * nobody has entered yet: known parts with random holes and values borrowed from other parts of their type.
 *
 * Same seed, same cases, so a failure here is repeatable. To look harder:
 *   FUZZ_RUNS=200000 FUZZ_SEED=42 npx vitest run test/unit/fuzz.test.ts
 */
import { describe, expect, it } from 'vitest';
import { checkBuild, type Assignments } from '../../src/domain/engine.js';
import { allowedSlots, partTypesForSlot, SLOTS, validateSpecs, type PartType, type Slot, type Specs } from '../../src/domain/partTypes.js';
import { CONNECTIONS, worst, type Finding, type Verdict } from '../../src/domain/rules.js';
import { SEED_PARTS } from '../../src/seed/catalog.js';
import { MODERN_PARTS } from '../fixtures/modernParts.js';

const RUNS = Number(process.env.FUZZ_RUNS ?? 6000);
const START = Number(process.env.FUZZ_SEED ?? 1);

/** mulberry32: small, seedable, long enough period. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const leaves = (o: Specs, pre = ''): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${pre}${k}.`) : [[`${pre}${k}`, v] as [string, unknown]]));
const drop = (o: Specs, path: string): Specs => {
  const c = structuredClone(o);
  const ks = path.split('.');
  const parent = ks.slice(0, -1).reduce<any>((x, k) => x?.[k], c);
  if (parent) delete parent[ks.at(-1)!];
  return c;
};
const put = (o: Specs, path: string, v: unknown): Specs => {
  const c = structuredClone(o);
  const ks = path.split('.');
  ks.slice(0, -1).reduce<any>((x, k) => (x[k] ??= {}), c)[ks.at(-1)!] = structuredClone(v);
  return c;
};

const byType = new Map<PartType, Specs[]>();
for (const p of [...SEED_PARTS, ...MODERN_PARTS]) byType.set(p.partType, [...(byType.get(p.partType) ?? []), p.specs]);
/** Per type and field, every different value seen: a rare one ("hookless") is borrowed as often as a common one. */
const valuesOf = new Map([...byType].map(([t, all]) => {
  const fields = new Map<string, Map<string, unknown>>();
  for (const [k, v] of all.flatMap((s) => leaves(s))) fields.set(k, (fields.get(k) ?? new Map()).set(JSON.stringify(v), v));
  return [t, [...fields].map(([k, vs]): [string, unknown[]] => [k, [...vs.values()]])] as const;
}));

/** Specs that pass the schema, as anything stored in the catalog does. Null when this throw of the dice does not. */
const generate = (rnd: () => number, type: PartType, borrow: boolean): Specs | null => {
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  let s = pick(byType.get(type)!);
  if (borrow) for (let i = Math.floor(rnd() * 5); i > 0; i--) { const [k, vs] = pick(valuesOf.get(type)!); s = put(s, k, pick(vs)); }
  for (let i = Math.floor(rnd() * 3); i > 0; i--) { const ls = leaves(s); if (ls.length) s = drop(s, pick(ls)[0]); }
  const v = validateSpecs(type, s);
  return v.ok ? v.specs : null;
};

const RANK: Record<Verdict, number> = { compatible: 0, conditional: 1, unknown: 2, incompatible: 2 };
const verdict = (f: Finding[] | undefined) => worst((f ?? []).map((x) => x.verdict));
const words = (f: Finding) => [f.message, ...(f.requires ?? [])].join(' | ');
const VAGUE = /\?mm|\?V|undefined|null|NaN|\[object/;

/**
 * Fields whose absence is allowed to change the answer for the better:
 *  - hubGearing is worked out from the freehub, and brakeActuation from the brake type, when missing (normalizeSpecs);
 *  - a frame that does not state its chainline gets the usual one for its rear spacing (derivedChainline), and says so;
 *  - a crank without recommended spindle lengths is "have a mechanic check the chainline", not a refusal;
 *  - a frame that does not state its biggest chainring: hardly any maker publishes it, so it is a known limit (README);
 *  - a catalog fork without a steerer length is a new one, still uncut. A used fork has to be measured.
 */
const ALLOWED = new Set(['wheel.hubGearing', 'brake.brakeActuation', 'frame.chainlineMm', 'crankset.recommendedSpindleLengthsMm', 'frame.maxChainringTeeth', 'fork.steerer.lengthMm']);

describe(`fuzz (${RUNS} runs, seed ${START})`, () => {
  it('pairs: no crash, no vague wording, a kit for every "fits with kit", and less data never means a better answer', () => {
    const rnd = random(START);
    const problems = new Set<string>();
    let checked = 0;
    for (let i = 0; i < RUNS; i++) {
      const c = CONNECTIONS[i % CONNECTIONS.length]!; // each of them equally often
      const side = (slot: Slot) => {
        const types = partTypesForSlot(slot).filter((t) => byType.has(t));
        const type = types[Math.floor(rnd() * types.length)];
        const specs = type && generate(rnd, type, true);
        return type && specs && allowedSlots(type, specs).includes(slot) ? { type, specs } : null;
      };
      const a = side(c.a), b = side(c.b);
      if (!a || !b) continue;
      checked++;
      const found = c.rule(a.specs, b.specs);
      for (const f of found) {
        if (VAGUE.test(words(f))) problems.add(`${c.id} ${f.code} is vague: ${words(f)}`);
        if (f.verdict === 'conditional' && !f.requires?.length) problems.add(`${c.id} ${f.code}: "fits with kit" without a kit`);
      }
      const before = verdict(found);
      if (before === 'compatible') continue;
      for (const [me, isA] of [[a, true], [b, false]] as const) {
        for (const [field] of leaves(me.specs)) {
          if (ALLOWED.has(`${me.type}.${field}`)) continue;
          const v = validateSpecs(me.type, drop(me.specs, field));
          if (!v.ok) continue; // the schema refuses this hole, so it cannot be stored
          const after = verdict(isA ? c.rule(v.specs, b.specs) : c.rule(a.specs, v.specs));
          if (RANK[after] < RANK[before]) problems.add(`${c.id}: without ${me.type}.${field}, "${before}" becomes "${after}"`);
        }
      }
    }
    expect(checked).toBeGreaterThan(RUNS / 4);
    expect([...problems].slice(0, 20)).toEqual([]);
  }, 600_000);

  it('whole builds: the same for the rules that look at several parts at once', () => {
    const rnd = random(START + 1);
    const problems = new Set<string>();
    for (let i = 0; i < RUNS / 10; i++) {
      const as: Assignments = {};
      for (const slot of SLOTS) {
        if (rnd() < 0.3) continue;
        const types = partTypesForSlot(slot).filter((t) => byType.has(t));
        const type = types[Math.floor(rnd() * types.length)];
        const specs = type && generate(rnd, type, false);
        if (type && specs && allowedSlots(type, specs).includes(slot)) as[slot] = { ref: slot, partType: type, specs, verified: true, physical: rnd() < 0.5 };
      }
      const report = checkBuild(as);
      const before = new Map(report.buildRules.map((r) => [r.rule, r]));
      for (const r of report.buildRules) for (const f of r.findings) if (VAGUE.test(words(f))) problems.add(`${r.rule} ${f.code} is vague: ${words(f)}`);
      for (const [slot, part] of Object.entries(as) as [Slot, NonNullable<Assignments[Slot]>][]) {
        for (const [field] of leaves(part.specs)) {
          if (ALLOWED.has(`${part.partType}.${field}`)) continue;
          const v = validateSpecs(part.partType, drop(part.specs, field));
          if (!v.ok) continue;
          const after = new Map(checkBuild({ ...as, [slot]: { ...part, specs: v.specs } }).buildRules.map((r) => [r.rule, r]));
          for (const [rule, r] of before) {
            const now = after.get(rule)?.verdict ?? 'compatible';
            if (RANK[now] < RANK[r.verdict]) problems.add(`${rule}: without ${slot}.${field}, "${r.verdict}" becomes "${after.has(rule) ? now : 'not checked'}"`);
          }
        }
      }
    }
    expect([...problems].slice(0, 20)).toEqual([]);
  }, 600_000);
});
