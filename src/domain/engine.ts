import { allowedSlots, plainName, type PartType, type Slot, type Specs } from './partTypes.js';
import { SPINDLE_ON_BB } from './standards.js';
import { CONNECTIONS, hasMotorMount, worst, type Finding, type Verdict } from './rules.js';

export type BuildPart = {
  ref: string; // catalog part id or inventory item id
  partType: PartType;
  specs: Specs; // effective specs (catalog + measured overrides)
  verified: boolean; // catalog data verified AND (if physical) item verified
  physical: boolean; // a real inventory item vs a catalog/template entry
};
export type Assignments = Partial<Record<Slot, BuildPart>>;

/**
 * applies: false when there was nothing to check between these two parts (a bar-mounted shifter and the frame,
 * a derailleur and the hub it never touches). Its verdict is then `compatible` only in the sense of "no objection":
 * never show it as a fit.
 */
export type ConnectionResult = { connection: string; label: string; slots: [Slot, Slot]; verdict: Verdict; applies: boolean; findings: Finding[] };
export type BuildRuleResult = { rule: string; slots: Slot[]; verdict: Verdict; findings: Finding[] };

export const connectionResult = (c: (typeof CONNECTIONS)[number], a: Specs, b: Specs): ConnectionResult => {
  const findings = c.rule(a, b);
  return { connection: c.id, label: c.label, slots: [c.a, c.b], verdict: worst(findings.map((f) => f.verdict)), applies: findings.length > 0, findings };
};

/** Check two parts directly. Returns every connection defined between the two slots. */
export const checkPair = (slotA: Slot, a: Specs, slotB: Slot, b: Specs): ConnectionResult[] =>
  CONNECTIONS.flatMap((c) => {
    if (c.a === slotA && c.b === slotB) return [{ c, x: a, y: b }];
    if (c.a === slotB && c.b === slotA) return [{ c, x: b, y: a }];
    return [];
  }).map(({ c, x, y }) => connectionResult(c, x, y));

// ───────────────────────────── multi-part rules ─────────────────────────────

type BuildRule = { id: string; slots: Slot[]; run: (as: Assignments) => Finding[] | null };
const F = (verdict: Verdict, code: string, message: string, requires?: string[]): Finding => ({ verdict, code, message, ...(requires ? { requires } : {}) });

/** Design chainline implied by rear spacing when the frame does not state one. */
export const derivedChainline = (frame: Specs): number | null => {
  if (frame.chainlineMm != null) return frame.chainlineMm;
  const oln = frame.rearAxle?.olnMm;
  const table: Record<number, number> = { 120: 42, 126: 43.5, 130: 43.5, 132: 45, 135: 48.5, 142: 49.5, 148: 52, 157: 55 };
  return oln != null ? table[oln] ?? null : null;
};

const isDerailleurHub = (w?: BuildPart) => !w || w.specs.hubGearing === 'derailleur';

