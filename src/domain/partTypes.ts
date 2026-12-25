import { z } from 'zod';
import * as S from './standards.js';

/** Numeric standards as literal unions so they survive JSON-schema export (used to constrain the LLM). */
const numIn = (e: Readonly<Record<string, string>>, _name: string) => {
  const [a, b, ...rest] = S.numericKeys(e).map((n) => z.literal(n));
  return z.union([a!, b!, ...rest]) as unknown as z.ZodType<number>;
};
const strIn = (e: Readonly<Record<string, string>>) => z.enum(S.enumKeys(e) as [string, ...string[]]);
const mm = z.number().positive().max(1000);
const teeth = z.number().int().min(8).max(70);
const speeds = z.number().int().min(1).max(14);
const ssWidth = strIn(S.SS_WIDTH);

const axle = z.object({
  kind: z.enum(['open', 'thru']), // open = QR or nutted axle dropout
  olnMm: z.number().int().min(74).max(200),
  diameterMm: z.number().optional(), // thru axles: 12 / 15 / 20
}).strict();

const frameBrakeMount = z.object({
  type: strIn(S.FRAME_BRAKE_MOUNT),
  requiredReachMm: mm.optional(), // rim caliper: reach the frame/fork needs
  caliperMount: z.enum(['recessed', 'nutted']).optional(),
  baseRotorMm: numIn(S.ROTOR_MM, 'baseRotorMm').optional(),
  maxRotorMm: numIn(S.ROTOR_MM, 'maxRotorMm').optional(),
}).strict();

const geometry = z.object({
  stackMm: mm.optional(),
  reachMm: mm.optional(),
  seatTubeLengthMm: mm.optional(), // centre of BB to top of seat tube
  effectiveTopTubeMm: mm.optional(),
  headAngleDeg: z.number().min(55).max(80).optional(),
  seatAngleDeg: z.number().min(60).max(85).optional(),
  standoverMm: mm.optional(),
  chainstayMm: mm.optional(),
  designForkA2CMm: mm.optional(), // axle-to-crown the frame was designed around
  maxForkA2CMm: mm.optional(),
  maxForkTravelMm: z.number().min(0).max(250).optional(),
}).strict();

const leverFields = {
  brakeActuation: z.enum(['mechanical', 'hydraulic']).optional(),
  pull: z.enum(['short', 'long']).optional(),
  fluid: z.enum(['mineral', 'dot']).optional(),
  hydraulicSystem: z.string().min(1).optional(),
  barClampMm: numIn(S.CONTROL_DIAMETER_MM, 'barClampMm').optional(),
};

const shifterFields = {
  position: z.enum(['rear', 'front']).optional(),
  actuation: z.string().optional(), // RD_, IGH_ (rear) or FD_ACTUATION (front) — checked in superRefine
  speeds: speeds.optional(), // rear shifters (derailleur speeds or IGH gears)
  positions: z.number().int().min(2).max(3).optional(), // front shifters: ring count
  indexing: z.enum(['indexed', 'friction']).optional(),
  mount: z.enum(['bar', 'downtube', 'stem', 'bar_end']).optional(),
};

const checkActuation = (s: { position?: string; actuation?: string }, ctx: z.RefinementCtx) => {
  if (!s.actuation || !s.position) return;
  const allowed = s.position === 'rear' ? { ...S.RD_ACTUATION, ...S.IGH_ACTUATION } : S.FD_ACTUATION;
  if (!(s.actuation in allowed)) ctx.addIssue({ code: 'custom', path: ['actuation'], message: `actuation for ${s.position} must be one of ${Object.keys(allowed).join(', ')}` });
};

const ebikeElectrical = {
  system: strIn(S.EBIKE_SYSTEM).optional(),
  voltage: z.number().int().min(24).max(72).optional(),
};

