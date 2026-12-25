import { afterEach, describe, expect, it } from 'vitest';
import { checkBuild, checkPair, connectionResult, derivedChainline, evaluateCandidate, requiredSlots, type Assignments, type BuildPart } from '../../src/domain/engine.js';
import { missingFields, validateSpecs, type PartType, type Specs } from '../../src/domain/partTypes.js';
import { CONNECTIONS, DEFAULT_TIRE_RIM_TABLE, setTireRimTable } from '../../src/domain/rules.js';
import { parseListing } from '../../src/ai/ruleParser.js';
import { fitChecks } from '../../src/services/fit.js';

const v = (slotA: any, a: Specs, slotB: any, b: Specs) => checkPair(slotA, a, slotB, b).map((r) => r.verdict);
const codes = (slotA: any, a: Specs, slotB: any, b: Specs) => checkPair(slotA, a, slotB, b).flatMap((r) => r.findings.map((f) => `${f.code}:${f.verdict}`));
const part = (partType: PartType, specs: Specs, extra: Partial<BuildPart> = {}): BuildPart => {
  const r = validateSpecs(partType, specs);
  if (!r.ok) throw new Error(`${partType}: ${JSON.stringify(r.errors)}`);
  return { ref: partType, partType, specs: r.specs, verified: true, physical: false, ...extra };
};
const rule = (as: Assignments, id: string) => checkBuild(as).buildRules.find((r) => r.rule === id);

describe('chainline / Boost', () => {
  const frame = (oln: number, extra: Specs = {}) => part('frame', { rearAxle: { kind: oln > 140 ? 'thru' : 'open', olnMm: oln, ...(oln > 140 ? { diameterMm: 12 } : {}) }, ...extra });
  it('derives design chainline from rear spacing', () => {
    expect(derivedChainline({ rearAxle: { olnMm: 148 } })).toBe(52);
    expect(derivedChainline({ rearAxle: { olnMm: 130 } })).toBe(43.5);
    expect(derivedChainline({ chainlineMm: 45, rearAxle: { olnMm: 130 } })).toBe(45);
  });
  it('Boost crank on non-Boost frame is caught; spindle length shifts square-taper chainline', () => {
    expect(rule({ frame: frame(148), crankset: part('crankset', { chainlineMm: 52 }) }, 'chainline')!.verdict).toBe('compatible');
    expect(rule({ frame: frame(135), crankset: part('crankset', { chainlineMm: 55 }) }, 'chainline')!.verdict).toBe('incompatible');
    expect(rule({ frame: frame(135), crankset: part('crankset', { chainlineMm: 52 }) }, 'chainline')!.verdict).toBe('conditional');
    const crank = part('crankset', { chainlineMm: 47.5, recommendedSpindleLengthsMm: [122.5] });
    const longBb = part('bottom_bracket', { crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 137.5 });
    expect(rule({ frame: frame(135), crankset: crank, bottom_bracket: longBb }, 'chainline')!.findings[0]!.message).toMatch(/55mm/); // 47.5 + 7.5
  });
  it('chainring too big for the chainstay', () => {
    expect(codes('frame', { maxChainringTeeth: 40 }, 'crankset', { chainrings: [44] })).toContain('RING_CLEARANCE:incompatible');
  });
});

