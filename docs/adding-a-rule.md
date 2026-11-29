# Adding a compatibility rule

This walkthrough adds **rear shocks** for full-suspension frames. That rule has since landed (#6, then the explicit `rearSuspension` field in rules v6), so read it as a worked example and apply the same steps to your own rule. Every snippet below was compiled and tested against the codebase; the shipped version in `src/domain/rules.ts` adds one lesson on top: **never infer "not applicable" from a missing field**. A frame without `rearShock` data is not necessarily a hardtail, so frames now state `rearSuspension` explicitly and an unknown value yields `unknown`.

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

Fields that are only needed sometimes go in `conditionalRequired`. Physical checks for used parts (measure the eye-to-eye, say) go in `MEASUREMENT_RULES`.

## 3. The rule

A rule takes the specs of the two parts and returns findings. The verdict is the worst finding.

```ts
// src/domain/rules.ts
const frameShock: RuleFn = (frame, shock) => {
  if (!frame.rearShock) return [bad('SHOCK', 'Frame has no rear shock mount (hardtail)')];
  const n = need('SHOCK', [[shock, 'eyeToEyeMm', 'shock'], [shock, 'strokeMm', 'shock'], [shock, 'mount', 'shock']]);
  if (n) return [n];                                    // missing data → unknown, never a fit
  const f = frame.rearShock;
  const out: Finding[] = [];
  if (f.mount !== shock.mount) out.push(bad('SHOCK_MOUNT', `Frame takes ${f.mount}, shock is ${shock.mount}`));
  if (!eq(f.eyeToEyeMm, shock.eyeToEyeMm)) out.push(bad('SHOCK_LENGTH', `Frame needs ${f.eyeToEyeMm}mm eye-to-eye, shock is ${shock.eyeToEyeMm}mm`));
  if (shock.strokeMm > f.strokeMm) out.push(bad('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm exceeds frame max ${f.strokeMm}mm — tyre or linkage contact`));
  else if (shock.strokeMm < f.strokeMm) out.push(cond('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm vs frame ${f.strokeMm}mm — less rear travel`, ['customer acceptance of reduced travel']));
  if (f.hardware && shock.hardware && f.hardware !== shock.hardware) out.push(cond('SHOCK_HARDWARE', `Frame hardware ${f.hardware}, shock ${shock.hardware}`, [`mounting hardware kit ${f.hardware}`]));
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
| `eq(a, b)` | Millimetre comparison with float tolerance |

Register the connection and bump the version:

```ts
// CONNECTIONS
{ id: 'frame-rear_shock', a: 'frame', b: 'rear_shock', rule: frameShock, label: 'Rear shock' },

export const RULES_VERSION = 4; // was 3 — every deployment rebuilds its graph on boot
```

Messages are shown to shop staff and customers, so write them like a mechanic would say them, with the numbers.

## 4. When the slot is required

```ts
// src/domain/engine.ts, in requiredSlots
if (as.frame?.specs.rearShock) add('rear_shock');
```

A rule that needs **three or more parts** (derailleur wrap capacity needs derailleur + cassette + crank) is a `BUILD_RULES` entry instead of a connection. See `rd-capacity` and `chainline` for the pattern.

## 5. Graph ports

Parts that mate should emit the **same** port, so "every part on this standard" is one indexed lookup:

```ts
// src/domain/interfaces.ts, in derivePorts
case 'rear_shock':
  if (s.eyeToEyeMm && s.strokeMm && s.mount) push(p('rear_shock', `${s.mount}:${s.eyeToEyeMm}x${s.strokeMm}`));
  break;
// …and the frame emits the same value from frame.rearShock.
```

## 6. Tests

Cover every verdict, plus missing data:

```ts
// test/unit/shock.test.ts
import { describe, expect, it } from 'vitest';
import { checkPair, requiredSlots } from '../../src/domain/engine.js';
import { validateSpecs } from '../../src/domain/partTypes.js';

const v = (a: object, b: object) => checkPair('frame', a, 'rear_shock', b).map((r) => r.verdict);
const frame = { rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' } };

describe('rear shock', () => {
  it('matches length, stroke and mount', () => {
    expect(v(frame, { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' })).toEqual(['compatible']);
    expect(v(frame, { eyeToEyeMm: 210, strokeMm: 50, mount: 'trunnion' })).toEqual(['conditional']);
    expect(v(frame, { eyeToEyeMm: 210, strokeMm: 60, mount: 'trunnion' })).toEqual(['incompatible']);
    expect(v(frame, { eyeToEyeMm: 230, strokeMm: 55, mount: 'eyelet' })).toEqual(['incompatible']);
    expect(v({}, { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' })).toEqual(['incompatible']);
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
- [ ] Missing data gives `unknown`; adapters give `conditional` with `requires`
- [ ] Sources linked in the PR for any real-world dimensions you encoded