export const SPEC_SCHEMAS = {
  frame: z.object({
    material: z.string().optional(),
    sizeLabel: z.string().optional(),
    bbShell: z.object({ family: strIn(S.BB_SHELL_FAMILY), widthMm: mm }).strict().optional(),
    eccentricBb: z.boolean().optional(),
    headTube: z.object({ upper: strIn(S.HEAD_TUBE_CUP), lower: strIn(S.HEAD_TUBE_CUP), lengthMm: mm.optional() }).strict().optional(),
    seatTubeIdMm: z.number().min(21).max(36).optional(),
    maxInsertionMm: mm.optional(), // usable seat-tube depth for a post
    seatpostRouting: z.array(z.enum(['internal', 'external'])).optional(), // dropper routing the frame supports
    rearAxle: axle.optional(),
    rearDropout: strIn(S.REAR_DROPOUT).optional(),
    coasterArmMount: z.boolean().optional(),
    wheelBsds: z.array(numIn(S.WHEEL_BSD, 'wheelBsds')).min(1).optional(),
    maxTireWidthMm: mm.optional(),
    rearBrakeMounts: z.array(frameBrakeMount).min(1).optional(), // e.g. canti posts AND IS disc tabs
    frontDerailleurMount: z.object({ type: strIn(S.FD_MOUNT), clampDiameterMm: mm.optional() }).strict().optional(),
    fdCablePull: z.enum(['top', 'bottom', 'both']).optional(),
    rearDerailleurMount: strIn(S.RD_MOUNT_FRAME).optional(),
    downtubeShifterBosses: z.boolean().optional(),
    downtubeBottleBosses: z.boolean().optional(),
    chainlineMm: mm.optional(), // design chainline; derived from rear spacing when absent
    maxChainringTeeth: teeth.optional(),
    motorMount: strIn(S.MOTOR_MOUNT).optional(),
    batteryMounts: z.array(strIn(S.BATTERY_MOUNT)).optional(),
    geometry: geometry.optional(),
    // Explicit, never inferred from a missing rearShock: a full-suspension frame catalogued without shock data must not look like a hardtail.
    rearSuspension: z.enum(['none', 'full']).optional(),
    rearShock: z.object({ eyeToEyeMm: mm, strokeMm: mm, mount: strIn(S.SHOCK_MOUNT), hardware: z.string().optional() }).strict().optional(),
  }).strict().superRefine((f, ctx) => {
    if (f.bbShell && f.motorMount && f.motorMount !== 'none' && f.motorMount !== 'BB_SHELL_KIT') ctx.addIssue({ code: 'custom', path: ['bbShell'], message: `A frame made for a motor (motorMount: ${f.motorMount}) has no bottom bracket shell` });
    if (f.rearSuspension === 'none' && f.rearShock) ctx.addIssue({ code: 'custom', path: ['rearShock'], message: 'A hardtail/rigid frame (rearSuspension: none) cannot have a rear shock mount' });
  }),

  rear_shock: z.object({
    eyeToEyeMm: mm.optional(),
    strokeMm: mm.optional(),
    mount: strIn(S.SHOCK_MOUNT).optional(),
    hardware: z.string().optional(), // e.g. "22.2x8" bushing width x bolt
  }).strict(),

  fork: z.object({
    steerer: z.object({
      threaded: z.boolean(),
      upperMm: numIn(S.STEERER_UPPER_MM, 'steerer.upperMm'),
      crownRaceMm: numIn(S.CROWN_RACE_MM, 'steerer.crownRaceMm'),
      lengthMm: mm.optional(), // CUT length — must be measured on used forks
      threadLengthMm: mm.optional(), // threaded steerers
      quillBoreMm: numIn(S.QUILL_MM, 'quillBoreMm').optional(),
    }).strict().optional(),
    axle: axle.optional(),
    wheelBsds: z.array(numIn(S.WHEEL_BSD, 'wheelBsds')).min(1).optional(),
    maxTireWidthMm: mm.optional(),
    brakeMounts: z.array(frameBrakeMount).min(1).optional(),
    suspension: z.enum(['rigid', 'coil', 'air']).optional(),
    travelMm: z.number().min(0).max(250).optional(),
    axleToCrownMm: mm.optional(),
    offsetMm: z.number().min(0).max(80).optional(),
  }).strict(),

  headset: z.object({
    upperCup: strIn(S.HEAD_TUBE_CUP).optional(),
    lowerCup: strIn(S.HEAD_TUBE_CUP).optional(),
    upperSteererMm: numIn(S.STEERER_UPPER_MM, 'upperSteererMm').optional(),
    crownRaceMm: numIn(S.CROWN_RACE_MM, 'crownRaceMm').optional(),
    threaded: z.boolean().optional(),
    stackMm: mm.optional(), // total stack added to head tube length (lower + upper incl. locknut for threaded)
    lowerStackMm: mm.optional(), // crown race + lower cup
  }).strict(),

  stem: z.object({
    type: z.enum(['threadless', 'quill']).optional(),
    steererClampMm: numIn(S.STEERER_UPPER_MM, 'steererClampMm').optional(),
    quillDiameterMm: numIn(S.QUILL_MM, 'quillDiameterMm').optional(),
    barClampMm: numIn(S.BAR_CLAMP_MM, 'barClampMm').optional(),
    stackHeightMm: mm.optional(),
    lengthMm: mm.optional(),
    angleDeg: z.number().min(-45).max(45).optional(),
  }).strict(),

  handlebar: z.object({
    clampMm: numIn(S.BAR_CLAMP_MM, 'clampMm').optional(),
    controlDiameterMm: numIn(S.CONTROL_DIAMETER_MM, 'controlDiameterMm').optional(),
    style: z.enum(['flat', 'riser', 'drop', 'bmx', 'cruiser', 'bullhorn']).optional(),
    widthMm: mm.optional(),
  }).strict(),

  seatpost: z.object({
    diameterMm: z.number().min(21).max(36).optional(),
    railClamps: z.array(strIn(S.SADDLE_RAIL)).min(1).optional(),
    lengthMm: mm.optional(),
    minInsertionMm: mm.optional(),
    dropper: z.boolean().optional(),
    dropperActuation: strIn(S.DROPPER_ACTUATION).optional(),
    dropperRouting: z.enum(['internal', 'external']).optional(),
    dropperSystem: z.string().min(1).optional(), // brand system for hydraulic / wireless remotes
    insertionLengthMm: mm.optional(), // dropper: length below the collar at full insertion
    strokeMm: mm.optional(),
  }).strict(),

  saddle: z.object({ railType: strIn(S.SADDLE_RAIL).optional() }).strict(),

  bottom_bracket: z.object({
    shellFamily: strIn(S.BB_SHELL_FAMILY).optional(),
    shellWidthsMm: z.array(mm).min(1).optional(),
    crankInterface: strIn(S.CRANK_INTERFACE).optional(),
    spindleLengthMm: mm.optional(), // only for spindle-on-BB types (square taper, octalink, ISIS)
  }).strict(),

  crankset: z.object({
    spindleInterface: strIn(S.CRANK_INTERFACE).optional(),
    chainrings: z.array(teeth).min(1).max(3).optional(),
    speeds: z.array(speeds).min(1).optional(), // drivetrain speeds the rings suit (1 = single-speed ring)
    ringWidthIn: ssWidth.optional(), // single-speed rings
    designedShellWidthsMm: z.array(mm).min(1).optional(), // spindle-on-crank types
    recommendedSpindleLengthsMm: z.array(mm).min(1).optional(), // spindle-on-BB types
    chainlineMm: mm.optional(), // as designed (with first recommended spindle / designed shell)
    armLengthMm: z.number().min(100).max(200).optional(),
  }).strict(),

  chain: z.object({ speeds: speeds.optional(), widthIn: ssWidth.optional() }).strict(),

  cassette: z.object({
    speeds: speeds.optional(), // 1 = single cog / sprocket
    minCog: teeth.optional(),
    maxCog: teeth.optional(),
    mount: strIn(S.CASSETTE_MOUNT).optional(),
    cogWidthIn: ssWidth.optional(),
  }).strict(),

  rear_derailleur: z.object({
    speeds: z.array(speeds).min(1).optional(),
    actuation: strIn(S.RD_ACTUATION).optional(),
    maxCog: teeth.optional(),
    minCog: teeth.optional(),
    capacityTeeth: z.number().int().min(5).max(60).optional(),
    mount: z.enum(['hanger', 'udh_direct']).optional(),
  }).strict(),

  front_derailleur: z.object({
    ringCount: z.number().int().min(2).max(3).optional(),
    actuation: strIn(S.FD_ACTUATION).optional(),
    mount: strIn(S.FD_MOUNT).optional(),
    clampDiametersMm: z.array(mm).min(1).optional(),
    pull: z.enum(['top', 'bottom', 'dual']).optional(),
    maxChainring: teeth.optional(),
    capacityTeeth: z.number().int().min(5).max(40).optional(),
  }).strict(),

  shifter: z.object({ ...shifterFields, barClampMm: leverFields.barClampMm }).strict().superRefine(checkActuation),

  brake_lever: z.object({ ...leverFields }).strict(),

  integrated_lever: z.object({ ...shifterFields, ...leverFields }).strict().superRefine(checkActuation),

  wheel: z.object({
    position: z.enum(['front', 'rear']).optional(),
    bsd: numIn(S.WHEEL_BSD, 'bsd').optional(),
    rimInnerWidthMm: z.number().min(10).max(110).optional(),
    rimType: z.enum(['hooked', 'hookless']).optional(),
    axle: axle.optional(),
    axleConversions: z.array(axle).optional(),
    brakeSurface: z.enum(['rim', 'disc', 'both', 'none']).optional(),
    discMount: z.enum(['six_bolt', 'centerlock', 'none']).optional(),
    freehub: strIn(S.FREEHUB).optional(),
    hubGearing: strIn(S.HUB_GEARING).optional(),
    internalGears: z.number().int().min(2).max(14).optional(),
    ighActuation: strIn(S.IGH_ACTUATION).optional(),
    coasterBrake: z.boolean().optional(),
    cogChainlineMm: mm.optional(), // single / fixed / IGH: sprocket line
    hubMotor: z.object({ ...ebikeElectrical, powerW: z.number().int().min(100).max(3000).optional() }).strict().optional(),
    tubelessReady: z.boolean().optional(),
  }).strict(),

  tire: z.object({
    bsd: numIn(S.WHEEL_BSD, 'bsd').optional(),
    widthMm: z.number().min(15).max(130).optional(),
    tubeless: z.boolean().optional(), // TLE / TLR
    hooklessApproved: z.boolean().optional(),
  }).strict(),

  brake: z.object({
    brakeType: strIn(S.BRAKE_TYPE).optional(),
    caliperMount: z.enum(['post', 'flat']).optional(), // disc
    reachMinMm: mm.optional(), // rim caliper
    reachMaxMm: mm.optional(),
    rimCaliperMount: z.enum(['recessed', 'nutted']).optional(),
    brakeActuation: z.enum(['mechanical', 'hydraulic']).optional(),
    pull: z.enum(['short', 'long']).optional(),
    fluid: z.enum(['mineral', 'dot']).optional(),
    hydraulicSystem: z.string().min(1).optional(),
    rotorThicknessMm: z.object({ min: z.number().min(1).max(3), max: z.number().min(1).max(3) }).strict().optional(), // disc: rotor thickness the caliper accepts
  }).strict().superRefine((b, ctx) => {
    const is = ({ disc_hydraulic: 'hydraulic', disc_mechanical: 'mechanical' } as Record<string, string>)[b.brakeType ?? ''];
    if (is && b.brakeActuation && b.brakeActuation !== is) ctx.addIssue({ code: 'custom', path: ['brakeActuation'], message: `A ${b.brakeType} brake is ${is}` });
  }),

  rotor: z.object({
    diameterMm: numIn(S.ROTOR_MM, 'diameterMm').optional(),
    mount: strIn(S.ROTOR_MOUNT).optional(),
    thicknessMm: z.number().min(1).max(3).optional(), // new / nominal
    minThicknessMm: z.number().min(1).max(3).optional(), // wear limit
    currentThicknessMm: z.number().min(0.5).max(3).optional(), // measured (used items)
  }).strict(),

  dropper_remote: z.object({
    actuation: strIn(S.DROPPER_ACTUATION).optional(),
    system: z.string().min(1).optional(),
    barClampMm: numIn(S.CONTROL_DIAMETER_MM, 'barClampMm').optional(),
    mount: z.enum(['bar', 'brake_lever_integrated']).optional(),
  }).strict(),

  drive_unit: z.object({
    ...ebikeElectrical,
    mount: strIn(S.MOTOR_MOUNT).optional(),
    crankInterface: strIn(S.CRANK_INTERFACE).optional(),
    bbShellFamily: strIn(S.BB_SHELL_FAMILY).optional(), // BB_SHELL_KIT
    bbShellWidthsMm: z.array(mm).min(1).optional(),
    powerW: z.number().int().min(100).max(3000).optional(),
    controllerMaxA: z.number().min(1).max(100).optional(),
    chainlineMm: mm.optional(),
  }).strict(),

  battery: z.object({
    ...ebikeElectrical,
    capacityWh: z.number().min(50).max(2000).optional(),
    mount: strIn(S.BATTERY_MOUNT).optional(),
    maxDischargeA: z.number().min(1).max(100).optional(),
    connector: z.string().optional(),
  }).strict(),

  ebike_display: z.object({
    system: strIn(S.EBIKE_SYSTEM).optional(),
    compatibleMotors: z.array(z.string()).optional(),
    barClampMm: z.number().min(20).max(36).optional(),
  }).strict(),
} as const;