describe('single-speed / fixed / IGH / coaster', () => {
  it('chain widths', () => {
    expect(v('cassette', { speeds: 1, cogWidthIn: '1/8' }, 'chain', { speeds: 1, widthIn: '1/8' })).toEqual(['compatible']);
    expect(v('cassette', { speeds: 1, cogWidthIn: '1/8' }, 'chain', { speeds: 8 })).toEqual(['incompatible']);
    expect(v('cassette', { speeds: 1, cogWidthIn: '3/32' }, 'chain', { speeds: 8 })).toEqual(['compatible']);
    expect(v('cassette', { speeds: 1, cogWidthIn: '3/32' }, 'chain', { speeds: 1, widthIn: '1/8' })).toEqual(['conditional']);
    expect(v('cassette', { speeds: 9 }, 'chain', { speeds: 1, widthIn: '1/8' })).toEqual(['incompatible']);
  });
  it('track cog needs a lockring hub; single freewheel fits a flip-flop; single cog on HG body needs a kit', () => {
    expect(v('wheel_rear', { freehub: 'FREEWHEEL_THREADED' }, 'cassette', { mount: 'TRACK_COG', speeds: 1 })).toEqual(['incompatible']);
    expect(v('wheel_rear', { freehub: 'TRACK_FIXED' }, 'cassette', { mount: 'FREEWHEEL_THREADED', speeds: 1 })).toEqual(['compatible']);
    expect(v('wheel_rear', { freehub: 'HG_8_10' }, 'cassette', { mount: 'HG', speeds: 1 })).toEqual(['conditional']);
    expect(v('wheel_rear', { freehub: 'IGH_NEXUS' }, 'cassette', { mount: 'THREE_SPLINE', speeds: 1 })).toEqual(['incompatible']);
  });
  it('IGH shifter must match the hub; derailleur shifter cannot drive a hub', () => {
    const hub = { hubGearing: 'internal', ighActuation: 'SHIMANO_NEXUS_8', internalGears: 8 };
    const shifter = (o: Specs) => ({ actuation: 'SHIMANO_NEXUS_8', speeds: 8, indexing: 'indexed', ...o });
    expect(v('wheel_rear', hub, 'shifter_rear', shifter({}))).toEqual(['compatible']);
    expect(v('wheel_rear', hub, 'shifter_rear', shifter({ actuation: 'SHIMANO_NEXUS_3', speeds: 3 }))).toEqual(['incompatible']);
    expect(v('wheel_rear', hub, 'shifter_rear', shifter({ actuation: 'SHIMANO_LEGACY' }))).toEqual(['incompatible']);
    expect(v('wheel_rear', hub, 'shifter_rear', shifter({ indexing: undefined }))).toEqual(['unknown']); // a friction shifter would not do
    expect(v('wheel_rear', hub, 'shifter_rear', shifter({ speeds: undefined }))).toEqual(['unknown']);
    expect(v('wheel_rear', { hubGearing: 'derailleur' }, 'shifter_rear', shifter({ actuation: 'SHIMANO_NEXUS_3', speeds: 3 }))).toEqual(['incompatible']);
  });
  it('never a derailleur on fixed; vertical dropouts need a tensioner (fixed: impossible)', () => {
    expect(v('wheel_rear', { hubGearing: 'fixed' }, 'rear_derailleur', {})).toEqual(['incompatible']);
    const wheel = (g: string) => part('wheel', { position: 'rear', hubGearing: g });
    expect(rule({ frame: part('frame', { rearDropout: 'vertical' }), wheel_rear: wheel('single') }, 'chain-tension')!.verdict).toBe('conditional');
    expect(rule({ frame: part('frame', { rearDropout: 'vertical' }), wheel_rear: wheel('fixed') }, 'chain-tension')!.verdict).toBe('incompatible');
    expect(rule({ frame: part('frame', { rearDropout: 'vertical', eccentricBb: true }), wheel_rear: wheel('fixed') }, 'chain-tension')!.verdict).toBe('compatible');
    expect(rule({ frame: part('frame', { rearDropout: 'track' }), wheel_rear: wheel('internal') }, 'chain-tension')!.verdict).toBe('compatible');
  });
  it('coaster hub: needs arm mount, removes rear brake requirement', () => {
    expect(v('frame', { coasterArmMount: false }, 'wheel_rear', { coasterBrake: true, axle: { kind: 'open', olnMm: 120 }, bsd: 622 })).toContain('conditional');
    const req = requiredSlots({ wheel_rear: part('wheel', { position: 'rear', hubGearing: 'internal', ighActuation: 'SHIMANO_NEXUS_3', coasterBrake: true }), frame: part('frame', { rearDerailleurMount: 'none' }) });
    expect(req).not.toContain('brake_rear');
    expect(req).not.toContain('rear_derailleur');
    expect(req).toContain('shifter_rear');
  });
  it('sprocket chainline vs ring', () => {
    const as = { frame: part('frame', { rearAxle: { kind: 'open', olnMm: 120 } }), crankset: part('crankset', { chainlineMm: 47.5 }), wheel_rear: part('wheel', { position: 'rear', hubGearing: 'single', cogChainlineMm: 42 }) };
    expect(rule(as, 'chainline')!.verdict).toBe('incompatible');
  });
});

