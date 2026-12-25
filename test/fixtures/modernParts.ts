/**
 * Kinds of parts the seed catalog doesn't have yet: full suspension, Boost, 12-speed, tubeless and hookless, hydraulic and
 * wireless droppers, factory e-bikes, hub motors. The invariant and fuzz tests add them to the seed parts, so the rules
 * about them are exercised too. Specs are plausible, not copied from a real product.
 */
import type { PartType, Specs } from '../../src/domain/partTypes.js';

const geometry = { designForkA2CMm: 550, maxForkA2CMm: 565, maxForkTravelMm: 150 };
const boostRear = { kind: 'thru', olnMm: 148, diameterMm: 12 };
const boostFront = { kind: 'thru', olnMm: 110, diameterMm: 15 };

export const MODERN_PARTS: { key: string; partType: PartType; specs: Specs }[] = [
  { key: 'x_frame_full', partType: 'frame', specs: { rearSuspension: 'full', rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' }, bbShell: { family: 'PF41', widthMm: 92 }, headTube: { upper: 'ZS44', lower: 'ZS56', lengthMm: 110 }, seatTubeIdMm: 31.6, maxInsertionMm: 240, seatpostRouting: ['internal'], rearAxle: boostRear, rearDropout: 'vertical', wheelBsds: [622, 584], maxTireWidthMm: 66, rearBrakeMounts: [{ type: 'DISC_POST', baseRotorMm: 180, maxRotorMm: 203 }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'udh', maxChainringTeeth: 36, downtubeBottleBosses: false, geometry } },
  { key: 'x_frame_ebike', partType: 'frame', specs: { rearSuspension: 'none', motorMount: 'BOSCH_GEN4', batteryMounts: ['BOSCH_POWERTUBE'], headTube: { upper: 'ZS44', lower: 'ZS56', lengthMm: 130 }, seatTubeIdMm: 30.9, maxInsertionMm: 220, seatpostRouting: ['internal', 'external'], rearAxle: boostRear, rearDropout: 'vertical', wheelBsds: [622], maxTireWidthMm: 62, rearBrakeMounts: [{ type: 'DISC_FLAT', baseRotorMm: 160, maxRotorMm: 180 }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'hanger', geometry: { designForkA2CMm: 530, maxForkTravelMm: 120 } } },
  { key: 'x_frame_belt', partType: 'frame', specs: { rearSuspension: 'none', bbShell: { family: 'BSA', widthMm: 68 }, eccentricBb: true, headTube: { upper: 'EC44', lower: 'EC44', lengthMm: 160 }, seatTubeIdMm: 27.2, rearAxle: { kind: 'open', olnMm: 135 }, rearDropout: 'vertical_ebb', coasterArmMount: true, wheelBsds: [622], maxTireWidthMm: 50, rearBrakeMounts: [{ type: 'NONE' }], frontDerailleurMount: { type: 'none' }, rearDerailleurMount: 'none', geometry: { designForkA2CMm: 420 } } },
  { key: 'x_shock_trunnion', partType: 'rear_shock', specs: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' } },
  { key: 'x_shock_short', partType: 'rear_shock', specs: { eyeToEyeMm: 210, strokeMm: 50, mount: 'trunnion', hardware: '30x8' } },
  { key: 'x_shock_eyelet', partType: 'rear_shock', specs: { eyeToEyeMm: 230, strokeMm: 60, mount: 'eyelet' } },
  { key: 'x_fork_140', partType: 'fork', specs: { steerer: { threaded: false, upperMm: 28.6, crownRaceMm: 39.8, lengthMm: 180 }, axle: boostFront, wheelBsds: [622], maxTireWidthMm: 66, brakeMounts: [{ type: 'DISC_POST', baseRotorMm: 180, maxRotorMm: 220 }], suspension: 'air', travelMm: 140, axleToCrownMm: 548 } },
  { key: 'x_headset_44_40', partType: 'headset', specs: { upperCup: 'ZS44', lowerCup: 'EC44', upperSteererMm: 28.6, crownRaceMm: 39.8, threaded: false, stackMm: 24, lowerStackMm: 12 } },
  { key: 'x_wheel_boost_r', partType: 'wheel', specs: { position: 'rear', bsd: 622, rimInnerWidthMm: 30, rimType: 'hookless', axle: boostRear, axleConversions: [{ kind: 'thru', olnMm: 142, diameterMm: 12 }], brakeSurface: 'disc', discMount: 'centerlock', freehub: 'XD', hubGearing: 'derailleur', coasterBrake: false, tubelessReady: true } },
  { key: 'x_wheel_boost_f', partType: 'wheel', specs: { position: 'front', bsd: 622, rimInnerWidthMm: 30, rimType: 'hookless', axle: boostFront, brakeSurface: 'disc', discMount: 'centerlock', tubelessReady: true } },
  { key: 'x_wheel_hub_motor', partType: 'wheel', specs: { position: 'rear', bsd: 584, rimInnerWidthMm: 25, rimType: 'hooked', axle: { kind: 'open', olnMm: 135 }, brakeSurface: 'both', discMount: 'six_bolt', freehub: 'FREEWHEEL_THREADED', hubGearing: 'derailleur', coasterBrake: false, hubMotor: { system: 'BAFANG', voltage: 48, powerW: 500 } } },
  { key: 'x_wheel_hub_motor_f', partType: 'wheel', specs: { position: 'front', bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: { kind: 'open', olnMm: 100 }, brakeSurface: 'both', discMount: 'six_bolt', hubMotor: { system: 'GENERIC', voltage: 36, powerW: 250 } } },
  { key: 'x_wheel_alfine', partType: 'wheel', specs: { position: 'rear', bsd: 622, rimInnerWidthMm: 21, rimType: 'hooked', axle: { kind: 'open', olnMm: 135 }, brakeSurface: 'disc', discMount: 'centerlock', freehub: 'IGH_NEXUS', hubGearing: 'internal', internalGears: 8, ighActuation: 'SHIMANO_NEXUS_8', coasterBrake: false, cogChainlineMm: 47.5 } },
  { key: 'x_tire_tle', partType: 'tire', specs: { bsd: 622, widthMm: 61, tubeless: true, hooklessApproved: true } },
  { key: 'x_tire_tube', partType: 'tire', specs: { bsd: 584, widthMm: 57, tubeless: false, hooklessApproved: false } },
  { key: 'x_cassette_xd', partType: 'cassette', specs: { speeds: 12, minCog: 10, maxCog: 52, mount: 'XD' } },
  { key: 'x_cassette_ms', partType: 'cassette', specs: { speeds: 12, minCog: 10, maxCog: 51, mount: 'MICROSPLINE' } },
  { key: 'x_chain_12', partType: 'chain', specs: { speeds: 12 } },
  { key: 'x_rd_12', partType: 'rear_derailleur', specs: { speeds: [12], actuation: 'SHIMANO_MTB_12', maxCog: 51, minCog: 10, capacityTeeth: 41, mount: 'hanger' } },
  { key: 'x_rd_udh', partType: 'rear_derailleur', specs: { speeds: [12], actuation: 'SHIMANO_MTB_12', maxCog: 52, minCog: 10, capacityTeeth: 42, mount: 'udh_direct' } },
  { key: 'x_shifter_12', partType: 'shifter', specs: { position: 'rear', actuation: 'SHIMANO_MTB_12', speeds: 12, indexing: 'indexed', mount: 'bar', barClampMm: 22.2 } },
  { key: 'x_crank_boost', partType: 'crankset', specs: { spindleInterface: 'HOLLOWTECH_II', chainrings: [32], speeds: [12], designedShellWidthsMm: [73, 92], chainlineMm: 52 } },
  { key: 'x_crank_isis', partType: 'crankset', specs: { spindleInterface: 'ISIS', chainrings: [38], speeds: [10, 11], recommendedSpindleLengthsMm: [118], chainlineMm: 50 } },
  { key: 'x_bb_pf41', partType: 'bottom_bracket', specs: { shellFamily: 'PF41', shellWidthsMm: [89.5, 92], crankInterface: 'HOLLOWTECH_II' } },
  { key: 'x_dropper_hydraulic', partType: 'seatpost', specs: { diameterMm: 31.6, railClamps: ['ROUND_7', 'OVAL_7X9'], minInsertionMm: 100, dropper: true, dropperActuation: 'hydraulic', dropperRouting: 'internal', dropperSystem: 'Reverb', insertionLengthMm: 250, strokeMm: 150 } },
  { key: 'x_dropper_wireless', partType: 'seatpost', specs: { diameterMm: 30.9, railClamps: ['ROUND_7'], minInsertionMm: 90, dropper: true, dropperActuation: 'wireless', dropperRouting: 'external', dropperSystem: 'AXS', insertionLengthMm: 210, strokeMm: 125 } },
  { key: 'x_remote_hydraulic', partType: 'dropper_remote', specs: { actuation: 'hydraulic', system: 'Reverb', barClampMm: 22.2, mount: 'bar' } },
  { key: 'x_saddle_carbon', partType: 'saddle', specs: { railType: 'OVAL_7X9' } },
  { key: 'x_motor_bosch', partType: 'drive_unit', specs: { system: 'BOSCH_SMART', voltage: 36, mount: 'BOSCH_GEN4', crankInterface: 'ISIS', powerW: 250, controllerMaxA: 25, chainlineMm: 52 } },
  { key: 'x_motor_kit_48', partType: 'drive_unit', specs: { system: 'TONGSHENG', voltage: 48, mount: 'BB_SHELL_KIT', crankInterface: 'SQUARE_TAPER_JIS', bbShellFamily: 'BSA', bbShellWidthsMm: [68, 73], powerW: 500, controllerMaxA: 15, chainlineMm: 50 } },
  { key: 'x_battery_powertube', partType: 'battery', specs: { system: 'BOSCH_SMART', voltage: 36, capacityWh: 625, mount: 'BOSCH_POWERTUBE', maxDischargeA: 30 } },
  { key: 'x_battery_rack', partType: 'battery', specs: { system: 'GENERIC', voltage: 48, capacityWh: 480, mount: 'REAR_RACK', maxDischargeA: 20 } },
  { key: 'x_display_bosch', partType: 'ebike_display', specs: { system: 'BOSCH_SMART', barClampMm: 31.8 } },
  { key: 'x_brake_dot', partType: 'brake', specs: { brakeType: 'disc_hydraulic', caliperMount: 'post', brakeActuation: 'hydraulic', fluid: 'dot', hydraulicSystem: 'SRAM', rotorThicknessMm: { min: 1.7, max: 2 } } },
  { key: 'x_lever_dot', partType: 'brake_lever', specs: { brakeActuation: 'hydraulic', fluid: 'dot', hydraulicSystem: 'SRAM', barClampMm: 22.2 } },
  { key: 'x_rotor_203_cl', partType: 'rotor', specs: { diameterMm: 203, mount: 'centerlock', thicknessMm: 1.85, minThicknessMm: 1.55 } },
];
