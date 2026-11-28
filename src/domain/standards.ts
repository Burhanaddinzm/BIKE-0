/**
 * Interface standards = the nodes of the compatibility graph that parts attach to.
 * Every value here is a physical interface (thread, bore, clamp, spline, cable pull).
 * Units: millimetres and teeth unless stated.
 */

const labelled = <T extends string | number>(entries: Record<string, string>) =>
  Object.freeze(entries) as Readonly<Record<T & (string | number), string>>;

export const SHOCK_MOUNT = labelled<string>({ eyelet: 'Eyelet (both ends)', trunnion: 'Trunnion top, eyelet bottom' });

export const WHEEL_BSD = labelled<number>({
  622: '700c / 29"',
  584: '650b / 27.5"',
  559: '26" MTB',
  571: '650c',
  590: '26 x 1-3/8 (650A)',
  630: '27" (old road)',
  635: '28" roadster (700B)',
  507: '24"',
  406: '20" BMX',
  451: '20 x 1-1/8',
  349: '16" Brompton',
  305: '16"',
});

export const BB_SHELL_FAMILY = labelled<string>({
  BSA: 'BSA / English threaded (1.37" x 24tpi)',
  ITALIAN: 'Italian threaded (36 x 24tpi)',
  FRENCH: 'French threaded (35 x 1mm)',
  T47: 'T47 threaded (47 x 1mm)',
  PF41: 'Press-fit 41mm bore (BB86 / BB89.5 / BB92)',
  PF46: 'Press-fit 46mm bore (PF30 / BB386EVO / BBright)',
  BB30: 'BB30 (42mm bore, bearings direct in shell)',
  BB90: 'Trek BB90/BB95',
  ASHTABULA: 'One-piece crank shell (Ashtabula)',
});

/** Where the spindle lives decides which part (BB or crank) carries it. */
export const CRANK_INTERFACE = labelled<string>({
  SQUARE_TAPER_JIS: 'Square taper (JIS)',
  SQUARE_TAPER_ISO: 'Square taper (ISO / Campagnolo)',
  OCTALINK_V1: 'Shimano Octalink V1 (road)',
  OCTALINK_V2: 'Shimano Octalink V2 (MTB)',
  ISIS: 'ISIS Drive',
  COTTERED: 'Cottered spindle',
  HOLLOWTECH_II: 'Shimano Hollowtech II (24mm)',
  GXP: 'SRAM GXP (24/22mm)',
  SPINDLE_30MM: '30mm spindle (BB30 / PF30 cranks)',
  DUB: 'SRAM DUB (28.99mm)',
  ASHTABULA: 'One-piece (Ashtabula) crank',
});
export const SPINDLE_ON_BB = new Set(['SQUARE_TAPER_JIS', 'SQUARE_TAPER_ISO', 'OCTALINK_V1', 'OCTALINK_V2', 'ISIS', 'COTTERED']);

/** S.H.I.S. cup codes (bore). EC30 = 1" JIS 30.0mm, EC30_ISO = 1" ISO 30.2mm. */
export const HEAD_TUBE_CUP = labelled<string>({
  EC30: '1" external, 30.0mm (JIS)',
  EC30_ISO: '1" external, 30.2mm (ISO)',
  EC34: '1-1/8" external, 34mm',
  EC44: 'External cup, 44mm bore',
  EC49: 'External cup, 49mm bore',
  ZS44: 'Zero-stack, 44mm bore',
  ZS49: 'Zero-stack, 49mm bore',
  ZS55: 'Zero-stack, 55mm bore',
  ZS56: 'Zero-stack, 56mm bore',
  IS41: 'Integrated, 41mm',
  IS42: 'Integrated, 42mm',
  IS47: 'Integrated, 47mm',
  IS52: 'Integrated, 52mm',
});

export const STEERER_UPPER_MM = labelled<number>({ 25.4: '1"', 28.6: '1-1/8"', 31.8: '1-1/4"', 38.1: '1-1/2"' });
/** Crown race seat. 26.4 (JIS) vs 27.0 (ISO) on 1" forks is a classic mismatch. */
export const CROWN_RACE_MM = labelled<number>({ 26.4: '1" JIS', 27: '1" ISO', 30: '1-1/8"', 33: '1-1/4"', 39.8: '1.5" tapered' });
export const QUILL_MM = labelled<number>({ 22: 'French 22.0', 22.2: '22.2 (1" threaded)', 25.4: '25.4 (1-1/8" threaded)' });

export const BAR_CLAMP_MM = labelled<number>({ 22.2: '22.2 (BMX/old)', 25.4: '25.4', 25.8: '25.8', 26: '26.0', 31.8: '31.8 (oversize)', 35: '35.0' });
/** Diameter where controls clamp: flat bars 22.2, drop bars 23.8 — MTB levers do not fit drop bars. */
export const CONTROL_DIAMETER_MM = labelled<number>({ 22.2: 'Flat bar 22.2', 23.8: 'Drop bar 23.8' });

