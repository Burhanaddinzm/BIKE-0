import * as S from './standards.js';
import type { PartType, Specs } from './partTypes.js';

/**
 * Projects a part's specs onto interface nodes. Counterparts emit the SAME port name,
 * so "every part touching BSA:68" or "every part on the HG_8_10 freehub node" is one indexed lookup.
 * These edges power graph exploration and fast prefiltering; the rule engine stays the source of truth.
 */
export type Port = { port: string; value: string; label: string };

const p = (port: string, value: string | number, label?: string): Port => ({ port, value: String(value), label: label ?? String(value) });
const axlePort = (port: string, a: Specs) => (a.kind === 'thru'
  ? p(port, `thru:${a.olnMm}x${a.diameterMm}`, `${a.olnMm}mm thru axle${a.diameterMm ? `, ${a.diameterMm}mm` : ''}`)
  : p(port, `open:${a.olnMm}`, `${a.olnMm}mm quick release or nutted`));
const steererPort = (threaded: boolean, upper: number, crown: number) =>
  p('steerer', `${threaded ? 'threaded' : 'threadless'}:${upper}/${crown}`, `${lab(S.STEERER_UPPER_MM, upper)} ${threaded ? 'threaded' : 'threadless'}, ${crown}mm crown race`);
const quillPort = (d: number) => p('stem_steerer', `quill:${d}`, `${d}mm quill`);
const clampPort = (d: number) => p('stem_steerer', `threadless:${d}`, `${d}mm threadless clamp`);
const fdPort = (d: number) => p('fd_mount', `clamp:${d}`, `${d}mm band clamp`);
const chainPort = (family: string) => p('chain_width', family, !family.startsWith('1:') ? `${family}-speed chain` : family === '1:?' ? 'single-speed chain, width not known' : `${family.slice(2)}" single-speed chain`);
const ebikePort = (s: Specs) => p('ebike_system', `${s.system}:${s.voltage}`, `${lab(S.EBIKE_SYSTEM, s.system)} ${s.voltage}V`);
const shockPort = (s: Specs) => p('rear_shock', `${s.mount}:${s.eyeToEyeMm}x${s.strokeMm}`, `${s.eyeToEyeMm} x ${s.strokeMm}mm, ${s.mount}`);
const lab = (e: Readonly<Record<string, string>>, k: string | number) => (e as any)[k] ?? String(k);

