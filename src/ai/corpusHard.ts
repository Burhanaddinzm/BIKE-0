import type { CorpusCase } from './corpus.js';

/**
 * Hard cases: listings the rule parser was NOT tuned on. Messy marketplace English: lowercase, typos,
 * abbreviations (rd, bb, RH, sp), British trade terms (rear mech, chainset, back wheel) and odd word order.
 * This is where a model has to earn its place.
 *
 * Expected values are only what the text states or what is certain from it (a Nexus hub is internally
 * geared, Shimano hydraulics use mineral oil). The parser is allowed to MISS here; it is never allowed to be wrong.
 */
export const HARD_CORPUS: CorpusCase[] = [
  // trade slang and abbreviations
  ['rear mech shimano deore 9 spd used', 'rear_derailleur', { speeds: [9], actuation: 'SHIMANO_LEGACY' }, { brand: 'Shimano' }],
  ['front mech altus 31.8 band', 'front_derailleur', { mount: 'clamp', clampDiametersMm: [31.8] }],
  ['sram x4 trigger RH 8sp', 'shifter', { position: 'rear', speeds: 8 }, { brand: 'SRAM' }],
  ['shimano cassette 10sp 11t-34t', 'cassette', { speeds: 10, minCog: 11, maxCog: 34 }],
  ['kmc 8 speed chain new in pack', 'chain', { speeds: 8 }, { brand: 'KMC' }],
  ['triple chainset 42-34-24 square taper 175', 'crankset', { chainrings: [24, 34, 42], armLengthMm: 175 }],
  ['bsa 68mm square taper bb 113mm axle', 'bottom_bracket', { shellFamily: 'BSA', shellWidthsMm: [68], spindleLengthMm: 113 }],
  ['tektro mech disc caliper, post mount', 'brake', { brakeType: 'disc_mechanical', caliperMount: 'post' }],
  ['180 rotor 6-bolt', 'rotor', { diameterMm: 180, mount: 'six_bolt' }],
  ['v brake levers pair alloy', 'brake_lever', { pull: 'long' }],
  ['schwalbe 28 x 1.40 tyre (37-622)', 'tire', { bsd: 622, widthMm: 37 }, { brand: 'Schwalbe' }],
  ['kenda 26in 2.1 knobby', 'tire', { bsd: 559, widthMm: 54 }, { brand: 'Kenda' }],
  ['back wheel 700c nexus 3 hub w/ coaster brake', 'wheel', { position: 'rear', bsd: 622, hubGearing: 'internal', internalGears: 3, coasterBrake: true }],
  ['front wheel 29in 15x110 boost thru axle', 'wheel', { position: 'front', bsd: 622, axle: { kind: 'thru', diameterMm: 15, olnMm: 110 } }],
  ['suntour xct suspension fork 26in 100mm travel', 'fork', { wheelBsds: [559], travelMm: 100 }],
  ['rockshox rear shock 200 x 51', 'rear_shock', { eyeToEyeMm: 200, strokeMm: 51 }, { brand: 'RockShox' }],
  ['full-sus frame 27.5 alloy', 'frame', { rearSuspension: 'full', wheelBsds: [584] }],
  ['hard tail 29 mtb frame', 'frame', { rearSuspension: 'none', wheelBsds: [622] }],
  ['steel road frameset 700c', 'frame', { wheelBsds: [622] }],
  ['seatpost 27.2mm x 350', 'seatpost', { diameterMm: 27.2, lengthMm: 350 }],
  ['adjustable height seatpost 31.6 125mm drop', 'seatpost', { dropper: true, diameterMm: 31.6, strokeMm: 125 }],
  ['stem 31.8 clamp 90mm long', 'stem', { barClampMm: 31.8, lengthMm: 90 }],
  ['flat handlebar 25.4 580 wide', 'handlebar', { clampMm: 25.4, widthMm: 580 }],
  ['selle royal gel saddle', 'saddle', {}],
  ['ebike battery 36v 10ah', 'battery', { voltage: 36 }],
  ['bafang bbs01 36v 250w mid motor kit', 'drive_unit', { system: 'BAFANG', voltage: 36, powerW: 250 }, { brand: 'Bafang' }],
  // typos and lowercase
  ['shimano rd 9sp long cage deore xt (rd-m771)', 'rear_derailleur', { speeds: [9], actuation: 'SHIMANO_LEGACY' }, { brand: 'Shimano' }],
  ['sram 10 spd cassete 11-36 pg1030', 'cassette', { speeds: 10, minCog: 11, maxCog: 36 }, { brand: 'SRAM' }],
  ['derailer rear 7speed tourney', 'rear_derailleur', { speeds: [7] }],
  ['700x25c road tire folding', 'tire', { bsd: 622, widthMm: 25 }],
  ['brake leavers hydraulic shimano mt200 pair', 'brake_lever', { fluid: 'mineral' }, { brand: 'Shimano' }],
  ['seat post 27.2', 'seatpost', { diameterMm: 27.2 }],
  ['bb shimano un55 68x113', 'bottom_bracket', { shellWidthsMm: [68], spindleLengthMm: 113 }, { brand: 'Shimano' }],
  ['fork rigid 700c 1 1/8 threadless', 'fork', { wheelBsds: [622] }],
  ['Shimano Claris shifter 8s left', 'shifter', { position: 'front' }, { brand: 'Shimano' }],
  ['used xt crank 175 hollowtech 2', 'crankset', { armLengthMm: 175 }],
  // not catalogued parts: a type here is wrong
  ['inner tube 26 presta', null, {}],
  ['shock pump', null, {}],
  ['tyre levers set of 3', null, {}], // from the holdout, where the parser read it as a tyre
];
