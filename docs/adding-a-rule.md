# Adding a compatibility rule

This walkthrough uses **rear shocks** for full-suspension frames, a rule that is already in the code. Read it as a worked example, compare the snippets with the files they come from, and apply the same steps to your own rule.

The first version of this rule had a mistake worth learning from: it read "no `rearShock` data" as "hardtail". Missing data is not an answer, so frames now state `rearSuspension` (`none` or `full`), and a frame that doesn't gets `unknown`. **Never infer "not applicable" from a missing field.**

A rule touches a handful of files, always in this order:

| Step | File | What you add |
|---|---|---|
| 1 | `src/domain/standards.ts` | Any new enumerated standard |
| 2 | `src/domain/partTypes.ts` | Spec fields, the part type, its slot, required fields |
| 3 | `src/domain/rules.ts` | The rule function and its connection; bump `RULES_VERSION` |
| 4 | `src/domain/engine.ts` | When the slot is required (and multi-part rules, if any) |
| 5 | `src/domain/interfaces.ts` | Graph ports, so parts sharing a standard link up |
| 6 | `test/unit/…` | Tests for every verdict |
| 7 | `web/src/components/` | Where the slot sits on the bike schematic |
| 8 | `src/ai/ruleParser.ts` | Optional: teach the parser to read these parts |

## 1. The standard

If the rule compares a value from a fixed set, declare it once so the API, the UI and the AI model all share it.

```ts
// src/domain/standards.ts
export const SHOCK_MOUNT = labelled<string>({ eyelet: 'Eyelet (both ends)', trunnion: 'Trunnion top, eyelet bottom' });
```

## 2. Specs, part type and slot

The frame describes what it **accepts**; the new part type describes what it **is**.

```ts
// src/domain/partTypes.ts — in SPEC_SCHEMAS.frame, next to geometry:
rearSuspension: z.enum(['none', 'full']).optional(), // hardtail/rigid, or full suspension. Missing = unknown, never "hardtail".
rearShock: z.object({ eyeToEyeMm: mm, strokeMm: mm, mount: strIn(S.SHOCK_MOUNT), hardware: z.string().optional() }).strict().optional(),

// …and a new entry in SPEC_SCHEMAS:
rear_shock: z.object({
  eyeToEyeMm: mm.optional(),
  strokeMm: mm.optional(),
  mount: strIn(S.SHOCK_MOUNT).optional(),
  hardware: z.string().optional(), // e.g. "22.2x8" bushing width x bolt
}).strict(),
```

Add `'rear_shock'` to `SLOTS`. A part type whose name equals its slot needs nothing in `allowedSlots`; the default case covers it.

Then the completeness gate. These fields must be known before a catalog part can be verified:

```ts
// REQUIRED_FIELDS
rear_shock: ['eyeToEyeMm', 'strokeMm', 'mount'],
```

Fields that are only needed sometimes go in `conditionalRequired`: a frame needs its `rearShock` fields only when `rearSuspension` is `full`. Physical checks for used parts (measure the eye-to-eye, say) go in `MEASUREMENT_RULES`.

## 3. The rule

A rule takes the specs of the two parts and returns findings. The verdict is the worst finding.

