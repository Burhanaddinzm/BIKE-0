import { describe, expect, it } from 'vitest';
import { checkBuild, checkPair, connectionResult, evaluateCandidate, type Assignments, type BuildPart } from '../../src/domain/engine.js';
import { missingFields, validateSpecs, type PartType, type Specs } from '../../src/domain/partTypes.js';
import { CONNECTIONS } from '../../src/domain/rules.js';

const verdictOf = (slotA: any, a: Specs, slotB: any, b: Specs) => checkPair(slotA, a, slotB, b).map((r) => r.verdict);
/** One named check, for pairs that have several. */
const check = (id: string, a: Specs, b: Specs) => connectionResult(CONNECTIONS.find((c) => c.id === id)!, a, b);
const part = (partType: PartType, specs: Specs, extra: Partial<BuildPart> = {}): BuildPart => {
  const v = validateSpecs(partType, specs);
  if (!v.ok) throw new Error(`${partType}: ${JSON.stringify(v.errors)}`);
  return { ref: partType, partType, specs: v.specs, verified: true, physical: false, ...extra };
};

describe('pairwise rules', () => {
  it('BSA 68 frame takes Hollowtech II BB, rejects BB92', () => {
    const frame = { bbShell: { family: 'BSA', widthMm: 68 } };
    expect(verdictOf('frame', frame, 'bottom_bracket', { shellFamily: 'BSA', shellWidthsMm: [68, 73], crankInterface: 'HOLLOWTECH_II' })).toEqual(['compatible']);
    expect(verdictOf('frame', frame, 'bottom_bracket', { shellFamily: 'PF41', shellWidthsMm: [89.5, 92], crankInterface: 'HOLLOWTECH_II' })).toEqual(['incompatible']);
  });

  it('square taper JIS vs ISO is incompatible; spindle length mismatch is conditional', () => {
    expect(verdictOf('bottom_bracket', { crankInterface: 'SQUARE_TAPER_ISO', spindleLengthMm: 113 }, 'crankset', { spindleInterface: 'SQUARE_TAPER_JIS' })).toEqual(['incompatible']);
    const r = checkPair('bottom_bracket', { crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 122.5 }, 'crankset', { spindleInterface: 'SQUARE_TAPER_JIS', recommendedSpindleLengthsMm: [113] });
    expect(r[0]!.verdict).toBe('conditional');
    expect(r[0]!.findings[0]!.requires).toEqual(['bottom bracket with a 113mm spindle']);
  });

  it('1" JIS vs ISO crown race is caught', () => {
    const fork = { steerer: { threaded: true, upperMm: 25.4, crownRaceMm: 27, quillBoreMm: 22.2 } };
    const hs = { upperCup: 'EC30', lowerCup: 'EC30', upperSteererMm: 25.4, crownRaceMm: 26.4, threaded: true };
    const r = checkPair('fork', fork, 'headset', hs);
    expect(r[0]!.verdict).toBe('incompatible');
    expect(r[0]!.findings.map((f) => f.code)).toContain('CROWN_RACE');
  });

  it('seatpost: exact ok, smaller needs shim, larger fails', () => {
    expect(verdictOf('frame', { seatTubeIdMm: 27.2 }, 'seatpost', { diameterMm: 27.2, dropper: false })).toEqual(['compatible']);
    expect(verdictOf('frame', { seatTubeIdMm: 31.6 }, 'seatpost', { diameterMm: 27.2, dropper: false })).toEqual(['conditional']);
    expect(verdictOf('frame', { seatTubeIdMm: 27.2 }, 'seatpost', { diameterMm: 30.9, dropper: false })).toEqual(['incompatible']);
    expect(verdictOf('frame', { seatTubeIdMm: 27.2 }, 'seatpost', { diameterMm: 27.2 })).toEqual(['unknown']); // dropper or not must be stated
  });

  it('MTB lever does not fit drop bar', () => {
    expect(verdictOf('handlebar', { controlDiameterMm: 23.8 }, 'brake_lever_front', { brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 })).toEqual(['incompatible']);
  });

  it('missing data is never a fit', () => {
    expect(verdictOf('frame', {}, 'seatpost', { diameterMm: 27.2 })).toEqual(['unknown']);
  });

  it('missing data is unknown, not "does not fit" and not a kit nobody can name', () => {
    const disp = { barClampMm: 31.8 };
    expect(verdictOf('handlebar', {}, 'ebike_display', disp)).toEqual(['unknown']);
    expect(verdictOf('handlebar', { clampMm: 25.4 }, 'ebike_display', disp)).toEqual(['unknown']); // the grip area might be 31.8
    expect(verdictOf('handlebar', { clampMm: 25.4, controlDiameterMm: 22.2 }, 'ebike_display', disp)).toEqual(['conditional']);
    const threaded = { steerer: { threaded: true, upperMm: 28.6, crownRaceMm: 30, quillBoreMm: 25.4 } };
    expect(verdictOf('fork', threaded, 'stem', { type: 'threadless' })).toEqual(['unknown']); // which adapter?
    expect(verdictOf('fork', threaded, 'stem', { type: 'threadless', steererClampMm: 28.6 })).toEqual(['conditional']);
    // an HG cassette may need a spacer: that depends on its number of cogs
    expect(verdictOf('wheel_rear', { freehub: 'HG_8_10' }, 'cassette', { mount: 'HG' })).toEqual(['unknown']);
    expect(verdictOf('wheel_rear', { brakeSurface: 'disc' }, 'brake_rear', { brakeType: 'disc_mechanical' })).toEqual(['unknown']);
    const thru = (diameterMm?: number) => ({ kind: 'thru', olnMm: 142, ...(diameterMm ? { diameterMm } : {}) });
    expect(check('frame-wheel_rear', { rearAxle: thru(12), wheelBsds: [622] }, { bsd: 622, axle: thru(), coasterBrake: false }).verdict).toBe('unknown');
  });

  it('a suspension fork needs a known travel and a frame with a known limit', () => {
    const frame = (max?: number) => ({ geometry: { designForkA2CMm: 480, ...(max ? { maxForkTravelMm: max } : {}) } });
    const fork = (o: object) => ({ axleToCrownMm: 480, ...o });
    const v = (f: Specs, k: Specs) => check('frame-fork', f, k).verdict;
    expect(v(frame(100), fork({ suspension: 'coil', travelMm: 100 }))).toBe('compatible');
    expect(v(frame(100), fork({ suspension: 'coil', travelMm: 120 }))).toBe('incompatible');
    expect(v(frame(), fork({ suspension: 'coil' }))).toBe('unknown'); // used to pass: neither side said anything
    expect(v(frame(), fork({}))).toBe('unknown'); // rigid or suspension?
    expect(v(frame(), fork({ suspension: 'rigid' }))).toBe('compatible');
  });

  it('a fork must go through the head tube, not just have the right length', () => {
    const r = (head: string, steerer: [number, number], bsd = 622) =>
      check('frame-fork_steerer', { headTube: { upper: head.split('/')[0], lower: head.split('/')[1] }, wheelBsds: [622] }, { steerer: { threaded: false, upperMm: steerer[0], crownRaceMm: steerer[1] }, wheelBsds: [bsd] });
    const straight: [number, number] = [28.6, 30], tapered: [number, number] = [28.6, 39.8], inch: [number, number] = [25.4, 26.4];
    for (const [head, fork] of [['EC34/EC34', straight], ['ZS44/ZS44', straight], ['ZS44/ZS56', straight], ['ZS44/ZS56', tapered], ['IS42/IS52', tapered], ['ZS44/EC44', tapered], ['EC30/EC30', inch]] as const) expect(r(head, fork).verdict, `${fork} in ${head}`).toBe('compatible');
    for (const [head, fork] of [['EC34/EC34', tapered], ['IS42/IS42', tapered], ['EC30/EC30', straight]] as const) expect(r(head, fork).verdict, `${fork} in ${head}`).toBe('incompatible');
    expect(r('ZS44/ZS44', tapered)).toMatchObject({ verdict: 'conditional', findings: [{ requires: ['headset with an external lower cup (EC44/40)'] }] });
    expect(r('EC34/EC34', inch)).toMatchObject({ verdict: 'conditional', findings: [{ requires: ['reducer headset (1-1/8" head tube to 1" steerer)'] }] });
    expect(r('ZS44/ZS44', straight, 559)).toMatchObject({ verdict: 'conditional', findings: [{ code: 'WHEEL_SIZE' }] });
    // that external cup presses into the same 44mm bore
    const headset = { upperCup: 'ZS44', lowerCup: 'EC44' };
    expect(verdictOf('frame', { headTube: { upper: 'ZS44', lower: 'ZS44' } }, 'headset', headset)).toEqual(['compatible']);
    expect(verdictOf('frame', { headTube: { upper: 'ZS44', lower: 'ZS56' } }, 'headset', headset)).toEqual(['incompatible']);
  });

  it('a tyre has to be the right wheel size for the frame, not just narrow enough', () => {
    const frame = { wheelBsds: [622], maxTireWidthMm: 60 };
    expect(verdictOf('frame', frame, 'tire_rear', { bsd: 622, widthMm: 54 })).toEqual(['compatible']);
    expect(verdictOf('frame', frame, 'tire_rear', { bsd: 559, widthMm: 54 })).toEqual(['incompatible']);
    expect(verdictOf('frame', { maxTireWidthMm: 60 }, 'tire_rear', { bsd: 559, widthMm: 54 })).toEqual(['unknown']);
  });

  it('freehub: HG on 11s road body needs spacer; HG_11 on 8-10 body fails; XD on XDR conditional', () => {
    expect(verdictOf('wheel_rear', { freehub: 'HG_11' }, 'cassette', { mount: 'HG', speeds: 10 })).toEqual(['conditional']);
    expect(verdictOf('wheel_rear', { freehub: 'HG_8_10' }, 'cassette', { mount: 'HG_11', speeds: 11 })).toEqual(['incompatible']);
    expect(verdictOf('wheel_rear', { freehub: 'XDR' }, 'cassette', { mount: 'XD', speeds: 12 })).toEqual(['conditional']);
    expect(verdictOf('wheel_rear', { freehub: 'HG_8_10' }, 'cassette', { mount: 'HG', speeds: 7 })).toEqual(['conditional']);
  });

  it('chain families: 7 & 8 interchangeable, 9 vs 10 not', () => {
    expect(verdictOf('cassette', { speeds: 7 }, 'chain', { speeds: 8 })).toEqual(['compatible']);
    expect(verdictOf('cassette', { speeds: 9 }, 'chain', { speeds: 10 })).toEqual(['incompatible']);
  });

  it('Shimano MTB 10 shifter will not index a legacy 9s derailleur', () => {
    expect(verdictOf('shifter_rear', { actuation: 'SHIMANO_MTB_10', speeds: 10, indexing: 'indexed' }, 'rear_derailleur', { actuation: 'SHIMANO_LEGACY', speeds: [9], maxCog: 34 })).toEqual(['incompatible']);
  });

  it('brakes: V-brake + road lever conditional, canti + MTB V lever incompatible, DOT vs mineral incompatible', () => {
    expect(verdictOf('brake_front', { brakeType: 'v_brake', brakeActuation: 'mechanical', pull: 'long' }, 'brake_lever_front', { brakeActuation: 'mechanical', pull: 'short' })).toEqual(['conditional']);
    expect(verdictOf('brake_front', { brakeType: 'cantilever', brakeActuation: 'mechanical', pull: 'short' }, 'brake_lever_front', { brakeActuation: 'mechanical', pull: 'long' })).toEqual(['incompatible']);
    expect(verdictOf('brake_rear', { brakeType: 'disc_hydraulic', brakeActuation: 'hydraulic', fluid: 'dot', hydraulicSystem: 'sram' }, 'brake_lever_rear', { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'shimano' })).toEqual(['incompatible']);
  });

  it('rotors: adapter for upsizing, centerlock rotor on 6-bolt fails', () => {
    expect(verdictOf('fork', { brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 203 }] }, 'rotor_front', { diameterMm: 180 })).toEqual(['conditional']);
    expect(verdictOf('fork', { brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }] }, 'rotor_front', { diameterMm: 203 })).toEqual(['incompatible']);
    expect(verdictOf('wheel_front', { discMount: 'six_bolt' }, 'rotor_front', { mount: 'centerlock' })).toEqual(['incompatible']);
  });

  it('fork with canti posts + IS tabs takes both V-brake and (adapted) post-mount disc', () => {
    const fork = { brakeMounts: [{ type: 'CANTI_POSTS' }, { type: 'DISC_IS', baseRotorMm: 160 }] };
    expect(verdictOf('fork', fork, 'brake_front', { brakeType: 'v_brake', pull: 'long' })).toEqual(['compatible']);
    expect(verdictOf('fork', fork, 'brake_front', { brakeType: 'disc_mechanical', caliperMount: 'post', pull: 'long' })).toEqual(['conditional']);
    expect(verdictOf('fork', fork, 'rotor_front', { diameterMm: 160 })).toEqual(['compatible']);
    expect(verdictOf('fork', { brakeMounts: [{ type: 'CANTI_POSTS' }] }, 'rotor_front', { diameterMm: 160 })).toEqual(['incompatible']);
  });

  it('QR hub fits open dropouts, boost thru fails on non-boost, convertible hub is conditional', () => {
    const wheelIn = (fork: Specs, wheel: Specs) => check('fork-wheel_front', fork, wheel).verdict;
    const fork = { axle: { kind: 'thru', olnMm: 100, diameterMm: 15 }, wheelBsds: [622] };
    expect(wheelIn(fork, { bsd: 622, axle: { kind: 'thru', olnMm: 110, diameterMm: 15 } })).toBe('incompatible');
    expect(wheelIn(fork, { bsd: 622, axle: { kind: 'open', olnMm: 100 }, axleConversions: [{ kind: 'thru', olnMm: 100, diameterMm: 15 }] })).toBe('conditional');
    expect(wheelIn({ axle: { kind: 'open', olnMm: 100 }, wheelBsds: [559] }, { bsd: 559, axle: { kind: 'open', olnMm: 100 } })).toBe('compatible');
  });

  it('a wheel that cannot be braked on this frame does not fit it', () => {
    const brakes = (mounts: string[] | undefined, wheel: Specs) =>
      check('frame-wheel_rear_brake', { rearBrakeMounts: mounts?.map((type) => ({ type })) }, { position: 'rear', coasterBrake: false, ...wheel });
    const rim = { brakeSurface: 'rim', discMount: 'none' }, disc = { brakeSurface: 'disc', discMount: 'six_bolt' };
    expect(brakes(['DISC_POST'], disc).verdict).toBe('compatible');
    expect(brakes(['CANTI_POSTS'], rim).verdict).toBe('compatible');
    expect(brakes(['CANTI_POSTS', 'DISC_IS'], disc).verdict).toBe('compatible'); // frame with both
    expect(brakes(['DISC_POST'], rim)).toMatchObject({ verdict: 'incompatible', findings: [{ code: 'WHEEL_BRAKE', message: 'frame takes disc brakes only, and this wheel has no disc mount' }] });
    expect(brakes(['CANTI_POSTS'], disc).verdict).toBe('incompatible');
    expect(brakes(undefined, rim).verdict).toBe('unknown');
    expect(brakes(['DISC_POST'], {}).verdict).toBe('unknown');
    expect(brakes(['DISC_POST'], { ...rim, coasterBrake: undefined }).verdict).toBe('unknown'); // it may have a coaster brake
    // coaster brakes and fixed gears brake through the pedals, and a frame without any mount asks nothing of the wheel
    for (const r of [brakes(['DISC_POST'], { ...rim, coasterBrake: true }), brakes(['RIM_CALIPER'], { brakeSurface: 'none', hubGearing: 'fixed' }), brakes(['NONE'], rim)]) expect(r).toMatchObject({ applies: false, findings: [] });
  });

  it('tyre width vs rim: 25mm on 17mm inner fine, 60mm on 15mm unsafe, hookless approval enforced', () => {
    expect(verdictOf('wheel_rear', { bsd: 622, rimInnerWidthMm: 17, rimType: 'hooked' }, 'tire_rear', { bsd: 622, widthMm: 25 })).toEqual(['compatible']);
    expect(verdictOf('wheel_rear', { bsd: 622, rimInnerWidthMm: 15, rimType: 'hooked' }, 'tire_rear', { bsd: 622, widthMm: 60 })).toEqual(['incompatible']);
    expect(verdictOf('wheel_rear', { bsd: 622, rimInnerWidthMm: 25, rimType: 'hookless' }, 'tire_rear', { bsd: 622, widthMm: 40, hooklessApproved: false })).toEqual(['incompatible']);
  });
});

