import { allowedSlots, type PartType, type Slot, type Specs } from './partTypes.js';
import { CONNECTIONS, worst, type Finding, type Verdict } from './rules.js';

export type BuildPart = {
  ref: string; // catalog part id or inventory item id
  partType: PartType;
  specs: Specs; // effective specs (catalog + measured overrides)
  verified: boolean; // catalog data verified AND (if physical) item verified
  physical: boolean; // a real inventory item vs a catalog/template entry
};
export type Assignments = Partial<Record<Slot, BuildPart>>;

export type ConnectionResult = { connection: string; label: string; slots: [Slot, Slot]; verdict: Verdict; findings: Finding[] };
export type BuildRuleResult = { rule: string; slots: Slot[]; verdict: Verdict; findings: Finding[] };

export const evaluateConnection = (connId: string, a: Specs, b: Specs): { verdict: Verdict; findings: Finding[] } => {
  const conn = CONNECTIONS.find((c) => c.id === connId);
  if (!conn) throw new Error(`Unknown connection ${connId}`);
  const findings = conn.rule(a, b);
  return { verdict: worst(findings.map((f) => f.verdict)), findings };
};

/** Check two parts directly. Returns every connection defined between the two slots. */
export const checkPair = (slotA: Slot, a: Specs, slotB: Slot, b: Specs): ConnectionResult[] =>
  CONNECTIONS.flatMap((c) => {
    if (c.a === slotA && c.b === slotB) return [{ c, x: a, y: b }];
    if (c.a === slotB && c.b === slotA) return [{ c, x: b, y: a }];
    return [];
  }).map(({ c, x, y }) => {
    const findings = c.rule(x, y);
    return { connection: c.id, label: c.label, slots: [c.a, c.b] as [Slot, Slot], verdict: worst(findings.map((f) => f.verdict)), findings };
  });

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

const isDerailleurHub = (w?: BuildPart) => !w || !w.specs.hubGearing || w.specs.hubGearing === 'derailleur';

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
      let line: number | null = du?.specs.chainlineMm ?? crank.specs.chainlineMm ?? null;
      if (line == null) return [F('unknown', 'CHAINLINE', 'Missing data: crankset.chainlineMm')];
      const rec: number[] | undefined = crank.specs.recommendedSpindleLengthsMm;
      if (!du && bb?.specs.spindleLengthMm != null && rec?.length) line += (bb.specs.spindleLengthMm - rec[0]!) / 2;
      const r = Math.round(line * 10) / 10;
      if (!isDerailleurHub(wheel)) {
        const cog = wheel!.specs.cogChainlineMm;
        if (cog == null) return [F('unknown', 'CHAINLINE', 'Missing data: wheel.cogChainlineMm')];
        const d = Math.abs(r - cog);
        if (d <= 1.5) return [F('compatible', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm`)];
        if (d <= 3) return [F('conditional', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm (${d.toFixed(1)}mm off)`, ['sprocket dish/spacer or BB spindle change to align'])];
        return [F('incompatible', 'CHAINLINE', `Ring ${r}mm vs cog ${cog}mm — ${d.toFixed(1)}mm off, chain will drop / wear fast`)];
      }
      if (!frame) return null;
      const target = derivedChainline(frame.specs);
      if (target == null) return [F('unknown', 'CHAINLINE', 'Missing data: frame chainline / rear spacing')];
      const src = frame.specs.chainlineMm != null ? 'frame' : `derived from ${frame.specs.rearAxle.olnMm}mm spacing`;
      const d = Math.abs(r - target);
      if (d <= 2.5) return [F('compatible', 'CHAINLINE', `Chainline ${r}mm vs ${target}mm (${src})`)];
      if (d <= 5) return [F('conditional', 'CHAINLINE', `Chainline ${r}mm vs ${target}mm (${src}) — cross-chaining noisy, possible FD trim issues`, ['accept compromise or change BB spindle / chainring offset'])];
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
      if (rd && g !== 'fixed') return null; // derailleur-as-tensioner handled pairwise
      const d = frame.specs.rearDropout;
      if (!d) return [F('unknown', 'CHAIN_TENSION', 'Missing data: frame.rearDropout')];
      if (frame.specs.eccentricBb || ['horizontal', 'track', 'sliding', 'vertical_ebb'].includes(d)) return [F('compatible', 'CHAIN_TENSION', `Chain tensioned by ${frame.specs.eccentricBb ? 'eccentric BB' : `${d} dropouts`}`)];
      if (g === 'fixed') return [F('incompatible', 'CHAIN_TENSION', 'Fixed gear on vertical dropouts: no safe way to tension the chain')];
      return [F('conditional', 'CHAIN_TENSION', `${g} hub on vertical dropouts`, ['chain tensioner (or half-link chain for exact length)'])];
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
      if (du && bb) out.push(F('incompatible', 'EBIKE_BB', 'Mid-drive replaces the bottom bracket — remove the BB'));
      const parts = [du?.specs, ...hubs.map((h) => h.specs.hubMotor), battery?.specs, disp?.specs].filter(Boolean) as Specs[];
      const volts = new Set(parts.map((p) => p.voltage).filter((v) => v != null));
      if (volts.size > 1) out.push(F('incompatible', 'EBIKE_VOLTAGE', `Mixed voltages: ${[...volts].join('V / ')}V`));
      const systems = new Set(parts.map((p) => p.system).filter((x) => x && x !== 'GENERIC'));
      if (systems.size > 1) out.push(F('incompatible', 'EBIKE_SYSTEM', `Mixed systems: ${[...systems].join(', ')}`));
      if (hubs.length && battery && hubs[0]!.specs.hubMotor) {
        const hm = hubs[0]!.specs.hubMotor;
        if (hm.system && battery.specs.system && hm.system !== battery.specs.system && hm.system !== 'GENERIC' && battery.specs.system !== 'GENERIC') out.push(F('incompatible', 'EBIKE_SYSTEM', 'Hub motor and battery from different systems'));
      }
      if (!out.length) out.push(F('compatible', 'EBIKE_SYSTEM', `${[...systems][0] ?? 'Generic'} ${[...volts][0] ?? '?'}V system consistent`));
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
  if (as.drive_unit || hubMotor) add('battery', 'ebike_display');
  if (!as.drive_unit) add('bottom_bracket');
  return [...req];
};