export const SADDLE_RAIL = labelled<string>({ ROUND_7: 'Round 7mm', OVAL_7X9: 'Oval 7x9', OVAL_7X10: 'Oval 7x10' });

export const FREEHUB = labelled<string>({
  HG_8_10: 'Shimano HG 8/9/10 (34.9mm)',
  HG_11: 'Shimano HG 11-speed road (36.75mm)',
  XD: 'SRAM XD',
  XDR: 'SRAM XDR (road, +1.85mm)',
  MICROSPLINE: 'Shimano Micro Spline',
  CAMPAGNOLO: 'Campagnolo',
  FREEWHEEL_THREADED: 'Threaded freewheel hub (also single-speed freewheel)',
  TRACK_FIXED: 'Track / fixed hub (cog thread + reverse lockring)',
  IGH_NEXUS: 'Shimano Nexus/Alfine sprocket spline',
  IGH_3SPLINE: '3-spline sprocket (Sturmey-Archer, SRAM, many coaster hubs)',
});

export const CASSETTE_MOUNT = labelled<string>({
  HG: 'HG spline, fits 8/9/10 body (incl. Shimano MTB 11s & LinkGlide)',
  HG_11: 'HG spline, needs 11-speed road body',
  XD: 'SRAM XD',
  MICROSPLINE: 'Shimano Micro Spline',
  CAMPAGNOLO: 'Campagnolo',
  FREEWHEEL_THREADED: 'Threaded freewheel (multi or single speed)',
  TRACK_COG: 'Threaded track cog (fixed)',
  NEXUS_SPROCKET: 'Shimano Nexus/Alfine sprocket',
  THREE_SPLINE: '3-spline sprocket',
});

/** Single-speed chain / cog / ring widths. Derailleur chains (≤8s) are 3/32". */
export const SS_WIDTH = labelled<string>({ '1/8': '1/8" (single speed, track, IGH)', '3/32': '3/32" (single speed / ≤8s derailleur)' });

export const HUB_GEARING = labelled<string>({ derailleur: 'Derailleur (freehub/freewheel)', single: 'Single-speed freewheel', fixed: 'Fixed gear', internal: 'Internal gear hub' });

/** Internal-gear-hub shifter families. The shifter must match the hub. */
export const IGH_ACTUATION = labelled<string>({
  SHIMANO_NEXUS_3: 'Shimano Nexus 3',
  SHIMANO_NEXUS_7: 'Shimano Nexus 7',
  SHIMANO_NEXUS_8: 'Shimano Nexus 8 / Alfine 8',
  SHIMANO_ALFINE_11: 'Shimano Alfine 11',
  STURMEY_3: 'Sturmey-Archer 3-speed',
  STURMEY_5: 'Sturmey-Archer 5-speed',
  SRAM_IMOTION_3: 'SRAM i-Motion 3 / Spectro 3',
  ROHLOFF_14: 'Rohloff Speedhub 14',
  ENVIOLO: 'Enviolo CVT',
});

export const REAR_DROPOUT = labelled<string>({ vertical: 'Vertical', horizontal: 'Horizontal (road-style)', track: 'Track ends (rear-facing)', sliding: 'Sliding / swinging dropouts', vertical_ebb: 'Vertical + eccentric BB' });

export const MOTOR_MOUNT = labelled<string>({
  BB_SHELL_KIT: 'Conversion kit in BB shell (Bafang BBS, Tongsheng TSDZ)',
  BOSCH_GEN2: 'Bosch Active/Performance Gen 2 mount',
  BOSCH_GEN3: 'Bosch Gen 3 mount',
  BOSCH_GEN4: 'Bosch Gen 4 / Smart System mount',
  SHIMANO_E8000: 'Shimano STEPS E8000 / EP8 mount',
  SHIMANO_E6100: 'Shimano STEPS E5000 / E6100 mount',
  YAMAHA_PW: 'Yamaha PW mount',
  BROSE: 'Brose mount',
  BAFANG_M: 'Bafang M-series frame mount',
  none: 'No motor mount',
});

export const EBIKE_SYSTEM = labelled<string>({
  BOSCH_CLASSIC: 'Bosch classic (Gen 2–4)', BOSCH_SMART: 'Bosch Smart System', SHIMANO_STEPS: 'Shimano STEPS / EP', YAMAHA: 'Yamaha',
  BROSE: 'Brose', BAFANG: 'Bafang', TONGSHENG: 'Tongsheng', GENERIC: 'Generic / universal (hub kits, aftermarket batteries)',
});

export const BATTERY_MOUNT = labelled<string>({
  BOTTLE_CAGE: 'Down-tube bottle bosses (Hailong / Dolphin style)', REAR_RACK: 'Rear rack', BOSCH_POWERPACK_FRAME: 'Bosch PowerPack frame',
  BOSCH_POWERTUBE: 'Bosch PowerTube (integrated)', SHIMANO_DOWNTUBE: 'Shimano down-tube', SHIMANO_INTEGRATED: 'Shimano integrated', PROPRIETARY: 'Brand-proprietary integrated',
});