export type PartType = keyof typeof SPEC_SCHEMAS;
export const PART_TYPES = Object.keys(SPEC_SCHEMAS) as PartType[];
export const isPartType = (t: string): t is PartType => t in SPEC_SCHEMAS;

export const SLOTS = [
  'frame', 'fork', 'headset', 'stem', 'handlebar', 'seatpost', 'saddle', 'dropper_remote',
  'bottom_bracket', 'crankset', 'chain', 'cassette', 'rear_derailleur', 'front_derailleur',
  'shifter_rear', 'shifter_front', 'brake_lever_front', 'brake_lever_rear',
  'wheel_front', 'wheel_rear', 'tire_front', 'tire_rear',
  'brake_front', 'brake_rear', 'rotor_front', 'rotor_rear',
  'drive_unit', 'battery', 'ebike_display', 'rear_shock',
] as const;
export type Slot = (typeof SLOTS)[number];
export const isSlot = (s: string): s is Slot => (SLOTS as readonly string[]).includes(s);

/** Slots and part types the way a mechanic says them: wheel_front → "front wheel", tire → "tyre". */
export const plainName = (id: string) => {
  const side = id.match(/^(.+)_(front|rear)$/);
  return (side ? `${side[2]} ${side[1]}` : id).replace(/_/g, ' ').replace(/\btire\b/, 'tyre').replace(/\bebike\b/, 'e-bike');
};