```ts
// src/domain/rules.ts
const frameShock: RuleFn = (frame, shock) => {
  if (frame.rearSuspension === 'none') return [bad('SHOCK', 'Hardtail or rigid frame: no rear shock mount')];
  if (frame.rearSuspension !== 'full') return [unknown('SHOCK', 'Missing data: frame.rearSuspension (hardtail or full suspension?)')];
  const n = need('SHOCK', [
    [frame, 'rearShock.eyeToEyeMm', 'frame'], [frame, 'rearShock.strokeMm', 'frame'], [frame, 'rearShock.mount', 'frame'],
    [shock, 'eyeToEyeMm', 'shock'], [shock, 'strokeMm', 'shock'], [shock, 'mount', 'shock'],
  ]);
  if (n) return [n];                                    // missing data → unknown, never a fit
  const f = frame.rearShock;
  const out: Finding[] = [];
  if (f.mount !== shock.mount) out.push(bad('SHOCK_MOUNT', `Frame takes ${f.mount}, shock is ${shock.mount}`));
  if (!eq(f.eyeToEyeMm, shock.eyeToEyeMm)) out.push(bad('SHOCK_LENGTH', `Frame needs ${f.eyeToEyeMm}mm eye-to-eye, shock is ${shock.eyeToEyeMm}mm`));
  if (shock.strokeMm > f.strokeMm) out.push(bad('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm exceeds frame max ${f.strokeMm}mm, tyre or linkage contact`));
  else if (shock.strokeMm < f.strokeMm) out.push(cond('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm vs frame ${f.strokeMm}mm, less rear travel`, ['customer acceptance of reduced travel']));
  if (!f.hardware || f.hardware !== shock.hardware) out.push(cond('SHOCK_HARDWARE', `Mounting hardware: frame takes ${f.hardware ?? 'an unknown size'}, shock comes with ${shock.hardware ?? 'an unknown size'}`, [`mounting hardware kit ${f.hardware ?? '(measure bushing width and bolt on the frame)'}`]));
  return out.length ? out : [ok('SHOCK', `${shock.eyeToEyeMm}x${shock.strokeMm} ${shock.mount}`)];
};
```

The helpers:

| Helper | Use for |
|---|---|
| `ok(code, message)` | It fits as-is |
| `cond(code, message, requires[])` | It fits only with something extra: an adapter, shim, spacer or bench-tuning. `requires` is what the shop must sell alongside |
| `bad(code, message)` | It does not fit |
| `need(code, [[obj, path, who], …])` | Returns an `unknown` finding if any path is missing, else `null` |
| `unknown(code, message)` | The same by hand, for a case `need` can't express. Start the message with `Missing data:` and name the field |
| `eq(a, b)` | Millimetre comparison with float tolerance |

Return an empty list (`[]`) only when you **know** there is nothing to compare, such as a coaster-arm check on a wheel that states it has no coaster brake. The API marks that result `applies: false` and the UI says *Nothing to check*, never *Fits*.

Ask one more question before you move on: **with these two parts in hand, is there anything on either side that already rules the pair out?** "The axle matches" is not enough if the wheel is the wrong size, or has no way to brake on that frame.

Register the connection and bump the version:

```ts
// CONNECTIONS
{ id: 'frame-rear_shock', a: 'frame', b: 'rear_shock', rule: frameShock, label: 'Rear shock' },

export const RULES_VERSION = 10; // one more than it was: every deployment rebuilds its graph on boot
```

Messages are shown to shop staff and customers, so write them like a mechanic would say them, with the numbers and without abbreviations ("front derailleur", not "FD"). Standard codes such as `HOLLOWTECH_II` and sizes such as `BSD 622` can stay: Simple view translates them.

## 4. When the slot is required

```ts
// src/domain/engine.ts, in requiredSlots
if (as.frame?.specs.rearSuspension === 'full' || as.frame?.specs.rearShock) add('rear_shock');
```

A frame that states neither leaves the build *data missing*; the small `rear-suspension` build rule says so.

A rule that needs **three or more parts** (derailleur wrap capacity needs derailleur + cassette + crank) is a `BUILD_RULES` entry instead of a connection. See `rd-capacity` and `chainline` for the pattern.

## 5. Graph ports

Parts that mate should emit the **same** port, so "every part on this standard" is one indexed lookup:

```ts
// src/domain/interfaces.ts, in derivePorts
const shockPort = (s: Specs) => p('rear_shock', `${s.mount}:${s.eyeToEyeMm}x${s.strokeMm}`, `${s.eyeToEyeMm} x ${s.strokeMm}mm, ${s.mount}`);

case 'rear_shock':
  if (s.eyeToEyeMm && s.strokeMm && s.mount) push(shockPort(s));
  break;
// …and the frame pushes shockPort(s.rearShock).
```

The last argument is the name people see under **Interfaces**. Build it in one helper for both sides: a test fails when the same node gets two names.

## 6. Tests

Cover every verdict, plus missing data:

```ts
// test/unit/shock.test.ts
import { describe, expect, it } from 'vitest';
import { checkPair, requiredSlots } from '../../src/domain/engine.js';
import { validateSpecs } from '../../src/domain/partTypes.js';

const v = (a: object, b: object) => checkPair('frame', a, 'rear_shock', b).map((r) => r.verdict);
const frame = { rearSuspension: 'full', rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' } };

describe('rear shock', () => {
  it('matches length, stroke, mount and hardware', () => {
    const shock = { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' };
    expect(v(frame, shock)).toEqual(['compatible']);
    expect(v(frame, { ...shock, hardware: undefined })).toEqual(['conditional']); // sell the hardware kit with it
    expect(v(frame, { ...shock, strokeMm: 50 })).toEqual(['conditional']);
    expect(v(frame, { ...shock, strokeMm: 60 })).toEqual(['incompatible']);
    expect(v(frame, { eyeToEyeMm: 230, strokeMm: 55, mount: 'eyelet' })).toEqual(['incompatible']);
    expect(v({ rearSuspension: 'none' }, { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' })).toEqual(['incompatible']);
    expect(v({}, { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' })).toEqual(['unknown']); // hardtail or not?
    expect(v(frame, { eyeToEyeMm: 210 })).toEqual(['unknown']);
  });
  it('is required on full-suspension frames only', () => {
    const f = validateSpecs('frame', frame);
    if (!f.ok) throw new Error('invalid');
    expect(requiredSlots({ frame: { ref: 'f', partType: 'frame', specs: f.specs, verified: true, physical: false } })).toContain('rear_shock');
    expect(requiredSlots({})).not.toContain('rear_shock');
  });
});
```

Run `npm run test:unit` for fast feedback, then `npm test` for everything.

Two suites check your rule without knowing about it:

* `test/unit/invariants.test.ts` runs it on every pair the seed catalog can form: it must not fit on no data, must not improve when a field goes missing, and must name every kit.
* `test/unit/fuzz.test.ts` does the same with thousands of made-up parts. If it finds a case, it prints the connection and the field. A run is repeatable; look harder with `FUZZ_RUNS=200000 FUZZ_SEED=42 npx vitest run test/unit/fuzz.test.ts`.

They only know the parts they are given, so add at least one of the new type to the seed catalog, or a made-up one to `test/fixtures/modernParts.ts`. A test fails if a part type or a connection has none.

## 7. The bike schematic

Give the slot a position on the bike and a place in the slot list:

```ts
// web/src/components/BikeMap.tsx, in P (SVG coordinates; the BB is at 372,338):
rear_shock: [330, 255],

// web/src/components/SlotBoard.tsx, in SLOT_ORDER, after 'frame':
'rear_shock',
```

If the slot is optional on most bikes, also add it to `OPTIONAL_UNLESS_USED` in `BikeMap.tsx`.

## 8. Part identification (optional)

Teach the parser to recognise these parts in intake descriptions: a `TYPE_KEYWORDS` entry such as `[/\brear shock\b/i, 'rear_shock']`, and extraction of `210x55`-style sizes. Add cases to the parser tests in `test/unit/extended.test.ts`.

## Before you open the PR

- [ ] `npm run typecheck` and `npm test` pass
- [ ] `RULES_VERSION` bumped
- [ ] Missing data gives `unknown`; adapters give `conditional` with `requires`; `[]` only when there is nothing to compare
- [ ] A longer fuzz run passes
- [ ] Sources linked in the PR for any real-world dimensions you encoded