describe('threaded steerer length', () => {
  const base = (len: number, thread: number) => ({
    frame: part('frame', { headTube: { upper: 'EC30', lower: 'EC30', lengthMm: 140 } }),
    headset: part('headset', { threaded: true, stackMm: 38, lowerStackMm: 12 }),
    fork: part('fork', { steerer: { threaded: true, upperMm: 25.4, crownRaceMm: 26.4, quillBoreMm: 22.2, lengthMm: len, threadLengthMm: thread } }, { physical: true }),
  });
  it('fits when length ≈ head tube + stack and threads reach the top cup', () => {
    expect(rule(base(178, 40), 'steerer-length')!.verdict).toBe('compatible');
  });
  it('too short, too long, threads too short', () => {
    expect(rule(base(170, 40), 'steerer-length')!.verdict).toBe('incompatible');
    expect(rule(base(190, 45), 'steerer-length')!.verdict).toBe('conditional');
    expect(rule(base(178, 20), 'steerer-length')!.findings.map((f) => f.code)).toContain('THREAD_LENGTH');
    expect(rule(base(178, 20), 'steerer-length')!.verdict).toBe('incompatible');
  });
});

describe('rotor thickness per caliper', () => {
  const caliper = { brakeType: 'disc_hydraulic', rotorThicknessMm: { min: 1.5, max: 2.0 } };
  it('new, worn and too-thick rotors', () => {
    expect(v('brake_front', caliper, 'rotor_front', { thicknessMm: 1.8, minThicknessMm: 1.5 })).toEqual(['compatible']);
    expect(v('brake_front', caliper, 'rotor_front', { thicknessMm: 1.8, minThicknessMm: 1.5, currentThicknessMm: 1.4 })).toEqual(['incompatible']);
    expect(v('brake_front', caliper, 'rotor_front', { thicknessMm: 2.3 })).toEqual(['incompatible']);
    expect(v('brake_front', { brakeType: 'disc_hydraulic' }, 'rotor_front', { thicknessMm: 1.8 })).toEqual(['unknown']);
  });
});

describe('dropper posts', () => {
  const post = { diameterMm: 30.9, dropper: true, dropperActuation: 'cable', dropperRouting: 'internal', minInsertionMm: 100, insertionLengthMm: 240 };
  it('routing and insertion', () => {
    expect(codes('frame', { seatTubeIdMm: 30.9, seatpostRouting: ['external'], maxInsertionMm: 300 }, 'seatpost', post)).toContain('DROPPER_ROUTING:incompatible');
    expect(codes('frame', { seatTubeIdMm: 30.9, seatpostRouting: ['internal'], maxInsertionMm: 200 }, 'seatpost', post)).toContain('DROPPER_INSERTION:conditional');
    expect(codes('frame', { seatTubeIdMm: 30.9, seatpostRouting: ['internal'], maxInsertionMm: 90 }, 'seatpost', post)).toContain('POST_INSERTION:incompatible');
    expect(v('frame', { seatTubeIdMm: 30.9, maxInsertionMm: 300 }, 'seatpost', { ...post, dropperActuation: 'wireless' })).toEqual(['compatible']);
  });
  it('unknown insertion depth on either side is unknown, never a fit (found adding the Giant Talon 3, issue #7)', () => {
    const frame = { seatTubeIdMm: 30.9, seatpostRouting: ['internal'] };
    expect(codes('frame', frame, 'seatpost', post)).toContain('DROPPER_INSERTION:unknown');                                  // frame depth unknown
    const { insertionLengthMm: _drop, ...noDepth } = post;
    expect(codes('frame', { ...frame, maxInsertionMm: 300 }, 'seatpost', noDepth)).toContain('DROPPER_INSERTION:unknown');  // post depth unknown
    expect(v('frame', frame, 'seatpost', noDepth)).toEqual(['unknown']);                                                    // was 'compatible'
  });
  it('remote must match actuation and (for hydraulic/wireless) the system', () => {
    expect(v('seatpost', post, 'dropper_remote', { actuation: 'cable' })).toEqual(['compatible']);
    expect(v('seatpost', { ...post, dropperActuation: 'hydraulic', dropperSystem: 'rockshox' }, 'dropper_remote', { actuation: 'hydraulic', system: 'fox' })).toEqual(['incompatible']);
    expect(requiredSlots({ seatpost: part('seatpost', post) })).toContain('dropper_remote');
  });
});