export type Specs = Record<string, any>;

/** Which build slots a part may occupy. One integrated lever fills a shifter slot AND a brake-lever slot. */
export const allowedSlots = (type: PartType, specs: Specs): Slot[] => {
  switch (type) {
    case 'shifter': return specs.position === 'front' ? ['shifter_front'] : specs.position === 'rear' ? ['shifter_rear'] : ['shifter_rear', 'shifter_front'];
    case 'integrated_lever': return [specs.position === 'front' ? 'shifter_front' : 'shifter_rear', 'brake_lever_front', 'brake_lever_rear'];
    case 'brake_lever': return ['brake_lever_front', 'brake_lever_rear'];
    case 'wheel': return specs.position === 'front' ? ['wheel_front'] : specs.position === 'rear' ? ['wheel_rear'] : ['wheel_front', 'wheel_rear'];
    case 'tire': return ['tire_front', 'tire_rear'];
    case 'brake': return ['brake_front', 'brake_rear'];
    case 'rotor': return ['rotor_front', 'rotor_rear'];
    default: return [type as Slot];
  }
};

export const partTypesForSlot = (slot: Slot): PartType[] =>
  PART_TYPES.filter((t) => allowedSlots(t, {}).includes(slot) || (t === 'integrated_lever' && slot === 'shifter_front'));