export type SlotError = { slot: Slot; message: string };
export const slotErrors = (as: Assignments): SlotError[] =>
  Object.entries(as).flatMap(([slot, p]) =>
    p && !allowedSlots(p.partType, p.specs).includes(slot as Slot) ? [{ slot: slot as Slot, message: `${p.partType} cannot occupy slot ${slot}` }] : []);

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
  CONNECTIONS.filter((c) => as[c.a] && as[c.b] && (!focus || c.a === focus || c.b === focus)).map((c) => {
    const findings = c.rule(as[c.a]!.specs, as[c.b]!.specs);
    return { connection: c.id, label: c.label, slots: [c.a, c.b], verdict: worst(findings.map((f) => f.verdict)), findings };
  });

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
  guaranteedFit: boolean; // compatible with every filled neighbour, no adapters, verified data
  requires: string[];
  connections: ConnectionResult[];
  buildRules: BuildRuleResult[];
};

/** Evaluate one candidate part for one slot against everything already in the build. */
export const evaluateCandidate = (as: Assignments, slot: Slot, candidate: BuildPart): CandidateReport => {
  if (!allowedSlots(candidate.partType, candidate.specs).includes(slot)) {
    const f: Finding = { verdict: 'incompatible', code: 'SLOT', message: `${candidate.partType} cannot occupy ${slot}` };
    return { verdict: 'incompatible', guaranteedFit: false, requires: [], connections: [], buildRules: [{ rule: 'slot', slots: [slot], verdict: 'incompatible', findings: [f] }] };
  }
  const trial: Assignments = { ...as, [slot]: candidate };
  const connections = runConnections(trial, slot);
  const buildRules = runBuildRules(trial, slot);
  const { verdict, requires } = summarise(connections, buildRules);
  return { verdict, guaranteedFit: verdict === 'compatible' && candidate.verified, requires, connections, buildRules };
};

/** Counterpart slots: which slots connect to this slot directly. */
export const neighbourSlots = (slot: Slot): Slot[] =>
  [...new Set(CONNECTIONS.flatMap((c) => (c.a === slot ? [c.b] : c.b === slot ? [c.a] : [])))];