const BUILD_RULES: BuildRule[] = [
  {
    id: 'rd-capacity',
    slots: ['rear_derailleur', 'cassette', 'crankset'],
    run: ({ rear_derailleur: rd, cassette: cas, crankset: crank }) => {
      if (!rd || !cas || !crank || cas.specs.speeds === 1) return null;
      const { capacityTeeth } = rd.specs;
      const { minCog, maxCog } = cas.specs;
      const rings: number[] | undefined = crank.specs.chainrings;
      if (capacityTeeth == null || minCog == null || maxCog == null || !rings?.length) return [F('unknown', 'RD_CAPACITY', 'Missing data for derailleur capacity check')];
      const need = maxCog - minCog + (Math.max(...rings) - Math.min(...rings));
      return need <= capacityTeeth ? [F('compatible', 'RD_CAPACITY', `Needs ${need}T, derailleur wraps ${capacityTeeth}T`)] : [F('incompatible', 'RD_CAPACITY', `Drivetrain needs ${need}T capacity, derailleur wraps ${capacityTeeth}T`)];
    },
  },
  {
    /** Threadless: steerer vs head tube + stack + stem. Threaded: steerer length AND thread length vs head tube + headset. */
    id: 'steerer-length',
    slots: ['fork', 'frame', 'headset', 'stem'],
    run: ({ fork, frame, headset, stem }) => {
      if (!fork || !frame) return null;
      const s = fork.specs.steerer;
      const len = s?.lengthMm;
      if (len == null) return fork.physical ? [F('unknown', 'STEERER_LENGTH', 'Used fork: steerer length not measured')] : null;
      const ht = frame.specs.headTube?.lengthMm;
      if (ht == null) return [F('unknown', 'STEERER_LENGTH', 'Missing data: frame.headTube.lengthMm')];
      const hsStack = headset?.specs.stackMm ?? null;
      if (s.threaded) {
        if (hsStack == null) return [F('unknown', 'STEERER_LENGTH', 'Missing headset stack height (threaded)')];
        const out: Finding[] = [];
        const required = ht + hsStack;
        if (len < required - 1) out.push(F('incompatible', 'STEERER_LENGTH', `Threaded steerer ${len}mm, needs ${required}mm — locknut will not fully engage`));
        else if (len > required + 5) out.push(F('conditional', 'STEERER_LENGTH', `Threaded steerer ${len - required}mm too long`, ['extra headset spacers / washers (≤5mm per spacer) or cutting by a mechanic']));
        else out.push(F('compatible', 'STEERER_LENGTH', `Threaded steerer ${len}mm ≈ ${required}mm`));
        const tl = s.threadLengthMm, lower = headset?.specs.lowerStackMm;
        if (tl == null || lower == null) out.push(F('unknown', 'THREAD_LENGTH', 'Missing data: fork.steerer.threadLengthMm or headset.lowerStackMm'));
        else {
          const neededThreads = len - ht - lower;
          out.push(tl >= neededThreads ? F('compatible', 'THREAD_LENGTH', `Threads ${tl}mm reach the top cup (need ${neededThreads}mm)`) : F('incompatible', 'THREAD_LENGTH', `Threads ${tl}mm stop short of the top cup (need ${neededThreads}mm)`));
        }
        return out;
      }
      const stemStack = stem?.specs.stackHeightMm ?? null;
      if (hsStack == null || stemStack == null) return [F('unknown', 'STEERER_LENGTH', 'Missing headset stack or stem stack height')];
      const required = ht + hsStack + stemStack - 3; // steerer sits ~3mm below stem top
      if (len < required) return [F('incompatible', 'STEERER_LENGTH', `Steerer ${len}mm, needs ≥ ${required}mm`)];
      return [F('compatible', 'STEERER_LENGTH', `Steerer ${len}mm ≥ ${required}mm (${len - required}mm for spacers or cutting)`)];
    },
  },
  {
    /** Front chainline vs frame design (derailleur) or vs rear sprocket line (single / fixed / IGH). */
    id: 'chainline',
    slots: ['frame', 'crankset', 'bottom_bracket', 'wheel_rear', 'drive_unit'],
    run: ({ frame, crankset: crank, bottom_bracket: bb, wheel_rear: wheel, drive_unit: du }) => {
      if (!crank || (!frame && !wheel)) return null;
      if (wheel && !wheel.specs.hubGearing) return [F('unknown', 'CHAINLINE', 'Missing data: wheel.hubGearing')];
      // With a mid-drive the motor sets the chainline, whatever the crank was drawn for.
      let line: number | null = (du ?? crank).specs.chainlineMm ?? null;
      if (line == null) return [F('unknown', 'CHAINLINE', `Missing data: ${du ? 'drive_unit' : 'crankset'}.chainlineMm`)];
      if (!du && bb) {
        const rec: number[] | undefined = crank.specs.recommendedSpindleLengthsMm;
        if (rec?.length && bb.specs.spindleLengthMm != null) line += (bb.specs.spindleLengthMm - rec[0]!) / 2;
        else if (!crank.specs.spindleInterface) return [F('unknown', 'CHAINLINE', 'Missing data: crankset.spindleInterface')];
        else if (SPINDLE_ON_BB.has(crank.specs.spindleInterface)) {
          return rec?.length
            ? [F('unknown', 'CHAINLINE', 'Missing data: bottom_bracket.spindleLengthMm')]
            : [F('conditional', 'CHAINLINE', 'Crank has no recommended spindle length, so its chainline has to be measured', ['chainline check by mechanic'])];
        }
      }
      const r = Math.round(line * 10) / 10;
      if (!isDerailleurHub(wheel)) {
        const cog = wheel!.specs.cogChainlineMm;
        if (cog == null) return [F('unknown', 'CHAINLINE', 'Missing data: wheel.cogChainlineMm')];
        const d = Math.abs(r - cog);
        if (d <= 1.5) return [F('compatible', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm`)];
        if (d <= 3) return [F('conditional', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm (${d.toFixed(1)}mm off)`, ['sprocket spacer or another bottom bracket spindle to align them'])];
        return [F('incompatible', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm — ${d.toFixed(1)}mm off, chain will drop / wear fast`)];
      }
      if (!frame) return null;
      const target = derivedChainline(frame.specs);
      if (target == null) return [F('unknown', 'CHAINLINE', 'Missing data: frame chainline / rear spacing')];
      const src = frame.specs.chainlineMm != null ? 'frame' : `derived from ${frame.specs.rearAxle.olnMm}mm spacing`;
      const d = Math.abs(r - target);
      if (d <= 2.5) return [F('compatible', 'CHAINLINE', `Chainline ${r}mm vs ${target}mm (${src})`)];
      if (d <= 5) return [F('conditional', 'CHAINLINE', `Chainline ${r}mm vs ${target}mm (${src}) — noisy in the outer gears, front derailleur may need trimming`, ['accept the compromise, or change the bottom bracket spindle or chainring offset'])];
      return [F('incompatible', 'CHAINLINE', `Chainline ${r}mm vs ${target}mm (${src}) — Boost/non-Boost mismatch or wrong spindle`)];
    },
  },
  {
    /** Drivetrains without a derailleur need a way to tension the chain. */
    id: 'chain-tension',
    slots: ['frame', 'wheel_rear', 'rear_derailleur'],
    run: ({ frame, wheel_rear: wheel, rear_derailleur: rd }) => {
      if (!frame || !wheel || isDerailleurHub(wheel)) return null;
      const g = wheel.specs.hubGearing;
      if (!g) return [F('unknown', 'CHAIN_TENSION', 'Missing data: wheel.hubGearing')];
      if (rd && g !== 'fixed') return null; // derailleur-as-tensioner handled pairwise
      const d = frame.specs.rearDropout;
      if (!d) return [F('unknown', 'CHAIN_TENSION', 'Missing data: frame.rearDropout')];
      if (frame.specs.eccentricBb || ['horizontal', 'track', 'sliding', 'vertical_ebb'].includes(d)) return [F('compatible', 'CHAIN_TENSION', `Chain tensioned by ${frame.specs.eccentricBb ? 'an eccentric bottom bracket' : `${d} dropouts`}`)];
      if (g === 'fixed') return [F('incompatible', 'CHAIN_TENSION', 'Fixed gear on vertical dropouts: no safe way to tension the chain')];
      return [F('conditional', 'CHAIN_TENSION', `${g === 'internal' ? 'Internal gear' : 'Single-speed'} hub on vertical dropouts`, ['chain tensioner (or half-link chain for exact length)'])];
    },
  },
  {
    /** Unknown suspension type: we cannot say whether the build is complete without a rear shock. */
    id: 'rear-suspension',
    slots: ['frame', 'rear_shock'],
    run: ({ frame, rear_shock: shock }) => {
      if (!frame || shock || frame.specs.rearSuspension || frame.specs.rearShock) return null;
      return [F('unknown', 'REAR_SUSPENSION', 'Missing data: frame.rearSuspension, cannot tell whether this build needs a rear shock')];
    },
  },
  {
    /** All electrical parts on one system/voltage; exactly one motor; no BB with a mid-drive. */
    id: 'ebike-system',
    slots: ['drive_unit', 'battery', 'ebike_display', 'wheel_front', 'wheel_rear', 'bottom_bracket'],
    run: ({ drive_unit: du, battery, ebike_display: disp, wheel_front: wf, wheel_rear: wr, bottom_bracket: bb }) => {
      const hubs = [wf, wr].filter((w) => w?.specs.hubMotor) as BuildPart[];
      if (!du && !hubs.length && !battery && !disp) return null;
      const out: Finding[] = [];
      const motors = (du ? 1 : 0) + hubs.length;
      if (motors > 1) out.push(F('incompatible', 'EBIKE_MOTORS', `${motors} motors in one build`));
      if (motors === 0) out.push(F('incompatible', 'EBIKE_MOTORS', 'Battery/display without a motor'));
      if (du && bb) out.push(F('incompatible', 'EBIKE_BB', 'A mid-drive replaces the bottom bracket: remove it from the build'));
      const parts: [string, Specs][] = [
        ...(du ? [['drive_unit', du.specs] as [string, Specs]] : []),
        ...hubs.map((h): [string, Specs] => ['wheel.hubMotor', h.specs.hubMotor]),
        ...(battery ? [['battery', battery.specs] as [string, Specs]] : []),
        ...(disp ? [['display', disp.specs] as [string, Specs]] : []),
      ];
      // "36V motor, battery of unknown voltage" is not a consistent system. Displays have no voltage of their own.
      const missing = parts.flatMap(([who, p]) => [...(p.system ? [] : [`${who}.system`]), ...(p.voltage != null || who === 'display' ? [] : [`${who}.voltage`])]);
      if (missing.length) out.push(F('unknown', 'EBIKE_SYSTEM', `Missing data: ${missing.join(', ')}`));
      const volts = new Set(parts.map(([, p]) => p.voltage).filter((v) => v != null));
      if (volts.size > 1) out.push(F('incompatible', 'EBIKE_VOLTAGE', `Mixed voltages: ${[...volts].join('V / ')}V`));
      const systems = new Set(parts.map(([, p]) => p.system).filter((x) => x && x !== 'GENERIC'));
      if (systems.size > 1) out.push(F('incompatible', 'EBIKE_SYSTEM', `Mixed systems: ${[...systems].join(', ')}`));
      // A mid-drive has its own motor ↔ battery connection; a hub motor is part of the wheel, so it is judged here.
      const generic = hubs.length > 0 && battery && [hubs[0]!.specs.hubMotor.system, battery.specs.system];
      if (generic && systems.size === 1 && generic.includes('GENERIC')) out.push(F('conditional', 'EBIKE_SYSTEM', `Generic battery on ${[...systems][0]} system`, ['matching connector; BMS discharge ≥ controller current; bench test']));
      if (!out.length) out.push(F('compatible', 'EBIKE_SYSTEM', `${[...systems][0] ?? 'Generic'} ${[...volts][0]}V system consistent`));
      return out;
    },
  },
];

// ───────────────────────────── build checks ─────────────────────────────

const BASE_REQUIRED: Slot[] = [
  'frame', 'fork', 'headset', 'stem', 'handlebar', 'seatpost', 'saddle', 'crankset', 'chain',
  'wheel_front', 'wheel_rear', 'tire_front', 'tire_rear', 'brake_front', 'brake_rear', 'brake_lever_front', 'brake_lever_rear',
];
const isDisc = (p?: BuildPart) => p?.specs.brakeType === 'disc_mechanical' || p?.specs.brakeType === 'disc_hydraulic';

/** Required slots adapt to drivetrain (derailleur / single / fixed / IGH / coaster), brakes, dropper and e-bike parts. */
export const requiredSlots = (as: Assignments): Slot[] => {
  const req = new Set<Slot>(BASE_REQUIRED);
  const add = (...s: Slot[]) => s.forEach((x) => req.add(x));
  const wr = as.wheel_rear?.specs;
  const gearing = wr?.hubGearing ?? (as.frame?.specs.rearDerailleurMount === 'none' ? 'single' : 'derailleur');
  add('cassette'); // cassette / freewheel / single cog / IGH sprocket
  if (gearing === 'derailleur') add('rear_derailleur', 'shifter_rear');
  if (gearing === 'internal' && wr?.ighActuation !== undefined) add('shifter_rear');
  if (wr?.coasterBrake) { req.delete('brake_rear'); req.delete('brake_lever_rear'); }
  if ((as.crankset?.specs.chainrings?.length ?? 1) > 1) add('front_derailleur', 'shifter_front');
  if (isDisc(as.brake_front)) add('rotor_front');
  if (isDisc(as.brake_rear)) add('rotor_rear');
  if (as.seatpost?.specs.dropper) add('dropper_remote');
  if (as.frame?.specs.rearSuspension === 'full' || as.frame?.specs.rearShock) add('rear_shock');
  const hubMotor = as.wheel_front?.specs.hubMotor || wr?.hubMotor;
  const motorFrame = !!as.frame && hasMotorMount(as.frame.specs); // made around a mid-drive: there is no shell for a bottom bracket
  if (motorFrame) add('drive_unit');
  if (as.drive_unit || motorFrame || hubMotor) add('battery', 'ebike_display');
  if (!as.drive_unit && !motorFrame) add('bottom_bracket');
  return [...req];
};

export type SlotError = { slot: Slot; message: string };
export const slotErrors = (as: Assignments): SlotError[] =>
  Object.entries(as).flatMap(([slot, p]) =>
    p && !allowedSlots(p.partType, p.specs).includes(slot as Slot) ? [{ slot: slot as Slot, message: `A ${plainName(p.partType)} does not go in the ${plainName(slot)} slot` }] : []);

export type BuildReport = {
  verdict: Verdict;
  guaranteedFit: boolean;
  complete: boolean;
  missingSlots: Slot[];
  slotErrors: SlotError[];
  unverifiedParts: Slot[];
  requires: string[];
  connections: ConnectionResult[];
  buildRules: BuildRuleResult[];
};

const runConnections = (as: Assignments, focus?: Slot): ConnectionResult[] =>
  CONNECTIONS.filter((c) => as[c.a] && as[c.b] && (!focus || c.a === focus || c.b === focus)).map((c) => connectionResult(c, as[c.a]!.specs, as[c.b]!.specs));

const runBuildRules = (as: Assignments, focus?: Slot): BuildRuleResult[] =>
  BUILD_RULES.filter((r) => !focus || r.slots.includes(focus)).flatMap((r) => {
    const findings = r.run(as);
    return findings ? [{ rule: r.id, slots: r.slots, verdict: worst(findings.map((f) => f.verdict)), findings }] : [];
  });

const summarise = (connections: ConnectionResult[], buildRules: BuildRuleResult[]) => {
  const all = [...connections.flatMap((c) => c.findings), ...buildRules.flatMap((r) => r.findings)];
  return { verdict: worst(all.map((f) => f.verdict)), requires: [...new Set(all.flatMap((f) => (f.verdict === 'conditional' ? f.requires ?? [] : [])))] };
};

/**
 * Full build check. `guaranteedFit` is the zero-fault promise: complete, every connection
 * strictly compatible (no adapters), and every part's data verified.
 */
export const checkBuild = (as: Assignments): BuildReport => {
  const connections = runConnections(as);
  const buildRules = runBuildRules(as);
  const missingSlots = requiredSlots(as).filter((s) => !as[s]);
  const errs = slotErrors(as);
  const unverifiedParts = (Object.entries(as) as [Slot, BuildPart][]).filter(([, p]) => !p.verified).map(([s]) => s);
  const { verdict, requires } = summarise(connections, buildRules);
  const v: Verdict = errs.length ? 'incompatible' : verdict;
  return {
    verdict: v,
    guaranteedFit: v === 'compatible' && missingSlots.length === 0 && unverifiedParts.length === 0,
    complete: missingSlots.length === 0,
    missingSlots,
    slotErrors: errs,
    unverifiedParts,
    requires,
    connections,
    buildRules,
  };
};

export type CandidateReport = {
  verdict: Verdict;
  /** Fits with no adapters, something was actually checked, and the data on BOTH sides is verified. */
  guaranteedFit: boolean;
  /** The parts this answer rests on whose data nobody has verified yet: the candidate's own slot, its neighbours, or both. */
  unverified: Slot[];
  requires: string[];
  connections: ConnectionResult[];
  buildRules: BuildRuleResult[];
};

/** Evaluate one candidate part for one slot against everything already in the build. */
export const evaluateCandidate = (as: Assignments, slot: Slot, candidate: BuildPart): CandidateReport => {
  if (!allowedSlots(candidate.partType, candidate.specs).includes(slot)) {
    const f: Finding = { verdict: 'incompatible', code: 'SLOT', message: `A ${plainName(candidate.partType)} does not go in the ${plainName(slot)} slot` };
    return { verdict: 'incompatible', guaranteedFit: false, unverified: [], requires: [], connections: [], buildRules: [{ rule: 'slot', slots: [slot], verdict: 'incompatible', findings: [f] }] };
  }
  const trial: Assignments = { ...as, [slot]: candidate };
  const connections = runConnections(trial, slot);
  const buildRules = runBuildRules(trial, slot);
  const { verdict, requires } = summarise(connections, buildRules);
  // "A verified seatpost in a frame nobody has measured" is not a guarantee: every part the answer rests on counts.
  const checked = [...connections.filter((c) => c.applies), ...buildRules].flatMap((c) => c.slots as Slot[]);
  const unverified = [...new Set([slot, ...checked])].filter((s) => trial[s] && !trial[s]!.verified);
  return { verdict, guaranteedFit: verdict === 'compatible' && checked.length > 0 && unverified.length === 0, unverified, requires, connections, buildRules };
};