/**
 * Fields that MUST be known before a catalog part can be marked verified.
 * This is the completeness gate behind the zero-fault promise: no field, no guarantee.
 */
export const REQUIRED_FIELDS: Record<PartType, string[]> = {
  rear_shock: ['eyeToEyeMm', 'strokeMm', 'mount'],
  frame: ['rearSuspension', 'headTube.upper', 'headTube.lower', 'seatTubeIdMm', 'rearAxle.kind', 'rearAxle.olnMm', 'rearDropout', 'wheelBsds', 'maxTireWidthMm', 'rearBrakeMounts', 'frontDerailleurMount.type', 'rearDerailleurMount', 'geometry.designForkA2CMm'],
  fork: ['steerer.threaded', 'steerer.upperMm', 'steerer.crownRaceMm', 'axle.kind', 'axle.olnMm', 'wheelBsds', 'maxTireWidthMm', 'brakeMounts', 'axleToCrownMm'],
  headset: ['upperCup', 'lowerCup', 'upperSteererMm', 'crownRaceMm', 'threaded'],
  stem: ['type', 'barClampMm'],
  handlebar: ['clampMm', 'controlDiameterMm', 'style'],
  seatpost: ['diameterMm', 'railClamps', 'dropper'],
  saddle: ['railType'],
  bottom_bracket: ['shellFamily', 'shellWidthsMm', 'crankInterface'],
  crankset: ['spindleInterface', 'chainrings', 'speeds', 'chainlineMm'],
  chain: ['speeds'],
  cassette: ['speeds', 'minCog', 'maxCog', 'mount'],
  rear_derailleur: ['speeds', 'actuation', 'maxCog', 'capacityTeeth', 'mount'],
  front_derailleur: ['ringCount', 'actuation', 'mount', 'pull', 'maxChainring', 'capacityTeeth'],
  shifter: ['position', 'indexing', 'mount'],
  brake_lever: ['brakeActuation', 'barClampMm'],
  integrated_lever: ['position', 'actuation', 'brakeActuation', 'barClampMm'],
  wheel: ['position', 'bsd', 'rimInnerWidthMm', 'rimType', 'axle.kind', 'axle.olnMm', 'brakeSurface'],
  tire: ['bsd', 'widthMm'],
  brake: ['brakeType'],
  rotor: ['diameterMm', 'mount', 'thicknessMm', 'minThicknessMm'],
  dropper_remote: ['actuation', 'mount'],
  drive_unit: ['system', 'voltage', 'mount', 'crankInterface'],
  battery: ['system', 'voltage', 'mount'],
  ebike_display: ['system'],
};