export const DROPPER_ACTUATION = labelled<string>({ cable: 'Cable', hydraulic: 'Hydraulic', wireless: 'Wireless' });

/** Rear cable-pull families. Shifter and rear derailleur must share one. */
export const RD_ACTUATION = labelled<string>({
  SHIMANO_LEGACY: 'Shimano 7/8/9s (MTB+road) & road 10s pre-4700',
  SHIMANO_MTB_10: 'Shimano MTB 10s Dyna-Sys',
  SHIMANO_MTB_11: 'Shimano MTB 11s',
  SHIMANO_MTB_12: 'Shimano MTB 12s',
  SHIMANO_ROAD_11: 'Shimano road 11s, GRX, Tiagra 4700',
  SHIMANO_LINKGLIDE: 'Shimano LinkGlide',
  SRAM_1_1: 'SRAM 1:1 MTB (X-Actuation / ESP)',
  SRAM_EXACT_ROAD: 'SRAM Exact Actuation (road 10/11)',
  CAMPAGNOLO: 'Campagnolo',
  MICROSHIFT_ADVENT: 'microSHIFT Advent 9s (own pull)',
  MICROSHIFT_ADVENT_X: 'microSHIFT Advent X 10s (own pull)',
  MICROSHIFT_ACOLYTE: 'microSHIFT Acolyte 8s (own pull)',
});

export const FD_ACTUATION = labelled<string>({
  SHIMANO_ROAD_LEGACY: 'Shimano road front ≤10s pre-4700',
  SHIMANO_ROAD_11: 'Shimano road front 11s / 4700',
  SHIMANO_MTB_LEGACY: 'Shimano MTB front ≤9s',
  SHIMANO_MTB_10: 'Shimano MTB front 10s',
  SHIMANO_MTB_11: 'Shimano MTB front 11s',
  SRAM_ROAD: 'SRAM road front',
  SRAM_MTB: 'SRAM MTB front',
  CAMPAGNOLO: 'Campagnolo front',
});

export const FD_MOUNT = labelled<string>({ clamp: 'Band clamp', braze_on: 'Braze-on', direct_mount: 'Direct mount', e_type: 'E-type (BB plate)', none: 'None (1x / single speed)' });
export const RD_MOUNT_FRAME = labelled<string>({ hanger: 'Standard hanger', udh: 'SRAM UDH', none: 'No hanger' });

export const FRAME_BRAKE_MOUNT = labelled<string>({
  RIM_CALIPER: 'Rim caliper (centre bolt)',
  CANTI_POSTS: 'Cantilever / V-brake posts',
  DISC_POST: 'Disc post mount',
  DISC_IS: 'Disc IS (international standard)',
  DISC_FLAT: 'Disc flat mount',
  NONE: 'No brake mount',
});

export const BRAKE_TYPE = labelled<string>({
  rim_caliper: 'Rim caliper',
  v_brake: 'V-brake (linear pull)',
  cantilever: 'Cantilever',
  mini_v: 'Mini V-brake',
  disc_mechanical: 'Mechanical disc',
  disc_hydraulic: 'Hydraulic disc',
});

export const ROTOR_MM = labelled<number>({ 140: '140', 160: '160', 180: '180', 200: '200', 203: '203', 220: '220' });
export const ROTOR_MOUNT = labelled<string>({ six_bolt: '6-bolt', centerlock: 'Center Lock' });

export const enumKeys = (e: Readonly<Record<string, string>>) => Object.keys(e);
export const numericKeys = (e: Readonly<Record<string, string>>) => Object.keys(e).map(Number);

/** Chains of 5–8 speeds share a width (~7.1mm, 3/32" internal); 9/10/11/12 are distinct. Single speed carries its width. */
export const chainFamily = (speeds: number, ssWidth?: string) => (speeds === 1 ? `1:${ssWidth ?? '?'}` : speeds <= 8 ? '5-8' : String(speeds));
export const IGH_ACTUATIONS = new Set(Object.keys(IGH_ACTUATION));

export const ALL_STANDARDS = {
  WHEEL_BSD, BB_SHELL_FAMILY, CRANK_INTERFACE, HEAD_TUBE_CUP, STEERER_UPPER_MM, CROWN_RACE_MM, QUILL_MM,
  BAR_CLAMP_MM, CONTROL_DIAMETER_MM, SADDLE_RAIL, FREEHUB, CASSETTE_MOUNT, RD_ACTUATION, FD_ACTUATION,
  FD_MOUNT, RD_MOUNT_FRAME, FRAME_BRAKE_MOUNT, BRAKE_TYPE, ROTOR_MM, ROTOR_MOUNT,
  SS_WIDTH, HUB_GEARING, IGH_ACTUATION, REAR_DROPOUT, MOTOR_MOUNT, EBIKE_SYSTEM, BATTERY_MOUNT, DROPPER_ACTUATION,
};
