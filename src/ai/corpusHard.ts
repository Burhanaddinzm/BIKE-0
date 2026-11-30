import type { CorpusCase } from './corpus.js';

/**
 * Hard cases: listings the rule parser was NOT tuned on. Polish marketplace titles (OLX, Allegro) and
 * messy English with typos and abbreviations. This is where a model has to earn its place.
 *
 * Expected values are only what the text states or what is certain from it ("torpedo" = coaster brake,
 * Shimano hydraulics use mineral oil). The parser is allowed to MISS here; it is never allowed to be wrong.
 */
export const HARD_CORPUS: CorpusCase[] = [
  // Polish: rz / rzędowa = speed, prawa / lewa = right (rear) / left (front)
  ['Przerzutka tylna Shimano Deore 9rz, używana', 'rear_derailleur', { speeds: [9], actuation: 'SHIMANO_LEGACY' }, { brand: 'Shimano' }],
  ['Przerzutka przednia Shimano Altus obejma 31.8', 'front_derailleur', { mount: 'clamp', clampDiametersMm: [31.8] }],
  ['Manetka prawa SRAM X4 8 rz', 'shifter', { position: 'rear', speeds: 8 }, { brand: 'SRAM' }],
  ['Kaseta 11-34 10 rzędów Shimano', 'cassette', { speeds: 10, minCog: 11, maxCog: 34 }],
  ['Łańcuch KMC 8rz nowy', 'chain', { speeds: 8 }, { brand: 'KMC' }],
  ['Korba 3x 42/34/24 na kwadrat 175mm', 'crankset', { chainrings: [24, 34, 42], armLengthMm: 175 }],
  ['Suport BSA 68 na kwadrat 113', 'bottom_bracket', { shellFamily: 'BSA', shellWidthsMm: [68], spindleLengthMm: 113 }],
  ['Hamulec tarczowy mechaniczny Tektro, mocowanie post mount', 'brake', { brakeType: 'disc_mechanical', caliperMount: 'post' }],
  ['Tarcza hamulcowa 180mm 6 śrub', 'rotor', { diameterMm: 180, mount: 'six_bolt' }],
  ['Klamki hamulcowe do v-brake, para', 'brake_lever', { pull: 'long' }],
  ['Opona Schwalbe 28x1.40 (37-622)', 'tire', { bsd: 622, widthMm: 37 }, { brand: 'Schwalbe' }],
  ['Opona 26 cali 2.1 Kenda', 'tire', { bsd: 559, widthMm: 54 }, { brand: 'Kenda' }],
  ['Koło tylne 28" piasta Nexus 3 z torpedo', 'wheel', { position: 'rear', bsd: 622, hubGearing: 'internal', internalGears: 3, coasterBrake: true }],
  ['Koło przednie 29 cali, oś 15x110 boost', 'wheel', { position: 'front', bsd: 622, axle: { kind: 'thru', diameterMm: 15, olnMm: 110 } }],
  ['Widelec amortyzowany Suntour XCT 26 cali 100mm skoku', 'fork', { wheelBsds: [559], travelMm: 100 }],
  ['Amortyzator tylny 200x51 RockShox', 'rear_shock', { eyeToEyeMm: 200, strokeMm: 51 }, { brand: 'RockShox' }],
  ['Rama full suspension 27,5 cala aluminiowa', 'frame', { rearSuspension: 'full', wheelBsds: [584] }],
  ['Rama hardtail 29 MTB', 'frame', { rearSuspension: 'none', wheelBsds: [622] }],
  ['Rama stalowa szosowa 700c', 'frame', { wheelBsds: [622] }],
  ['Sztyca 27,2 mm 350 mm', 'seatpost', { diameterMm: 27.2, lengthMm: 350 }],
  ['Sztyca regulowana (dropper) 31,6 skok 125mm', 'seatpost', { dropper: true, diameterMm: 31.6, strokeMm: 125 }],
  ['Mostek 31.8 x 90mm', 'stem', { barClampMm: 31.8, lengthMm: 90 }],
  ['Kierownica prosta 25.4 580mm', 'handlebar', { clampMm: 25.4, widthMm: 580 }],
  ['Siodełko Selle Royal żelowe', 'saddle', {}],
  ['Akumulator 36V 10Ah do roweru elektrycznego', 'battery', { voltage: 36 }],
  ['Silnik centralny Bafang BBS01 36V 250W', 'drive_unit', { system: 'BAFANG', voltage: 36, powerW: 250 }, { brand: 'Bafang' }],
  ['Dętka 26 cali wentyl presta', null, {}],
  ['Pompka do amortyzatorów', null, {}],
  // messy English: lowercase, typos, abbreviations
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
];