/** Conditional requirements that depend on other spec values. */
const conditionalRequired = (type: PartType, s: Specs): string[] => {
  const out: string[] = [];
  const thru = (p: string, a?: Specs) => a?.kind === 'thru' && out.push(`${p}.diameterMm`);
  const mountReqs = (p: string, ms?: Specs[]) => (ms ?? []).forEach((m, i) => {
    if (m.type === 'RIM_CALIPER') out.push(`${p}.${i}.requiredReachMm`);
    if (String(m.type).startsWith('DISC')) out.push(`${p}.${i}.baseRotorMm`);
  });
  if (type === 'frame') {
    thru('rearAxle', s.rearAxle);
    mountReqs('rearBrakeMounts', s.rearBrakeMounts);
    if (!s.motorMount || s.motorMount === 'none' || s.motorMount === 'BB_SHELL_KIT') out.push('bbShell.family', 'bbShell.widthMm');
    if (s.frontDerailleurMount?.type === 'clamp') out.push('frontDerailleurMount.clampDiameterMm');
    if (s.frontDerailleurMount?.type && s.frontDerailleurMount.type !== 'none') out.push('fdCablePull');
    if (s.motorMount && s.motorMount !== 'none') out.push('batteryMounts');
    if (s.rearSuspension === 'full') out.push('rearShock.eyeToEyeMm', 'rearShock.strokeMm', 'rearShock.mount');
  }
  if (type === 'fork') {
    thru('axle', s.axle);
    mountReqs('brakeMounts', s.brakeMounts);
    if (s.steerer?.threaded) out.push('steerer.quillBoreMm');
  }
  if (type === 'stem') out.push(s.type === 'quill' ? 'quillDiameterMm' : 'steererClampMm');
  if (type === 'seatpost' && s.dropper) out.push('dropperActuation', 'dropperRouting', 'minInsertionMm', 'insertionLengthMm');
  if (type === 'seatpost' && s.dropper && s.dropperActuation && s.dropperActuation !== 'cable') out.push('dropperSystem');
  if (type === 'dropper_remote' && s.actuation && s.actuation !== 'cable') out.push('system');
  if (type === 'dropper_remote' && s.mount === 'bar') out.push('barClampMm');
  if (type === 'bottom_bracket' && s.crankInterface && S.SPINDLE_ON_BB.has(s.crankInterface)) out.push('spindleLengthMm');
  if (type === 'crankset' && s.spindleInterface && !S.SPINDLE_ON_BB.has(s.spindleInterface) && s.spindleInterface !== 'ASHTABULA') out.push('designedShellWidthsMm');
  if (type === 'crankset' && s.speeds?.includes(1)) out.push('ringWidthIn');
  if (type === 'chain' && s.speeds === 1) out.push('widthIn');
  if (type === 'cassette' && s.speeds === 1) out.push('cogWidthIn');
  if (type === 'front_derailleur' && s.mount === 'clamp') out.push('clampDiametersMm');
  if ((type === 'shifter' || type === 'integrated_lever') && s.indexing !== 'friction') out.push('actuation', s.position === 'front' ? 'positions' : 'speeds');
  if (type === 'shifter' && s.mount === 'bar') out.push('barClampMm');
  if ((type === 'brake_lever' || type === 'integrated_lever') && s.brakeActuation === 'mechanical') out.push('pull');
  if ((type === 'brake_lever' || type === 'integrated_lever') && s.brakeActuation === 'hydraulic') out.push('fluid', 'hydraulicSystem');
  if (type === 'wheel') {
    thru('axle', s.axle);
    if (s.brakeSurface === 'disc' || s.brakeSurface === 'both') out.push('discMount');
    if (s.position === 'rear') out.push('freehub', 'hubGearing', 'coasterBrake');
    if (s.position === 'rear' && s.hubGearing && s.hubGearing !== 'derailleur') out.push('cogChainlineMm');
    if (s.hubGearing === 'internal') out.push('internalGears', 'ighActuation');
    if (s.rimType === 'hookless') out.push('tubelessReady');
    if (s.hubMotor) out.push('hubMotor.system', 'hubMotor.voltage');
  }
  if (type === 'brake') {
    const t = s.brakeType;
    if (t === 'rim_caliper') out.push('reachMinMm', 'reachMaxMm', 'rimCaliperMount');
    if (t === 'disc_mechanical' || t === 'disc_hydraulic') out.push('caliperMount', 'rotorThicknessMm');
    if (t && t !== 'disc_hydraulic') out.push('pull');
    if (t === 'disc_hydraulic') out.push('fluid', 'hydraulicSystem');
  }
  if (type === 'drive_unit' && s.mount === 'BB_SHELL_KIT') out.push('bbShellFamily', 'bbShellWidthsMm');
  return out;
};