describe('fork travel', () => {
  const frame = { geometry: { designForkA2CMm: 470, maxForkTravelMm: 63 } };
  const fork = { suspension: 'coil', travelMm: 100, axleToCrownMm: 478 };
  it('over the frame max is incompatible; one side unknown is unknown, never a fit (found adding the Trek Dual Sport 2 Gen 4)', () => {
    expect(codes('frame', frame, 'fork', fork)).toContain('FORK_TRAVEL:incompatible');
    const { travelMm: _t, ...noTravel } = fork;
    expect(codes('frame', frame, 'fork', noTravel)).toContain('FORK_TRAVEL:unknown');                                   // was 'compatible'
    expect(codes('frame', { geometry: { designForkA2CMm: 470 } }, 'fork', fork)).toContain('FORK_TRAVEL:unknown');       // was 'compatible'
    expect(codes('frame', frame, 'fork', { suspension: 'rigid', axleToCrownMm: 470 })).not.toContain('FORK_TRAVEL:unknown'); // rigid: no travel
  });
});

describe('e-bike', () => {
  const bbs = { system: 'BAFANG', voltage: 36, mount: 'BB_SHELL_KIT', crankInterface: 'SQUARE_TAPER_JIS', bbShellFamily: 'BSA', bbShellWidthsMm: [68, 73], controllerMaxA: 25 };
  it('BB-shell kit vs frame shell', () => {
    expect(codes('frame', { bbShell: { family: 'BSA', widthMm: 68 } }, 'drive_unit', bbs)).toEqual(['MOTOR_MOUNT:compatible', 'MOTOR_CLEARANCE:conditional']);
    expect(v('frame', { bbShell: { family: 'PF41', widthMm: 92 } }, 'drive_unit', bbs)).toEqual(['incompatible']);
    expect(v('frame', { bbShell: { family: 'BSA', widthMm: 83 } }, 'drive_unit', bbs)).toEqual(['incompatible']);
    expect(v('frame', { motorMount: 'BOSCH_GEN4' }, 'drive_unit', { mount: 'BOSCH_GEN4' })).toEqual(['compatible']);
  });
  it('voltage, system, BMS current, battery mount', () => {
    expect(v('drive_unit', bbs, 'battery', { system: 'GENERIC', voltage: 48 })).toEqual(['incompatible']);
    expect(v('drive_unit', bbs, 'battery', { system: 'GENERIC', voltage: 36, maxDischargeA: 30 })).toEqual(['conditional']);
    expect(codes('drive_unit', bbs, 'battery', { system: 'GENERIC', voltage: 36, maxDischargeA: 15 })).toContain('BATTERY_CURRENT:incompatible');
    expect(v('drive_unit', bbs, 'battery', { system: 'BOSCH_SMART', voltage: 36 })).toEqual(['incompatible']);
    expect(v('frame', { downtubeBottleBosses: false }, 'battery', { mount: 'BOTTLE_CAGE' })).toEqual(['incompatible']);
  });
  it('build: mid-drive replaces BB, no double motors, required slots', () => {
    const as: Assignments = {
      drive_unit: part('drive_unit', bbs),
      bottom_bracket: part('bottom_bracket', { shellFamily: 'BSA', shellWidthsMm: [68], crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 122.5 }),
      wheel_front: part('wheel', { position: 'front', hubMotor: { system: 'GENERIC', voltage: 36 } }),
    };
    const r = rule(as, 'ebike-system')!;
    expect(r.findings.map((f) => f.code)).toEqual(expect.arrayContaining(['EBIKE_MOTORS', 'EBIKE_BB']));
    const req = requiredSlots({ drive_unit: as.drive_unit });
    expect(req).toEqual(expect.arrayContaining(['battery', 'ebike_display']));
    expect(req).not.toContain('bottom_bracket');
  });
  it('hub motor needs torque arms in open dropouts and is refused in a QR suspension fork', () => {
    const wheel = { bsd: 622, axle: { kind: 'open', olnMm: 100 }, hubMotor: { system: 'GENERIC', voltage: 36 } };
    expect(codes('fork', { axle: { kind: 'open', olnMm: 100 }, wheelBsds: [622], suspension: 'rigid' }, 'wheel_front', wheel)).toContain('TORQUE_ARM:conditional');
    expect(codes('fork', { axle: { kind: 'open', olnMm: 100 }, wheelBsds: [622], suspension: 'coil' }, 'wheel_front', wheel)).toContain('HUB_MOTOR_FORK:incompatible');
  });
});

