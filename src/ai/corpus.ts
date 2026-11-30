import type { PartType } from '../domain/partTypes.js';

/**
 * Golden corpus: real-world listing titles and intake notes, with what the parser must read and,
 * just as important, what it must NOT read. Add a line whenever you find a listing it gets wrong.
 *
 * [text, partType, fields that must match, { brand, absent: fields that must not be extracted }]
 */
export type CorpusCase = [string, PartType | null, Record<string, unknown>, { brand?: string | null; absent?: string[] }?];

export const CORPUS: CorpusCase[] = [
  // drivetrain
  ['Shimano Deore RD-M591 9 speed rear derailleur, used, good condition', 'rear_derailleur', { speeds: [9], actuation: 'SHIMANO_LEGACY' }, { brand: 'Shimano' }],
  ['SRAM GX Eagle rear derailleur', 'rear_derailleur', { actuation: 'SRAM_1_1', speeds: [12] }, { brand: 'SRAM' }],
  ['Sram X5 9 speed trigger shifter right', 'shifter', { position: 'rear', actuation: 'SRAM_1_1', speeds: 9 }],
  ['Sram Force 22 rear derailleur 11 speed', 'rear_derailleur', { actuation: 'SRAM_EXACT_ROAD', speeds: [11] }],
  ['Shimano Altus SL-M2000 9 speed shifter right', 'shifter', { position: 'rear', speeds: 9, actuation: 'SHIMANO_LEGACY' }],
  ['Shimano 105 R7000 11 speed cassette 11-32', 'cassette', { speeds: 11, minCog: 11, maxCog: 32 }],
  ['KMC X9 chain 9 speed', 'chain', { speeds: 9 }, { brand: 'KMC' }],
  ['Single speed chain 1/8"', 'chain', { speeds: 1, widthIn: '1/8' }],
  ['Crankset 42/32/22 square taper 170mm', 'crankset', { chainrings: [22, 32, 42], spindleInterface: 'SQUARE_TAPER_JIS' }],
  ['Square taper bottom bracket BSA 68mm 113mm', 'bottom_bracket', { crankInterface: 'SQUARE_TAPER_JIS', shellFamily: 'BSA', spindleLengthMm: 113, shellWidthsMm: [68] }],
  ['Shimano FD-M371 front derailleur 34.9 clamp', 'front_derailleur', { mount: 'clamp', clampDiametersMm: [34.9] }],
  ['Chain guard for crankset', 'crankset', {}],
  // brakes: the first part noun decides
  ['Tektro mechanical disc brake post mount 160mm rotor', 'brake', { brakeType: 'disc_mechanical', caliperMount: 'post' }, { absent: ['diameterMm'] }],
  ['Shimano disc brake rotor 160mm 6 bolt', 'rotor', { diameterMm: 160, mount: 'six_bolt' }],
  ['160mm rotor for disc brake, centerlock', 'rotor', { diameterMm: 160, mount: 'centerlock' }],
  ['Shimano MT200 hydraulic disc brake set mineral', 'brake', { brakeType: 'disc_hydraulic', fluid: 'mineral' }],
  ['Tektro rim brake caliper long reach', 'brake', { brakeType: 'rim_caliper' }],
  ['Disc caliper, post mount, cable', 'brake', { caliperMount: 'post' }, { absent: ['brakeType'] }], // not a rim caliper; cable alone does not say mechanical disc
  ['Magura HS33 hydraulic rim brake', 'brake', {}, { absent: ['brakeType'] }],
  ['V-brake levers alloy pair', 'brake_lever', {}],
  ['Avid BB7 V-brake, front', 'brake', { brakeType: 'v_brake', pull: 'long' }],
  // wheels and tyres
  ['Schwalbe Marathon 700x38c tyre', 'tire', { widthMm: 38 }, { brand: 'Schwalbe' }],
  ['Schwalbe Marathon 37-622 tyre', 'tire', { bsd: 622, widthMm: 37 }],
  ['Kenda 26 x 2.10 tire', 'tire', { bsd: 559, widthMm: 54 }],
  ['Maxxis Ardent 26 x 2.25 tyre', 'tire', { bsd: 559, widthMm: 57 }],
  ['Continental 28 inch tyre 40mm', 'tire', { bsd: 622, widthMm: 40 }],
  ['Old 27 x 1 1/4 road tyre', 'tire', { bsd: 630 }],
  ['Wheelset 700c rim brake QR 130mm', 'wheel', { bsd: 622, axle: { kind: 'open', olnMm: 130 } }],
  ['Shimano Nexus 3 rear hub wheel coaster brake', 'wheel', { hubGearing: 'internal', internalGears: 3, position: 'rear', coasterBrake: true }],
  ['Rear wheel 29 boost 12x148 micro spline', 'wheel', { bsd: 622, position: 'rear', axle: { kind: 'thru', olnMm: 148, diameterMm: 12 }, freehub: 'MICROSPLINE' }],
  ['Rim tape 26 inch', null, {}],
  // cockpit and seating: only standard diameters
  ['Seatpost 27.2 x 350mm alloy', 'seatpost', { diameterMm: 27.2 }],
  ['Seatpost 31.6mm alloy 400mm', 'seatpost', { diameterMm: 31.6 }],
  ['Dropper post 30.9 125mm travel internal cable', 'seatpost', { dropper: true, diameterMm: 30.9, strokeMm: 125, dropperRouting: 'internal', dropperActuation: 'cable' }],
  ['Stem 31.8 90mm 7 degree', 'stem', { barClampMm: 31.8 }],
  ['31.8mm bar clamp stem 70mm', 'stem', { barClampMm: 31.8 }],
  ['Riser bar 31.8 680mm', 'handlebar', { clampMm: 31.8 }],
  ['Flat bar 25.4, 22.2 grips', 'handlebar', { clampMm: 25.4 }],
  ['Handlebar 22.2 grips included', 'handlebar', {}, { absent: ['clampMm'] }],
  ['Uno stem 25.4 quill', 'stem', { barClampMm: 25.4 }, { brand: 'Uno' }],
  // frames, forks, shocks
  ['Full suspension frame 27.5 aluminium 12x142', 'frame', { rearSuspension: 'full', wheelBsds: [584], rearAxle: { kind: 'thru', olnMm: 142, diameterMm: 12 } }],
  ['Full sus frame 29 with 210x55 trunnion shock', 'frame', { rearSuspension: 'full', rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' } }],
  ['Hardtail MTB frame 29er, 135mm QR', 'frame', { rearSuspension: 'none', wheelBsds: [622], rearAxle: { kind: 'open', olnMm: 135 } }],
  ['Old steel road frame 700c, horizontal dropouts', 'frame', { rearSuspension: 'none', wheelBsds: [622] }],
  ['Alloy MTB frame 26, disc mounts', 'frame', { wheelBsds: [559] }, { absent: ['rearSuspension'] }], // unknown stays unknown
  ['Hardtail frame 148x12 boost', 'frame', { rearSuspension: 'none' }, { absent: ['rearShock'] }],
  ['SR Suntour XCT 26 fork 100mm QR', 'fork', { wheelBsds: [559], axle: { kind: 'open', olnMm: 100 } }],
  ['Suntour shock fork 26', 'fork', {}],
  ['RockShox Monarch rear shock 190x51 used', 'rear_shock', { eyeToEyeMm: 190, strokeMm: 51 }, { brand: 'RockShox' }],
  ['Fox Float DPS air shock 210x50 trunnion', 'rear_shock', { eyeToEyeMm: 210, strokeMm: 50, mount: 'trunnion' }, { brand: 'Fox' }],
  ['Fox Float RP23 shock 7.875x2.0', 'rear_shock', { eyeToEyeMm: 200, strokeMm: 51 }],
  ['Rear shock 165mm eye to eye 38mm stroke', 'rear_shock', { eyeToEyeMm: 165, strokeMm: 38 }],
  ['Coil shock 230 x 65', 'rear_shock', { eyeToEyeMm: 230, strokeMm: 65 }],
  ['Shock pump with gauge', null, {}],
  // e-bike
  ['Bafang BBS02 48V 750W mid drive', 'drive_unit', { system: 'BAFANG', mount: 'BB_SHELL_KIT', voltage: 48, powerW: 750 }, { brand: 'Bafang' }],
  ['Hailong 36V 13Ah battery 468Wh', 'battery', { voltage: 36, capacityWh: 468, mount: 'BOTTLE_CAGE' }],
  // traps: ordinary words that are also brand or group names
  ['Red anodised rear derailleur 9 speed long cage', 'rear_derailleur', { speeds: [9] }, { brand: null, absent: ['actuation'] }],
  ['Rear derailleur 8 speed, comes in original box', 'rear_derailleur', { speeds: [8] }, { brand: null }],
  ['Giant Talon frame 27.5 hardtail', 'frame', { rearSuspension: 'none' }, { brand: 'Giant' }],
  ['A giant pile of saddles', 'saddle', {}, { brand: null }],
  ['Rear derailleur with force-fitted jockey wheels', 'rear_derailleur', {}, { absent: ['actuation'] }],
];
