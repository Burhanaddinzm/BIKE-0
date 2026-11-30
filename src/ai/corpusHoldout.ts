import type { CorpusCase } from './corpus.js';

/**
 * Holdout: written BEFORE the typo-tolerance and slang work on the parser, and never used to tune it.
 * The hard set was used for that tuning, so from then on it overstates the parser. This set is the
 * honest measure for parser, model and pipeline alike. Add cases freely; never tune the parser
 * against a failing holdout case: move it to the hard set first.
 */
// moved to the hard set after failing here: 'tyre levers set of 3' (read as a tyre)
export const HOLDOUT_CORPUS: CorpusCase[] = [
  ['shimano alivio rear derailer 9 speed', 'rear_derailleur', { speeds: [9] }, { brand: 'Shimano' }],
  ['microshift 8sp rear mech long cage', 'rear_derailleur', { speeds: [8] }, { brand: 'microSHIFT' }],
  ['front derailer 34.9 clamp triple', 'front_derailleur', { mount: 'clamp', clampDiametersMm: [34.9] }],
  ['sunrace 11-32 8 spd cassete', 'cassette', { speeds: 8, minCog: 11, maxCog: 32 }, { brand: 'SunRace' }],
  ['9sp chain kmc x9 silver', 'chain', { speeds: 9 }, { brand: 'KMC' }],
  ['single speed chain 1/8 inch bmx', 'chain', { speeds: 1, widthIn: '1/8' }],
  ['double chainset 50-34 170mm', 'crankset', { chainrings: [34, 50], armLengthMm: 170 }],
  ['crank arms 165 square taper', 'crankset', { armLengthMm: 165 }],
  ['bottom bracket bsa 68 x 122.5 square taper', 'bottom_bracket', { shellFamily: 'BSA', shellWidthsMm: [68], spindleLengthMm: 122.5 }],
  ['160mm disc rotor centrelock', 'rotor', { diameterMm: 160, mount: 'centerlock' }],
  ['203 rotor six bolt', 'rotor', { diameterMm: 203, mount: 'six_bolt' }],
  ['cable disc brake caliper post mount front', 'brake', { brakeType: 'disc_mechanical', caliperMount: 'post' }],
  ['cantilever brakes pair for cyclocross', 'brake', { brakeType: 'cantilever', pull: 'short' }],
  ['hydraulic disc brake levers shimano', 'brake_lever', { fluid: 'mineral' }, { brand: 'Shimano' }],
  ['continental 700 x 32c tyre', 'tire', { bsd: 622, widthMm: 32 }, { brand: 'Continental' }],
  ['maxxis 27.5x2.35 tyre', 'tire', { bsd: 584 }, { brand: 'Maxxis' }],
  ['20 inch bmx tyre 1.95', 'tire', { bsd: 406 }],
  ['rear wheel 26in qr 135 freewheel thread', 'wheel', { position: 'rear', bsd: 559, axle: { kind: 'open', olnMm: 135 } }],
  ['front wheel 700c quick release 100mm', 'wheel', { position: 'front', bsd: 622, axle: { kind: 'open', olnMm: 100 } }],
  ['rigid steel fork 26 inch 1 inch threaded', 'fork', { wheelBsds: [559] }],
  ['air fork 29er 120mm travel 15x110', 'fork', { wheelBsds: [622], travelMm: 120 }],
  ['coil rear shock 190 x 50', 'rear_shock', { eyeToEyeMm: 190, strokeMm: 50 }],
  ['dual suspension frame 29 alloy', 'frame', { rearSuspension: 'full', wheelBsds: [622] }],
  ['alloy hardtail frame 26 inch', 'frame', { rearSuspension: 'none', wheelBsds: [559] }],
  ['seatpost 31.6 400mm black', 'seatpost', { diameterMm: 31.6 }],
  ['dropper seat post 30.9 remote included', 'seatpost', { dropper: true, diameterMm: 30.9 }],
  ['ahead stem 31.8 100mm', 'stem', { barClampMm: 31.8 }],
  ['riser handlebar 31.8 720mm', 'handlebar', { clampMm: 31.8 }],
  ['shimano altus 3x8 shifters left right pair', 'shifter', {}, { brand: 'Shimano' }],
  ['grip shift 7 speed right', 'shifter', { position: 'rear', speeds: 7 }],
  ['36v 13ah ebike battery', 'battery', { voltage: 36 }],
  ['bafang 48v 750w mid motor', 'drive_unit', { system: 'BAFANG', voltage: 48, powerW: 750 }, { brand: 'Bafang' }],
  ['headset 1 1/8 threadless zs44', 'headset', {}],
  ['bike lock with cable', null, {}],
  ['chain tool and quick link', null, {}],
];
