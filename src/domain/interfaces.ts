import * as S from './standards.js';
import type { PartType, Specs } from './partTypes.js';

/**
 * Projects a part's specs onto interface nodes. Counterparts emit the SAME port name,
 * so "every part touching BSA:68" or "every part on the HG_8_10 freehub node" is one indexed lookup.
 * These edges power graph exploration and fast prefiltering; the rule engine stays the source of truth.
 */
export type Port = { port: string; value: string; label: string };

const p = (port: string, value: string | number, label?: string): Port => ({ port, value: String(value), label: label ?? String(value) });
const axleVal = (a?: Specs) => (a ? (a.kind === 'thru' ? `thru:${a.olnMm}x${a.diameterMm}` : `open:${a.olnMm}`) : null);
const lab = (e: Readonly<Record<string, string>>, k: string | number) => (e as any)[k] ?? String(k);

export const derivePorts = (type: PartType, s: Specs): Port[] => {
  const out: (Port | null | false | undefined)[] = [];
  const push = (...ps: (Port | null | false | undefined)[]) => out.push(...ps);
  switch (type) {
    case 'frame':
      if (s.bbShell) push(p('bb_shell', `${s.bbShell.family}:${s.bbShell.widthMm}`, `${lab(S.BB_SHELL_FAMILY, s.bbShell.family)} ${s.bbShell.widthMm}mm`));
      if (s.headTube) push(p('head_tube', `${s.headTube.upper}/${s.headTube.lower}`));
      if (s.seatTubeIdMm) push(p('seatpost', s.seatTubeIdMm, `${s.seatTubeIdMm}mm seatpost`));
      if (s.rearAxle) push(p('axle_rear', axleVal(s.rearAxle)!));
      (s.wheelBsds ?? []).forEach((b: number) => push(p('wheel_bsd', b, lab(S.WHEEL_BSD, b))));
      (s.rearBrakeMounts ?? []).forEach((m: Specs) => push(p('brake_mount', m.type, lab(S.FRAME_BRAKE_MOUNT, m.type))));
      if (s.frontDerailleurMount) push(p('fd_mount', s.frontDerailleurMount.type === 'clamp' ? `clamp:${s.frontDerailleurMount.clampDiameterMm}` : s.frontDerailleurMount.type));
      if (s.rearDerailleurMount) push(p('rd_mount', s.rearDerailleurMount));
      if (s.rearShock) push(p('rear_shock', `${s.rearShock.mount}:${s.rearShock.eyeToEyeMm}x${s.rearShock.strokeMm}`));
      if (s.rearDropout) push(p('rear_dropout', s.rearDropout, lab(S.REAR_DROPOUT, s.rearDropout)));
      if (s.motorMount && s.motorMount !== 'none') push(p('motor_mount', s.motorMount, lab(S.MOTOR_MOUNT, s.motorMount)));
      (s.batteryMounts ?? []).forEach((m: string) => push(p('battery_mount', m, lab(S.BATTERY_MOUNT, m))));
      break;
    case 'fork':
      if (s.steerer) push(p('steerer', `${s.steerer.threaded ? 'threaded' : 'threadless'}:${s.steerer.upperMm}/${s.steerer.crownRaceMm}`));
      if (s.steerer) push(p('stem_steerer', s.steerer.threaded ? `quill:${s.steerer.quillBoreMm}` : `threadless:${s.steerer.upperMm}`));
      if (s.axle) push(p('axle_front', axleVal(s.axle)!));
      (s.wheelBsds ?? []).forEach((b: number) => push(p('wheel_bsd', b, lab(S.WHEEL_BSD, b))));
      (s.brakeMounts ?? []).forEach((m: Specs) => push(p('brake_mount', m.type, lab(S.FRAME_BRAKE_MOUNT, m.type))));
      break;
    case 'rear_shock':
      if (s.eyeToEyeMm && s.strokeMm && s.mount) push(p('rear_shock', `${s.mount}:${s.eyeToEyeMm}x${s.strokeMm}`));
      break;
    case 'headset':
      if (s.upperCup && s.lowerCup) push(p('head_tube', `${s.upperCup}/${s.lowerCup}`));
      if (s.upperSteererMm && s.crownRaceMm && s.threaded !== undefined) push(p('steerer', `${s.threaded ? 'threaded' : 'threadless'}:${s.upperSteererMm}/${s.crownRaceMm}`));
      break;
    case 'stem':
      if (s.type === 'quill' && s.quillDiameterMm) push(p('stem_steerer', `quill:${s.quillDiameterMm}`));
      if (s.type === 'threadless' && s.steererClampMm) push(p('stem_steerer', `threadless:${s.steererClampMm}`));
      if (s.barClampMm) push(p('bar_clamp', s.barClampMm, `${s.barClampMm}mm bar clamp`));
      break;
    case 'handlebar':
      if (s.clampMm) push(p('bar_clamp', s.clampMm, `${s.clampMm}mm bar clamp`));
      if (s.controlDiameterMm) push(p('bar_controls', s.controlDiameterMm, lab(S.CONTROL_DIAMETER_MM, s.controlDiameterMm)));
      break;
    case 'seatpost':
      if (s.diameterMm) push(p('seatpost', s.diameterMm, `${s.diameterMm}mm seatpost`));
      if (s.dropper && s.dropperActuation) push(p('dropper_actuation', s.dropperActuation === 'cable' ? 'cable' : `${s.dropperActuation}:${String(s.dropperSystem).toLowerCase()}`));
      (s.railClamps ?? []).forEach((r: string) => push(p('saddle_rail', r, lab(S.SADDLE_RAIL, r))));
      break;
    case 'saddle':
      if (s.railType) push(p('saddle_rail', s.railType, lab(S.SADDLE_RAIL, s.railType)));
      break;
    case 'bottom_bracket':
      (s.shellWidthsMm ?? []).forEach((w: number) => s.shellFamily && push(p('bb_shell', `${s.shellFamily}:${w}`, `${lab(S.BB_SHELL_FAMILY, s.shellFamily)} ${w}mm`)));
      if (s.crankInterface) push(p('crank_interface', s.crankInterface, lab(S.CRANK_INTERFACE, s.crankInterface)));
      break;
    case 'crankset':
      if (s.spindleInterface) push(p('crank_interface', s.spindleInterface, lab(S.CRANK_INTERFACE, s.spindleInterface)));
      [...new Set((s.speeds ?? []).map((n: number) => S.chainFamily(n, s.ringWidthIn)))].forEach((f) => push(p('chain_width', f as string, `${f} chain`)));
      if (s.chainlineMm) push(p('chainline', s.chainlineMm, `${s.chainlineMm}mm chainline`));
      break;
    case 'chain':
      if (s.speeds) push(p('chain_width', S.chainFamily(s.speeds, s.widthIn), `${S.chainFamily(s.speeds, s.widthIn)} chain`));
      break;
    case 'cassette':
      if (s.speeds) push(p('chain_width', S.chainFamily(s.speeds, s.cogWidthIn), `${S.chainFamily(s.speeds, s.cogWidthIn)} chain`));
      if (s.speeds && s.speeds > 1) push(p('drivetrain_speed', s.speeds, `${s.speeds}-speed`));
      ({ HG: ['HG_8_10', 'HG_11'], HG_11: ['HG_11'], XD: ['XD', 'XDR'] } as Record<string, string[]>)[s.mount]?.forEach((f) => push(p('freehub', f, lab(S.FREEHUB, f))));
      ({ FREEWHEEL_THREADED: ['FREEWHEEL_THREADED', ...(s.speeds === 1 ? ['TRACK_FIXED'] : [])], TRACK_COG: ['TRACK_FIXED'], NEXUS_SPROCKET: ['IGH_NEXUS'], THREE_SPLINE: ['IGH_3SPLINE'], MICROSPLINE: ['MICROSPLINE'], CAMPAGNOLO: ['CAMPAGNOLO'] } as Record<string, string[]>)[s.mount]?.forEach((f) => push(p('freehub', f, lab(S.FREEHUB, f))));
      break;
    case 'rear_derailleur':
      if (s.actuation) push(p('rd_actuation', s.actuation, lab(S.RD_ACTUATION, s.actuation)));
      (s.speeds ?? []).forEach((n: number) => push(p('drivetrain_speed', n, `${n}-speed`)));
      if (s.mount) push(p('rd_mount', s.mount === 'udh_direct' ? 'udh' : 'hanger'));
      break;
    case 'front_derailleur':
      if (s.actuation) push(p('fd_actuation', s.actuation, lab(S.FD_ACTUATION, s.actuation)));
      if (s.mount === 'clamp') (s.clampDiametersMm ?? []).forEach((d: number) => push(p('fd_mount', `clamp:${d}`)));
      else if (s.mount) push(p('fd_mount', s.mount));
      break;
    case 'shifter':
    case 'integrated_lever':
      if (s.actuation) push(p(s.position === 'front' ? 'fd_actuation' : S.IGH_ACTUATIONS.has(s.actuation) ? 'igh_actuation' : 'rd_actuation', s.actuation));
      if (s.position !== 'front' && s.speeds) push(p('drivetrain_speed', s.speeds, `${s.speeds}-speed`));
      if (s.barClampMm) push(p('bar_controls', s.barClampMm, lab(S.CONTROL_DIAMETER_MM, s.barClampMm)));
      if (type === 'integrated_lever') push(brakeActuationPort(s));
      break;
    case 'brake_lever':
      if (s.barClampMm) push(p('bar_controls', s.barClampMm, lab(S.CONTROL_DIAMETER_MM, s.barClampMm)));
      push(brakeActuationPort(s));
      break;
    case 'wheel':
      if (s.bsd) push(p('wheel_bsd', s.bsd, lab(S.WHEEL_BSD, s.bsd)));
      if (s.axle) push(p(s.position === 'front' ? 'axle_front' : 'axle_rear', axleVal(s.axle)!));
      if (s.freehub) push(p('freehub', s.freehub, lab(S.FREEHUB, s.freehub)));
      if (s.discMount && s.discMount !== 'none') push(p('rotor_mount', s.discMount));
      if (s.hubGearing) push(p('hub_gearing', s.hubGearing, lab(S.HUB_GEARING, s.hubGearing)));
      if (s.ighActuation) push(p('igh_actuation', s.ighActuation, lab(S.IGH_ACTUATION, s.ighActuation)));
      if (s.hubMotor?.system && s.hubMotor?.voltage) push(p('ebike_system', `${s.hubMotor.system}:${s.hubMotor.voltage}`, `${s.hubMotor.system} ${s.hubMotor.voltage}V`));
      break;
    case 'tire':
      if (s.bsd) push(p('wheel_bsd', s.bsd, lab(S.WHEEL_BSD, s.bsd)));
      break;
    case 'brake': {
      const mountByType: Record<string, string> = { v_brake: 'CANTI_POSTS', cantilever: 'CANTI_POSTS', mini_v: 'CANTI_POSTS', rim_caliper: 'RIM_CALIPER' };
      if (s.brakeType && mountByType[s.brakeType]) push(p('brake_mount', mountByType[s.brakeType]!, lab(S.FRAME_BRAKE_MOUNT, mountByType[s.brakeType]!)));
      if (s.caliperMount === 'post') push(p('brake_mount', 'DISC_POST', lab(S.FRAME_BRAKE_MOUNT, 'DISC_POST')), p('brake_mount', 'DISC_IS', lab(S.FRAME_BRAKE_MOUNT, 'DISC_IS')));
      if (s.caliperMount === 'flat') push(p('brake_mount', 'DISC_FLAT', lab(S.FRAME_BRAKE_MOUNT, 'DISC_FLAT')));
      push(brakeActuationPort(s));
      break;
    }
    case 'rotor':
      if (s.mount) push(p('rotor_mount', s.mount));
      break;
    case 'dropper_remote':
      if (s.actuation) push(p('dropper_actuation', s.actuation === 'cable' ? 'cable' : `${s.actuation}:${String(s.system).toLowerCase()}`));
      if (s.barClampMm) push(p('bar_controls', s.barClampMm, lab(S.CONTROL_DIAMETER_MM, s.barClampMm)));
      break;
    case 'drive_unit':
      if (s.mount === 'BB_SHELL_KIT') (s.bbShellWidthsMm ?? []).forEach((w: number) => push(p('bb_shell', `${s.bbShellFamily}:${w}`)));
      else if (s.mount) push(p('motor_mount', s.mount, lab(S.MOTOR_MOUNT, s.mount)));
      if (s.crankInterface) push(p('crank_interface', s.crankInterface, lab(S.CRANK_INTERFACE, s.crankInterface)));
      if (s.system && s.voltage) push(p('ebike_system', `${s.system}:${s.voltage}`, `${s.system} ${s.voltage}V`));
      break;
    case 'battery':
      if (s.system && s.voltage) push(p('ebike_system', `${s.system}:${s.voltage}`, `${s.system} ${s.voltage}V`));
      if (s.mount) push(p('battery_mount', s.mount, lab(S.BATTERY_MOUNT, s.mount)));
      break;
    case 'ebike_display':
      if (s.system) push(p('ebike_display_system', s.system));
      break;
  }
  const seen = new Set<string>();
  return (out.filter(Boolean) as Port[]).filter((x) => (seen.has(`${x.port}|${x.value}`) ? false : (seen.add(`${x.port}|${x.value}`), true)));
};

const brakeActuationPort = (s: Specs): Port | null => {
  if (s.brakeActuation === 'mechanical' && s.pull) return p('brake_actuation', `mechanical:${s.pull}`, `${s.pull}-pull cable`);
  if (s.brakeActuation === 'hydraulic' && s.fluid) return p('brake_actuation', `hydraulic:${s.fluid}`, `hydraulic (${s.fluid})`);
  return null;
};