describe('spec validation', () => {
  it('rejects unknown standards and unknown fields', () => {
    expect(validateSpecs('frame', { bbShell: { family: 'BSAX', widthMm: 68 } }).ok).toBe(false);
    expect(validateSpecs('seatpost', { diameterMm: 27.2, colour: 'red' }).ok).toBe(false);
    expect(validateSpecs('shifter', { position: 'rear', actuation: 'SRAM_ROAD' }).ok).toBe(false); // front actuation on rear shifter
  });
  it('completeness gate lists conditional requirements', () => {
    expect(missingFields('brake', { brakeType: 'rim_caliper' })).toEqual(expect.arrayContaining(['reachMinMm', 'reachMaxMm', 'pull']));
    expect(missingFields('wheel', { position: 'rear', bsd: 622, rimInnerWidthMm: 17, rimType: 'hooked', axle: { kind: 'open', olnMm: 130 }, brakeSurface: 'rim' })).toEqual(['freehub', 'hubGearing', 'coasterBrake']);
  });
});

describe('build checks', () => {
  const build = (): Assignments => ({
    frame: part('frame', { bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34', lengthMm: 150 }, seatTubeIdMm: 27.2, rearAxle: { kind: 'open', olnMm: 130 }, wheelBsds: [622], maxTireWidthMm: 28, rearBrakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 47, caliperMount: 'recessed' }], frontDerailleurMount: { type: 'braze_on' }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger' }),
    rear_derailleur: part('rear_derailleur', { speeds: [8], actuation: 'SHIMANO_LEGACY', maxCog: 32, capacityTeeth: 37, mount: 'hanger' }),
    cassette: part('cassette', { speeds: 8, minCog: 11, maxCog: 32, mount: 'HG' }),
    crankset: part('crankset', { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [34, 50], speeds: [7, 8, 9] }),
  });

  it('rd capacity: 11-32 + 34/50 = 37T fits a 37T derailleur, not a 33T one', () => {
    const b = build();
    expect(checkBuild(b).buildRules.find((r) => r.rule === 'rd-capacity')!.verdict).toBe('compatible');
    b.rear_derailleur = part('rear_derailleur', { speeds: [8], actuation: 'SHIMANO_LEGACY', maxCog: 32, capacityTeeth: 33, mount: 'hanger' });
    expect(checkBuild(b).buildRules.find((r) => r.rule === 'rd-capacity')!.verdict).toBe('incompatible');
  });

  it('incomplete build is never a guaranteed fit and lists missing slots', () => {
    const r = checkBuild(build());
    expect(r.guaranteedFit).toBe(false);
    expect(r.missingSlots).toEqual(expect.arrayContaining(['fork', 'front_derailleur', 'shifter_front', 'chain']));
  });

  it('used fork without measured steerer length is unknown', () => {
    const b = build();
    const fork = part('fork', { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: { kind: 'open', olnMm: 100 }, wheelBsds: [622], maxTireWidthMm: 28, brakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 47 }] }, { physical: true });
    expect(evaluateCandidate(b, 'fork', fork).buildRules.find((r) => r.rule === 'steerer-length')!.verdict).toBe('unknown');
  });

  it('steerer too short is incompatible', () => {
    const b = { ...build(), headset: part('headset', { upperCup: 'EC34', lowerCup: 'EC34', upperSteererMm: 28.6, crownRaceMm: 30, threaded: false, stackMm: 25 }), stem: part('stem', { type: 'threadless', steererClampMm: 28.6, barClampMm: 31.8, stackHeightMm: 40 }) };
    const fork = part('fork', { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30, lengthMm: 190 }, axle: { kind: 'open', olnMm: 100 }, wheelBsds: [622], maxTireWidthMm: 28, brakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 47 }] }, { physical: true });
    const r = evaluateCandidate(b, 'fork', fork);
    expect(r.buildRules.find((x) => x.rule === 'steerer-length')!.verdict).toBe('incompatible'); // needs 150+25+40-3 = 212
  });

  it('a guarantee needs verified data on both sides, and something to check', () => {
    const post = part('seatpost', { diameterMm: 27.2, dropper: false });
    const frame = part('frame', { seatTubeIdMm: 27.2 });
    expect(evaluateCandidate({ frame }, 'seatpost', post)).toMatchObject({ verdict: 'compatible', guaranteedFit: true, unverified: [] });
    expect(evaluateCandidate({ frame: { ...frame, verified: false } }, 'seatpost', post)).toMatchObject({ verdict: 'compatible', guaranteedFit: false, unverified: ['frame'] });
    expect(evaluateCandidate({ frame }, 'seatpost', { ...post, verified: false })).toMatchObject({ guaranteedFit: false, unverified: ['seatpost'] });
    expect(evaluateCandidate({}, 'seatpost', post).guaranteedFit).toBe(false); // an empty build proves nothing
    // unverified parts the seatpost never touches do not matter
    expect(evaluateCandidate({ frame, chain: part('chain', { speeds: 9 }, { verified: false }) }, 'seatpost', post).guaranteedFit).toBe(true);
  });

  it('a check with nothing to check says so', () => {
    const bar = checkPair('frame', {}, 'shifter_rear', { position: 'rear', mount: 'bar' })[0]!;
    expect(bar).toMatchObject({ applies: false, verdict: 'compatible', findings: [] });
    expect(checkPair('frame', { seatTubeIdMm: 27.2 }, 'seatpost', { diameterMm: 27.2, dropper: false })[0]!.applies).toBe(true);
  });

  it('with a mid-drive the motor sets the chainline, not the crank', () => {
    const as = (motor: Specs): Assignments => ({ frame: part('frame', { rearAxle: { kind: 'open', olnMm: 135 } }), crankset: part('crankset', { chainlineMm: 48.5 }), drive_unit: part('drive_unit', motor) });
    const line = (motor: Specs) => checkBuild(as(motor)).buildRules.find((r) => r.rule === 'chainline')!;
    expect(line({ chainlineMm: 49 }).verdict).toBe('compatible');
    expect(line({})).toMatchObject({ verdict: 'unknown', findings: [{ message: 'Missing data: drive_unit.chainlineMm' }] });
  });

  it('hub motor and battery: unknown voltage is unknown, a generic battery is a job for the bench', () => {
    const system = (battery: Specs) => checkBuild({ wheel_front: part('wheel', { position: 'front', hubMotor: { system: 'BAFANG', voltage: 36 } }), battery: part('battery', battery) }).buildRules.find((r) => r.rule === 'ebike-system')!;
    expect(system({ system: 'BAFANG', voltage: 36 }).verdict).toBe('compatible');
    expect(system({ system: 'BAFANG', voltage: 48 }).verdict).toBe('incompatible');
    expect(system({ system: 'BAFANG' })).toMatchObject({ verdict: 'unknown', findings: [{ message: 'Missing data: battery.voltage' }] });
    expect(system({ system: 'GENERIC', voltage: 36 }).verdict).toBe('conditional');
  });

  it('integrated lever can fill shifter and brake lever slots; wheel position enforced', () => {
    const sti = part('integrated_lever', { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 });
    expect(checkBuild({ shifter_rear: sti, brake_lever_rear: sti }).slotErrors).toEqual([]);
    const front = part('wheel', { position: 'front', bsd: 622 });
    expect(evaluateCandidate({}, 'wheel_rear', front).verdict).toBe('incompatible');
  });
});