describe('cross-compatibility tables', () => {
  it('Shimano 11s road shifter + 10s Dyna-Sys derailleur is conditional, not blocked', () => {
    expect(v('shifter_rear', { actuation: 'SHIMANO_ROAD_11', speeds: 11, indexing: 'indexed' }, 'rear_derailleur', { actuation: 'SHIMANO_MTB_10', speeds: [10] })).toEqual(['conditional']);
    expect(v('shifter_rear', { actuation: 'SHIMANO_MTB_10', speeds: 10, indexing: 'indexed' }, 'rear_derailleur', { actuation: 'SHIMANO_ROAD_11', speeds: [11] })).toEqual(['incompatible']);
  });
  it('front: SRAM MTB → Shimano MTB conditional; road legacy ↔ road 11 incompatible; road ↔ MTB incompatible', () => {
    expect(v('shifter_front', { actuation: 'SRAM_MTB', positions: 2 }, 'front_derailleur', { actuation: 'SHIMANO_MTB_LEGACY', ringCount: 2 })).toEqual(['conditional']);
    expect(v('shifter_front', { actuation: 'SHIMANO_ROAD_LEGACY', positions: 2 }, 'front_derailleur', { actuation: 'SHIMANO_ROAD_11', ringCount: 2 })).toEqual(['incompatible']);
    expect(v('shifter_front', { actuation: 'SHIMANO_ROAD_LEGACY', positions: 2 }, 'front_derailleur', { actuation: 'SHIMANO_MTB_LEGACY', ringCount: 2 })).toEqual(['incompatible']);
  });
});

