import type { PartType, Specs } from '../domain/partTypes.js';
import { readPackDir } from './packs.js';

/**
 * Seed catalog.
 *  trust: true  → definitional / trivially certain (a "27.2mm seatpost" IS its spec). Seeded as verified.
 *  trust: false → branded or bike-specific data entered from general knowledge. Seeded as needs_review:
 *                 confirm against the manufacturer spec sheet, then POST /v1/catalog-parts/:id/verify.
 * Names containing "(verify model)" are placeholders where the exact OEM part number is uncertain.
 */
export type SeedPart = { key: string; partType: PartType; brand: string; model: string; modelCode?: string; origin?: 'oem' | 'aftermarket' | 'china_generic'; trust: boolean; specs: Specs };

const G = 'Generic';
const open100 = { kind: 'open', olnMm: 100 } as const;
const open135 = { kind: 'open', olnMm: 135 } as const;

export const SEED_PARTS: SeedPart[] = [
  // ── seatposts / saddles ──
  ...[25.4, 26.8, 27.2, 30.9, 31.6].map((d): SeedPart => ({ key: `seatpost_${d}`, partType: 'seatpost', brand: G, model: `${d}mm alloy seatpost`, origin: 'china_generic', trust: true, specs: { diameterMm: d, railClamps: ['ROUND_7'], dropper: false } })),
  { key: 'saddle_round7', partType: 'saddle', brand: G, model: 'Saddle, 7mm round rails', origin: 'china_generic', trust: true, specs: { railType: 'ROUND_7' } },

  // ── bars / stems ──
  { key: 'bar_flat_25_4', partType: 'handlebar', brand: G, model: 'Flat bar 25.4 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 25.4, controlDiameterMm: 22.2, style: 'flat' } },
  { key: 'bar_flat_31_8', partType: 'handlebar', brand: G, model: 'Flat bar 31.8 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 31.8, controlDiameterMm: 22.2, style: 'flat' } },
  { key: 'bar_riser_31_8', partType: 'handlebar', brand: G, model: 'Riser bar 31.8 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 31.8, controlDiameterMm: 22.2, style: 'riser' } },
  { key: 'bar_drop_25_4', partType: 'handlebar', brand: G, model: 'Drop bar 25.4 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 25.4, controlDiameterMm: 23.8, style: 'drop' } },
  { key: 'bar_drop_31_8', partType: 'handlebar', brand: G, model: 'Drop bar 31.8 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 31.8, controlDiameterMm: 23.8, style: 'drop' } },
  { key: 'stem_tl_286_318', partType: 'stem', brand: G, model: 'Threadless stem 28.6 / 31.8', origin: 'china_generic', trust: true, specs: { type: 'threadless', steererClampMm: 28.6, barClampMm: 31.8 } },
  { key: 'stem_tl_286_254', partType: 'stem', brand: G, model: 'Threadless stem 28.6 / 25.4', origin: 'china_generic', trust: true, specs: { type: 'threadless', steererClampMm: 28.6, barClampMm: 25.4 } },
  { key: 'stem_quill_222_254', partType: 'stem', brand: G, model: 'Quill stem 22.2 / 25.4', origin: 'china_generic', trust: true, specs: { type: 'quill', quillDiameterMm: 22.2, barClampMm: 25.4 } },
  { key: 'stem_quill_254_254', partType: 'stem', brand: G, model: 'Quill stem 25.4 (1-1/8") / 25.4', origin: 'china_generic', trust: true, specs: { type: 'quill', quillDiameterMm: 25.4, barClampMm: 25.4 } },

  // ── headsets ──
  { key: 'hs_ec34_tl', partType: 'headset', brand: G, model: 'Headset 1-1/8" threadless EC34/EC34', origin: 'china_generic', trust: true, specs: { upperCup: 'EC34', lowerCup: 'EC34', upperSteererMm: 28.6, crownRaceMm: 30, threaded: false } },
  { key: 'hs_zs44_zs44', partType: 'headset', brand: G, model: 'Headset ZS44/28.6 | ZS44/30', origin: 'china_generic', trust: true, specs: { upperCup: 'ZS44', lowerCup: 'ZS44', upperSteererMm: 28.6, crownRaceMm: 30, threaded: false } },
  { key: 'hs_zs44_zs56_30', partType: 'headset', brand: G, model: 'Headset ZS44/28.6 | ZS56/30 (straight steerer in tapered head tube)', origin: 'china_generic', trust: true, specs: { upperCup: 'ZS44', lowerCup: 'ZS56', upperSteererMm: 28.6, crownRaceMm: 30, threaded: false } },
  { key: 'hs_zs44_zs56_40', partType: 'headset', brand: G, model: 'Headset ZS44/28.6 | ZS56/40 (tapered)', origin: 'china_generic', trust: true, specs: { upperCup: 'ZS44', lowerCup: 'ZS56', upperSteererMm: 28.6, crownRaceMm: 39.8, threaded: false } },
  { key: 'hs_ec34_thr', partType: 'headset', brand: G, model: 'Headset 1-1/8" threaded EC34', origin: 'china_generic', trust: true, specs: { upperCup: 'EC34', lowerCup: 'EC34', upperSteererMm: 28.6, crownRaceMm: 30, threaded: true } },
  { key: 'hs_1in_jis', partType: 'headset', brand: G, model: 'Headset 1" threaded JIS (30.0 / 26.4)', origin: 'china_generic', trust: true, specs: { upperCup: 'EC30', lowerCup: 'EC30', upperSteererMm: 25.4, crownRaceMm: 26.4, threaded: true } },
  { key: 'hs_1in_iso', partType: 'headset', brand: G, model: 'Headset 1" threaded ISO (30.2 / 27.0)', origin: 'china_generic', trust: true, specs: { upperCup: 'EC30_ISO', lowerCup: 'EC30_ISO', upperSteererMm: 25.4, crownRaceMm: 27, threaded: true } },

  // ── chains ──
  { key: 'chain_z83', partType: 'chain', brand: 'KMC', model: 'Z8.3 chain', modelCode: 'Z8.3', origin: 'aftermarket', trust: true, specs: { speeds: 8 } },
  { key: 'chain_x9', partType: 'chain', brand: 'KMC', model: 'X9 chain', modelCode: 'X9', origin: 'aftermarket', trust: true, specs: { speeds: 9 } },
  { key: 'chain_x10', partType: 'chain', brand: 'KMC', model: 'X10 chain', modelCode: 'X10', origin: 'aftermarket', trust: true, specs: { speeds: 10 } },
  { key: 'chain_x11', partType: 'chain', brand: 'KMC', model: 'X11 chain', modelCode: 'X11', origin: 'aftermarket', trust: true, specs: { speeds: 11 } },
  { key: 'chain_hg40', partType: 'chain', brand: 'Shimano', model: 'CN-HG40 6/7/8-speed chain', modelCode: 'CN-HG40', origin: 'oem', trust: true, specs: { speeds: 8 } },

  // ── cassettes / freewheels ──
  { key: 'cs_hg31_1132', partType: 'cassette', brand: 'Shimano', model: 'CS-HG31-8 11-32', modelCode: 'CS-HG31-8 11-32', origin: 'oem', trust: true, specs: { speeds: 8, minCog: 11, maxCog: 32, mount: 'HG' } },
  { key: 'cs_hg31_1134', partType: 'cassette', brand: 'Shimano', model: 'CS-HG31-8 11-34', modelCode: 'CS-HG31-8 11-34', origin: 'oem', trust: true, specs: { speeds: 8, minCog: 11, maxCog: 34, mount: 'HG' } },
  { key: 'cs_hg200_1136', partType: 'cassette', brand: 'Shimano', model: 'CS-HG200-9 11-36', modelCode: 'CS-HG200-9 11-36', origin: 'oem', trust: true, specs: { speeds: 9, minCog: 11, maxCog: 36, mount: 'HG' } },
  { key: 'fw_tz500_7', partType: 'cassette', brand: 'Shimano', model: 'MF-TZ500-7 14-28 freewheel', modelCode: 'MF-TZ500-7 14-28', origin: 'oem', trust: true, specs: { speeds: 7, minCog: 14, maxCog: 28, mount: 'FREEWHEEL_THREADED' } },
  { key: 'fw_tz500_6', partType: 'cassette', brand: 'Shimano', model: 'MF-TZ500-6 14-28 freewheel', modelCode: 'MF-TZ500-6 14-28', origin: 'oem', trust: true, specs: { speeds: 6, minCog: 14, maxCog: 28, mount: 'FREEWHEEL_THREADED' } },

  // ── rear derailleurs (capacities from general knowledge → review) ──
  { key: 'rd_ty300', partType: 'rear_derailleur', brand: 'Shimano', model: 'Tourney RD-TY300', modelCode: 'RD-TY300', origin: 'oem', trust: false, specs: { speeds: [6, 7], actuation: 'SHIMANO_LEGACY', maxCog: 28, capacityTeeth: 35, mount: 'hanger' } },
  { key: 'rd_m310', partType: 'rear_derailleur', brand: 'Shimano', model: 'Altus RD-M310', modelCode: 'RD-M310', origin: 'oem', trust: false, specs: { speeds: [7, 8], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 43, mount: 'hanger' } },
  { key: 'rd_m2000', partType: 'rear_derailleur', brand: 'Shimano', model: 'Altus RD-M2000 SGS', modelCode: 'RD-M2000', origin: 'oem', trust: false, specs: { speeds: [9], actuation: 'SHIMANO_LEGACY', maxCog: 36, capacityTeeth: 45, mount: 'hanger' } },
  { key: 'rd_m591', partType: 'rear_derailleur', brand: 'Shimano', model: 'Deore RD-M591 SGS', modelCode: 'RD-M591', origin: 'oem', trust: false, specs: { speeds: [9], actuation: 'SHIMANO_LEGACY', maxCog: 34, minCog: 11, capacityTeeth: 45, mount: 'hanger' } },
  { key: 'rd_r8_ms', partType: 'rear_derailleur', brand: 'microSHIFT', model: 'R8 8-speed rear derailleur (verify model)', origin: 'aftermarket', trust: false, specs: { speeds: [8], actuation: 'SHIMANO_LEGACY', maxCog: 32, capacityTeeth: 37, mount: 'hanger' } },

  // ── front derailleurs ──
  { key: 'fd_ty500', partType: 'front_derailleur', brand: 'Shimano', model: 'Tourney FD-TY500 (48T)', modelCode: 'FD-TY500', origin: 'oem', trust: false, specs: { ringCount: 3, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [28.6, 31.8, 34.9], pull: 'dual', maxChainring: 48, capacityTeeth: 20 } },
  { key: 'fd_m315', partType: 'front_derailleur', brand: 'Shimano', model: 'Altus FD-M315', modelCode: 'FD-M315', origin: 'oem', trust: false, specs: { ringCount: 3, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [28.6, 31.8, 34.9], pull: 'dual', maxChainring: 42, capacityTeeth: 20 } },
  { key: 'fd_altus_2x8', partType: 'front_derailleur', brand: 'Shimano', model: 'Altus 2x8 front derailleur (verify model)', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8, 34.9], pull: 'dual', maxChainring: 36, capacityTeeth: 14 } },
  { key: 'fd_m2020', partType: 'front_derailleur', brand: 'Shimano', model: 'Altus FD-M2020 2x9', modelCode: 'FD-M2020', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8, 34.9], pull: 'dual', maxChainring: 36, capacityTeeth: 14 } },
  { key: 'fd_r8_ms', partType: 'front_derailleur', brand: 'microSHIFT', model: 'R8 2x front derailleur braze-on (verify model)', origin: 'aftermarket', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_ROAD_LEGACY', mount: 'braze_on', pull: 'bottom', maxChainring: 50, capacityTeeth: 16 } },
  { key: 'fd_road_clamp_friction', partType: 'front_derailleur', brand: G, model: 'Road double FD, 28.6 clamp (vintage)', origin: 'aftermarket', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_ROAD_LEGACY', mount: 'clamp', clampDiametersMm: [28.6], pull: 'bottom', maxChainring: 52, capacityTeeth: 14 } },

  // ── shifters / levers ──
  { key: 'sl_tx50_7r', partType: 'shifter', brand: 'Shimano', model: 'Tourney SL-TX50-7R thumb shifter', modelCode: 'SL-TX50-7R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 7, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_tx50_3l', partType: 'shifter', brand: 'Shimano', model: 'Tourney SL-TX50-3L thumb shifter', modelCode: 'SL-TX50-3L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 3, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_m315_8r', partType: 'shifter', brand: 'Shimano', model: 'Altus SL-M315-8R', modelCode: 'SL-M315-8R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_m315_2l', partType: 'shifter', brand: 'Shimano', model: 'Altus SL-M315-2L', modelCode: 'SL-M315-2L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_m315_3l', partType: 'shifter', brand: 'Shimano', model: 'Altus SL-M315-3L', modelCode: 'SL-M315-3L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 3, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_m2010_9r', partType: 'shifter', brand: 'Shimano', model: 'Altus SL-M2010-9R', modelCode: 'SL-M2010-9R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 9, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_m2010_2l', partType: 'shifter', brand: 'Shimano', model: 'Altus SL-M2010-2L', modelCode: 'SL-M2010-2L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'st_ef500_7r', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF500 EZ-Fire 7R (V-brake lever)', modelCode: 'ST-EF500-7R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 7, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  { key: 'st_ef500_3l', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF500 EZ-Fire 3L (V-brake lever)', modelCode: 'ST-EF500-3L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 3, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  { key: 'sti_r8_r', partType: 'integrated_lever', brand: 'microSHIFT', model: 'R8 8-speed brake/shift lever right (verify model)', origin: 'aftermarket', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 } },
  { key: 'sti_r8_l', partType: 'integrated_lever', brand: 'microSHIFT', model: 'R8 2x brake/shift lever left (verify model)', origin: 'aftermarket', trust: false, specs: { position: 'front', actuation: 'SHIMANO_ROAD_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 } },
  { key: 'dt_friction_r', partType: 'shifter', brand: G, model: 'Down-tube friction shifter, right', origin: 'aftermarket', trust: true, specs: { position: 'rear', indexing: 'friction', mount: 'downtube' } },
  { key: 'dt_friction_l', partType: 'shifter', brand: G, model: 'Down-tube friction shifter, left', origin: 'aftermarket', trust: true, specs: { position: 'front', indexing: 'friction', mount: 'downtube' } },
  { key: 'lever_v', partType: 'brake_lever', brand: G, model: 'V-brake lever (long pull), flat bar', origin: 'china_generic', trust: true, specs: { brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  { key: 'lever_road', partType: 'brake_lever', brand: G, model: 'Road brake lever (short pull), drop bar', origin: 'china_generic', trust: true, specs: { brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 } },
  { key: 'lever_m275', partType: 'brake_lever', brand: 'Tektro', model: 'HD-M275 hydraulic lever', modelCode: 'HD-M275-L', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'tektro', barClampMm: 22.2 } },
  { key: 'lever_mt200', partType: 'brake_lever', brand: 'Shimano', model: 'BL-MT200 hydraulic lever', modelCode: 'BL-MT200', origin: 'oem', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'shimano', barClampMm: 22.2 } },

  // ── brakes ──
  { key: 'brake_v', partType: 'brake', brand: G, model: 'Aluminium V-brake', origin: 'china_generic', trust: true, specs: { brakeType: 'v_brake', pull: 'long' } },
  { key: 'brake_dp_3949', partType: 'brake', brand: G, model: 'Dual-pivot caliper 39–49mm reach, recessed', origin: 'china_generic', trust: true, specs: { brakeType: 'rim_caliper', reachMinMm: 39, reachMaxMm: 49, rimCaliperMount: 'recessed', pull: 'short' } },
  { key: 'brake_dp_4757', partType: 'brake', brand: G, model: 'Dual-pivot caliper 47–57mm reach, recessed', origin: 'china_generic', trust: true, specs: { brakeType: 'rim_caliper', reachMinMm: 47, reachMaxMm: 57, rimCaliperMount: 'recessed', pull: 'short' } },
  { key: 'brake_sp_4757_nut', partType: 'brake', brand: G, model: 'Single-pivot caliper 47–57mm reach, nutted', origin: 'china_generic', trust: true, specs: { brakeType: 'rim_caliper', reachMinMm: 47, reachMaxMm: 57, rimCaliperMount: 'nutted', pull: 'short' } },
  { key: 'brake_md_m280', partType: 'brake', brand: 'Tektro', model: 'MD-M280 mechanical disc', modelCode: 'MD-M280', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_mechanical', caliperMount: 'post', pull: 'long', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'brake_m275', partType: 'brake', brand: 'Tektro', model: 'HD-M275 hydraulic caliper', modelCode: 'HD-M275', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'post', fluid: 'mineral', hydraulicSystem: 'tektro', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'brake_mt200', partType: 'brake', brand: 'Shimano', model: 'BR-MT200 hydraulic caliper', modelCode: 'BR-MT200', origin: 'oem', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'post', fluid: 'mineral', hydraulicSystem: 'shimano', rotorThicknessMm: { min: 1.5, max: 2.0 } } },

  // ── rotors ──
  { key: 'rotor_160_6b', partType: 'rotor', brand: G, model: '160mm 6-bolt rotor', origin: 'china_generic', trust: true, specs: { diameterMm: 160, mount: 'six_bolt', thicknessMm: 1.8, minThicknessMm: 1.5 } },
  { key: 'rotor_180_6b', partType: 'rotor', brand: G, model: '180mm 6-bolt rotor', origin: 'china_generic', trust: true, specs: { diameterMm: 180, mount: 'six_bolt', thicknessMm: 1.8, minThicknessMm: 1.5 } },
  { key: 'rotor_160_cl', partType: 'rotor', brand: 'Shimano', model: 'SM-RT10 160mm Center Lock', modelCode: 'SM-RT10 160', origin: 'oem', trust: true, specs: { diameterMm: 160, mount: 'centerlock', thicknessMm: 1.8, minThicknessMm: 1.5 } },

  // ── bottom brackets ──
  { key: 'bb_un300_68_1225', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-UN300 68 x 122.5', modelCode: 'BB-UN300 68x122.5', origin: 'oem', trust: true, specs: { shellFamily: 'BSA', shellWidthsMm: [68], crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 122.5 } },
  { key: 'bb_un300_68_113', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-UN300 68 x 113', modelCode: 'BB-UN300 68x113', origin: 'oem', trust: true, specs: { shellFamily: 'BSA', shellWidthsMm: [68], crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 113 } },
  { key: 'bb_un300_73_1225', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-UN300 73 x 122.5', modelCode: 'BB-UN300 73x122.5', origin: 'oem', trust: true, specs: { shellFamily: 'BSA', shellWidthsMm: [73], crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 122.5 } },
  { key: 'bb_mt500', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-MT500 Hollowtech II', modelCode: 'BB-MT500', origin: 'oem', trust: false, specs: { shellFamily: 'BSA', shellWidthsMm: [68, 73], crankInterface: 'HOLLOWTECH_II' } },
  { key: 'bb_rs500', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-RS500 Hollowtech II road', modelCode: 'BB-RS500', origin: 'oem', trust: false, specs: { shellFamily: 'BSA', shellWidthsMm: [68], crankInterface: 'HOLLOWTECH_II' } },

  // ── cranksets ──
  { key: 'fc_ty501_triple', partType: 'crankset', brand: 'Shimano', model: 'Tourney FC-TY501 48/38/28', modelCode: 'FC-TY501 48-38-28', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [28, 38, 48], speeds: [6, 7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'fc_ty501_mtb', partType: 'crankset', brand: 'Shimano', model: 'Tourney FC-TY501 42/34/24', modelCode: 'FC-TY501 42-34-24', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [24, 34, 42], speeds: [6, 7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'fc_m311', partType: 'crankset', brand: 'Shimano', model: 'Altus FC-M311 42/32/22', modelCode: 'FC-M311', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 32, 42], speeds: [7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'fc_2x8_3622', partType: 'crankset', brand: 'Shimano', model: 'Square-taper 36/22 double crank (verify model)', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 36], speeds: [7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'fc_mt101_2x', partType: 'crankset', brand: 'Shimano', model: 'FC-MT101-2 36/22 2x9', modelCode: 'FC-MT101-2', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 36], speeds: [9], recommendedSpindleLengthsMm: [122.5, 123], chainlineMm: 48.8 } },
  { key: 'fc_pw_5034', partType: 'crankset', brand: 'Prowheel', model: 'Road double 50/34 square taper (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [34, 50], speeds: [7, 8], recommendedSpindleLengthsMm: [113], chainlineMm: 43.5 } },
  { key: 'fc_road_5242', partType: 'crankset', brand: G, model: 'Vintage road double 52/42 square taper', origin: 'aftermarket', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [42, 52], speeds: [5, 6, 7], recommendedSpindleLengthsMm: [113], chainlineMm: 43.5 } },

  // ── wheels (definitional: size/axle/brake/freehub are the identity; rim widths typical → trust) ──
  { key: 'wh_26_rim_f', partType: 'wheel', brand: G, model: '26" rim-brake front, QR 100, 19mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 559, rimInnerWidthMm: 19, rimType: 'hooked', axle: open100, brakeSurface: 'rim', discMount: 'none' } },
  { key: 'wh_26_rim_r_fw', partType: 'wheel', brand: G, model: '26" rim-brake rear, freewheel, QR 135', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 559, rimInnerWidthMm: 19, rimType: 'hooked', axle: open135, brakeSurface: 'rim', discMount: 'none', hubGearing: 'derailleur', freehub: 'FREEWHEEL_THREADED' } },
  { key: 'wh_26_rim_r_hg', partType: 'wheel', brand: G, model: '26" rim-brake rear, HG 8-10 cassette, QR 135', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 559, rimInnerWidthMm: 19, rimType: 'hooked', axle: open135, brakeSurface: 'rim', discMount: 'none', freehub: 'HG_8_10' } },
  { key: 'wh_29_disc_f', partType: 'wheel', brand: G, model: '29" disc front, 6-bolt, QR 100, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_29_disc_r', partType: 'wheel', brand: G, model: '29" disc rear, 6-bolt, HG 8-10, QR 135, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_8_10' } },
  { key: 'wh_700_hyb_f', partType: 'wheel', brand: G, model: '700c hybrid rim-brake front, QR 100, 19mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 19, rimType: 'hooked', axle: open100, brakeSurface: 'rim', discMount: 'none' } },
  { key: 'wh_700_hyb_r_fw', partType: 'wheel', brand: G, model: '700c hybrid rim-brake rear, freewheel, QR 135', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 19, rimType: 'hooked', axle: open135, brakeSurface: 'rim', discMount: 'none', hubGearing: 'derailleur', freehub: 'FREEWHEEL_THREADED' } },
  { key: 'wh_700_road_f', partType: 'wheel', brand: G, model: '700c road rim-brake front, QR 100, 15mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 15, rimType: 'hooked', axle: open100, brakeSurface: 'rim', discMount: 'none' } },
  { key: 'wh_700_road_r', partType: 'wheel', brand: G, model: '700c road rim-brake rear, HG 8-10, QR 130, 15mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 15, rimType: 'hooked', axle: { kind: 'open', olnMm: 130 }, brakeSurface: 'rim', discMount: 'none', freehub: 'HG_8_10' } },
  { key: 'wh_27_road_f', partType: 'wheel', brand: G, model: '27" road front, QR 100', origin: 'aftermarket', trust: true, specs: { position: 'front', bsd: 630, rimInnerWidthMm: 15, rimType: 'hooked', axle: open100, brakeSurface: 'rim', discMount: 'none' } },
  { key: 'wh_27_road_r_126', partType: 'wheel', brand: G, model: '27" road rear, freewheel, 126mm', origin: 'aftermarket', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 630, rimInnerWidthMm: 15, rimType: 'hooked', axle: { kind: 'open', olnMm: 126 }, brakeSurface: 'rim', discMount: 'none', hubGearing: 'derailleur', freehub: 'FREEWHEEL_THREADED' } },

  // ── tyres (ETRTO is the identity) ──
  ...([[50, 559], [54, 559], [56, 622], [38, 622], [35, 622], [28, 622], [25, 622], [32, 630]] as const).map(([w, b]): SeedPart => ({
    key: `tire_${w}_${b}`, partType: 'tire', brand: G, model: `Tyre ${w}-${b}`, origin: 'china_generic', trust: true, specs: { bsd: b, widthMm: w, tubeless: false },
  })),

  // ── single speed / fixed / internal hub / coaster ──
  { key: 'chain_z410', partType: 'chain', brand: 'KMC', model: 'Z410 1/8" single-speed chain', modelCode: 'Z410', origin: 'aftermarket', trust: true, specs: { speeds: 1, widthIn: '1/8' } },
  { key: 'cog_nexus_20', partType: 'cassette', brand: 'Shimano', model: 'Nexus/Alfine sprocket 20T 1/8"', modelCode: 'CS-S500 20T', origin: 'oem', trust: true, specs: { speeds: 1, minCog: 20, maxCog: 20, mount: 'NEXUS_SPROCKET', cogWidthIn: '1/8' } },
  { key: 'cog_track_16', partType: 'cassette', brand: G, model: 'Track cog 16T 1/8"', origin: 'aftermarket', trust: true, specs: { speeds: 1, minCog: 16, maxCog: 16, mount: 'TRACK_COG', cogWidthIn: '1/8' } },
  { key: 'fw_ss_18', partType: 'cassette', brand: G, model: 'Single-speed freewheel 18T 1/8"', origin: 'china_generic', trust: true, specs: { speeds: 1, minCog: 18, maxCog: 18, mount: 'FREEWHEEL_THREADED', cogWidthIn: '1/8' } },
  { key: 'fc_ss_38', partType: 'crankset', brand: G, model: 'Single 38T city crank, 1/8", square taper (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [38], speeds: [1], ringWidthIn: '1/8', recommendedSpindleLengthsMm: [122.5], chainlineMm: 43.5 } },
  { key: 'fc_track_46', partType: 'crankset', brand: G, model: 'Track crank 46T 1/8", square taper (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [46], speeds: [1], ringWidthIn: '1/8', recommendedSpindleLengthsMm: [113], chainlineMm: 42 } },
  { key: 'wh_nexus3_coaster', partType: 'wheel', brand: 'Shimano', model: 'Nexus 3 coaster-brake rear wheel 28" (verify model)', origin: 'oem', trust: false, specs: { position: 'rear', bsd: 622, rimInnerWidthMm: 19, rimType: 'hooked', axle: { kind: 'open', olnMm: 120 }, brakeSurface: 'none', discMount: 'none', freehub: 'IGH_NEXUS', hubGearing: 'internal', internalGears: 3, ighActuation: 'SHIMANO_NEXUS_3', coasterBrake: true, cogChainlineMm: 43.5 } },
  { key: 'wh_flipflop_r', partType: 'wheel', brand: G, model: '700c flip-flop rear (fixed/free), 120mm', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 15, rimType: 'hooked', axle: { kind: 'open', olnMm: 120 }, brakeSurface: 'rim', discMount: 'none', freehub: 'TRACK_FIXED', hubGearing: 'fixed', cogChainlineMm: 42 } },
  { key: 'sl_nexus3', partType: 'shifter', brand: 'Shimano', model: 'Nexus 3 grip shifter (verify model)', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_NEXUS_3', speeds: 3, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'bar_cruiser_25_4', partType: 'handlebar', brand: G, model: 'City / cruiser bar 25.4 clamp', origin: 'china_generic', trust: true, specs: { clampMm: 25.4, controlDiameterMm: 22.2, style: 'cruiser' } },
  { key: 'tire_40_622', partType: 'tire', brand: G, model: 'Tyre 40-622', origin: 'china_generic', trust: true, specs: { bsd: 622, widthMm: 40, tubeless: false } },

  // ── droppers ──
  { key: 'dropper_309_ext', partType: 'seatpost', brand: G, model: '30.9 cable dropper, external, 100mm travel (verify model)', origin: 'china_generic', trust: false, specs: { diameterMm: 30.9, railClamps: ['ROUND_7'], lengthMm: 395, minInsertionMm: 100, dropper: true, dropperActuation: 'cable', dropperRouting: 'external', insertionLengthMm: 200, strokeMm: 100 } },
  { key: 'dropper_lever_cable', partType: 'dropper_remote', brand: G, model: 'Dropper lever, cable, 22.2 clamp', origin: 'china_generic', trust: true, specs: { actuation: 'cable', mount: 'bar', barClampMm: 22.2 } },

  // ── e-bike conversion ──
  { key: 'du_bbs02', partType: 'drive_unit', brand: 'Bafang', model: 'BBS02B 36V 500W mid-drive kit', modelCode: 'BBS02B', origin: 'china_generic', trust: false, specs: { system: 'BAFANG', voltage: 36, mount: 'BB_SHELL_KIT', crankInterface: 'SQUARE_TAPER_JIS', bbShellFamily: 'BSA', bbShellWidthsMm: [68, 73], powerW: 500, controllerMaxA: 25, chainlineMm: 50 } },
  { key: 'fc_bbs_arms_44', partType: 'crankset', brand: 'Bafang', model: 'BBS crank arms + 44T kit ring (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [44], speeds: [7, 8, 9, 10], chainlineMm: 50 } },
  { key: 'bat_hailong_36', partType: 'battery', brand: G, model: 'Hailong-style 36V 13Ah down-tube battery', origin: 'china_generic', trust: false, specs: { system: 'GENERIC', voltage: 36, capacityWh: 468, mount: 'BOTTLE_CAGE', maxDischargeA: 30 } },
  { key: 'disp_dpc18', partType: 'ebike_display', brand: 'Bafang', model: 'DPC-18 colour display (verify model)', origin: 'china_generic', trust: false, specs: { system: 'BAFANG', barClampMm: 22.2 } },

  // ── frames & forks (bike-specific → review) ──

  { key: 'frame_arch_rigid26', partType: 'frame', brand: 'Archetype', model: '1990s rigid steel MTB frame, 26", 1-1/8" threaded', trust: false, specs: { rearSuspension: 'none', material: 'steel', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 26.8, rearAxle: open135, wheelBsds: [559], maxTireWidthMm: 54, rearBrakeMounts: [{ type: 'CANTI_POSTS' }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 28.6 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, rearDropout: 'vertical', geometry: { designForkA2CMm: 395, standoverMm: 760, seatTubeLengthMm: 480 } } },
  { key: 'fork_arch_rigid26', partType: 'fork', brand: 'Archetype', model: 'Rigid steel 26" fork, 1-1/8" threaded, canti', trust: false, specs: { steerer: { threaded: true, upperMm: 28.6, crownRaceMm: 30, quillBoreMm: 25.4 }, axle: open100, wheelBsds: [559], maxTireWidthMm: 54, brakeMounts: [{ type: 'CANTI_POSTS' }], suspension: 'rigid', axleToCrownMm: 395 } },
  { key: 'frame_arch_ht26', partType: 'frame', brand: 'Archetype', model: '2000s alloy hardtail frame, 26", V-brake', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [559], maxTireWidthMm: 54, rearBrakeMounts: [{ type: 'CANTI_POSTS' }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, rearDropout: 'vertical', geometry: { designForkA2CMm: 440, maxForkTravelMm: 100, standoverMm: 760, seatTubeLengthMm: 457 } } },
  { key: 'fork_xct26', partType: 'fork', brand: 'SR Suntour', model: 'XCT 26" V-brake (verify model)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [559], maxTireWidthMm: 54, brakeMounts: [{ type: 'CANTI_POSTS' }], suspension: 'coil', travelMm: 75, axleToCrownMm: 440 } },
  { key: 'frame_arch_29qr', partType: 'frame', brand: 'Archetype', model: '2010s alloy 29er hardtail frame, QR, IS disc', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 57, rearBrakeMounts: [{ type: 'DISC_IS', baseRotorMm: 160, maxRotorMm: 180 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], maxInsertionMm: 250, rearDropout: 'vertical', geometry: { designForkA2CMm: 488, maxForkTravelMm: 120, standoverMm: 780, seatTubeLengthMm: 470 } } },
  { key: 'fork_xcm29', partType: 'fork', brand: 'SR Suntour', model: 'XCM 29" QR post-mount (verify model)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 57, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 488 } },
  { key: 'frame_arch_road27', partType: 'frame', brand: 'Archetype', model: '1980s steel road frame, 27", 1" threaded JIS', trust: false, specs: { rearSuspension: 'none', material: 'steel', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC30', lower: 'EC30' }, seatTubeIdMm: 26.8, rearAxle: { kind: 'open', olnMm: 126 }, wheelBsds: [630], maxTireWidthMm: 32, rearBrakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 52, caliperMount: 'nutted' }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 28.6 }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: true, rearDropout: 'horizontal', geometry: { designForkA2CMm: 370, standoverMm: 820, seatTubeLengthMm: 560 } } },
  { key: 'fork_arch_road27', partType: 'fork', brand: 'Archetype', model: 'Steel road fork 27", 1" threaded JIS', trust: false, specs: { steerer: { threaded: true, upperMm: 25.4, crownRaceMm: 26.4, quillBoreMm: 22.2 }, axle: open100, wheelBsds: [630], maxTireWidthMm: 32, brakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 52, caliperMount: 'nutted' }], suspension: 'rigid', axleToCrownMm: 370 } },

  { key: 'frame_marlin5_g2', partType: 'frame', brand: 'Trek', model: 'Marlin 5 Gen 2 frame (29" sizes)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS56' }, seatTubeIdMm: 31.6, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 60, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], maxInsertionMm: 220, rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100, standoverMm: 790, seatTubeLengthMm: 470 } } },
  { key: 'fork_xce28_29', partType: 'fork', brand: 'SR Suntour', model: 'XCE 28 29" QR (verify model)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 61, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 506 } },
  { key: 'frame_escape3', partType: 'frame', brand: 'Giant', model: 'Escape 3 frame (V-brake)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 45, rearBrakeMounts: [{ type: 'CANTI_POSTS' }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'both', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, rearDropout: 'vertical', geometry: { designForkA2CMm: 400, standoverMm: 780, seatTubeLengthMm: 465 } } },
  { key: 'fork_escape3', partType: 'fork', brand: 'Giant', model: 'Escape 3 rigid fork (V-brake)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 45, brakeMounts: [{ type: 'CANTI_POSTS' }], suspension: 'rigid', axleToCrownMm: 400 } },
  { key: 'frame_rc120', partType: 'frame', brand: 'Decathlon', model: 'Triban RC 120 frame', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 27.2, rearAxle: { kind: 'open', olnMm: 130 }, wheelBsds: [622], maxTireWidthMm: 28, rearBrakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 50, caliperMount: 'recessed' }], frontDerailleurMount: { type: 'braze_on' }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, rearDropout: 'vertical', geometry: { designForkA2CMm: 368, standoverMm: 800, seatTubeLengthMm: 530 } } },
  { key: 'fork_rc120', partType: 'fork', brand: 'Decathlon', model: 'Triban RC 120 fork', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 28, brakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 50, caliperMount: 'recessed' }], suspension: 'rigid', axleToCrownMm: 368 } },
  { key: 'frame_arch_city', partType: 'frame', brand: 'Archetype', model: 'Dutch-style steel city frame, 28", step-through, coaster', trust: false, specs: { rearSuspension: 'none', material: 'steel', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 25.4, rearAxle: { kind: 'open', olnMm: 120 }, rearDropout: 'horizontal', coasterArmMount: true, wheelBsds: [622], maxTireWidthMm: 50, rearBrakeMounts: [{ type: 'NONE' }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'none', downtubeShifterBosses: false, downtubeBottleBosses: false, geometry: { designForkA2CMm: 390, standoverMm: 450, seatTubeLengthMm: 500 } } },
  { key: 'fork_arch_city', partType: 'fork', brand: 'Archetype', model: 'Steel city fork 28", 1-1/8" threaded, V-brake', trust: false, specs: { steerer: { threaded: true, upperMm: 28.6, crownRaceMm: 30, quillBoreMm: 25.4 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 50, brakeMounts: [{ type: 'CANTI_POSTS' }], suspension: 'rigid', axleToCrownMm: 390 } },
  { key: 'frame_arch_track', partType: 'frame', brand: 'Archetype', model: 'Steel single-speed / track frame 700c, track ends', trust: false, specs: { rearSuspension: 'none', material: 'steel', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 27.2, rearAxle: { kind: 'open', olnMm: 120 }, rearDropout: 'track', wheelBsds: [622], maxTireWidthMm: 28, rearBrakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 50, caliperMount: 'recessed' }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'none', downtubeShifterBosses: false, geometry: { designForkA2CMm: 370, standoverMm: 800, seatTubeLengthMm: 540 } } },
  { key: 'fork_arch_track', partType: 'fork', brand: 'Archetype', model: 'Steel track fork 700c, threadless', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 28, brakeMounts: [{ type: 'RIM_CALIPER', requiredReachMm: 50, caliperMount: 'recessed' }], suspension: 'rigid', axleToCrownMm: 370 } },
  // ── issue #7: parts for added retail bikes ──
  // shared
  { key: 'cs_hg200_1232_8', partType: 'cassette', brand: 'Shimano', model: 'CS-HG200-8 12-32', modelCode: 'CS-HG200-8 12-32', origin: 'oem', trust: true, specs: { speeds: 8, minCog: 12, maxCog: 32, mount: 'HG' } },
  { key: 'wh_29_disc_23_f', partType: 'wheel', brand: G, model: '29" disc front, 6-bolt, QR 100, 23mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 23, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_29_disc_23_r', partType: 'wheel', brand: G, model: '29" disc rear, 6-bolt, HG 8-10, QR 135, 23mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 23, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_8_10' } },
  { key: 'wh_700_disc_20_f', partType: 'wheel', brand: G, model: '700c disc front, 6-bolt, QR 100, 20mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 20, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_700_disc_20_r', partType: 'wheel', brand: G, model: '700c disc rear, 6-bolt, HG 8-10, QR 135, 20mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 20, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_8_10' } },
  { key: 'bb_ext24_bsa', partType: 'bottom_bracket', brand: G, model: 'External-bearing BB, BSA 68/73, 24mm spindle (verify model)', origin: 'china_generic', trust: false, specs: { shellFamily: 'BSA', shellWidthsMm: [68, 73], crankInterface: 'HOLLOWTECH_II' } },

  // Decathlon Rockrider ST 520
  { key: 'frame_st520_29', partType: 'frame', brand: 'Decathlon', model: 'Rockrider ST 520 frame (29" sizes M-XL)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 56, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 488, maxForkTravelMm: 100 } } },
  { key: 'fc_st520_30', partType: 'crankset', brand: 'Decathlon', model: 'Rockrider 1x crank 30T, 170mm, external-bearing (verify model)', trust: false, specs: { spindleInterface: 'HOLLOWTECH_II', chainrings: [30], speeds: [10], designedShellWidthsMm: [73], chainlineMm: 50 } },
  { key: 'rd_advx_10', partType: 'rear_derailleur', brand: 'microSHIFT', model: 'AdventX 10-speed rear derailleur (verify model)', origin: 'aftermarket', trust: false, specs: { speeds: [10], actuation: 'MICROSHIFT_ADVENT_X', maxCog: 48, capacityTeeth: 37, mount: 'hanger' } },
  { key: 'sl_advx_10r', partType: 'shifter', brand: 'microSHIFT', model: 'AdventX 10-speed trigger shifter, right (verify model)', origin: 'aftermarket', trust: false, specs: { position: 'rear', actuation: 'MICROSHIFT_ADVENT_X', speeds: 10, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'cs_advx_1148', partType: 'cassette', brand: 'microSHIFT', model: 'AdventX 10-speed 11-48 cassette (verify model)', origin: 'aftermarket', trust: false, specs: { speeds: 10, minCog: 11, maxCog: 48, mount: 'HG' } },
  { key: 'brake_m276', partType: 'brake', brand: 'Tektro', model: 'M276 hydraulic disc caliper, 2-piston', modelCode: 'HD-M276', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'post', fluid: 'mineral', hydraulicSystem: 'tektro', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'lever_m276', partType: 'brake_lever', brand: 'Tektro', model: 'M276 hydraulic lever, adjustable reach', modelCode: 'HD-M276-L', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'tektro', barClampMm: 22.2 } },

  // Trek FX 1 Gen 4 (disc)
  { key: 'frame_fx1_g4', partType: 'frame', brand: 'Trek', model: 'FX 1 Gen 4 frame (disc, diamond)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 40, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 410 } } },
  { key: 'fork_fx1_g4', partType: 'fork', brand: 'Trek', model: 'FX 1 Gen 4 steel fork, flat-mount disc, 410mm A2C', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 40, brakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'rigid', axleToCrownMm: 410 } },
  { key: 'fc_fx1_4630', partType: 'crankset', brand: G, model: 'Forged alloy 46/30 double, 170mm, chainguard (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [30, 46], speeds: [7, 8], recommendedSpindleLengthsMm: [113], chainlineMm: 45 } },
  { key: 'fd_ty606', partType: 'front_derailleur', brand: 'Shimano', model: 'Tourney FD-TY606, top swing, dual pull', modelCode: 'FD-TY606', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8, 34.9], pull: 'dual', maxChainring: 46, capacityTeeth: 16 } },
  { key: 'rd_m3020_8', partType: 'rear_derailleur', brand: 'Shimano', model: 'Acera RD-M3020-8 SGS', modelCode: 'RD-M3020-8', origin: 'oem', trust: false, specs: { speeds: [7, 8], actuation: 'SHIMANO_LEGACY', maxCog: 40, capacityTeeth: 45, mount: 'hanger' } },
  { key: 'st_ef500_8r', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF500 EZ-Fire 8R (V-brake lever)', modelCode: 'ST-EF500-8R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  { key: 'st_ef500_2l', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF500 EZ-Fire 2L (V-brake lever)', modelCode: 'ST-EF500-2L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  { key: 'brake_md_u310', partType: 'brake', brand: 'Tektro', model: 'MD-U310 mechanical disc, flat mount', modelCode: 'MD-U310', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_mechanical', caliperMount: 'flat', pull: 'long', rotorThicknessMm: { min: 1.5, max: 2.0 } } },

  // Giant Talon 3 (2021-2022, 29")
  { key: 'frame_talon3_29', partType: 'frame', brand: 'Giant', model: 'Talon 3 frame 2021-2022 (29" sizes)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS56' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 61, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external', 'internal'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100 } } },
  { key: 'fc_m315_2', partType: 'crankset', brand: 'Shimano', model: 'FC-M315-2 36/22', modelCode: 'FC-M315-2', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 36], speeds: [7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'fd_m282', partType: 'front_derailleur', brand: 'microSHIFT', model: 'Mezzo FD-M282 2x8, band clamp, dual pull', modelCode: 'FD-M282', origin: 'aftermarket', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [28.6, 31.8, 34.9], pull: 'dual', maxChainring: 38, capacityTeeth: 14 } },
  { key: 'sl_ms_8r', partType: 'shifter', brand: 'microSHIFT', model: '8-speed trigger shifter, right, Shimano-compatible (verify model)', origin: 'aftermarket', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'sl_ms_2l', partType: 'shifter', brand: 'microSHIFT', model: '2x trigger shifter, left, Shimano-compatible (verify model)', origin: 'aftermarket', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  // Specialized Rockhopper Sport 29 (2022)
  { key: 'frame_rh_sport29', partType: 'frame', brand: 'Specialized', model: 'Rockhopper A1 frame 2021-2023 (29" sizes)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 60, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external', 'internal'], rearDropout: 'vertical', geometry: { designForkA2CMm: 515, maxForkTravelMm: 100 } } },
  { key: 'fork_xcm29_rh', partType: 'fork', brand: 'SR Suntour', model: 'XCM 29 30mm, QR, 42mm offset (Rockhopper Rx Tune)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 60, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 515 } },
  { key: 'cs_sunrace_9_1136', partType: 'cassette', brand: 'SunRace', model: '9-speed 11-36 cassette (verify model)', origin: 'aftermarket', trust: false, specs: { speeds: 9, minCog: 11, maxCog: 36, mount: 'HG' } },
  { key: 'fc_stout_2x_3622', partType: 'crankset', brand: 'Specialized', model: 'Stout 2x forged alloy 36/22, square taper (verify model)', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 36], speeds: [9], recommendedSpindleLengthsMm: [122.5], chainlineMm: 48.8 } },
  { key: 'wh_29_disc_25_f', partType: 'wheel', brand: G, model: '29" disc front, 6-bolt, QR 100, 25mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 25, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_29_disc_25_r', partType: 'wheel', brand: G, model: '29" disc rear, 6-bolt, HG 8-10, QR 135, 25mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 25, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_8_10' } },
  { key: 'tire_60_622', partType: 'tire', brand: G, model: 'Tyre 60-622', origin: 'china_generic', trust: true, specs: { bsd: 622, widthMm: 60, tubeless: false } },
  // Specialized Sirrus 2.0 (2023, Shimano spec)
  { key: 'frame_sirrus_a1', partType: 'frame', brand: 'Specialized', model: 'Sirrus A1 frame, flat-mount disc (2022-2024)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 32, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 140, maxRotorMm: 140 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 395 } } },
  { key: 'fork_sirrus_steel', partType: 'fork', brand: 'Specialized', model: 'Sirrus Hi-Ten steel fork, flat-mount disc, QR, 395mm A2C', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 32, brakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'rigid', axleToCrownMm: 395 } },
  { key: 'brake_promax_f1', partType: 'brake', brand: 'Promax', model: 'F1 hydraulic disc caliper, flat mount (verify model)', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'flat', fluid: 'mineral', hydraulicSystem: 'promax', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'lever_promax_f1', partType: 'brake_lever', brand: 'Promax', model: 'F1 hydraulic lever, flat bar (verify model)', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'promax', barClampMm: 22.2 } },
  { key: 'fc_ty501_4630', partType: 'crankset', brand: 'Shimano', model: 'Tourney FC-TY501 46/30 w/ chainguard', modelCode: 'FC-TY501 46-30', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [30, 46], speeds: [6, 7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'chain_x8', partType: 'chain', brand: 'KMC', model: 'X8 chain', modelCode: 'X8', origin: 'aftermarket', trust: true, specs: { speeds: 8 } },
  { key: 'rotor_140_6b', partType: 'rotor', brand: G, model: '140mm 6-bolt rotor', origin: 'china_generic', trust: true, specs: { diameterMm: 140, mount: 'six_bolt', thicknessMm: 1.8, minThicknessMm: 1.5 } },
  { key: 'wh_700_disc_21_f', partType: 'wheel', brand: G, model: '700c disc front, 6-bolt, QR 100, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_700_disc_21_r', partType: 'wheel', brand: G, model: '700c disc rear, 6-bolt, HG 8-10, QR 135, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_8_10' } },
  { key: 'tire_32_622', partType: 'tire', brand: G, model: 'Tyre 32-622', origin: 'china_generic', trust: true, specs: { bsd: 622, widthMm: 32, tubeless: false } },
  // Cannondale Trail 7 (29")
  { key: 'frame_trail_c3_29', partType: 'frame', brand: 'Cannondale', model: 'Trail SmartForm C3 frame, 1-1/8" head tube (29" sizes)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 31.6, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 57, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external', 'internal'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100 } } },
  { key: 'fork_xct29', partType: 'fork', brand: 'SR Suntour', model: 'XCT 29" 100mm coil, QR, 46mm offset (verify model)', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 57, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 506 } },
  { key: 'rd_ms_m36l', partType: 'rear_derailleur', brand: 'microSHIFT', model: 'M36L 8-speed rear derailleur, long cage (verify model)', modelCode: 'RD-M36L', origin: 'aftermarket', trust: false, specs: { speeds: [8], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 37, mount: 'hanger' } },
  { key: 'fd_ms_dp_2x', partType: 'front_derailleur', brand: 'microSHIFT', model: 'Dual-pull compact 2x front derailleur, band clamp (verify model)', origin: 'aftermarket', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8, 34.9], pull: 'dual', maxChainring: 36, capacityTeeth: 14 } },
  { key: 'fc_pw_3622', partType: 'crankset', brand: 'Prowheel', model: 'Forged 36/22 double, square taper (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [22, 36], speeds: [7, 8], chainlineMm: 47.5 } },
  { key: 'cs_sunrace_8_1134', partType: 'cassette', brand: 'SunRace', model: '8-speed 11-34 cassette (verify model)', origin: 'aftermarket', trust: false, specs: { speeds: 8, minCog: 11, maxCog: 34, mount: 'HG' } },
  { key: 'chain_z81', partType: 'chain', brand: 'KMC', model: 'Z8.1 chain', modelCode: 'Z8.1', origin: 'aftermarket', trust: true, specs: { speeds: 8 } },
  { key: 'rotor_160_cl_g', partType: 'rotor', brand: G, model: '160mm Center Lock rotor', origin: 'china_generic', trust: true, specs: { diameterMm: 160, mount: 'centerlock', thicknessMm: 1.8, minThicknessMm: 1.5 } },
  { key: 'wh_29_disc_19_cl_f', partType: 'wheel', brand: G, model: '29" disc front, Center Lock, QR 100, 19mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 19, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'centerlock' } },
  { key: 'wh_29_disc_19_cl_r', partType: 'wheel', brand: G, model: '29" disc rear, Center Lock, HG 8-10, QR 135, 19mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 19, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'centerlock', freehub: 'HG_8_10' } },
  { key: 'tire_57_622', partType: 'tire', brand: G, model: 'Tyre 57-622', origin: 'china_generic', trust: true, specs: { bsd: 622, widthMm: 57, tubeless: false } },
  // Trek Marlin 7 Gen 2 (2021, 29")
  { key: 'frame_marlin7_g2', partType: 'frame', brand: 'Trek', model: 'Marlin 7 Gen 2 frame (29" sizes, M and up)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 31.6, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 56, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 509, maxForkTravelMm: 100 } } },
  { key: 'fork_xc30_29', partType: 'fork', brand: 'RockShox', model: 'XC 30 29" coil, TurnKey, QR, 46mm offset, 100mm', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 56, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 509 } },
  { key: 'rd_m3000', partType: 'rear_derailleur', brand: 'Shimano', model: 'Acera RD-M3000 SGS (long cage)', modelCode: 'RD-M3000-SGS', origin: 'oem', trust: false, specs: { speeds: [9], actuation: 'SHIMANO_LEGACY', maxCog: 36, capacityTeeth: 43, mount: 'hanger' } },
  // Trek FX 2 Disc Gen 3 (2022-2023)
  { key: 'frame_fx2_g3', partType: 'frame', brand: 'Trek', model: 'FX Disc Gen 3 frame (Alpha Gold, flat mount)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 38, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 405 } } },
  { key: 'fork_fx2_g3', partType: 'fork', brand: 'Trek', model: 'FX Alloy fork, flat-mount disc, QR, 405mm A2C', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 38, brakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'rigid', axleToCrownMm: 405 } },
  { key: 'fd_t3000_2x', partType: 'front_derailleur', brand: 'Shimano', model: 'Acera T3000 front derailleur as fitted 2x on Trek FX 2 Disc Gen 3, 34.9 clamp (verify variant)', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [34.9], pull: 'dual', maxChainring: 48, capacityTeeth: 16 } },
  { key: 'fc_fx2_4630', partType: 'crankset', brand: G, model: 'Forged alloy 46/30 double, chainguard, 9-speed (verify model)', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [30, 46], speeds: [8, 9], recommendedSpindleLengthsMm: [113], chainlineMm: 45 } },
  { key: 'brake_r280', partType: 'brake', brand: 'Tektro', model: 'HD-R280 hydraulic disc caliper, flat mount', modelCode: 'HD-R280', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'flat', fluid: 'mineral', hydraulicSystem: 'tektro', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'lever_r280', partType: 'brake_lever', brand: 'Tektro', model: 'HD-R280 hydraulic lever, flat bar', modelCode: 'HD-R280-L', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'tektro', barClampMm: 22.2 } },
  // Trek Domane AL 2 Gen 3 (disc, 2022-2023)
  { key: 'frame_domane_al_g3', partType: 'frame', brand: 'Trek', model: 'Domane AL Gen 3 disc frame (100 Series Alpha, 142x12)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'IS42', lower: 'IS52' }, seatTubeIdMm: 27.2, rearAxle: { kind: 'thru', olnMm: 142, diameterMm: 12 }, wheelBsds: [622], maxTireWidthMm: 35, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', chainlineMm: 43.5, geometry: { designForkA2CMm: 380 } } },
  { key: 'fork_domane_al_g3', partType: 'fork', brand: 'Trek', model: 'Domane AL carbon fork, tapered alloy steerer, flat mount, 12x100, 380mm A2C', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 39.8 }, axle: { kind: 'thru', olnMm: 100, diameterMm: 12 }, wheelBsds: [622], maxTireWidthMm: 35, brakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'rigid', axleToCrownMm: 380 } },
  { key: 'hs_is42_is52_40', partType: 'headset', brand: G, model: 'Headset IS42/28.6 | IS52/40 (integrated, tapered)', origin: 'china_generic', trust: true, specs: { upperCup: 'IS42', lowerCup: 'IS52', upperSteererMm: 28.6, crownRaceMm: 39.8, threaded: false } },
  { key: 'sti_r2000_r', partType: 'integrated_lever', brand: 'Shimano', model: 'Claris ST-R2000 8-speed right', modelCode: 'ST-R2000-R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 } },
  { key: 'sti_r2000_l', partType: 'integrated_lever', brand: 'Shimano', model: 'Claris ST-R2000 2x left', modelCode: 'ST-R2000-L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_ROAD_LEGACY', positions: 2, indexing: 'indexed', mount: 'bar', brakeActuation: 'mechanical', pull: 'short', barClampMm: 23.8 } },
  { key: 'fd_r2000_clamp', partType: 'front_derailleur', brand: 'Shimano', model: 'Claris FD-R2000 2x, 31.8 band clamp', modelCode: 'FD-R2000', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_ROAD_LEGACY', mount: 'clamp', clampDiametersMm: [31.8], pull: 'bottom', maxChainring: 50, capacityTeeth: 16 } },
  { key: 'rd_r2000_gs', partType: 'rear_derailleur', brand: 'Shimano', model: 'Claris RD-R2000 GS (medium cage)', modelCode: 'RD-R2000-GS', origin: 'oem', trust: false, specs: { speeds: [8], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 37, mount: 'hanger' } },
  { key: 'fc_rs200_5034', partType: 'crankset', brand: 'Shimano', model: 'FC-RS200 50/34', modelCode: 'FC-RS200', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [34, 50], speeds: [8], recommendedSpindleLengthsMm: [110], chainlineMm: 43.5 } },
  { key: 'bb_un300_68_110', partType: 'bottom_bracket', brand: 'Shimano', model: 'BB-UN300 68 x 110', modelCode: 'BB-UN300 68x110', origin: 'oem', trust: true, specs: { shellFamily: 'BSA', shellWidthsMm: [68], crankInterface: 'SQUARE_TAPER_JIS', spindleLengthMm: 110 } },
  { key: 'chain_hg71', partType: 'chain', brand: 'Shimano', model: 'CN-HG71 6/7/8-speed chain', modelCode: 'CN-HG71', origin: 'oem', trust: true, specs: { speeds: 8 } },
  { key: 'brake_c550', partType: 'brake', brand: 'Tektro', model: 'MD-C550 mechanical disc, dual piston, flat mount', modelCode: 'MD-C550', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_mechanical', caliperMount: 'flat', pull: 'short', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'wh_700_thru_21_f', partType: 'wheel', brand: G, model: '700c disc front, 6-bolt, 12x100 thru axle, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: { kind: 'thru', olnMm: 100, diameterMm: 12 }, brakeSurface: 'disc', discMount: 'six_bolt' } },
  { key: 'wh_700_thru_21_r', partType: 'wheel', brand: G, model: '700c disc rear, 6-bolt, HG 11-speed body, 12x142 thru axle, 21mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: { kind: 'thru', olnMm: 142, diameterMm: 12 }, brakeSurface: 'disc', discMount: 'six_bolt', freehub: 'HG_11' } },
  // Giant Talon 4 (2022, 29")
  { key: 'brake_tkb172', partType: 'brake', brand: 'Tektro', model: 'TKB-172 mechanical disc, post mount', modelCode: 'TKB-172', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_mechanical', caliperMount: 'post', pull: 'long', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'lever_rs360a', partType: 'brake_lever', brand: 'Tektro', model: 'RS360A mechanical lever (long pull)', modelCode: 'RS360A', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'mechanical', pull: 'long', barClampMm: 22.2 } },
  // Merida Big.Nine 20 (2021, 3x8)
  { key: 'frame_bignine_20', partType: 'frame', brand: 'Merida', model: 'Big.Nine TFS-style alloy frame, X-Taper head tube (Big.Nine 20, 2020-2021)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS56' }, seatTubeIdMm: 30.9, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 57, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100 } } },
  { key: 'fork_xct30_29', partType: 'fork', brand: 'SR Suntour', model: 'XCT30 HLO 29" coil, lockout, QR, 100mm', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 61, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'coil', travelMm: 100, axleToCrownMm: 506 } },
  { key: 'st_ef505_8r', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF505 EZ-Fire Plus 8R (hydraulic disc lever)', modelCode: 'ST-EF505-8R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LEGACY', speeds: 8, indexing: 'indexed', mount: 'bar', brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'shimano', barClampMm: 22.2 } },
  { key: 'st_ef505_3l', partType: 'integrated_lever', brand: 'Shimano', model: 'ST-EF505 EZ-Fire Plus 3L (hydraulic disc lever)', modelCode: 'ST-EF505-3L', origin: 'oem', trust: false, specs: { position: 'front', actuation: 'SHIMANO_MTB_LEGACY', positions: 3, indexing: 'indexed', mount: 'bar', brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'shimano', barClampMm: 22.2 } },
  { key: 'fd_ty700', partType: 'front_derailleur', brand: 'Shimano', model: 'Tourney FD-TY700 3x, band clamp', modelCode: 'FD-TY700', origin: 'oem', trust: false, specs: { ringCount: 3, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8, 34.9], pull: 'dual', maxChainring: 42, capacityTeeth: 18 } },
  { key: 'rd_m360', partType: 'rear_derailleur', brand: 'Shimano', model: 'Acera RD-M360 SGS', modelCode: 'RD-M360-SGS', origin: 'oem', trust: false, specs: { speeds: [7, 8], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 43, mount: 'hanger' } },
  { key: 'fc_ty301_42', partType: 'crankset', brand: 'Shimano', model: 'Tourney FC-TY301 42/34/24', modelCode: 'FC-TY301', origin: 'oem', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [24, 34, 42], speeds: [6, 7, 8], recommendedSpindleLengthsMm: [122.5], chainlineMm: 47.5 } },
  { key: 'cs_sunrace_8_1132', partType: 'cassette', brand: 'SunRace', model: 'CSM66 8-speed 11-32 cassette', modelCode: 'CSM66 11-32', origin: 'aftermarket', trust: false, specs: { speeds: 8, minCog: 11, maxCog: 32, mount: 'HG' } },
  { key: 'chain_sr_m84', partType: 'chain', brand: 'SunRace', model: 'CNM84 8-speed chain', modelCode: 'CNM84', origin: 'aftermarket', trust: true, specs: { speeds: 8 } },
  { key: 'wh_29_disc_17_cl_f', partType: 'wheel', brand: G, model: '29" disc front, Center Lock, QR 100, 17mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 17, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'centerlock' } },
  { key: 'wh_29_disc_17_cl_r', partType: 'wheel', brand: G, model: '29" disc rear, Center Lock, HG 8-10, QR 135, 17mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 17, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'centerlock', freehub: 'HG_8_10' } },
  // Cube Aim Race (2023-2024, 29")
  { key: 'frame_aim_race', partType: 'frame', brand: 'Cube', model: 'Aim Aluminium Lite frame, tapered, flat-mount rear (29" sizes, 2023-2024)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS56' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 57, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100 } } },
  { key: 'fd_m315_2x', partType: 'front_derailleur', brand: 'Shimano', model: 'Altus FD-M315 as fitted 2x, top swing, 31.8 clamp (verify variant)', origin: 'oem', trust: false, specs: { ringCount: 2, actuation: 'SHIMANO_MTB_LEGACY', mount: 'clamp', clampDiametersMm: [31.8], pull: 'dual', maxChainring: 36, capacityTeeth: 14 } },
  { key: 'brake_clout1_pm', partType: 'brake', brand: 'Clarks', model: 'Clout 1 hydraulic disc caliper, post mount (verify model)', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'post', fluid: 'mineral', hydraulicSystem: 'clarks', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'brake_clout1_fm', partType: 'brake', brand: 'Clarks', model: 'Clout 1 hydraulic disc caliper, flat mount (verify model)', origin: 'aftermarket', trust: false, specs: { brakeType: 'disc_hydraulic', caliperMount: 'flat', fluid: 'mineral', hydraulicSystem: 'clarks', rotorThicknessMm: { min: 1.5, max: 2.0 } } },
  { key: 'lever_clout1', partType: 'brake_lever', brand: 'Clarks', model: 'Clout 1 hydraulic lever (verify model)', origin: 'aftermarket', trust: false, specs: { brakeActuation: 'hydraulic', fluid: 'mineral', hydraulicSystem: 'clarks', barClampMm: 22.2 } },
  { key: 'rotor_180_cl_g', partType: 'rotor', brand: G, model: '180mm Center Lock rotor', origin: 'china_generic', trust: true, specs: { diameterMm: 180, mount: 'centerlock', thicknessMm: 1.8, minThicknessMm: 1.5 } },
  { key: 'wh_29_disc_20_cl_f', partType: 'wheel', brand: G, model: '29" disc front, Center Lock, QR 100, 20mm inner', origin: 'china_generic', trust: true, specs: { position: 'front', bsd: 622, rimInnerWidthMm: 20, rimType: 'hooked', axle: open100, brakeSurface: 'disc', discMount: 'centerlock' } },
  { key: 'wh_29_disc_20_cl_r', partType: 'wheel', brand: G, model: '29" disc rear, Center Lock, HG 8-10, QR 135, 20mm inner', origin: 'china_generic', trust: true, specs: { position: 'rear', coasterBrake: false, bsd: 622, rimInnerWidthMm: 20, rimType: 'hooked', axle: open135, brakeSurface: 'disc', discMount: 'centerlock', freehub: 'HG_8_10' } },
  // Trek Marlin 5 Gen 3 (CUES 1x9, 29" sizes)
  { key: 'frame_marlin_g3', partType: 'frame', brand: 'Trek', model: 'Marlin Gen 3 frame, Alpha Silver, 135x5 ThruSkew (29" sizes M–XXL)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 31.6, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 61, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 180 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external', 'internal'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 120 } } },
  { key: 'sl_u4000_9r', partType: 'shifter', brand: 'Shimano', model: 'CUES SL-U4000-9R', modelCode: 'SL-U4000-9R', origin: 'oem', trust: false, specs: { position: 'rear', actuation: 'SHIMANO_LINKGLIDE', speeds: 9, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'rd_u4000_9', partType: 'rear_derailleur', brand: 'Shimano', model: 'CUES RD-U4000 9-speed (verify cage)', origin: 'oem', trust: false, specs: { speeds: [9], actuation: 'SHIMANO_LINKGLIDE', maxCog: 46, capacityTeeth: 35, mount: 'hanger' } },
  { key: 'cs_lg300_1146', partType: 'cassette', brand: 'Shimano', model: 'CUES CS-LG300-9 11-46 (LinkGlide)', modelCode: 'CS-LG300-9 11-46', origin: 'oem', trust: false, specs: { speeds: 9, minCog: 11, maxCog: 46, mount: 'HG' } },
  { key: 'chain_lg500', partType: 'chain', brand: 'Shimano', model: 'CUES CN-LG500 LinkGlide chain (9/10/11-speed)', modelCode: 'CN-LG500', origin: 'oem', trust: false, specs: { speeds: 9 } },
  { key: 'fc_pw_c10y_30', partType: 'crankset', brand: 'Prowheel', model: 'C10Y-NW, 30T steel narrow-wide ring', modelCode: 'C10Y-NW', origin: 'china_generic', trust: false, specs: { spindleInterface: 'SQUARE_TAPER_JIS', chainrings: [30], speeds: [9, 10], chainlineMm: 49 } },
  { key: 'tire_61_622', partType: 'tire', brand: G, model: 'Tyre 61-622', origin: 'china_generic', trust: true, specs: { bsd: 622, widthMm: 61, tubeless: false } },
  // Trek Dual Sport 2 Gen 4 (2022)
  { key: 'frame_ds_g4', partType: 'frame', brand: 'Trek', model: 'Dual Sport Gen 4 frame, Alpha Gold, post-mount disc', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 68 }, headTube: { upper: 'EC34', lower: 'EC34' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 53, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 34.9 }, fdCablePull: 'bottom', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 469, maxForkTravelMm: 63 } } },
  { key: 'fork_nex_700_63', partType: 'fork', brand: 'SR Suntour', model: 'NEX 700c coil, hydraulic lockout, QR, post mount, 63mm', trust: false, specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 30 }, axle: open100, wheelBsds: [622], maxTireWidthMm: 45, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 160, maxRotorMm: 160 }], suspension: 'coil', travelMm: 63, axleToCrownMm: 469 } },
  // Cube Aim (2024, 29")
  { key: 'frame_aim_base', partType: 'frame', brand: 'Cube', model: 'Aim Aluminium Lite frame, straight head tube, flat-mount rear (29" sizes, 2024)', trust: false, specs: { rearSuspension: 'none', material: 'aluminium', bbShell: { family: 'BSA', widthMm: 73 }, headTube: { upper: 'ZS44', lower: 'ZS44' }, seatTubeIdMm: 27.2, rearAxle: open135, wheelBsds: [622], maxTireWidthMm: 57, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 160 }], frontDerailleurMount: { type: 'clamp', clampDiameterMm: 31.8 }, fdCablePull: 'top', rearDerailleurMount: 'hanger', downtubeShifterBosses: false, downtubeBottleBosses: true, seatpostRouting: ['external'], rearDropout: 'vertical', geometry: { designForkA2CMm: 506, maxForkTravelMm: 100 } } },
  { key: 'rd_tx800', partType: 'rear_derailleur', brand: 'Shimano', model: 'Tourney RD-TX800 7/8-speed', modelCode: 'RD-TX800', origin: 'oem', trust: false, specs: { speeds: [7, 8], actuation: 'SHIMANO_LEGACY', maxCog: 34, capacityTeeth: 38, mount: 'hanger' } },
];