export const derivePorts = (type: PartType, s: Specs): Port[] => {
  const out: (Port | null | false | undefined)[] = [];
  const push = (...ps: (Port | null | false | undefined)[]) => out.push(...ps);
  switch (type) {
    case 'frame':
      if (s.bbShell) push(p('bb_shell', `${s.bbShell.family}:${s.bbShell.widthMm}`, `${lab(S.BB_SHELL_FAMILY, s.bbShell.family)} ${s.bbShell.widthMm}mm`));
      if (s.headTube) push(p('head_tube', `${s.headTube.upper}/${s.headTube.lower}`));
      if (s.seatTubeIdMm) push(p('seatpost', s.seatTubeIdMm, `${s.seatTubeIdMm}mm seatpost`));
      if (s.rearAxle) push(axlePort('axle_rear', s.rearAxle));
      (s.wheelBsds ?? []).forEach((b: number) => push(p('wheel_bsd', b, lab(S.WHEEL_BSD, b))));
      (s.rearBrakeMounts ?? []).forEach((m: Specs) => push(p('brake_mount', m.type, lab(S.FRAME_BRAKE_MOUNT, m.type))));
      if (s.frontDerailleurMount) push(s.frontDerailleurMount.type === 'clamp' ? s.frontDerailleurMount.clampDiameterMm && fdPort(s.frontDerailleurMount.clampDiameterMm) : p('fd_mount', s.frontDerailleurMount.type, lab(S.FD_MOUNT, s.frontDerailleurMount.type)));
      if (s.rearDerailleurMount) push(p('rd_mount', s.rearDerailleurMount, lab(S.RD_MOUNT_FRAME, s.rearDerailleurMount)));
      if (s.rearShock) push(shockPort(s.rearShock));
      if (s.rearDropout) push(p('rear_dropout', s.rearDropout, lab(S.REAR_DROPOUT, s.rearDropout)));
      if (s.motorMount && s.motorMount !== 'none') push(p('motor_mount', s.motorMount, lab(S.MOTOR_MOUNT, s.motorMount)));
      (s.batteryMounts ?? []).forEach((m: string) => push(p('battery_mount', m, lab(S.BATTERY_MOUNT, m))));
      break;
    case 'fork':
      if (s.steerer) push(steererPort(s.steerer.threaded, s.steerer.upperMm, s.steerer.crownRaceMm));
      if (s.steerer) push(s.steerer.threaded ? s.steerer.quillBoreMm && quillPort(s.steerer.quillBoreMm) : clampPort(s.steerer.upperMm));
      if (s.axle) push(axlePort('axle_front', s.axle));
      (s.wheelBsds ?? []).forEach((b: number) => push(p('wheel_bsd', b, lab(S.WHEEL_BSD, b))));
      (s.brakeMounts ?? []).forEach((m: Specs) => push(p('brake_mount', m.type, lab(S.FRAME_BRAKE_MOUNT, m.type))));
      break;
    case 'rear_shock':
      if (s.eyeToEyeMm && s.strokeMm && s.mount) push(shockPort(s));
      break;
    case 'headset':
      if (s.upperCup && s.lowerCup) push(p('head_tube', `${s.upperCup}/${s.lowerCup}`));
      if (s.upperSteererMm && s.crownRaceMm && s.threaded !== undefined) push(steererPort(s.threaded, s.upperSteererMm, s.crownRaceMm));
      break;
    case 'stem':
      if (s.type === 'quill' && s.quillDiameterMm) push(quillPort(s.quillDiameterMm));
      if (s.type === 'threadless' && s.steererClampMm) push(clampPort(s.steererClampMm));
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
      [...new Set<string>((s.speeds ?? []).map((n: number) => S.chainFamily(n, s.ringWidthIn)))].forEach((f) => push(chainPort(f)));
      if (s.chainlineMm) push(p('chainline', s.chainlineMm, `${s.chainlineMm}mm chainline`));
      break;
    case 'chain':
      if (s.speeds) push(chainPort(S.chainFamily(s.speeds, s.widthIn)));
      break;
    case 'cassette':
      if (s.speeds) push(chainPort(S.chainFamily(s.speeds, s.cogWidthIn)));
      if (s.speeds && s.speeds > 1) push(p('drivetrain_speed', s.speeds, `${s.speeds}-speed`));
      ({ HG: ['HG_8_10', 'HG_11'], HG_11: ['HG_11'], XD: ['XD', 'XDR'] } as Record<string, string[]>)[s.mount]?.forEach((f) => push(p('freehub', f, lab(S.FREEHUB, f))));
      ({ FREEWHEEL_THREADED: ['FREEWHEEL_THREADED', ...(s.speeds === 1 ? ['TRACK_FIXED'] : [])], TRACK_COG: ['TRACK_FIXED'], NEXUS_SPROCKET: ['IGH_NEXUS'], THREE_SPLINE: ['IGH_3SPLINE'], MICROSPLINE: ['MICROSPLINE'], CAMPAGNOLO: ['CAMPAGNOLO'] } as Record<string, string[]>)[s.mount]?.forEach((f) => push(p('freehub', f, lab(S.FREEHUB, f))));
      break;
    case 'rear_derailleur':
      if (s.actuation) push(p('rd_actuation', s.actuation, lab(S.RD_ACTUATION, s.actuation)));
      (s.speeds ?? []).forEach((n: number) => push(p('drivetrain_speed', n, `${n}-speed`)));
      if (s.mount) push(p('rd_mount', s.mount === 'udh_direct' ? 'udh' : 'hanger', lab(S.RD_MOUNT_FRAME, s.mount === 'udh_direct' ? 'udh' : 'hanger')));
      break;
    case 'front_derailleur':
      if (s.actuation) push(p('fd_actuation', s.actuation, lab(S.FD_ACTUATION, s.actuation)));
      if (s.mount === 'clamp') (s.clampDiametersMm ?? []).forEach((d: number) => push(fdPort(d)));
      else if (s.mount) push(p('fd_mount', s.mount, lab(S.FD_MOUNT, s.mount)));
      break;
    case 'shifter':
    case 'integrated_lever':
      if (s.actuation) {
        const [port, names] = s.position === 'front' ? ['fd_actuation', S.FD_ACTUATION] as const : S.IGH_ACTUATIONS.has(s.actuation) ? ['igh_actuation', S.IGH_ACTUATION] as const : ['rd_actuation', S.RD_ACTUATION] as const;
        push(p(port, s.actuation, lab(names, s.actuation)));
      }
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
      if (s.axle) push(axlePort(s.position === 'front' ? 'axle_front' : 'axle_rear', s.axle));
      if (s.freehub) push(p('freehub', s.freehub, lab(S.FREEHUB, s.freehub)));
      if (s.discMount && s.discMount !== 'none') push(p('rotor_mount', s.discMount, lab(S.ROTOR_MOUNT, s.discMount)));
      if (s.hubGearing) push(p('hub_gearing', s.hubGearing, lab(S.HUB_GEARING, s.hubGearing)));
      if (s.ighActuation) push(p('igh_actuation', s.ighActuation, lab(S.IGH_ACTUATION, s.ighActuation)));
      if (s.hubMotor?.system && s.hubMotor?.voltage) push(ebikePort(s.hubMotor));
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
      if (s.mount) push(p('rotor_mount', s.mount, lab(S.ROTOR_MOUNT, s.mount)));
      break;
    case 'dropper_remote':
      if (s.actuation) push(p('dropper_actuation', s.actuation === 'cable' ? 'cable' : `${s.actuation}:${String(s.system).toLowerCase()}`));
      if (s.barClampMm) push(p('bar_controls', s.barClampMm, lab(S.CONTROL_DIAMETER_MM, s.barClampMm)));
      break;
    case 'drive_unit':
      if (s.mount === 'BB_SHELL_KIT') (s.bbShellWidthsMm ?? []).forEach((w: number) => push(p('bb_shell', `${s.bbShellFamily}:${w}`, `${lab(S.BB_SHELL_FAMILY, s.bbShellFamily)} ${w}mm`)));
      else if (s.mount) push(p('motor_mount', s.mount, lab(S.MOTOR_MOUNT, s.mount)));
      if (s.crankInterface) push(p('crank_interface', s.crankInterface, lab(S.CRANK_INTERFACE, s.crankInterface)));
      if (s.system && s.voltage) push(ebikePort(s));
      break;
    case 'battery':
      if (s.system && s.voltage) push(ebikePort(s));
      if (s.mount) push(p('battery_mount', s.mount, lab(S.BATTERY_MOUNT, s.mount)));
      break;
    case 'ebike_display':
      if (s.system) push(p('ebike_display_system', s.system, lab(S.EBIKE_SYSTEM, s.system)));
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