describe('frame geometry', () => {
  const frame = { geometry: { designForkA2CMm: 440, maxForkTravelMm: 100 } };
  it('A2C and travel', () => {
    const geometry = (fork: Specs) => connectionResult(CONNECTIONS.find((c) => c.id === 'frame-fork')!, frame, fork).verdict;
    expect(geometry({ axleToCrownMm: 445, travelMm: 80 })).toBe('compatible');
    expect(geometry({ axleToCrownMm: 455, travelMm: 100 })).toBe('conditional');
    expect(geometry({ axleToCrownMm: 395, travelMm: 0 })).toBe('incompatible'); // rigid fork in a suspension frame: −45mm
    expect(geometry({ axleToCrownMm: 450, travelMm: 120 })).toBe('incompatible');
    expect(missingFields('frame', {})).toContain('geometry.designForkA2CMm');
  });
  it('rider fit: standover and seatpost reach', () => {
    const f = { geometry: { standoverMm: 780, seatTubeLengthMm: 470 }, maxInsertionMm: 250 };
    const ok = fitChecks({ inseamCm: 86 }, 'mtb', f, { lengthMm: 400, minInsertionMm: 100 });
    expect(ok.verdict).toBe('compatible');
    expect(fitChecks({ inseamCm: 76 }, 'mtb', f, null).checks[0]!.verdict).toBe('incompatible'); // 760 - 780 < 0
    expect(fitChecks({ inseamCm: 100 }, 'mtb', f, { lengthMm: 350, minInsertionMm: 100 }).checks.find((c) => c.check === 'seatpost_reach')!.verdict).toBe('incompatible'); // too short
  });
});

describe('found by fuzzing with parts the seed catalog does not have', () => {
  it('a 10T cog needs a derailleur known to reach it; every derailleur reaches 11T', () => {
    const cassette = (minCog?: number) => ({ speeds: 12, maxCog: 51, ...(minCog ? { minCog } : {}) });
    const rd = (minCog?: number) => ({ speeds: [12], maxCog: 51, ...(minCog ? { minCog } : {}) });
    expect(v('cassette', cassette(10), 'rear_derailleur', rd(10))).toEqual(['compatible']);
    expect(v('cassette', cassette(10), 'rear_derailleur', rd(11))).toEqual(['incompatible']);
    expect(v('cassette', cassette(10), 'rear_derailleur', rd())).toEqual(['unknown']);
    expect(v('cassette', cassette(11), 'rear_derailleur', rd())).toEqual(['compatible']);
    expect(v('cassette', cassette(), 'rear_derailleur', rd(11))).toEqual(['unknown']);
  });
  it('motor and battery state their currents, unless one maker matched them', () => {
    const du = (o: Specs) => ({ system: 'BAFANG', voltage: 48, controllerMaxA: 25, ...o }), bat = (o: Specs) => ({ system: 'BAFANG', voltage: 48, maxDischargeA: 30, ...o });
    expect(v('drive_unit', du({}), 'battery', bat({}))).toEqual(['compatible']);
    expect(v('drive_unit', du({}), 'battery', bat({ maxDischargeA: 20 }))).toEqual(['incompatible']);
    expect(v('drive_unit', du({}), 'battery', bat({ maxDischargeA: undefined }))).toEqual(['unknown']);
    const bosch = { system: 'BOSCH_SMART', voltage: 36, controllerMaxA: undefined, maxDischargeA: undefined };
    expect(v('drive_unit', du(bosch), 'battery', bat(bosch))).toEqual(['compatible']);
  });
  it('a front hub motor in a fork nobody described is not a matter of torque arms', () => {
    const fork = (suspension?: string) => ({ axle: { kind: 'open', olnMm: 100 }, wheelBsds: [622], brakeMounts: [{ type: 'CANTI_POSTS' }], ...(suspension ? { suspension } : {}) });
    const wheel = { position: 'front', bsd: 622, axle: { kind: 'open', olnMm: 100 }, brakeSurface: 'rim', hubMotor: { system: 'GENERIC', voltage: 36 } };
    const motor = (s?: string) => connectionResult(CONNECTIONS.find((c) => c.id === 'fork-wheel_front')!, fork(s), wheel).verdict;
    expect([motor('rigid'), motor('coil'), motor()]).toEqual(['conditional', 'incompatible', 'unknown']);
  });
  it('contradictory specs are refused at the door', () => {
    expect(validateSpecs('frame', { motorMount: 'BOSCH_GEN4', bbShell: { family: 'BSA', widthMm: 73 } }).ok).toBe(false);
    expect(validateSpecs('frame', { motorMount: 'BB_SHELL_KIT', bbShell: { family: 'BSA', widthMm: 73 } }).ok).toBe(true);
    expect(validateSpecs('brake', { brakeType: 'disc_hydraulic', brakeActuation: 'mechanical' }).ok).toBe(false);
    expect(validateSpecs('brake', { brakeType: 'v_brake', brakeActuation: 'hydraulic' }).ok).toBe(true); // Magura HS
  });
});