export type SeedBike = {
  brand: string; model: string; yearFrom?: number; yearTo?: number; category: string; kind: 'retail' | 'archetype'; notes: string;
  /** Manufacturer spec sheet(s) the build was entered from (issue #7: required for new retail bikes). */
  sources?: string[];
  /** Values NOT on the spec sheet: inferred or conservative. A reviewer checks these first. */
  unverified?: string[];
  components: Record<string, string>;
};

/** The notes stored with a bike: its own notes plus where the data came from and what to check. */
/** Notes as stored: summary, then "Sources:" and "Not on the spec sheet" blocks with one "- " line each (the UI lists them). */
export const bikeNotes = (b: SeedBike): string => [
  b.notes,
  b.sources?.length ? `Sources:\n${b.sources.map((x) => `- ${x}`).join('\n')}` : '',
  b.unverified?.length ? `Not on the spec sheet (verify first):\n${b.unverified.map((x) => `- ${x}`).join('\n')}` : '',
].filter(Boolean).join('\n');

const REVIEW = 'Specs entered from general knowledge. Verify each component against the manufacturer spec sheet for the exact year/size before relying on it.';

export const SEED_BIKES: SeedBike[] = [
  {
    brand: 'Archetype', model: '1990s rigid steel MTB 26" (3x7, V-brake, threaded)', category: 'mtb', kind: 'archetype',
    notes: 'Typical end-of-life donor bike. Use as an intake template when the exact model is unknown.',
    components: {
      frame: 'frame_arch_rigid26', fork: 'fork_arch_rigid26', headset: 'hs_ec34_thr', stem: 'stem_quill_254_254', handlebar: 'bar_flat_25_4',
      seatpost: 'seatpost_26.8', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_ty501_mtb', chain: 'chain_z83',
      cassette: 'fw_tz500_7', rear_derailleur: 'rd_ty300', front_derailleur: 'fd_ty500', shifter_rear: 'sl_tx50_7r', shifter_front: 'sl_tx50_3l',
      brake_lever_front: 'lever_v', brake_lever_rear: 'lever_v', brake_front: 'brake_v', brake_rear: 'brake_v',
      wheel_front: 'wh_26_rim_f', wheel_rear: 'wh_26_rim_r_fw', tire_front: 'tire_50_559', tire_rear: 'tire_50_559',
    },
  },
  {
    brand: 'Archetype', model: '2000s alloy hardtail 26" (3x8 Altus, V-brake)', category: 'mtb', kind: 'archetype',
    notes: 'Most common donor in second-hand markets.',
    components: {
      frame: 'frame_arch_ht26', fork: 'fork_xct26', headset: 'hs_ec34_tl', stem: 'stem_tl_286_254', handlebar: 'bar_flat_25_4',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_m311', chain: 'chain_z83',
      cassette: 'cs_hg31_1132', rear_derailleur: 'rd_m310', front_derailleur: 'fd_m315', shifter_rear: 'sl_m315_8r', shifter_front: 'sl_m315_3l',
      brake_lever_front: 'lever_v', brake_lever_rear: 'lever_v', brake_front: 'brake_v', brake_rear: 'brake_v',
      wheel_front: 'wh_26_rim_f', wheel_rear: 'wh_26_rim_r_hg', tire_front: 'tire_54_559', tire_rear: 'tire_54_559',
    },
  },
  {
    brand: 'Archetype', model: '2010s alloy 29er hardtail (2x9, mech disc, QR)', category: 'mtb', kind: 'archetype',
    notes: 'Entry 29er. Rear IS mount needs an IS-to-post adapter for the post-mount caliper (shows as conditional).',
    components: {
      frame: 'frame_arch_29qr', fork: 'fork_xcm29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_mt101_2x', chain: 'chain_x9',
      cassette: 'cs_hg200_1136', rear_derailleur: 'rd_m2000', front_derailleur: 'fd_m2020', shifter_rear: 'sl_m2010_9r', shifter_front: 'sl_m2010_2l',
      brake_lever_front: 'lever_v', brake_lever_rear: 'lever_v', brake_front: 'brake_md_m280', brake_rear: 'brake_md_m280',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_f', wheel_rear: 'wh_29_disc_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Archetype', model: '1980s steel road bike 27" (2x6, friction, 1" JIS)', category: 'road', kind: 'archetype',
    notes: 'Classic garage find. Watch JIS vs ISO 1" headsets and 26.8 vs 27.0 seatposts.',
    components: {
      frame: 'frame_arch_road27', fork: 'fork_arch_road27', headset: 'hs_1in_jis', stem: 'stem_quill_222_254', handlebar: 'bar_drop_25_4',
      seatpost: 'seatpost_26.8', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_113', crankset: 'fc_road_5242', chain: 'chain_z83',
      cassette: 'fw_tz500_6', rear_derailleur: 'rd_ty300', front_derailleur: 'fd_road_clamp_friction', shifter_rear: 'dt_friction_r', shifter_front: 'dt_friction_l',
      brake_lever_front: 'lever_road', brake_lever_rear: 'lever_road', brake_front: 'brake_sp_4757_nut', brake_rear: 'brake_sp_4757_nut',
      wheel_front: 'wh_27_road_f', wheel_rear: 'wh_27_road_r_126', tire_front: 'tire_32_630', tire_rear: 'tire_32_630',
    },
  },
  {
    brand: 'Archetype', model: 'Dutch-style city bike 28" (Nexus 3, coaster brake)', category: 'city', kind: 'archetype',
    notes: 'Internal-gear hub with coaster brake: no rear brake or derailleur, chain tensioned by horizontal dropouts.',
    components: {
      frame: 'frame_arch_city', fork: 'fork_arch_city', headset: 'hs_ec34_thr', stem: 'stem_quill_254_254', handlebar: 'bar_cruiser_25_4',
      seatpost: 'seatpost_25.4', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_ss_38', chain: 'chain_z410',
      cassette: 'cog_nexus_20', shifter_rear: 'sl_nexus3', brake_front: 'brake_v', brake_lever_front: 'lever_v',
      wheel_front: 'wh_700_hyb_f', wheel_rear: 'wh_nexus3_coaster', tire_front: 'tire_40_622', tire_rear: 'tire_40_622',
    },
  },
  {
    brand: 'Archetype', model: 'Fixed-gear / single-speed 700c (track ends)', category: 'road', kind: 'archetype',
    notes: 'Flip-flop hub: fixed cog fitted. Swap to the single-speed freewheel for free-wheeling.',
    components: {
      frame: 'frame_arch_track', fork: 'fork_arch_track', headset: 'hs_ec34_tl', stem: 'stem_tl_286_318', handlebar: 'bar_drop_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_113', crankset: 'fc_track_46', chain: 'chain_z410',
      cassette: 'cog_track_16', brake_front: 'brake_dp_4757', brake_rear: 'brake_dp_4757', brake_lever_front: 'lever_road', brake_lever_rear: 'lever_road',
      wheel_front: 'wh_700_road_f', wheel_rear: 'wh_flipflop_r', tire_front: 'tire_25_622', tire_rear: 'tire_25_622',
    },
  },
  {
    brand: 'Trek', model: 'Marlin 5 (Gen 2, 29")',
 yearFrom: 2021, yearTo: 2022, category: 'mtb', kind: 'retail', notes: REVIEW,
    components: {
      frame: 'frame_marlin5_g2', fork: 'fork_xce28_29', headset: 'hs_zs44_zs56_30', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_31.6', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_2x8_3622', chain: 'chain_z83',
      cassette: 'cs_hg31_1134', rear_derailleur: 'rd_m310', front_derailleur: 'fd_altus_2x8', shifter_rear: 'sl_m315_8r', shifter_front: 'sl_m315_2l',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_f', wheel_rear: 'wh_29_disc_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Giant', model: 'Escape 3', yearFrom: 2019, yearTo: 2021, category: 'hybrid', kind: 'retail', notes: REVIEW,
    components: {
      frame: 'frame_escape3', fork: 'fork_escape3', headset: 'hs_ec34_tl', stem: 'stem_tl_286_318', handlebar: 'bar_flat_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_ty501_triple', chain: 'chain_z83',
      cassette: 'fw_tz500_7', rear_derailleur: 'rd_ty300', front_derailleur: 'fd_ty500', shifter_rear: 'st_ef500_7r', shifter_front: 'st_ef500_3l',
      brake_lever_rear: 'st_ef500_7r', brake_lever_front: 'st_ef500_3l', brake_front: 'brake_v', brake_rear: 'brake_v',
      wheel_front: 'wh_700_hyb_f', wheel_rear: 'wh_700_hyb_r_fw', tire_front: 'tire_38_622', tire_rear: 'tire_38_622',
    },
  },
  {
    brand: 'Decathlon', model: 'Triban RC 120', yearFrom: 2019, category: 'road', kind: 'retail', notes: REVIEW,
    components: {
      frame: 'frame_rc120', fork: 'fork_rc120', headset: 'hs_ec34_tl', stem: 'stem_tl_286_318', handlebar: 'bar_drop_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_113', crankset: 'fc_pw_5034', chain: 'chain_z83',
      cassette: 'cs_hg31_1132', rear_derailleur: 'rd_r8_ms', front_derailleur: 'fd_r8_ms', shifter_rear: 'sti_r8_r', shifter_front: 'sti_r8_l',
      brake_lever_rear: 'sti_r8_r', brake_lever_front: 'sti_r8_l', brake_front: 'brake_dp_4757', brake_rear: 'brake_dp_4757',
      wheel_front: 'wh_700_road_f', wheel_rear: 'wh_700_road_r', tire_front: 'tire_28_622', tire_rear: 'tire_28_622',
    },
  },

  // ── issue #7: popular budget bikes, entered from the manufacturer spec sheets ──
  {
    brand: 'Decathlon', model: 'Rockrider ST 520 (29")', category: 'mtb', kind: 'retail',
    notes: 'Sizes M-XL ride 29" wheels; size S is 27.5" (not modelled here). Sold more recently as Explore 520 with the same frame standards.',
    sources: [
      'https://www.decathlon.ie/p/329346-152914-29-mountain-bike-touring-bike-520-grey.html',
      'https://www.decathlon.ie/p/199346-54103-1-1-8-zs44-286-zs44-30-semi-integrated-headset-black.html',
    ],
    unverified: [
      'frame maxTireWidthMm 56: not published, set to the stock 29x2.2" tyre (conservative)',
      'frame rear brake: post mount assumed (Tektro M276 is a post-mount caliper); max rotor set to the stock 160mm (conservative)',
      'frame has no front-derailleur mount (1x only per the sheet; modelled as none)',
      'crank model and chainline 50mm: sheet says only "30T, 170mm, external-bearing BB"; 24mm spindle assumed',
      'stem and handlebar clamp 31.8 and saddle rails: not on the sheet',
      'microSHIFT AdventX part numbers: sheet names the group only; RD capacity set to exactly what 11-48 x 30T needs',
      'tyre ETRTO 56-622 for "29 x 2.2"',
    ],
    components: {
      frame: 'frame_st520_29', fork: 'fork_xcm29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_flat_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_ext24_bsa', crankset: 'fc_st520_30', chain: 'chain_x10',
      cassette: 'cs_advx_1148', rear_derailleur: 'rd_advx_10', shifter_rear: 'sl_advx_10r',
      brake_lever_front: 'lever_m276', brake_lever_rear: 'lever_m276', brake_front: 'brake_m276', brake_rear: 'brake_m276',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_23_f', wheel_rear: 'wh_29_disc_23_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Trek', model: 'FX 1 Gen 4', yearFrom: 2024, category: 'hybrid', kind: 'retail',
    notes: 'Disc version with the diamond frame. A rim-brake (cantilever-mount) FX 1 Gen 4 was also sold in 2024 and Stepover/Midstep frames differ: do not use this build for those.',
    sources: [
      'https://www.trekbikes.com/gb/en_GB/FAQ/FX1-2024/',
      'https://www.trekbikesofmountpleasant.com/product/trek-fx-1-stepover-gen-4-1246975-1.htm',
      'https://bike.shimano.com/en-EU/product/component/acera-m3020/RD-M3020-8.html',
    ],
    unverified: [
      'headset cups EC34/EC34: Trek lists only "1-1/8 steel threadless"; the Gen 4 routes cables through the head tube, so the real cups may be proprietary',
      'BB shell: Trek says "threaded, 68mm"; BSA assumed. BB spindle 113mm and crank chainline 45mm: crank is listed only as "forged alloy 46/30, 170mm"',
      'Tourney FD-TY606 capacity 16T and max ring 46T taken from the bike build (46/30), not from a Shimano sheet',
      'Tektro MD-U310 pull (long, to match the EF500 levers) and rotor thickness range',
      'stem/bar: steel riser 25.4 modelled as a generic 25.4 flat bar; saddle rails',
      'tyre 700x35 modelled as 35-622',
    ],
    components: {
      frame: 'frame_fx1_g4', fork: 'fork_fx1_g4', headset: 'hs_ec34_tl', stem: 'stem_tl_286_254', handlebar: 'bar_flat_25_4',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_113', crankset: 'fc_fx1_4630', chain: 'chain_z83',
      cassette: 'cs_hg200_1232_8', rear_derailleur: 'rd_m3020_8', front_derailleur: 'fd_ty606', shifter_rear: 'st_ef500_8r', shifter_front: 'st_ef500_2l',
      brake_lever_rear: 'st_ef500_8r', brake_lever_front: 'st_ef500_2l', brake_front: 'brake_md_u310', brake_rear: 'brake_md_u310',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_35_622', tire_rear: 'tire_35_622',
    },
  },
  {
    brand: 'Giant', model: 'Talon 3 (29")', yearFrom: 2021, yearTo: 2022, category: 'mtb', kind: 'retail',
    notes: '29" sizes S-XXL. 27.5" sizes use another frame and are not modelled here. 2021 builds may differ in shifting parts.',
    sources: [
      'https://www.giant-bicycles.com/int/talon-3-2022',
      'https://www.pushys.com.au/microshift-mezzo-fd-m282-2x8-spd-34-38t-shim-mtb-fr-der',
    ],
    unverified: [
      'frame standards are not published by Giant: BSA 73 shell, ZS44/ZS56 head tube, 135mm QR rear axle, post-mount rear brake, 34.9 FD clamp and top pull are assumed',
      'frame max rear rotor set to the stock 160mm (conservative); designForkA2C 506mm is borrowed from Merida\'s published fork length for an SR Suntour XCT30 29" 100mm; Giant publishes none',
      'microSHIFT 2x8 shifter models are not named on the sheet',
      'FC-M315-2 chainline 47.5mm and BB-UN300 73x122.5 spindle; rotor mount 6-bolt',
      'tyre ETRTO 56-622 for Kenda Booster 29x2.2"; saddle rails',
    ],
    components: {
      frame: 'frame_talon3_29', fork: 'fork_xce28_29', headset: 'hs_zs44_zs56_30', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_m315_2', chain: 'chain_z83',
      cassette: 'cs_hg200_1232_8', rear_derailleur: 'rd_m310', front_derailleur: 'fd_m282', shifter_rear: 'sl_ms_8r', shifter_front: 'sl_ms_2l',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_180_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_f', wheel_rear: 'wh_29_disc_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Specialized', model: 'Rockhopper Sport 29', yearFrom: 2022, yearTo: 2022, category: 'mtb', kind: 'retail',
    notes: 'Build of the Shimano Altus 2x9 / Tektro M275 spec. The same name was also sold with microSHIFT 2x9 + Shimano MT200 and, later, CUES 1x9: check the drivetrain before using this build. XS/S/M also come as 27.5" ("Rockhopper Sport 27.5"); this entry is the 29" sizes only.',
    sources: [
      'https://www.specialized.com/us/en/p/184114',
      'https://support.specialized.com/rockhopper/en/features-compatibility/frame-fork',
      'https://support.specialized.com/rockhopper/en/features-compatibility/wheels-tires',
      'https://www.incycle.com/products/specialized-rockhopper-sport-29-satin-slate-cool-grey-xl',
    ],
    unverified: [
      'frame max tyre set to 60mm so the stock 29x2.35" build validates, but Specialized support gives a 2.1"–2.3" tyre range: a reviewer should decide which to trust',
      'BB shell family: sheet says "square-tapered, 73mm" only; BSA assumed. Rear brake mount (post), max rear rotor (stock 160mm), FD clamp 34.9 (from the 34.9 seat binder) and top cable pull are assumed',
      'fork A2C 515mm taken from Specialized\'s "fork length (full)" for M–XL; S is 505mm with 90mm travel',
      'chainrings 36/22 come from a dealer listing; crank interface JIS and chainline 48.8mm are assumed',
      'shifters are "Altus RapidFire Plus 9-speed" on the sheet; SL-M2010 is the Altus 2x9 RapidFire Plus but the model is not named. SunRace cassette model not named',
      'later marketing copy calls these Stout rims hookless; the 2022 sheet does not. If they are hookless, the stock wire-bead tyres are not permitted on them',
      'front rotor is 180mm on the sheet ("180/160mm", size-specific); 180 entered',
    ],
    components: {
      frame: 'frame_rh_sport29', fork: 'fork_xcm29_rh', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_stout_2x_3622', chain: 'chain_x9',
      cassette: 'cs_sunrace_9_1136', rear_derailleur: 'rd_m2000', front_derailleur: 'fd_m2020', shifter_rear: 'sl_m2010_9r', shifter_front: 'sl_m2010_2l',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_180_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_25_f', wheel_rear: 'wh_29_disc_25_r', tire_front: 'tire_60_622', tire_rear: 'tire_60_622',
    },
  },
  {
    brand: 'Specialized', model: 'Sirrus 2.0', yearFrom: 2023, yearTo: 2023, category: 'hybrid', kind: 'retail',
    notes: 'Shimano Altus/Acera 2x8 spec with Promax F1 hydraulic brakes. The 2022 Sirrus 2.0 used a microSHIFT 2x8 drivetrain and a forged 46/30 crank instead: same frame, different drivetrain. Step-Through and EQ versions differ.',
    sources: [
      'https://www.specialized.com/kr/en/sirrus-20/p/216886',
      'https://bicyclewarehouse.com/pages/specialized-sirrus-geometry-chart',
    ],
    unverified: [
      'headset: not listed; ZS44/ZS44 1-1/8" assumed (Specialized\'s usual alloy layout)',
      'BB shell family: sheet says "68mm, square taper"; BSA assumed (the 2022 sheet says BSA). Spindle 122.5mm is on the sheet',
      'max tyre (frame and fork) set to the stock 32mm; real clearance is larger but not published',
      'FD clamp 31.8mm inferred from the 31.8 seat binder; frame cable pull "top" assumed',
      'rear derailleur is "Shimano Acera, 8-speed" on the sheet; RD-M3020-8 assumed',
      'Promax F1 fluid (mineral) and rotor thickness are assumed; front 160mm / rear 140mm rotors are on the sheet, 6-bolt assumed',
      'max rotors set to the stock sizes (fork 160mm, frame 140mm)',
    ],
    components: {
      frame: 'frame_sirrus_a1', fork: 'fork_sirrus_steel', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_flat_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_ty501_4630', chain: 'chain_x8',
      cassette: 'cs_hg31_1132', rear_derailleur: 'rd_m3020_8', front_derailleur: 'fd_ty606', shifter_rear: 'sl_m315_8r', shifter_front: 'sl_m315_2l',
      brake_lever_front: 'lever_promax_f1', brake_lever_rear: 'lever_promax_f1', brake_front: 'brake_promax_f1', brake_rear: 'brake_promax_f1',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_140_6b', wheel_front: 'wh_700_disc_21_f', wheel_rear: 'wh_700_disc_21_r', tire_front: 'tire_32_622', tire_rear: 'tire_32_622',
    },
  },
  {
    brand: 'Cannondale', model: 'Trail 7 (29")', category: 'mtb', kind: 'retail',
    notes: 'Current microSHIFT 2x8 / Tektro M275 spec (Cannondale gives no model year on the page). Earlier Trail 7s used Shimano MT200 brakes, a 2x9 SunRace/KMC Z9 drivetrain or a microSHIFT M46L derailleur: check the drivetrain first. XS/S are 27.5" and are not covered by this entry.',
    sources: [
      'https://www.cannondale.com/en/bikes/mountain/trail-bikes/trail/trail-7',
      'https://www.bike-magazin.de/en/brands/cannondale/model/trail-7-65845742855bbc56e98dba4c/',
      'https://www.merida-bikes.com/en/bike/1945-2635/bignine-20',
    ],
    unverified: [
      'head tube cups ZS44/ZS44: Cannondale says "1-1/8" head tube, semi-integrated" only',
      'max tyre (frame and fork) set to the stock 2.25" (57mm); max rear rotor set to the stock 160mm; rear brake mount (post) is on the sheet',
      'fork A2C 506mm borrowed from Merida\'s published fork length for an SR Suntour XCT30 29" 100mm; Cannondale publishes none. Fork max rotor 180mm assumed',
      'FD clamp 34.9mm and top cable pull assumed; FD model not named',
      'microSHIFT M36L max cog (34T) and capacity (37T) set to what the stock build needs, not to a microSHIFT sheet; shifter models not named',
      'Prowheel crank model, interface (JIS) and chainline unknown; BB is "sealed cartridge, square taper" with no length (a 73x122.5 square-taper BB stands in)',
      'Shimano QC300 hubs are Center Lock, so Center Lock rotors are assumed; SunRace cassette model not named',
    ],
    components: {
      frame: 'frame_trail_c3_29', fork: 'fork_xct29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_31.6', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_pw_3622', chain: 'chain_z81',
      cassette: 'cs_sunrace_8_1134', rear_derailleur: 'rd_ms_m36l', front_derailleur: 'fd_ms_dp_2x', shifter_rear: 'sl_ms_8r', shifter_front: 'sl_ms_2l',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_160_cl_g', rotor_rear: 'rotor_160_cl_g', wheel_front: 'wh_29_disc_19_cl_f', wheel_rear: 'wh_29_disc_19_cl_r', tire_front: 'tire_57_622', tire_rear: 'tire_57_622',
    },
  },
  {
    brand: 'Trek', model: 'Marlin 7 Gen 2', yearFrom: 2021, yearTo: 2021, category: 'mtb', kind: 'retail',
    notes: 'The 2x9 Altus/Acera, RockShox XC 30 spec. The 2022 Marlin 7 Gen 2 is a different bike (1x10 Deore, RockShox Judy, FSA crank), and Marlin 7 Gen 3 (2023+) is a new frame. XS/S are 27.5" and are not covered by this entry.',
    sources: [
      'https://www.trekbikes.com/bikes/mountainbikes/crosscountry-mountainbikes/marlin/marlin-7/p/28789/',
      'https://trekbikes.com/us/en-US/p/28789',
      'https://bike.shimano.com/en-AU/product/component/shimano/FC-MT101-2.html',
    ],
    unverified: [
      'head tube cups ZS44/ZS44: Trek says "semi-integrated, 1-1/8"" only',
      'rear brake mount: Trek says "chainstay disc brake mount"; post mount assumed (BR-MT200 is a post-mount caliper). Max rear rotor and both rotors set to 160mm: sizes are not on the sheet',
      'frame cable pull "top" assumed (the FD is top swing, dual pull)',
      'fork A2C 509mm is Trek\'s frame design figure for M and up, not a RockShox number; fork max tyre set to the stock 2.20" and max rotor 180mm assumed',
      'BB is "VP BC73, 73mm, threaded cartridge"; BSA and a square-taper 122.5mm spindle assumed (FC-MT101-2 wants a 123mm BB-UN101)',
      'RD-M3000 capacity 43T',
    ],
    components: {
      frame: 'frame_marlin7_g2', fork: 'fork_xc30_29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_31.6', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_mt101_2x', chain: 'chain_x9',
      cassette: 'cs_hg200_1136', rear_derailleur: 'rd_m3000', front_derailleur: 'fd_m2020', shifter_rear: 'sl_m2010_9r', shifter_front: 'sl_m2010_2l',
      brake_lever_front: 'lever_mt200', brake_lever_rear: 'lever_mt200', brake_front: 'brake_mt200', brake_rear: 'brake_mt200',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Trek', model: 'FX 2 Disc Gen 3', yearFrom: 2022, yearTo: 2023, category: 'hybrid', kind: 'retail',
    notes: 'Diamond frame, 2x9 Altus with Tektro HD-R280 brakes. Some 2023 bikes shipped with C-Star Rush hydraulic brakes instead. Stagger/Equipped versions differ.',
    sources: [
      'https://www.bikemart.com/collections/trek-sale/products/2023-fx-2-disc-gen-3-hybrid-bike',
      'https://www.trekbikes.com/us/en_US/pre-owned-bikes/pre-owned-hybrid-bikes/fx-2-disc-gen-3--2023-small/a/73357/',
    ],
    unverified: [
      'headset cups EC34/EC34: Trek lists only "1-1/8" steel threadless"',
      'BB: Trek says "sealed cartridge, 68mm"; BSA, square taper and a 113mm spindle assumed. Crank is "forged alloy, 46/30, chainguard, 170mm": model, interface and chainline unknown',
      'FD is listed as "Shimano Acera T3000"; Shimano sells FD-T3000 as a triple. Entered as a 2-ring part so it matches the stock 46/30 crank and 2-position shifter: confirm which T3000 variant Trek fitted',
      'frame cable pull "bottom" assumed (same family as FX 1 Gen 4)',
      'HD-R280 fluid (mineral) and rotor mount (6-bolt) assumed; 160mm rotors and the 160mm max are on the sheet',
      'max tyre 38mm is Trek\'s figure without fenders (35mm with)',
    ],
    components: {
      frame: 'frame_fx2_g3', fork: 'fork_fx2_g3', headset: 'hs_ec34_tl', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_113', crankset: 'fc_fx2_4630', chain: 'chain_x9',
      cassette: 'cs_hg200_1136', rear_derailleur: 'rd_m2000', front_derailleur: 'fd_t3000_2x', shifter_rear: 'sl_m2010_9r', shifter_front: 'sl_m2010_2l',
      brake_lever_front: 'lever_r280', brake_lever_rear: 'lever_r280', brake_front: 'brake_r280', brake_rear: 'brake_r280',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_35_622', tire_rear: 'tire_35_622',
    },
  },
  {
    brand: 'Trek', model: 'Domane AL 2 Gen 3', yearFrom: 2022, yearTo: 2023, category: 'road', kind: 'retail',
    notes: 'Disc version (flat mount, 12mm thru axles). The older rim-brake Domane AL 2 is a different frame. The rear hub has an 11-speed body, so the 8-speed cassette sits on a 1.85mm spacer.',
    sources: [
      'https://trekbikes.com/us/en_US/p/33083',
      'https://www.trekbikes.com/ca/en_CA/bikes/p/5259971',
      'https://www.trekbikes.com/equipment/cycling-components/bike-forks/rigid-bike-forks/trek-domane-al-700c-rigid-fork/p/41393/',
      'https://www.bike-magazin.de/en/brands/trek/model/domane-al-2-gen-3-655e65bb26f547878a5892ff/',
    ],
    unverified: [
      'headset: Trek says "FSA integrated, sealed cartridge, 1-1/8" top, 1.5" bottom"; IS42/IS52 cups assumed',
      'BB shell BSA assumed from Trek\'s Gen 4 FAQ ("same geometry", 68mm threaded); the Gen 3 sheet says "Shimano UN300, 68mm, threaded cartridge, 110mm spindle"',
      'FC-RS200 interface (square taper JIS) and chainline 43.5mm assumed from the 110mm square-taper BB on the sheet',
      'RD-R2000 capacity 37T set to what the stock 50/34 x 11-32 needs; Trek lists it as medium cage, 34T max cog',
      'fork A2C 380mm is from Trek\'s Domane AL rigid fork listing (replacement part), not the bike sheet',
      'rotor mount (6-bolt, Formula RX hubs) and MD-C550 pull (short, to match the STI) assumed',
      'frame design chainline 43.5mm (Shimano road double) entered explicitly: derived from 142mm spacing it would read as MTB, which a road 2x frame is not',
    ],
    components: {
      frame: 'frame_domane_al_g3', fork: 'fork_domane_al_g3', headset: 'hs_is42_is52_40', stem: 'stem_tl_286_318', handlebar: 'bar_drop_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_110', crankset: 'fc_rs200_5034', chain: 'chain_hg71',
      cassette: 'cs_hg31_1132', rear_derailleur: 'rd_r2000_gs', front_derailleur: 'fd_r2000_clamp', shifter_rear: 'sti_r2000_r', shifter_front: 'sti_r2000_l',
      brake_lever_rear: 'sti_r2000_r', brake_lever_front: 'sti_r2000_l', brake_front: 'brake_c550', brake_rear: 'brake_c550',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_thru_21_f', wheel_rear: 'wh_700_thru_21_r', tire_front: 'tire_32_622', tire_rear: 'tire_32_622',
    },
  },
  {
    brand: 'Giant', model: 'Talon 4 (29")', yearFrom: 2022, yearTo: 2022, category: 'mtb', kind: 'retail',
    notes: 'Mechanical-disc 2x8 sibling of the Talon 3. XS/S are 27.5" and are not covered by this entry.',
    sources: [
      'https://www.giant-bicycles.com/int/talon-4-2022',
      'https://www.pushys.com.au/microshift-mezzo-fd-m282-2x8-spd-34-38t-shim-mtb-fr-der',
    ],
    unverified: [
      'frame assumed identical to the 2022 Talon 3 ("ALUXX-Grade Aluminum, disc" on both sheets), so every assumption on that frame applies: BSA 73, ZS44/ZS56, 135 QR, post mount, 34.9 top-pull FD clamp, 160mm max rear rotor, A2C 506mm',
      'BB "cartridge": square taper 73x122.5 assumed. ProWheel crank model and chainline unknown',
      'microSHIFT 2x8 shifter models not named; TKB-172 rotor mount 6-bolt assumed',
      'tyre ETRTO 56-622 for Kenda Booster 29x2.2"',
    ],
    components: {
      frame: 'frame_talon3_29', fork: 'fork_xce28_29', headset: 'hs_zs44_zs56_30', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_pw_3622', chain: 'chain_z83',
      cassette: 'cs_hg200_1232_8', rear_derailleur: 'rd_m310', front_derailleur: 'fd_m282', shifter_rear: 'sl_ms_8r', shifter_front: 'sl_ms_2l',
      brake_lever_front: 'lever_rs360a', brake_lever_rear: 'lever_rs360a', brake_front: 'brake_tkb172', brake_rear: 'brake_tkb172',
      rotor_front: 'rotor_180_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_29_disc_f', wheel_rear: 'wh_29_disc_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Merida', model: 'Big.Nine 20 (3x8)', yearFrom: 2021, yearTo: 2021, category: 'mtb', kind: 'retail',
    notes: 'The 3x8 hydraulic-disc spec. Later Big.Nine 20s are 2x (CUES) or 1x8 with Tektro brakes: check the drivetrain. The stock 29x2.2" tyre on the 17mm rim is outside the usual ETRTO band, so the build validates as conditional on that pair.',
    sources: [
      'https://www.merida-bikes.com/en/bike/1945-2635/bignine-20',
      'https://www.merida-bikes.com/en/bike/1945-2636/bignine-20',
    ],
    unverified: [
      'BB shell width 73mm assumed (Merida says "BSA bottom bracket standard"); FSA TH-7420ST-W spindle length unknown, a 73x122.5 square-taper BB stands in',
      'head tube cups ZS44/ZS56 assumed from Merida\'s X-Taper head tube; headset "Merida M2345" type not stated. The XCT30 steerer is assumed straight 1-1/8"',
      'rear brake mount (post), max rear rotor (stock 160mm), FD clamp 34.9mm and top pull assumed',
      'FD-TY700 max ring 42T / capacity 18T and RD-M360 capacity 43T',
      'cassette listed as "Sunrace CSM668 freewheel"; the TX505 rear hub has a freehub, so a SunRace CSM66 cassette is assumed',
      'tyre ETRTO 56-622 for Merida K1080 29x2.2"; rotors are Shimano RT10 160mm Center Lock (sheet)',
    ],
    components: {
      frame: 'frame_bignine_20', fork: 'fork_xct30_29', headset: 'hs_zs44_zs56_30', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_30.9', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_ty301_42', chain: 'chain_sr_m84',
      cassette: 'cs_sunrace_8_1132', rear_derailleur: 'rd_m360', front_derailleur: 'fd_ty700', shifter_rear: 'st_ef505_8r', shifter_front: 'st_ef505_3l',
      brake_lever_rear: 'st_ef505_8r', brake_lever_front: 'st_ef505_3l', brake_front: 'brake_mt200', brake_rear: 'brake_mt200',
      rotor_front: 'rotor_160_cl', rotor_rear: 'rotor_160_cl', wheel_front: 'wh_29_disc_17_cl_f', wheel_rear: 'wh_29_disc_17_cl_r', tire_front: 'tire_56_622', tire_rear: 'tire_56_622',
    },
  },
  {
    brand: 'Cube', model: 'Aim Race (29")', yearFrom: 2023, yearTo: 2024, category: 'mtb', kind: 'retail',
    notes: 'The 2x8 Altus/Acera spec with Clarks Clout 1 brakes. Newer Aim Race bikes are 1x CUES with a 32T ACID crank: check the drivetrain. XS/S are 27.5" ("Size Split") and are not covered by this entry.',
    sources: [
      'https://archiv.cube.eu/en/2024/701410',
      'https://www.bike-magazin.de/en/brands/cube/model/aim-race-black-n-azure-655d27326317588f39376cd2/',
      'https://www.bike-magazin.de/en/brands/cube/model/aim-race-olive-n-black-655d27336317588f39376cf4/',
    ],
    unverified: [
      'head tube cups ZS44/ZS56 assumed from "tapered head tube" and the "CUBE FPH868, semi-integrated" headset; the XCT steerer is assumed straight 1-1/8"',
      'fork A2C 506mm borrowed from Merida\'s published fork length for an SR Suntour XCT30 29" 100mm; Cube publishes none. Fork and frame max tyre set to the stock 2.25" (57mm)',
      'brake system is "Clarks Clout 1, PM/FM (180/160)": post-mount 180mm front and flat-mount 160mm rear assumed; Clarks fluid (mineral) assumed',
      'FD-M315 entered as a 2-ring part to match the 36/22 crank: Shimano lists FD-M315 mainly as a triple',
      'rim "CUBE ZX20" inner width 20mm assumed from the name. Thun Paso-ML BB spindle length unknown (73x122.5 square taper stands in)',
      'Center Lock rotors follow the Center Lock TX505 hubs; frame cable pull "top" assumed',
    ],
    components: {
      frame: 'frame_aim_race', fork: 'fork_xct29', headset: 'hs_zs44_zs56_30', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_m315_2', chain: 'chain_z83',
      cassette: 'cs_hg31_1134', rear_derailleur: 'rd_m3020_8', front_derailleur: 'fd_m315_2x', shifter_rear: 'sl_m315_8r', shifter_front: 'sl_m315_2l',
      brake_lever_front: 'lever_clout1', brake_lever_rear: 'lever_clout1', brake_front: 'brake_clout1_pm', brake_rear: 'brake_clout1_fm',
      rotor_front: 'rotor_180_cl_g', rotor_rear: 'rotor_160_cl_g', wheel_front: 'wh_29_disc_20_cl_f', wheel_rear: 'wh_29_disc_20_cl_r', tire_front: 'tire_57_622', tire_rear: 'tire_57_622',
    },
  },
  {
    brand: 'Trek', model: 'Marlin 5 Gen 3', yearFrom: 2025, yearTo: 2025, category: 'mtb', kind: 'retail',
    notes: 'The Shimano CUES 1x9 (LinkGlide) spec. Earlier Marlin 5 Gen 3 bikes may differ in drivetrain; Marlin 5 Gen 2 is a different frame. XXS is 26", XS/S are 27.5": this entry is the 29" sizes (M–XXL).',
    sources: [
      'https://ernies.ca/products/marlin-5-gen-3',
      'https://www.trekbikes.com/pre-owned-bikes/pre-owned-mountain-bikes/marlin-5-gen-3--2025-medium/a/83449/',
      'https://www.trekbikes.com/us/en_US/pre-owned-bikes/pre-owned-mountain-bikes/marlin-5-gen-3--2025-small/p/92181/',
      'https://www.merida-bikes.com/en/bike/1945-2635/bignine-20',
    ],
    unverified: [
      'head tube cups ZS44/ZS44: Trek says "semi-integrated, 1-1/8"" only',
      'BB is "VP BC73, 73mm, threaded cartridge" with no spindle length; BSA and square taper assumed, a 73x122.5 BB stands in. Prowheel C10Y-NW interface (JIS) and chainline 49mm assumed',
      'rear brake mount (post) assumed: not on the sheet. Max rear rotor 180mm and max tyre 29x2.40" are Trek\'s figures',
      'fork A2C 506mm borrowed from Merida\'s published fork length for the same SR Suntour XCT30 29" 100mm; Trek gives none for Gen 3. The XCT30 max tyre was raised to 61mm because Trek ships it with 29x2.40" tyres',
      'FD mount (34.9 clamp, top pull) assumed for the 2x option Trek lists (36T max); the stock bike is 1x',
      'RD-U4000 cage variant not named; capacity 35T set to what 30T x 11-46 needs. LinkGlide cassette and chain are not modelled as LinkGlide-only, so a plain HG 9-speed cassette would also show as fitting',
      'rim inner width 20mm and tyre ETRTO 61-622 for Bontrager XT3 Comp 29x2.40"',
    ],
    components: {
      frame: 'frame_marlin_g3', fork: 'fork_xct30_29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_31.6', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_pw_c10y_30', chain: 'chain_lg500',
      cassette: 'cs_lg300_1146', rear_derailleur: 'rd_u4000_9', shifter_rear: 'sl_u4000_9r',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_61_622', tire_rear: 'tire_61_622',
    },
  },
  {
    brand: 'Trek', model: 'Dual Sport 2 Gen 4', yearFrom: 2022, yearTo: 2022, category: 'hybrid', kind: 'retail',
    notes: 'Suspension-fork 700c hybrid, 2x9 Altus with Tektro HD-M275. Dual Sport Gen 5 (2023+) is a different bike (27.5" wheels, rigid fork). The Equipped version adds fenders and a rack.',
    sources: [
      'https://trekbikes.com/in/en_IN/bikes/hybrid-bikes/dual-sport-bikes/dual-sport/dual-sport-2-gen-4/p/35044',
      'https://www.trekbikes.com/ca/en_CA/bikes/p/5259135',
      'https://trekbikes.com/ca/en_CA/bikes/hybrid-bikes/dual-sport-bikes/dual-sport/dual-sport-2-gen-4/p/35044',
      'https://www.trekbikes.com/ca/en_CA/bikes/p/5259489',
      'https://electra.trekbikes.com/us/en_US/p/W1052004',
    ],
    unverified: [
      'headset cups EC34/EC34: Trek lists only "1-1/8" threadless, sealed cartridge bearings"',
      'BB: Trek says "sealed cartridge, 68mm"; BSA and a 68x122.5 square-taper BB assumed (Bicycle Blue Book lists 68x122.5). The forged 46/30 crank model and spindle are unknown',
      'FD is listed as "Shimano Acera T3000"; entered as the same 2-ring part as on the FX 2 Disc Gen 3 (Shimano sells FD-T3000 as a triple)',
      'frame max tyre 53mm is Trek\'s "29x2.10" without fenders" (45mm with fenders). Fork max tyre 45mm assumed ("see manufacturer")',
      'fork A2C 469mm is the top of Trek\'s 445–469mm range for the replacement NEX 63mm 700c fork; frame max rear rotor set to the stock 160mm; rotors 6-bolt assumed',
      'rim inner width 20mm assumed (Bontrager Connection, width not listed); frame cable pull "bottom" assumed',
    ],
    components: {
      frame: 'frame_ds_g4', fork: 'fork_nex_700_63', headset: 'hs_ec34_tl', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_68_1225', crankset: 'fc_fx2_4630', chain: 'chain_x9',
      cassette: 'cs_hg200_1136', rear_derailleur: 'rd_m2000', front_derailleur: 'fd_t3000_2x', shifter_rear: 'sl_m2010_9r', shifter_front: 'sl_m2010_2l',
      brake_lever_front: 'lever_m275', brake_lever_rear: 'lever_m275', brake_front: 'brake_m275', brake_rear: 'brake_m275',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_40_622', tire_rear: 'tire_40_622',
    },
  },
  {
    brand: 'Cube', model: 'Aim (29")', yearFrom: 2024, yearTo: 2024, category: 'mtb', kind: 'retail',
    notes: 'Base Aim, 2x8 Altus/Tourney with Clarks Clout 1 brakes. Unlike the Aim Race it has a straight (not tapered) head tube. The 2025 Aim One/Pro/SLX moved to Shimano CUES 1x. XS/S are 27.5" ("Size Split") and are not covered by this entry.',
    sources: [
      'https://archiv.cube.eu/en/2024/701110',
      'https://www.bike-magazin.de/en/brands/cube/model/aim-black-n-blue-65a1c88cf54232ff0675f87e/',
      'https://www.bike-magazin.de/en/brands/cube/model/aim-mistygreen-n-black-65a1c881f54232ff0675f837/',
      'https://www.specialized.com/ca/en/rockhopper-29/p/218255',
    ],
    unverified: [
      'head tube cups ZS44/ZS44 assumed from the "CUBE FPH863, semi-integrated" headset and the frame not being listed as tapered; the XCE steerer is assumed straight 1-1/8"',
      'BB: the archive sheet says only "threaded"; bike-magazin lists "Feimin FP-B902N, 73mm BSA" for the same year. Spindle length unknown (73x122.5 square taper stands in)',
      'fork A2C 506mm is borrowed from Merida\'s published fork length for an SR Suntour XCT30 29" 100mm; Cube publishes none. The XCE 28 max tyre is 61mm because Scott ships it with 29x2.4" tyres. Frame design A2C and max travel (100mm) set to the stock fork',
      'brake system is "Clarks Clout 1, PM/FM (160/160)": post-mount front and flat-mount rear assumed; Clarks fluid (mineral) assumed; frame max rear rotor set to the stock 160mm',
      'RD-TX800 max cog 34T (Specialized fits it with an 11-34) and capacity 38T (Polygon fits it with 42/34/24 and a 12-32) are not from a Shimano sheet',
      'rim "CUBE ZX20" inner width 20mm assumed from the name; frame cable pull "top" assumed',
    ],
    components: {
      frame: 'frame_aim_base', fork: 'fork_xce28_29', headset: 'hs_zs44_zs44', stem: 'stem_tl_286_318', handlebar: 'bar_riser_31_8',
      seatpost: 'seatpost_27.2', saddle: 'saddle_round7', bottom_bracket: 'bb_un300_73_1225', crankset: 'fc_m315_2', chain: 'chain_z83',
      cassette: 'cs_hg200_1232_8', rear_derailleur: 'rd_tx800', front_derailleur: 'fd_m315_2x', shifter_rear: 'sl_m315_8r', shifter_front: 'sl_m315_2l',
      brake_lever_front: 'lever_clout1', brake_lever_rear: 'lever_clout1', brake_front: 'brake_clout1_pm', brake_rear: 'brake_clout1_fm',
      rotor_front: 'rotor_160_6b', rotor_rear: 'rotor_160_6b', wheel_front: 'wh_700_disc_20_f', wheel_rear: 'wh_700_disc_20_r', tire_front: 'tire_57_622', tire_rear: 'tire_57_622',
    },
  },
];

// ───────────── bike packs (catalog/bikes/*.json, *.bikes.csv) ─────────────
// Data-only bikes are appended here, so the seed, the AI eval and the invariant tests all cover them.
// Components may name a key, or a part's exact part number (RD-M3100 …) or "Brand Model".
// All parts go in before any bike, so a bike may use a part from any pack, whatever the files are called.
{
  const packs = readPackDir();
  const seedKeys = new Set(SEED_PARTS.map((p) => p.key));
  for (const { file, pack } of packs) for (const p of pack.parts) {
    if (seedKeys.has(p.key)) throw new Error(`catalog/bikes/${file}: part key "${p.key}" already exists`);
    SEED_PARTS.push({ ...p, trust: p.trust ?? false });
    seedKeys.add(p.key);
  }
  const byCode = new Map<string, string[]>();
  for (const p of SEED_PARTS) for (const a of [p.modelCode, `${p.brand} ${p.model}`]) if (a) byCode.set(a.toLowerCase(), [...(byCode.get(a.toLowerCase()) ?? []), p.key]);
  for (const { file, pack } of packs) for (const b of pack.bikes) {
    const components = Object.fromEntries(Object.entries(b.components).map(([slot, ref]) => {
      if (seedKeys.has(ref)) return [slot, ref];
      const hits = byCode.get(ref.toLowerCase()) ?? [];
      if (hits.length !== 1) throw new Error(`catalog/bikes/${file}: ${b.brand} ${b.model} ${slot}: ${hits.length ? `"${ref}" matches ${hits.join(', ')}; use the key` : `no part "${ref}"`}`);
      return [slot, hits[0]!];
    }));
    SEED_BIKES.push({ ...b, components });
  }
}
