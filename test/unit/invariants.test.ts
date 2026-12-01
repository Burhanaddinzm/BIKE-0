/**
 * Invariants of the zero-fault promise, checked across every rule and the whole seed catalog.
 * These protect against regressions no single hand-written case would catch — including in rules
 * that don't exist yet: a new connection that treats missing data as a fit fails here automatically.
 */
import { describe, expect, it } from 'vitest';
import { checkBuild, type Assignments } from '../../src/domain/engine.js';
import { allowedSlots, isSlot, missingFields, partTypesForSlot, validateSpecs, type Specs } from '../../src/domain/partTypes.js';
import { CONNECTIONS, worst, type Verdict } from '../../src/domain/rules.js';
import { SEED_BIKES, SEED_PARTS } from '../../src/seed/catalog.js';

const parts = SEED_PARTS.map((p) => {
  const v = validateSpecs(p.partType, p.specs);
  if (!v.ok) throw new Error(`seed part ${p.key} invalid: ${JSON.stringify(v.errors)}`);
  return { ...p, specs: v.specs };
});
const byKey = new Map(parts.map((p) => [p.key, p]));

/** Leaf paths of a spec object ("rearAxle.olnMm", "chainrings", …). */
const leaves = (o: Specs, pre = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${pre}${k}.`) : [`${pre}${k}`]));
const without = (o: Specs, path: string): Specs => {
  const c = structuredClone(o);
  const ks = path.split('.');
  let x = c;
  ks.slice(0, -1).forEach((k) => (x = x[k]));
  delete x[ks.at(-1)!];
  return c;
};

/** Every (connection, a, b) combination the seed catalog can produce. */
const pairs = CONNECTIONS.flatMap((c) => {
  const side = (slot: typeof c.a) => parts.filter((p) => partTypesForSlot(slot).includes(p.partType) && allowedSlots(p.partType, p.specs).includes(slot));
  return side(c.a).flatMap((a) => side(c.b).map((b) => ({ c, a, b })));
});
const verdictOf = (c: (typeof CONNECTIONS)[number], a: Specs, b: Specs): Verdict => worst(c.rule(a, b).map((f) => f.verdict));

describe('zero-fault invariants', () => {
  it('covers a meaningful number of real part pairs', () => {
    expect(pairs.length).toBeGreaterThan(2000);
  });

  it('no rule says "fits" when it has no data at all', () => {
    const permissive = CONNECTIONS.filter((c) => verdictOf(c, {}, {}) === 'compatible').map((c) => c.id);
    expect(permissive, 'decide "not applicable" from known values only; return unknown(...) when the deciding field is missing').toEqual([]);
  });

  it('removing any single field never turns a non-fit into a fit', () => {
    const rank: Record<Verdict, number> = { compatible: 0, conditional: 1, unknown: 2, incompatible: 2 };
    const violations: string[] = [];
    for (const { c, a, b } of pairs) {
      const before = verdictOf(c, a.specs, b.specs);
      if (before === 'compatible') continue;
      for (const [side, part] of [['a', a], ['b', b]] as const) {
        for (const field of leaves(part.specs)) {
          const after = verdictOf(c, side === 'a' ? without(a.specs, field) : a.specs, side === 'b' ? without(b.specs, field) : b.specs);
          if (rank[after] < rank[before]) violations.push(`${c.id}: dropping ${part.key}.${field} turned ${before} into ${after} (${a.key} × ${b.key})`);
        }
      }
    }
    expect(violations.slice(0, 10)).toEqual([]);
  });

  it('every "fits with kit" names the kit, every finding explains itself', () => {
    const bad: string[] = [];
    for (const { c, a, b } of pairs) {
      for (const f of c.rule(a.specs, b.specs)) {
        if (!f.message?.trim()) bad.push(`${c.id} ${f.code}: empty message (${a.key} × ${b.key})`);
        if (f.verdict === 'conditional' && !f.requires?.length) bad.push(`${c.id} ${f.code}: conditional without requires (${a.key} × ${b.key})`);
      }
    }
    expect([...new Set(bad)].slice(0, 10)).toEqual([]);
  });

  it('rules are deterministic and do not mutate their inputs', () => {
    for (const { c, a, b } of pairs.slice(0, 600)) {
      const sa = JSON.stringify(a.specs), sb = JSON.stringify(b.specs);
      expect(JSON.stringify(c.rule(a.specs, b.specs))).toBe(JSON.stringify(c.rule(a.specs, b.specs)));
      expect(JSON.stringify(a.specs)).toBe(sa);
      expect(JSON.stringify(b.specs)).toBe(sb);
    }
  });
});

describe('seed catalog integrity', () => {
  it('every trusted seed part passes the completeness gate (or it could never be verified)', () => {
    const incomplete = parts.filter((p) => p.trust).map((p) => ({ key: p.key, missing: missingFields(p.partType, p.specs) })).filter((x) => x.missing.length);
    expect(incomplete).toEqual([]);
  });

  it('seed keys are unique and every bike references existing parts in legal slots', () => {
    expect(new Set(SEED_PARTS.map((p) => p.key)).size).toBe(SEED_PARTS.length);
    for (const b of SEED_BIKES) {
      for (const [slot, key] of Object.entries(b.components)) {
        const p = byKey.get(key);
        expect(p, `${b.model}: unknown part ${key}`).toBeDefined();
        expect(isSlot(slot), `${b.model}: unknown slot ${slot}`).toBe(true);
        expect(allowedSlots(p!.partType, p!.specs), `${b.model}: ${key} in ${slot}`).toContain(slot);
      }
    }
  });

  it('bike sources are links and every inferred value says what it is', () => {
    for (const b of SEED_BIKES) {
      for (const u of b.sources ?? []) expect(u, b.model).toMatch(/^https:\/\/\S+$/);
      for (const u of b.unverified ?? []) expect(u.trim().length, b.model).toBeGreaterThan(5);
      if (b.unverified?.length) expect(b.sources?.length, `${b.model}: inferred values without a source sheet`).toBeGreaterThan(0);
    }
  });

  it.each(SEED_BIKES.map((b) => [b.model, b] as const))('stock build is complete and buildable: %s', (_m, bike) => {
    const as: Assignments = {};
    for (const [slot, key] of Object.entries(bike.components)) {
      const p = byKey.get(key)!;
      as[slot as keyof Assignments] = { ref: key, partType: p.partType, specs: p.specs, verified: true, physical: false };
    }
    const r = checkBuild(as);
    expect(r.missingSlots).toEqual([]);
    expect(r.slotErrors).toEqual([]);
    const problems = [...r.connections, ...r.buildRules].filter((x) => x.verdict === 'incompatible' || x.verdict === 'unknown')
      .map((x) => `${'connection' in x ? x.connection : x.rule}: ${x.findings.filter((f) => f.verdict !== 'compatible').map((f) => f.message).join('; ')}`);
    expect(problems).toEqual([]);
  });
});