describe('tyre/rim table & hookless', () => {
  afterEach(() => setTireRimTable(DEFAULT_TIRE_RIM_TABLE));
  it('ISO point: 29mm on 25mm inner is permitted; table is replaceable', () => {
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hooked' }, 'tire_rear', { bsd: 622, widthMm: 29 })).toEqual(['compatible']);
    setTireRimTable([[10, 30, 40], [40, 30, 40]]);
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hooked' }, 'tire_rear', { bsd: 622, widthMm: 29 })).toEqual(['conditional']);
  });
  it('hookless needs tubeless-ready tyres', () => {
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hookless' }, 'tire_rear', { bsd: 622, widthMm: 40, tubeless: false })).toEqual(['incompatible']);
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hookless' }, 'tire_rear', { bsd: 622, widthMm: 40, tubeless: true, hooklessApproved: true })).toEqual(['compatible']);
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hookless' }, 'tire_rear', { bsd: 622, widthMm: 40, tubeless: true })).toEqual(['unknown']); // approved or not?
    expect(v('wheel_rear', { bsd: 622, rimInnerWidthMm: 25 }, 'tire_rear', { bsd: 622, widthMm: 40, tubeless: false })).toEqual(['unknown']); // hooked or not?
  });
});

describe('parser coverage', () => {
  const specs = (t: string) => Object.fromEntries(parseListing(t).fields.map((f) => [f.path, f.value]));
  it('SRAM, microSHIFT, CUES, GRX', () => {
    expect(specs('SRAM GX Eagle rear derailleur')).toMatchObject({ actuation: 'SRAM_1_1', speeds: [12] });
    expect(specs('microSHIFT Advent X rear derailleur')).toMatchObject({ actuation: 'MICROSHIFT_ADVENT_X', speeds: [10] });
    expect(specs('Shimano RD-U6000 rear derailleur')).toMatchObject({ actuation: 'SHIMANO_LINKGLIDE' });
    expect(specs('Shimano RD-RX400 rear derailleur')).toMatchObject({ actuation: 'SHIMANO_ROAD_11', speeds: [10] });
  });
  it('IGH, coaster, single speed, e-bike, dropper', () => {
    expect(specs('Shimano Nexus 3 coaster brake hub wheel 28')).toMatchObject({ hubGearing: 'internal', internalGears: 3, coasterBrake: true });
    expect(parseListing('Shimano Nexus 8 grip shifter').partType?.value).toBe('shifter');
    expect(specs('KMC 1/8" single speed chain')).toMatchObject({ speeds: 1, widthIn: '1/8' });
    expect(specs('Bafang BBS02 48V 750W mid drive')).toMatchObject({ system: 'BAFANG', mount: 'BB_SHELL_KIT', voltage: 48, powerW: 750 });
    expect(parseListing('36V 13Ah 468Wh hailong battery').partType?.value).toBe('battery');
    expect(specs('30.9 dropper post 125mm travel internal cable')).toMatchObject({ dropper: true, dropperRouting: 'internal', dropperActuation: 'cable', strokeMm: 125 });
  });
});

describe('candidate evaluation with new parts', () => {
  it('a fixed cog is refused for a freewheel-threaded rear wheel', () => {
    const as: Assignments = { wheel_rear: part('wheel', { position: 'rear', freehub: 'FREEWHEEL_THREADED', hubGearing: 'single' }) };
    expect(evaluateCandidate(as, 'cassette', part('cassette', { speeds: 1, minCog: 16, maxCog: 16, mount: 'TRACK_COG', cogWidthIn: '1/8' })).verdict).toBe('incompatible');
  });
});