export const getPath = (obj: Specs | undefined, path: string): any =>
  path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), obj);

export const missingFields = (type: PartType, specs: Specs): string[] =>
  [...new Set([...REQUIRED_FIELDS[type], ...conditionalRequired(type, specs)])].filter((p) => {
    const v = getPath(specs, p);
    return v === undefined || v === null || (Array.isArray(v) && v.length === 0);
  });

/** Normalise derived fields so rules never have to guess. */
export const normalizeSpecs = (type: PartType, specs: Specs): Specs => {
  const s = structuredClone(specs);
  if (type === 'brake' && s.brakeType && !s.brakeActuation) s.brakeActuation = s.brakeType === 'disc_hydraulic' ? 'hydraulic' : 'mechanical';
  if (type === 'chain' && s.speeds && s.speeds > 1 && s.speeds <= 8 && !s.widthIn) s.widthIn = '3/32';
  if (type === 'wheel' && s.position === 'rear' && !s.hubGearing && s.freehub) {
    if (['HG_8_10', 'HG_11', 'XD', 'XDR', 'MICROSPLINE', 'CAMPAGNOLO'].includes(s.freehub)) s.hubGearing = 'derailleur';
    if (s.freehub === 'TRACK_FIXED') s.hubGearing = 'fixed';
  }
  return s;
};

export type ValidationResult = { ok: true; specs: Specs } | { ok: false; errors: { path: string; message: string }[] };

export const validateSpecs = (type: PartType, specs: unknown): ValidationResult => {
  const r = SPEC_SCHEMAS[type].safeParse(specs ?? {});
  if (!r.success) return { ok: false, errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  return { ok: true, specs: normalizeSpecs(type, r.data as Specs) };
};

/**
 * Physical checks required per part type before a USED item can be verified.
 * `matches` = measured value must agree with the catalog spec within tolerance.
 * `max`/`min` = wear limits. `recordPath` writes the measured value into the item's effective specs.
 */
export type MeasurementRule =
  | { key: string; label: string; kind: 'matches'; specPath: string; toleranceMm: number }
  | { key: string; label: string; kind: 'max' | 'min'; limit: number | ((specs: Specs) => number); recordPath?: string }
  | { key: string; label: string; kind: 'record'; specPath?: string; optional?: boolean };

export const MEASUREMENT_RULES: Partial<Record<PartType, MeasurementRule[]>> = {
  frame: [
    { key: 'seatTubeIdMm', label: 'Seat tube inner diameter', kind: 'matches', specPath: 'seatTubeIdMm', toleranceMm: 0.15 },
    { key: 'bbShellWidthMm', label: 'BB shell width', kind: 'matches', specPath: 'bbShell.widthMm', toleranceMm: 0.6 },
    { key: 'rearOlnMm', label: 'Rear dropout spacing', kind: 'matches', specPath: 'rearAxle.olnMm', toleranceMm: 1.5 },
    { key: 'headTubeLengthMm', label: 'Head tube length', kind: 'record', specPath: 'headTube.lengthMm' },
    { key: 'maxInsertionMm', label: 'Usable seat-tube insertion depth', kind: 'record', specPath: 'maxInsertionMm', optional: true },
  ],
  fork: [
    { key: 'steererUpperMm', label: 'Steerer outer diameter', kind: 'matches', specPath: 'steerer.upperMm', toleranceMm: 0.15 },
    { key: 'steererLengthMm', label: 'Steerer cut length', kind: 'record', specPath: 'steerer.lengthMm' },
    { key: 'threadLengthMm', label: 'Steerer thread length (threaded only)', kind: 'record', specPath: 'steerer.threadLengthMm', optional: true },
    { key: 'axleToCrownMm', label: 'Axle-to-crown', kind: 'record', specPath: 'axleToCrownMm', optional: true },
    { key: 'olnMm', label: 'Dropout spacing', kind: 'matches', specPath: 'axle.olnMm', toleranceMm: 1 },
  ],
  // A used shock may be a different model than claimed: eye-to-eye and stroke must match the catalog within 1mm.
  rear_shock: [
    { key: 'eyeToEyeMm', label: 'Eye-to-eye length', kind: 'matches', specPath: 'eyeToEyeMm', toleranceMm: 1 },
    { key: 'strokeMm', label: 'Stroke (shaft travel)', kind: 'matches', specPath: 'strokeMm', toleranceMm: 1 },
  ],
  seatpost: [{ key: 'diameterMm', label: 'Post diameter', kind: 'matches', specPath: 'diameterMm', toleranceMm: 0.1 }],
  handlebar: [{ key: 'clampMm', label: 'Clamp diameter', kind: 'matches', specPath: 'clampMm', toleranceMm: 0.2 }],
  stem: [{ key: 'barClampMm', label: 'Bar clamp diameter', kind: 'matches', specPath: 'barClampMm', toleranceMm: 0.2 }],
  chain: [{ key: 'wearPercent', label: 'Chain elongation %', kind: 'max', limit: (s) => ((s.speeds ?? 8) >= 11 ? 0.5 : 0.75) }],
  cassette: [
    { key: 'cogCount', label: 'Counted cogs', kind: 'matches', specPath: 'speeds', toleranceMm: 0 },
    { key: 'maxCog', label: 'Largest cog teeth', kind: 'matches', specPath: 'maxCog', toleranceMm: 0 },
  ],
  rotor: [
    { key: 'diameterMm', label: 'Rotor diameter', kind: 'matches', specPath: 'diameterMm', toleranceMm: 1 },
    { key: 'thicknessMm', label: 'Rotor thickness', kind: 'min', limit: (s) => s.minThicknessMm ?? 1.5, recordPath: 'currentThicknessMm' },
  ],
  wheel: [
    { key: 'lateralRunoutMm', label: 'Lateral runout (true)', kind: 'max', limit: 0.5 },
    { key: 'olnMm', label: 'Hub spacing', kind: 'matches', specPath: 'axle.olnMm', toleranceMm: 1 },
  ],
  tire: [{ key: 'treadRemainingPercent', label: 'Tread remaining %', kind: 'min', limit: 50 }],
  crankset: [{ key: 'chainringWearOk', label: 'Chainring teeth not hooked (1=ok)', kind: 'min', limit: 1 }],
  brake: [{ key: 'padRemainingMm', label: 'Pad material remaining', kind: 'min', limit: 1 }],
  battery: [
    { key: 'restingVoltage', label: 'Resting voltage (V)', kind: 'min', limit: (s) => (s.voltage ?? 36) * 0.85 },
    { key: 'capacityTestPercent', label: 'Capacity test vs rated %', kind: 'min', limit: 70 },
  ],
  drive_unit: [{ key: 'runTestOk', label: 'Bench run test passed (1=ok)', kind: 'min', limit: 1 }],
};

const setPath = (out: Specs, path: string, value: unknown) => {
  const parts = path.split('.');
  let o = out;
  parts.slice(0, -1).forEach((p) => (o = o[p] ??= {}));
  o[parts.at(-1)!] = value;
};

/** Measurements that refine specs on a physical item (cut steerer length, worn rotor thickness, …). */
export const measurementOverrides = (type: PartType, measurements: Record<string, number>): Specs => {
  const out: Specs = {};
  for (const r of MEASUREMENT_RULES[type] ?? []) {
    const v = measurements[r.key];
    if (v === undefined) continue;
    if (r.kind === 'record' && r.specPath) setPath(out, r.specPath, v);
    if ((r.kind === 'min' || r.kind === 'max') && r.recordPath) setPath(out, r.recordPath, v);
  }
  return out;
};

export const deepMerge = (a: Specs, b: Specs): Specs => {
  const out: Specs = structuredClone(a);
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? deepMerge(out[k], v) : v;
  }
  return out;
};
