import { chainFamily, IGH_ACTUATIONS, SPINDLE_ON_BB } from './standards.js';
import { getPath, type Slot, type Specs } from './partTypes.js';

/**
 * Verdict severity, worst last. Zero-fault policy:
 *  - compatible   → guaranteed fit
 *  - conditional  → fits ONLY with the listed adapter/spacer/shim/tuning (sell as a kit or not at all)
 *  - unknown      → data missing; never treated as a fit
 *  - incompatible → does not fit
 */
export const VERDICTS = ['compatible', 'conditional', 'unknown', 'incompatible'] as const;
export type Verdict = (typeof VERDICTS)[number];
export const worst = (vs: Verdict[]): Verdict => vs.reduce<Verdict>((w, v) => (VERDICTS.indexOf(v) > VERDICTS.indexOf(w) ? v : w), 'compatible');

export type Finding = { verdict: Verdict; code: string; message: string; requires?: string[] };
export type RuleFn = (a: Specs, b: Specs) => Finding[];

export const ok = (code: string, message: string): Finding => ({ verdict: 'compatible', code, message });
export const cond = (code: string, message: string, requires: string[]): Finding => ({ verdict: 'conditional', code, message, requires });
export const bad = (code: string, message: string): Finding => ({ verdict: 'incompatible', code, message });
export const unknown = (code: string, message: string): Finding => ({ verdict: 'unknown', code, message });

/** Returns an `unknown` finding when any path is missing, else null. */
const need = (code: string, pairs: [Specs, string, string][]): Finding | null => {
  const missing = pairs.filter(([o, p]) => getPath(o, p) === undefined || getPath(o, p) === null).map(([, p, who]) => `${who}.${p}`);
  return missing.length ? unknown(code, `Missing data: ${missing.join(', ')}`) : null;
};

const eq = (x: number, y: number) => Math.abs(x - y) < 0.05;
export const hasMotorMount = (frame: Specs) => !!frame.motorMount && frame.motorMount !== 'none' && frame.motorMount !== 'BB_SHELL_KIT';

// ───────────────────────────── cross-compatibility tables ─────────────────────────────
/**
 * Documented cross-brand / cross-generation pull compatibility. Everything not listed is strict equality.
 * These are field knowledge, not manufacturer guarantees → always `conditional` ("test & tune at install").
 * Extend only with combinations you have verified on a bench.
 */
export const RD_CROSS: Record<string, { note: string; ignoreSpeeds?: boolean }> = {
  'SHIMANO_ROAD_11>SHIMANO_MTB_10': { note: 'Shimano 11s road/GRX shifters share cable pull with 10s Dyna-Sys MTB derailleurs (common wide-range road/gravel setup)', ignoreSpeeds: true },
};
export const FD_CROSS: Record<string, { verdict: 'conditional' | 'incompatible'; note: string }> = {
  'SRAM_MTB>SHIMANO_MTB_LEGACY': { verdict: 'conditional', note: 'SRAM MTB front shifters generally index Shimano MTB front derailleurs; trim may be limited' },
  'SHIMANO_MTB_LEGACY>SHIMANO_MTB_10': { verdict: 'conditional', note: 'Mixed Shimano MTB front generations usually shift; trim/indexing may be imperfect' },
  'SHIMANO_MTB_10>SHIMANO_MTB_LEGACY': { verdict: 'conditional', note: 'Mixed Shimano MTB front generations usually shift; trim/indexing may be imperfect' },
  'SRAM_ROAD>SHIMANO_ROAD_LEGACY': { verdict: 'conditional', note: 'SRAM road front shifters usually work with pre-4700 Shimano road front derailleurs' },
  'SHIMANO_ROAD_LEGACY>SRAM_ROAD': { verdict: 'conditional', note: 'Pre-4700 Shimano road front shifters usually work with SRAM road front derailleurs' },
  'CAMPAGNOLO>SHIMANO_ROAD_LEGACY': { verdict: 'conditional', note: 'Campagnolo Ergo front shifting generally moves Shimano road front derailleurs; fine-tune trim' },
  'SHIMANO_ROAD_LEGACY>SHIMANO_ROAD_11': { verdict: 'incompatible', note: '11-speed road front derailleurs (R7000/R8000/4700 era) need the matching 11s-era shifter pull' },
  'SHIMANO_ROAD_11>SHIMANO_ROAD_LEGACY': { verdict: 'incompatible', note: '11s-era road shifters over-shift pre-4700 front derailleurs' },
};

// ───────────────────────────── frame / fork core ─────────────────────────────

const frameShock: RuleFn = (frame, shock) => {
  if (frame.rearSuspension === 'none') return [bad('SHOCK', 'Hardtail or rigid frame: no rear shock mount')];
  if (frame.rearSuspension !== 'full') return [unknown('SHOCK', 'Missing data: frame.rearSuspension (hardtail or full suspension?)')];
  const n = need('SHOCK', [
    [frame, 'rearShock.eyeToEyeMm', 'frame'], [frame, 'rearShock.strokeMm', 'frame'], [frame, 'rearShock.mount', 'frame'],
    [shock, 'eyeToEyeMm', 'shock'], [shock, 'strokeMm', 'shock'], [shock, 'mount', 'shock'],
  ]);
  if (n) return [n]; // missing data -> unknown, never a fit
  const f = frame.rearShock;
  const out: Finding[] = [];
  if (f.mount !== shock.mount) out.push(bad('SHOCK_MOUNT', `Frame takes ${f.mount}, shock is ${shock.mount}`));
  if (!eq(f.eyeToEyeMm, shock.eyeToEyeMm)) out.push(bad('SHOCK_LENGTH', `Frame needs ${f.eyeToEyeMm}mm eye-to-eye, shock is ${shock.eyeToEyeMm}mm`));
  if (shock.strokeMm > f.strokeMm) out.push(bad('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm exceeds frame max ${f.strokeMm}mm, tyre or linkage contact`));
  else if (shock.strokeMm < f.strokeMm) out.push(cond('SHOCK_STROKE', `Stroke ${shock.strokeMm}mm vs frame ${f.strokeMm}mm, less rear travel`, ['customer acceptance of reduced travel']));
  if (!f.hardware || f.hardware !== shock.hardware) out.push(cond('SHOCK_HARDWARE', `Mounting hardware: frame takes ${f.hardware ?? 'an unknown size'}, shock comes with ${shock.hardware ?? 'an unknown size'}`, [`mounting hardware kit ${f.hardware ?? '(measure bushing width and bolt on the frame)'}`]));
  return out.length ? out : [ok('SHOCK', `${shock.eyeToEyeMm}x${shock.strokeMm} ${shock.mount}`)];
};

const frameBottomBracket: RuleFn = (frame, bb) => {
  if (hasMotorMount(frame)) return [bad('BB_SHELL', `Frame has a ${frame.motorMount} motor mount, not a bottom bracket shell`)];
  const n = need('BB_SHELL', [[frame, 'bbShell.family', 'frame'], [frame, 'bbShell.widthMm', 'frame'], [bb, 'shellFamily', 'bb'], [bb, 'shellWidthsMm', 'bb']]);
  if (n) return [n];
  if (frame.bbShell.family !== bb.shellFamily) return [bad('BB_SHELL', `Frame shell is ${frame.bbShell.family}, bottom bracket is ${bb.shellFamily}`)];
  if (!bb.shellWidthsMm.some((w: number) => eq(w, frame.bbShell.widthMm))) return [bad('BB_SHELL', `Bottom bracket fits ${bb.shellWidthsMm.join('/')}mm shells, frame is ${frame.bbShell.widthMm}mm`)];
  return [ok('BB_SHELL', `${frame.bbShell.family} ${frame.bbShell.widthMm}mm`)];
};

const bottomBracketCrank: RuleFn = (bb, crank) => {
  const n = need('CRANK_INTERFACE', [[bb, 'crankInterface', 'bb'], [crank, 'spindleInterface', 'crank']]);
  if (n) return [n];
  if (bb.crankInterface !== crank.spindleInterface) return [bad('CRANK_INTERFACE', `Bottom bracket is for ${bb.crankInterface}, crank is ${crank.spindleInterface}`)];
  if (SPINDLE_ON_BB.has(bb.crankInterface)) {
    if (bb.spindleLengthMm == null) return [unknown('SPINDLE_LENGTH', 'Missing data: bb.spindleLengthMm')];
    const rec: number[] | undefined = crank.recommendedSpindleLengthsMm;
    if (!rec?.length) return [cond('SPINDLE_LENGTH', 'Interface matches; crank has no recommended spindle length — chainline must be checked', ['chainline check by mechanic'])];
    if (!rec.some((l) => eq(l, bb.spindleLengthMm))) return [cond('SPINDLE_LENGTH', `Spindle ${bb.spindleLengthMm}mm, crank recommends ${rec.join('/')}mm — chainline will be off`, [`bottom bracket with a ${rec.join(' or ')}mm spindle`])];
  }
  return [ok('CRANK_INTERFACE', bb.crankInterface)];
};

const frameCrank: RuleFn = (frame, crank) => {
  const out: Finding[] = [];
  // Few makers publish the biggest ring a frame clears. When this one does, the crank has to say what it has.
  if (frame.maxChainringTeeth != null && !crank.chainrings?.length) out.push(unknown('RING_CLEARANCE', 'Missing data: crank.chainrings'));
  else if (frame.maxChainringTeeth != null) {
    const big = Math.max(...crank.chainrings);
    out.push(big <= frame.maxChainringTeeth ? ok('RING_CLEARANCE', `${big}T ≤ frame max ${frame.maxChainringTeeth}T`) : bad('RING_CLEARANCE', `${big}T chainring hits the chainstay (frame max ${frame.maxChainringTeeth}T)`));
  }
  if (hasMotorMount(frame)) return out;
  if (!crank.spindleInterface) return [...out, unknown('CRANK_SHELL_WIDTH', 'Missing data: crank.spindleInterface')];
  if (SPINDLE_ON_BB.has(crank.spindleInterface) || crank.spindleInterface === 'ASHTABULA') return out;
  const n = need('CRANK_SHELL_WIDTH', [[frame, 'bbShell.widthMm', 'frame'], [crank, 'designedShellWidthsMm', 'crank']]);
  if (n) return [...out, n];
  if (!crank.designedShellWidthsMm.some((w: number) => eq(w, frame.bbShell.widthMm))) return [...out, bad('CRANK_SHELL_WIDTH', `Crank spindle is made for ${crank.designedShellWidthsMm.join('/')}mm shells, frame is ${frame.bbShell.widthMm}mm`)];
  return [...out, ok('CRANK_SHELL_WIDTH', `Spindle length suits ${frame.bbShell.widthMm}mm shell`)];
};

/**
 * The thickest steerer each head-tube bore takes: [steerer at the top, crown race seat at the bottom], in mm.
 * A 44 or 49mm bore also holds an external lower cup with a bigger bearing, which is how tapered forks go into them.
 */
const BORE_LIMIT: Record<string, [upper: number, lower: number]> = {
  EC30: [25.4, 27], EC30_ISO: [25.4, 27], EC34: [28.6, 30], IS41: [28.6, 30], IS42: [28.6, 30], IS47: [31.8, 33],
  ZS44: [28.6, 30], EC44: [28.6, 39.8], ZS49: [38.1, 33], EC49: [38.1, 39.8], ZS55: [38.1, 39.8], ZS56: [38.1, 39.8], IS52: [38.1, 39.8],
};
const EXTERNAL_CUP: Record<string, string> = { ZS44: 'EC44', ZS49: 'EC49' };
const cupFits = (bore: string, cup: string) => bore === cup || EXTERNAL_CUP[bore] === cup;

const frameHeadset: RuleFn = (frame, hs) => {
  const n = need('HEAD_TUBE', [[frame, 'headTube.upper', 'frame'], [frame, 'headTube.lower', 'frame'], [hs, 'upperCup', 'headset'], [hs, 'lowerCup', 'headset']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (!cupFits(frame.headTube.upper, hs.upperCup)) out.push(bad('HEAD_TUBE_UPPER', `Top of the head tube is ${frame.headTube.upper}, headset top cup is ${hs.upperCup}`));
  if (!cupFits(frame.headTube.lower, hs.lowerCup)) out.push(bad('HEAD_TUBE_LOWER', `Bottom of the head tube is ${frame.headTube.lower}, headset bottom cup is ${hs.lowerCup}`));
  return out.length ? out : [ok('HEAD_TUBE', `${hs.upperCup} / ${hs.lowerCup}`)];
};

const forkHeadset: RuleFn = (fork, hs) => {
  const n = need('STEERER', [[fork, 'steerer.upperMm', 'fork'], [fork, 'steerer.crownRaceMm', 'fork'], [fork, 'steerer.threaded', 'fork'], [hs, 'upperSteererMm', 'headset'], [hs, 'crownRaceMm', 'headset'], [hs, 'threaded', 'headset']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (fork.steerer.threaded !== hs.threaded) out.push(bad('STEERER_THREAD', `Fork is ${fork.steerer.threaded ? 'threaded' : 'threadless'}, headset is ${hs.threaded ? 'threaded' : 'threadless'}`));
  if (!eq(fork.steerer.upperMm, hs.upperSteererMm)) out.push(bad('STEERER_DIAMETER', `Steerer ${fork.steerer.upperMm}mm, headset ${hs.upperSteererMm}mm`));
  if (!eq(fork.steerer.crownRaceMm, hs.crownRaceMm)) out.push(bad('CROWN_RACE', `Crown race seat ${fork.steerer.crownRaceMm}mm, headset crown race ${hs.crownRaceMm}mm`));
  return out.length ? out : [ok('STEERER', `${fork.steerer.upperMm}mm, crown race ${fork.steerer.crownRaceMm}mm`)];
};

/** Will the steerer go through this head tube at all? Which headset joins the two is the headset's own check. */
const frameForkSteerer: RuleFn = (frame, fork) => {
  const out: Finding[] = [];
  const n = need('STEERER_BORE', [[frame, 'headTube.upper', 'frame'], [frame, 'headTube.lower', 'frame'], [fork, 'steerer.upperMm', 'fork'], [fork, 'steerer.crownRaceMm', 'fork']]);
  if (n) out.push(n);
  else {
    const { upper, lower } = frame.headTube;
    const { upperMm, crownRaceMm } = fork.steerer;
    const maxUpper = BORE_LIMIT[upper]?.[0], maxLower = BORE_LIMIT[lower]?.[1];
    if (maxUpper == null || maxLower == null) out.push(unknown('STEERER_BORE', `No steerer limit on record for a ${upper}/${lower} head tube`));
    else {
      if (upperMm > maxUpper) out.push(bad('STEERER_BORE', `Steerer is ${upperMm}mm, the ${upper} head tube takes ${maxUpper}mm at most`));
      else if (upperMm === 25.4 && maxUpper === 28.6) out.push(cond('STEERER_BORE', '1" steerer in a 1-1/8" head tube', ['reducer headset (1-1/8" head tube to 1" steerer)']));
      if (crownRaceMm > maxLower) {
        const cup = EXTERNAL_CUP[lower];
        out.push(cup && crownRaceMm <= BORE_LIMIT[cup]![1] ? cond('STEERER_BORE', `Tapered steerer in a ${lower} head tube`, [`headset with an external lower cup (${cup}/${Math.round(crownRaceMm)})`])
          : bad('STEERER_BORE', `Steerer is tapered to ${crownRaceMm}mm at the crown, the ${lower} head tube takes ${maxLower}mm at most`));
      }
    }
  }
  const w = need('WHEEL_SIZE', [[frame, 'wheelBsds', 'frame'], [fork, 'wheelBsds', 'fork']]);
  if (w) out.push(w);
  else if (!frame.wheelBsds.some((b: number) => fork.wheelBsds.includes(b))) out.push(cond('WHEEL_SIZE', `Fork is for BSD ${fork.wheelBsds.join('/')}, frame for BSD ${frame.wheelBsds.join('/')}`, ['customer acceptance of different front and rear wheel sizes']));
  return out.length ? out : [ok('STEERER_BORE', `${fork.steerer.upperMm}mm steerer in a ${frame.headTube.upper}/${frame.headTube.lower} head tube`)];
};

/** Fork vs frame design: axle-to-crown changes head angle (~0.5° per 10mm) and frame load. */
const frameFork: RuleFn = (frame, fork) => {
  const out: Finding[] = [];
  const g = frame.geometry ?? {};
  // A frame rated for 63mm must not accept a fork of unknown travel, nor a suspension fork go into a frame of
  // unknown rating. Only a rigid fork has no travel to check.
  if (fork.suspension !== 'rigid') {
    if (!fork.suspension && g.maxForkTravelMm == null && fork.travelMm == null) out.push(unknown('FORK_TRAVEL', 'Missing data: fork.suspension (rigid or suspension?)'));
    else {
      const nt = need('FORK_TRAVEL', [[frame, 'geometry.maxForkTravelMm', 'frame'], [fork, 'travelMm', 'fork']]);
      if (nt) out.push(nt);
      else if (fork.travelMm > g.maxForkTravelMm) out.push(bad('FORK_TRAVEL', `Fork travel ${fork.travelMm}mm exceeds frame max ${g.maxForkTravelMm}mm`));
    }
  }
  const n = need('FORK_A2C', [[frame, 'geometry.designForkA2CMm', 'frame'], [fork, 'axleToCrownMm', 'fork']]);
  if (n) return [...out, n];
  const d = fork.axleToCrownMm - g.designForkA2CMm;
  const deg = Math.abs(d / 20).toFixed(1);
  if (g.maxForkA2CMm != null && fork.axleToCrownMm > g.maxForkA2CMm) out.push(bad('FORK_A2C', `Fork is ${fork.axleToCrownMm}mm long (axle to crown), frame takes ${g.maxForkA2CMm}mm at most`));
  else if (Math.abs(d) <= 10) out.push(ok('FORK_A2C', `Fork is ${fork.axleToCrownMm}mm long (axle to crown), frame is designed for ${g.designForkA2CMm}mm`));
  else if (Math.abs(d) <= 20) out.push(cond('FORK_A2C', `Fork is ${Math.abs(d)}mm ${d > 0 ? 'longer' : 'shorter'} than the frame was designed for (${g.designForkA2CMm}mm axle to crown): the head angle ${d > 0 ? 'slackens' : 'steepens'} by about ${deg}°`, ['customer acceptance of changed handling geometry']));
  else out.push(bad('FORK_A2C', `Fork is ${Math.abs(d)}mm ${d > 0 ? 'longer' : 'shorter'} than the frame was designed for (${g.designForkA2CMm}mm axle to crown): handling and frame load are outside the safe range`));
  return out;
};

const forkStem: RuleFn = (fork, stem) => {
  const n = need('STEM_STEERER', [[fork, 'steerer.threaded', 'fork'], [fork, 'steerer.upperMm', 'fork'], [stem, 'type', 'stem']]);
  if (n) return [n];
  if (fork.steerer.threaded) {
    if (stem.type === 'threadless') {
      // An adapter of unknown size is not a kit anyone can sell.
      const a = need('STEM_STEERER', [[fork, 'steerer.quillBoreMm', 'fork'], [stem, 'steererClampMm', 'stem']]);
      return [a ?? cond('STEM_STEERER', 'Threadless stem on threaded fork', [`quill-to-threadless adapter (${fork.steerer.quillBoreMm}mm quill → ${stem.steererClampMm}mm)`])];
    }
    const m = need('QUILL', [[fork, 'steerer.quillBoreMm', 'fork'], [stem, 'quillDiameterMm', 'stem']]);
    if (m) return [m];
    return eq(fork.steerer.quillBoreMm, stem.quillDiameterMm) ? [ok('QUILL', `${stem.quillDiameterMm}mm quill`)] : [bad('QUILL', `Steerer bore ${fork.steerer.quillBoreMm}mm, quill ${stem.quillDiameterMm}mm`)];
  }
  if (stem.type === 'quill') return [bad('STEM_STEERER', 'Quill stem cannot go in a threadless steerer')];
  const m = need('STEM_STEERER', [[stem, 'steererClampMm', 'stem']]);
  if (m) return [m];
  if (eq(stem.steererClampMm, fork.steerer.upperMm)) return [ok('STEM_STEERER', `${stem.steererClampMm}mm`)];
  if (stem.steererClampMm > fork.steerer.upperMm) return [cond('STEM_STEERER', `Stem ${stem.steererClampMm}mm on ${fork.steerer.upperMm}mm steerer`, [`steerer shim ${fork.steerer.upperMm}→${stem.steererClampMm}mm`])];
  return [bad('STEM_STEERER', `Stem clamp ${stem.steererClampMm}mm is smaller than steerer ${fork.steerer.upperMm}mm`)];
};

const stemHandlebar: RuleFn = (stem, bar) => {
  const n = need('BAR_CLAMP', [[stem, 'barClampMm', 'stem'], [bar, 'clampMm', 'handlebar']]);
  if (n) return [n];
  if (eq(stem.barClampMm, bar.clampMm)) return [ok('BAR_CLAMP', `${bar.clampMm}mm`)];
  if (bar.clampMm < stem.barClampMm) return [cond('BAR_CLAMP', `Bar ${bar.clampMm}mm in ${stem.barClampMm}mm stem`, [`bar shim ${bar.clampMm}→${stem.barClampMm}mm`])];
  return [bad('BAR_CLAMP', `Bar ${bar.clampMm}mm is larger than stem clamp ${stem.barClampMm}mm`)];
};

const handlebarControl: RuleFn = (bar, ctl) => {
  if (ctl.mount && ctl.mount !== 'bar') return [];
  const n = need('CONTROL_CLAMP', [[bar, 'controlDiameterMm', 'handlebar'], [ctl, 'barClampMm', 'control']]);
  if (n) return [n];
  return eq(bar.controlDiameterMm, ctl.barClampMm) ? [ok('CONTROL_CLAMP', `${ctl.barClampMm}mm`)] : [bad('CONTROL_CLAMP', `Control clamps ${ctl.barClampMm}mm, bar is ${bar.controlDiameterMm}mm at the controls`)];
};

/** Displays mount on the bar centre (clamp diameter) or the grip area (control diameter). */
const handlebarDisplay: RuleFn = (bar, disp) => {
  if (disp.barClampMm == null) return [unknown('DISPLAY_CLAMP', 'Missing data: display.barClampMm')];
  if ([bar.clampMm, bar.controlDiameterMm].some((d) => d != null && eq(d, disp.barClampMm))) return [ok('DISPLAY_CLAMP', `${disp.barClampMm}mm`)];
  // One diameter known and no match: the other one might still match, so that is unknown, not "does not fit".
  const n = need('DISPLAY_CLAMP', [[bar, 'clampMm', 'handlebar'], [bar, 'controlDiameterMm', 'handlebar']]);
  if (n) return [n];
  if (disp.barClampMm > bar.controlDiameterMm) return [cond('DISPLAY_CLAMP', `Display clamp ${disp.barClampMm}mm`, [`clamp shim to ${bar.controlDiameterMm}mm`])];
  return [bad('DISPLAY_CLAMP', `Display clamp ${disp.barClampMm}mm fits neither the bar centre nor grip area`)];
};

const frameDowntubeShifter: RuleFn = (frame, sh) => {
  if (!sh.mount) return [unknown('DT_BOSSES', 'Missing data: shifter.mount')];
  if (sh.mount !== 'downtube') return [];
  if (frame.downtubeShifterBosses === undefined) return [unknown('DT_BOSSES', 'Missing data: frame.downtubeShifterBosses')];
  return frame.downtubeShifterBosses ? [ok('DT_BOSSES', 'Down-tube bosses present')] : [cond('DT_BOSSES', 'Frame has no down-tube bosses', ['clamp-on down-tube shifter mount'])];
};

const frameSeatpost: RuleFn = (frame, post) => {
  const n = need('SEATPOST', [[frame, 'seatTubeIdMm', 'frame'], [post, 'diameterMm', 'seatpost'], [post, 'dropper', 'seatpost']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (eq(frame.seatTubeIdMm, post.diameterMm)) out.push(ok('SEATPOST', `${post.diameterMm}mm`));
  else if (post.diameterMm < frame.seatTubeIdMm) out.push(cond('SEATPOST', `Post ${post.diameterMm}mm in ${frame.seatTubeIdMm}mm seat tube`, [`seatpost shim ${post.diameterMm}→${frame.seatTubeIdMm}mm`].concat(post.dropper ? ['dropper manufacturer approval for shim use'] : [])));
  else return [bad('SEATPOST', `Post ${post.diameterMm}mm is larger than seat tube ${frame.seatTubeIdMm}mm`)];
  if (frame.maxInsertionMm != null && post.minInsertionMm != null && post.minInsertionMm > frame.maxInsertionMm) out.push(bad('POST_INSERTION', `Post needs ${post.minInsertionMm}mm minimum insertion, frame allows ${frame.maxInsertionMm}mm`));
  if (post.dropper) {
    if (post.dropperActuation === 'wireless') out.push(ok('DROPPER_ROUTING', 'Wireless dropper: no routing needed'));
    else if (!frame.seatpostRouting?.length || !post.dropperRouting) out.push(unknown('DROPPER_ROUTING', 'Missing data: frame.seatpostRouting or post.dropperRouting'));
    else if (frame.seatpostRouting.includes(post.dropperRouting)) out.push(ok('DROPPER_ROUTING', `${post.dropperRouting} routing`));
    else if (post.dropperRouting === 'external') out.push(cond('DROPPER_ROUTING', 'Frame has no external dropper guides', ['stick-on / zip-tie cable guides']));
    else out.push(bad('DROPPER_ROUTING', 'Internal-routed dropper needs a frame with internal seat-tube routing'));
    // A dropper that cannot go deep enough leaves the saddle too high: unknown on either side is unknown, never a fit.
    if (post.insertionLengthMm == null || frame.maxInsertionMm == null) {
      out.push(unknown('DROPPER_INSERTION', `Missing data: ${[post.insertionLengthMm == null && 'seatpost.insertionLengthMm', frame.maxInsertionMm == null && 'frame.maxInsertionMm'].filter(Boolean).join(', ')}`));
    } else {
      if (post.insertionLengthMm > frame.maxInsertionMm) out.push(cond('DROPPER_INSERTION', `Dropper needs ${post.insertionLengthMm}mm to slam, frame allows ${frame.maxInsertionMm}mm — post sits ${post.insertionLengthMm - frame.maxInsertionMm}mm proud`, ['rider saddle height check (see /v1/fit)']));
    }
  }
  return out;
};

const seatpostSaddle: RuleFn = (post, saddle) => {
  const n = need('SADDLE_RAIL', [[post, 'railClamps', 'seatpost'], [saddle, 'railType', 'saddle']]);
  if (n) return [n];
  return post.railClamps.includes(saddle.railType) ? [ok('SADDLE_RAIL', saddle.railType)] : [bad('SADDLE_RAIL', `Post clamps ${post.railClamps.join('/')}, saddle rails are ${saddle.railType}`)];
};

const seatpostRemote: RuleFn = (post, remote) => {
  if (!post.dropper) return [bad('DROPPER_REMOTE', 'Seatpost is not a dropper')];
  const n = need('DROPPER_REMOTE', [[post, 'dropperActuation', 'seatpost'], [remote, 'actuation', 'remote']]);
  if (n) return [n];
  if (post.dropperActuation !== remote.actuation) return [bad('DROPPER_REMOTE', `${remote.actuation} remote cannot drive a ${post.dropperActuation} dropper`)];
  if (post.dropperActuation === 'cable') return [ok('DROPPER_REMOTE', 'Cable remote')];
  if (!post.dropperSystem || !remote.system) return [unknown('DROPPER_REMOTE', 'Missing data: dropper/remote system')];
  return post.dropperSystem.toLowerCase() === remote.system.toLowerCase() ? [ok('DROPPER_REMOTE', `${remote.system} ${remote.actuation}`)] : [bad('DROPPER_REMOTE', `${remote.system} remote with ${post.dropperSystem} dropper`)];
};

// ───────────────────────────── wheels / tyres ─────────────────────────────

const axleLabel = (a: Specs) => (a.kind === 'thru' ? `${a.olnMm}${a.diameterMm != null ? `x${a.diameterMm}` : 'mm'} thru axle` : `${a.olnMm}mm quick release/nutted`);
/** null: same kind and spacing, but a thru-axle diameter is missing, so nobody can say. */
const axleMatch = (dropout: Specs, axle: Specs): boolean | null => {
  if (dropout.kind !== axle.kind || !eq(dropout.olnMm, axle.olnMm)) return false;
  if (dropout.kind === 'open') return true;
  return dropout.diameterMm == null || axle.diameterMm == null ? null : eq(dropout.diameterMm, axle.diameterMm);
};

const holderWheel = (axlePath: string, bsdPath: string, who: string): RuleFn => (holder, wheel) => {
  const n = need('WHEEL_FIT', [
    [holder, `${axlePath}.kind`, who], [holder, `${axlePath}.olnMm`, who], [holder, bsdPath, who],
    [wheel, 'axle.kind', 'wheel'], [wheel, 'axle.olnMm', 'wheel'], [wheel, 'bsd', 'wheel'],
  ]);
  if (n) return [n];
  const out: Finding[] = [];
  const bsds: number[] = getPath(holder, bsdPath);
  if (!bsds.includes(wheel.bsd)) out.push(bad('WHEEL_SIZE', `${who} takes BSD ${bsds.join('/')}, wheel is BSD ${wheel.bsd}`));
  const dropout = getPath(holder, axlePath);
  const match = axleMatch(dropout, wheel.axle);
  if (match) out.push(ok('AXLE', axleLabel(dropout)));
  else if (match === null) out.push(need('AXLE', [[holder, `${axlePath}.diameterMm`, who], [wheel, 'axle.diameterMm', 'wheel']])!);
  else {
    const conv = (wheel.axleConversions ?? []).find((c: Specs) => axleMatch(dropout, c));
    if (conv) out.push(cond('AXLE', `Hub converts to ${axleLabel(conv)}`, [`hub end-cap conversion to ${axleLabel(conv)}`]));
    else out.push(bad('AXLE', `${who} is ${axleLabel(dropout)}, hub is ${axleLabel(wheel.axle)}`));
  }
  if (wheel.hubMotor && dropout.kind === 'open') out.push(cond('TORQUE_ARM', 'Hub motor in open dropouts', ['torque arm(s) — mandatory, dropouts can spread or fail']));
  if (wheel.hubMotor && who === 'fork' && dropout.kind === 'open' && holder.suspension !== 'rigid') out.push(holder.suspension ? bad('HUB_MOTOR_FORK', 'Front hub motor in a quick-release suspension fork: the dropouts are not made for motor torque') : unknown('HUB_MOTOR_FORK', 'Missing data: fork.suspension (rigid or suspension?)'));
  return out;
};

const frameRearHub: RuleFn = (frame, wheel) => {
  if (wheel.coasterBrake === undefined) return [unknown('COASTER_ARM', 'Missing data: wheel.coasterBrake')];
  if (!wheel.coasterBrake) return [];
  if (frame.coasterArmMount === undefined) return [unknown('COASTER_ARM', 'Missing data: frame.coasterArmMount')];
  return frame.coasterArmMount ? [ok('COASTER_ARM', 'Coaster arm mount present')] : [cond('COASTER_ARM', 'No coaster reaction-arm mount on chainstay', ['coaster arm strap clamp'])];
};

/** A wheel can sit in the dropouts and still be useless there: a rim-brake wheel on a disc-only frame has no brake. */
const holderWheelBrake = (mountsPath: string, who: string): RuleFn => (holder, wheel) => {
  if (wheel.coasterBrake || wheel.hubGearing === 'fixed') return []; // brakes through the pedals
  const mounts: Specs[] | undefined = getPath(holder, mountsPath);
  if (!mounts?.length) return [unknown('WHEEL_BRAKE', `Missing data: ${who}.${mountsPath}`)];
  const n = need('WHEEL_BRAKE', [[wheel, 'brakeSurface', 'wheel']]);
  if (n) return [n];
  const kinds = new Set(mounts.map((m) => m.type).filter((t) => t !== 'NONE').map((t) => (String(t).startsWith('DISC') ? 'disc' : 'rim')));
  if (!kinds.size) return []; // no brake at this end at all: not the wheel's fault
  const disc = ['disc', 'both'].includes(wheel.brakeSurface) && wheel.discMount !== 'none';
  const rim = ['rim', 'both'].includes(wheel.brakeSurface);
  if (kinds.has('rim') && rim) return [ok('WHEEL_BRAKE', 'Rim brake on both')];
  if (kinds.has('disc') && disc) return [need('WHEEL_BRAKE', [[wheel, 'discMount', 'wheel']]) ?? ok('WHEEL_BRAKE', 'Disc brake on both')];
  if (wheel.position === 'rear' && wheel.coasterBrake === undefined) return [unknown('WHEEL_BRAKE', 'Missing data: wheel.coasterBrake')];
  return [bad('WHEEL_BRAKE', kinds.size === 2 ? 'This wheel has neither a disc mount nor a rim braking surface' : kinds.has('disc') ? `${who} takes disc brakes only, and this wheel has no disc mount` : `${who} takes rim brakes only, and this rim has no braking surface`)];
};

const holderTire = (who: string): RuleFn => (holder, tire) => {
  const n = need('TIRE_CLEARANCE', [[holder, 'maxTireWidthMm', who], [holder, 'wheelBsds', who], [tire, 'widthMm', 'tire'], [tire, 'bsd', 'tire']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (!holder.wheelBsds.includes(tire.bsd)) out.push(bad('WHEEL_SIZE', `${who} takes BSD ${holder.wheelBsds.join('/')}, tyre is BSD ${tire.bsd}`));
  if (tire.widthMm > holder.maxTireWidthMm) out.push(bad('TIRE_CLEARANCE', `Tyre ${tire.widthMm}mm exceeds ${who} clearance ${holder.maxTireWidthMm}mm`));
  return out.length ? out : [ok('TIRE_CLEARANCE', `${tire.widthMm}mm ≤ ${holder.maxTireWidthMm}mm clearance`)];
};

/**
 * Tyre-on-rim width guidance: inner rim width (mm) → permitted tyre width band (mm), interpolated.
 * Default calibrated to ISO 5775/ETRTO points (e.g. 29mm is the ISO minimum on a 25mm inner rim) and common MTB practice.
 * Replace at runtime with your verified chart: PUT /v1/settings/tire-rim-table (persisted, applied on boot).
 */
export type TireRimRow = [inner: number, min: number, max: number];
export const DEFAULT_TIRE_RIM_TABLE: TireRimRow[] = [
  [13, 18, 28], [15, 20, 37], [17, 23, 50], [19, 25, 60], [21, 25, 62], [23, 27, 64], [25, 29, 66], [27, 31, 70], [30, 35, 76], [35, 40, 95], [45, 52, 120], [110, 90, 130],
];
let tireRimTable: TireRimRow[] = DEFAULT_TIRE_RIM_TABLE;
export const TIRE_RIM_SLACK = 0.15;
export const getTireRimTable = () => tireRimTable;
export const setTireRimTable = (rows: TireRimRow[]) => {
  if (rows.length < 2) throw new Error('The tyre/rim table needs at least 2 rows');
  const sorted = [...rows].sort((a, b) => a[0] - b[0]);
  for (const [i, mn, mx] of sorted) if (!(mn > 0 && mx >= mn && i > 0)) throw new Error(`Bad row [${i}, ${mn}, ${mx}]`);
  tireRimTable = sorted;
};
export const tireBand = (inner: number): [number, number] => {
  const t = tireRimTable;
  if (inner <= t[0]![0]) return [t[0]![1], t[0]![2]];
  for (let i = 1; i < t.length; i++) {
    const [x1, a1, b1] = t[i]!, [x0, a0, b0] = t[i - 1]!;
    if (inner <= x1) { const k = (inner - x0) / (x1 - x0); return [a0 + k * (a1 - a0), b0 + k * (b1 - b0)]; }
  }
  return [t.at(-1)![1], t.at(-1)![2]];
};

const wheelTire: RuleFn = (wheel, tire) => {
  const n = need('TIRE_RIM', [[wheel, 'bsd', 'wheel'], [tire, 'bsd', 'tire']]);
  if (n) return [n];
  if (wheel.bsd !== tire.bsd) return [bad('TIRE_BSD', `Rim BSD ${wheel.bsd}, tyre BSD ${tire.bsd}`)];
  const out: Finding[] = [ok('TIRE_BSD', `BSD ${tire.bsd}`)];
  const w = need('TIRE_WIDTH', [[wheel, 'rimInnerWidthMm', 'wheel'], [tire, 'widthMm', 'tire']]);
  if (w) out.push(w);
  else {
    const [lo, hi] = tireBand(wheel.rimInnerWidthMm);
    const t = tire.widthMm;
    const band = `${Math.round(lo)}–${Math.round(hi)}mm`;
    if (t >= lo && t <= hi) out.push(ok('TIRE_WIDTH', `${t}mm on ${wheel.rimInnerWidthMm}mm inner rim (permitted ${band})`));
    else if (t >= lo * (1 - TIRE_RIM_SLACK) && t <= hi * (1 + TIRE_RIM_SLACK)) out.push(cond('TIRE_WIDTH', `${t}mm on ${wheel.rimInnerWidthMm}mm rim is outside the permitted ${band}`, ['manufacturer approval for this tyre/rim width']));
    else out.push(bad('TIRE_WIDTH', `${t}mm tyre is unsafe on a ${wheel.rimInnerWidthMm}mm inner rim (permitted ${band})`));
  }
  if (!wheel.rimType) out.push(unknown('HOOKLESS', 'Missing data: wheel.rimType (hooked or hookless?)'));
  if (wheel.rimType === 'hookless') {
    // ETRTO / tyre makers: hookless rims may only be combined with tubeless-ready (TLE/TLR) tyres, tubed or not.
    if (tire.tubeless === undefined) out.push(unknown('HOOKLESS', 'Hookless rim: not known whether the tyre is tubeless-ready'));
    else if (!tire.tubeless) out.push(bad('HOOKLESS', 'Hookless rims only accept tubeless-ready (TLE/TLR) tyres'));
    if (tire.hooklessApproved === false) out.push(bad('HOOKLESS', 'The tyre maker does not approve this tyre for hookless rims'));
    else if (tire.hooklessApproved === undefined && tire.tubeless) out.push(unknown('HOOKLESS', 'Hookless rim: not known whether the tyre maker approves this tyre for it'));
  }
  return out;
};

const wheelCassette: RuleFn = (wheel, cas) => {
  const n = need('FREEHUB', [[wheel, 'freehub', 'wheel'], [cas, 'mount', 'cassette']]);
  if (n) return [n];
  const fh = wheel.freehub as string;
  const m = cas.mount as string;
  // On these bodies the number of cogs decides whether it fits as it is, with a spacer, or not at all.
  if ((m === 'HG' && (fh === 'HG_8_10' || fh === 'HG_11')) || (m === 'FREEWHEEL_THREADED' && fh === 'TRACK_FIXED')) {
    const c = need('FREEHUB', [[cas, 'speeds', 'cassette']]);
    if (c) return [c];
  }
  const spacer7 = cas.speeds === 7 ? ['4.5mm cassette spacer'] : [];
  switch (m) {
    case 'HG':
      if (cas.speeds === 1 && (fh === 'HG_8_10' || fh === 'HG_11')) return [cond('FREEHUB', 'Single cog on cassette body', ['single-speed spacer kit + lockring'])];
      if (fh === 'HG_8_10') return spacer7.length ? [cond('FREEHUB', '7-speed cassette on 8/9/10 body', spacer7)] : [ok('FREEHUB', 'HG on HG 8/9/10')];
      if (fh === 'HG_11') return [cond('FREEHUB', 'HG cassette on 11-speed road body', ['1.85mm cassette spacer', ...spacer7])];
      break;
    case 'HG_11':
      if (fh === 'HG_11') return [ok('FREEHUB', 'HG 11 on HG 11 body')];
      break;
    case 'XD':
      if (fh === 'XD') return [ok('FREEHUB', 'XD')];
      if (fh === 'XDR') return [cond('FREEHUB', 'XD cassette on XDR body', ['1.85mm XDR spacer'])];
      break;
    case 'FREEWHEEL_THREADED':
      if (fh === 'FREEWHEEL_THREADED') return [ok('FREEHUB', 'Threaded freewheel')];
      if (fh === 'TRACK_FIXED' && cas.speeds === 1) return [ok('FREEHUB', 'Single-speed freewheel on flip-flop/track thread')];
      break;
    case 'TRACK_COG':
      if (fh === 'TRACK_FIXED') return [ok('FREEHUB', 'Track cog + lockring')];
      if (fh === 'FREEWHEEL_THREADED') return [bad('FREEHUB', 'Track cog on a freewheel hub has no lockring — cog can unscrew under back-pedalling ("suicide hub")')];
      break;
    case 'NEXUS_SPROCKET':
      if (fh === 'IGH_NEXUS') return [ok('FREEHUB', 'Nexus sprocket spline')];
      break;
    case 'THREE_SPLINE':
      if (fh === 'IGH_3SPLINE') return [ok('FREEHUB', '3-spline sprocket')];
      break;
    default:
      if (m === fh) return [ok('FREEHUB', m)];
  }
  return [bad('FREEHUB', `Cassette is ${m}, hub is ${fh}`)];
};

// ───────────────────────────── drivetrain ─────────────────────────────

const chainLabel = (c: Specs) => (c.speeds === 1 ? `${c.widthIn ?? '?'}" single-speed chain` : `${c.speeds}-speed chain`);
const chainInner = (c: Specs) => (c.speeds === 1 ? c.widthIn : c.speeds <= 8 ? '3/32' : 'narrow');

/** Single-speed width check: part width vs chain. */
const ssWidthCheck = (code: string, partWidth: string | undefined, chain: Specs, what: string): Finding => {
  if (!partWidth) return unknown(code, `Missing data: ${what} width (1/8" or 3/32")`);
  const cw = chainInner(chain);
  if (!cw) return unknown(code, 'Missing data: chain.widthIn');
  if (partWidth === '1/8') return cw === '1/8' ? ok(code, '1/8" chain on 1/8" ' + what) : bad(code, `${chainLabel(chain)} is too narrow for a 1/8" ${what}`);
  if (cw === '3/32') return ok(code, `3/32" chain on 3/32" ${what}`);
  if (cw === '1/8') return cond(code, `1/8" chain on 3/32" ${what}`, ['accept extra lateral play / noise']);
  return cond(code, `${chainLabel(chain)} on 3/32" ${what}`, ['accept faster wear of narrow chain']);
};

const cassetteChain: RuleFn = (cas, chain) => {
  const n = need('CHAIN_SPEED', [[cas, 'speeds', 'cassette'], [chain, 'speeds', 'chain']]);
  if (n) return [n];
  if (cas.speeds === 1) return [ssWidthCheck('CHAIN_WIDTH', cas.cogWidthIn, chain, 'cog')];
  if (chain.speeds === 1) return [bad('CHAIN_SPEED', `Single-speed chain, cassette has ${cas.speeds} speeds`)];
  return chainFamily(cas.speeds) === chainFamily(chain.speeds) ? [ok('CHAIN_SPEED', chainLabel(chain))] : [bad('CHAIN_SPEED', `${cas.speeds}-speed cassette needs a ${chainFamily(cas.speeds)}-speed chain, chain is ${chain.speeds}-speed`)];
};

const crankChain: RuleFn = (crank, chain) => {
  const n = need('CRANK_CHAIN', [[crank, 'speeds', 'crank'], [chain, 'speeds', 'chain']]);
  if (n) return [n];
  const sp: number[] = crank.speeds;
  if (chain.speeds === 1 || (sp.length === 1 && sp[0] === 1)) {
    if (sp.includes(1)) return [ssWidthCheck('CRANK_CHAIN', crank.ringWidthIn, chain, 'chainring')];
    return chainInner(chain) === '3/32' && sp.some((s) => s <= 8) ? [ok('CRANK_CHAIN', '3/32" chain on ≤8s rings')] : [cond('CRANK_CHAIN', `${chainLabel(chain)} on derailleur chainrings`, ['dedicated single-speed ring recommended'])];
  }
  const fams = new Set(sp.map((s) => chainFamily(s)));
  return fams.has(chainFamily(chain.speeds)) ? [ok('CRANK_CHAIN', `Rings suit ${chain.speeds}-speed`)] : [bad('CRANK_CHAIN', `Chainrings are made for ${[...fams].join('/')}-speed, chain is ${chain.speeds}-speed`)];
};

const cassetteRd: RuleFn = (cas, rd) => {
  if (cas.speeds === 1) return [cond('RD_CASSETTE', 'Single cog: derailleur would only act as a chain tensioner', ['limit screws set to one cog, or use a dedicated tensioner'])];
  const n = need('RD_CASSETTE', [[cas, 'speeds', 'cassette'], [cas, 'minCog', 'cassette'], [cas, 'maxCog', 'cassette'], [rd, 'speeds', 'rd'], [rd, 'maxCog', 'rd']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (!rd.speeds.includes(cas.speeds)) out.push(bad('RD_SPEED', `Derailleur supports ${rd.speeds.join('/')}-speed, cassette is ${cas.speeds}-speed`));
  if (cas.maxCog > rd.maxCog) out.push(bad('RD_MAX_COG', `Largest cog ${cas.maxCog}T exceeds derailleur max ${rd.maxCog}T`));
  // Every derailleur reaches an 11T cog; 9 and 10T need one made for them.
  if (rd.minCog == null && cas.minCog < 11) out.push(unknown('RD_MIN_COG', 'Missing data: rd.minCog'));
  else if (rd.minCog != null && cas.minCog < rd.minCog) out.push(bad('RD_MIN_COG', `Smallest cog ${cas.minCog}T is below the derailleur's minimum of ${rd.minCog}T`));
  return out.length ? out : [ok('RD_CASSETTE', `${cas.speeds}s, ${cas.maxCog}T ≤ ${rd.maxCog}T`)];
};

const shifterRd: RuleFn = (sh, rd) => {
  if (sh.indexing === 'friction') return [ok('RD_ACTUATION', 'Friction shifter works with any derailleur')];
  const n = need('RD_ACTUATION', [[sh, 'actuation', 'shifter'], [sh, 'speeds', 'shifter'], [rd, 'actuation', 'rd'], [rd, 'speeds', 'rd']]);
  if (n) return [n];
  if (IGH_ACTUATIONS.has(sh.actuation)) return [bad('RD_ACTUATION', `${sh.actuation} is an internal-hub shifter, it cannot drive a derailleur`)];
  if (sh.actuation === rd.actuation) {
    return rd.speeds.includes(sh.speeds) ? [ok('RD_ACTUATION', `${sh.actuation} ${sh.speeds}s`)] : [bad('RD_SPEED', `Shifter is ${sh.speeds}-speed, derailleur supports ${rd.speeds.join('/')}`)];
  }
  const x = RD_CROSS[`${sh.actuation}>${rd.actuation}`];
  if (x && (x.ignoreSpeeds || rd.speeds.includes(sh.speeds))) return [cond('RD_ACTUATION', x.note, ['bench test & index tuning at install'])];
  return [bad('RD_ACTUATION', `Shifter pulls cable for ${sh.actuation}, derailleur is ${rd.actuation}`)];
};

const shifterCassette: RuleFn = (sh, cas) => {
  if (sh.indexing === 'friction') return [ok('SHIFT_SPEED', 'Friction shifter')];
  if (sh.actuation && IGH_ACTUATIONS.has(sh.actuation)) return []; // IGH shifter talks to the hub, not the sprocket
  const n = need('SHIFT_SPEED', [[sh, 'speeds', 'shifter'], [cas, 'speeds', 'cassette']]);
  if (n) return [n];
  return sh.speeds === cas.speeds ? [ok('SHIFT_SPEED', `${sh.speeds}-speed`)] : [bad('SHIFT_SPEED', `Shifter ${sh.speeds}-speed, cassette ${cas.speeds}-speed`)];
};

/** Internal gear hub ↔ its shifter. */
const wheelShifter: RuleFn = (wheel, sh) => {
  if (!wheel.hubGearing) return [unknown('IGH_SHIFTER', 'Missing data: wheel.hubGearing')];
  if (wheel.hubGearing !== 'internal') {
    if (sh.indexing === 'friction') return [];
    if (!sh.actuation) return [unknown('IGH_SHIFTER', 'Missing data: shifter.actuation')];
    if (IGH_ACTUATIONS.has(sh.actuation)) return [bad('IGH_SHIFTER', `${sh.actuation} shifter needs an internal gear hub`)];
    return [];
  }
  if (sh.indexing === 'friction') return [bad('IGH_SHIFTER', 'Friction shifters cannot index an internal gear hub')];
  const n = need('IGH_SHIFTER', [[wheel, 'ighActuation', 'wheel'], [wheel, 'internalGears', 'wheel'], [sh, 'actuation', 'shifter'], [sh, 'speeds', 'shifter'], [sh, 'indexing', 'shifter']]);
  if (n) return [n];
  if (sh.actuation !== wheel.ighActuation) return [bad('IGH_SHIFTER', `Hub needs a ${wheel.ighActuation} shifter, shifter is ${sh.actuation}`)];
  if (sh.speeds !== wheel.internalGears) return [bad('IGH_SHIFTER', `${wheel.internalGears}-speed hub, ${sh.speeds}-speed shifter`)];
  return [ok('IGH_SHIFTER', `${wheel.ighActuation}`)];
};

const wheelRd: RuleFn = (wheel, _rd) => {
  if (!wheel.hubGearing) return [unknown('RD_HUB', 'Missing data: wheel.hubGearing')];
  if (wheel.hubGearing === 'derailleur') return [];
  if (wheel.hubGearing === 'fixed') return [bad('RD_HUB', 'Never fit a derailleur/tensioner to a fixed-gear drivetrain')];
  return [cond('RD_HUB', `${wheel.hubGearing === 'internal' ? 'Internal gear' : 'Single-speed'} hub: a derailleur only acts as a chain tensioner`, ['limit screws locked to the cog line'])];
};

const frameRd: RuleFn = (frame, rd) => {
  const n = need('RD_MOUNT', [[frame, 'rearDerailleurMount', 'frame'], [rd, 'mount', 'rd']]);
  if (n) return [n];
  if (frame.rearDerailleurMount === 'none') return [bad('RD_MOUNT', 'Frame has no derailleur hanger')];
  if (rd.mount === 'udh_direct' && frame.rearDerailleurMount !== 'udh') return [bad('RD_MOUNT', 'Direct-mount (UDH) derailleur needs a UDH frame')];
  return [ok('RD_MOUNT', `${rd.mount} on ${frame.rearDerailleurMount}`)];
};

const frameFd: RuleFn = (frame, fd) => {
  const n = need('FD_MOUNT', [[frame, 'frontDerailleurMount.type', 'frame'], [fd, 'mount', 'fd']]);
  if (n) return [n];
  const fm = frame.frontDerailleurMount;
  const out: Finding[] = [];
  if (fm.type === 'none') return [bad('FD_MOUNT', 'Frame has no front derailleur mount')];
  if (fm.type === 'clamp' && fd.mount === 'clamp') {
    const m = need('FD_CLAMP', [[frame, 'frontDerailleurMount.clampDiameterMm', 'frame'], [fd, 'clampDiametersMm', 'fd']]);
    if (m) out.push(m);
    else if (fd.clampDiametersMm.some((d: number) => eq(d, fm.clampDiameterMm))) out.push(ok('FD_CLAMP', `${fm.clampDiameterMm}mm clamp`));
    else out.push(bad('FD_CLAMP', `Seat tube is ${fm.clampDiameterMm}mm, front derailleur clamps ${fd.clampDiametersMm.join('/')}mm`));
  } else if (fm.type === 'clamp' && fd.mount === 'braze_on') out.push(need('FD_CLAMP', [[frame, 'frontDerailleurMount.clampDiameterMm', 'frame']]) ?? cond('FD_MOUNT', 'Braze-on front derailleur on a round seat tube', [`braze-on clamp adapter ${fm.clampDiameterMm}mm`]));
  else if (fm.type !== fd.mount) out.push(bad('FD_MOUNT', `Frame takes a ${fm.type} front derailleur, this one is ${fd.mount}`));
  else out.push(ok('FD_MOUNT', fm.type));
  if (frame.fdCablePull && fd.pull && fd.pull !== 'dual' && frame.fdCablePull !== 'both' && frame.fdCablePull !== fd.pull) out.push(bad('FD_PULL', `Frame routes the cable for ${frame.fdCablePull} pull, front derailleur is ${fd.pull} pull`));
  else if (!frame.fdCablePull || !fd.pull) out.push(unknown('FD_PULL', 'Missing data: cable pull direction'));
  return out;
};

const crankFd: RuleFn = (crank, fd) => {
  const n = need('FD_CRANK', [[crank, 'chainrings', 'crank'], [fd, 'ringCount', 'fd'], [fd, 'maxChainring', 'fd'], [fd, 'capacityTeeth', 'fd']]);
  if (n) return [n];
  const rings: number[] = crank.chainrings;
  if (rings.length === 1) return [bad('FD_CRANK', 'Single-ring crank does not use a front derailleur')];
  const out: Finding[] = [];
  const big = Math.max(...rings), small = Math.min(...rings);
  if (rings.length !== fd.ringCount) out.push(bad('FD_RING_COUNT', `Crank has ${rings.length} rings, front derailleur is made for ${fd.ringCount}`));
  if (big > fd.maxChainring) out.push(bad('FD_MAX_RING', `Big ring is ${big}T, front derailleur takes ${fd.maxChainring}T at most`));
  if (big - small > fd.capacityTeeth) out.push(bad('FD_CAPACITY', `Rings are ${big - small}T apart, front derailleur covers ${fd.capacityTeeth}T`));
  return out.length ? out : [ok('FD_CRANK', `${rings.join('/')}T within the front derailleur's range`)];
};

const shifterFd: RuleFn = (sh, fd) => {
  if (sh.indexing === 'friction') return [ok('FD_ACTUATION', 'Friction shifter')];
  const n = need('FD_ACTUATION', [[sh, 'actuation', 'shifter'], [sh, 'positions', 'shifter'], [fd, 'actuation', 'fd'], [fd, 'ringCount', 'fd']]);
  if (n) return [n];
  const out: Finding[] = [];
  if (sh.actuation !== fd.actuation) {
    const x = FD_CROSS[`${sh.actuation}>${fd.actuation}`];
    if (x?.verdict === 'conditional') out.push(cond('FD_ACTUATION', x.note, ['bench test & trim tuning at install']));
    else out.push(bad('FD_ACTUATION', x?.note ?? `Front shifter is ${sh.actuation}, front derailleur is ${fd.actuation}`));
  }
  if (sh.positions !== fd.ringCount) out.push(bad('FD_POSITIONS', `Shifter has ${sh.positions} positions, front derailleur is for ${fd.ringCount} rings`));
  return out.length ? out : [ok('FD_ACTUATION', `${sh.actuation} ${sh.positions}x`)];
};

// ───────────────────────────── brakes ─────────────────────────────

const RIM_TYPES = new Set(['rim_caliper', 'v_brake', 'cantilever', 'mini_v']);
const DISC_TYPES = new Set(['disc_mechanical', 'disc_hydraulic']);

/** Frames/forks may carry several mounts (canti posts + disc tabs). The best-fitting mount wins. */
const bestOfMounts = (mountsPath: string, who: string, single: (m: Specs, holder: Specs, part: Specs) => Finding[], partNeed: [string, string][]): RuleFn => (holder, part) => {
  const mounts: Specs[] | undefined = getPath(holder, mountsPath);
  const n = need('BRAKE_MOUNT', partNeed.map(([p, w]) => [part, p, w] as [Specs, string, string]));
  if (!mounts?.length) return [unknown('BRAKE_MOUNT', `Missing data: ${who}.${mountsPath}`)];
  if (n) return [n];
  const options = mounts.map((m) => single(m, holder, part));
  return options.reduce((best, cur) => (VERDICTS.indexOf(worst(cur.map((f) => f.verdict))) < VERDICTS.indexOf(worst(best.map((f) => f.verdict))) ? cur : best));
};

const singleBrakeMount = (who: string) => (m: Specs, _holder: Specs, brake: Specs): Finding[] => {
  const t = brake.brakeType as string;
  switch (m.type) {
    case 'NONE': return [bad('BRAKE_MOUNT', `${who} has no brake mount`)];
    case 'CANTI_POSTS':
      return ['v_brake', 'cantilever', 'mini_v'].includes(t) ? [ok('BRAKE_MOUNT', `${t} on canti posts`)] : [bad('BRAKE_MOUNT', `${t} cannot mount on cantilever posts`)];
    case 'RIM_CALIPER': {
      if (t !== 'rim_caliper') return [bad('BRAKE_MOUNT', `${t} cannot mount on a caliper bolt hole`)];
      const r = need('CALIPER_REACH', [[m, 'requiredReachMm', who], [brake, 'reachMinMm', 'brake'], [brake, 'reachMaxMm', 'brake']]);
      if (r) return [r];
      const out: Finding[] = [];
      if (m.requiredReachMm < brake.reachMinMm || m.requiredReachMm > brake.reachMaxMm) out.push(bad('CALIPER_REACH', `${who} needs ${m.requiredReachMm}mm reach, caliper covers ${brake.reachMinMm}–${brake.reachMaxMm}mm`));
      else out.push(ok('CALIPER_REACH', `${m.requiredReachMm}mm within ${brake.reachMinMm}–${brake.reachMaxMm}mm`));
      if (!m.caliperMount || !brake.rimCaliperMount) out.push(cond('CALIPER_NUT', `Fixing type unknown (${who}: ${m.caliperMount ?? '?'}, caliper: ${brake.rimCaliperMount ?? '?'})`, ['confirm recessed vs nutted fixing at install']));
      else if (m.caliperMount !== brake.rimCaliperMount) out.push(cond('CALIPER_NUT', `${who} is ${m.caliperMount}, caliper is ${brake.rimCaliperMount}`, [`${m.caliperMount} mounting nut/bolt`]));
      return out;
    }
    case 'DISC_POST':
    case 'DISC_IS':
    case 'DISC_FLAT': {
      if (!DISC_TYPES.has(t)) return [bad('BRAKE_MOUNT', `${t} cannot mount on a disc mount`)];
      const c = need('CALIPER_MOUNT', [[brake, 'caliperMount', 'brake']]);
      if (c) return [c];
      if (m.type === 'DISC_FLAT') return brake.caliperMount === 'flat' ? [ok('BRAKE_MOUNT', 'Flat mount')] : [bad('BRAKE_MOUNT', 'Post-mount caliper on flat-mount frame')];
      if (brake.caliperMount === 'flat') return [bad('BRAKE_MOUNT', `Flat-mount caliper on ${m.type === 'DISC_IS' ? 'IS' : 'post'} mount`)];
      return m.type === 'DISC_IS' ? [cond('BRAKE_MOUNT', 'Post-mount caliper on IS mount', ['IS-to-post-mount adapter'])] : [ok('BRAKE_MOUNT', 'Post mount')];
    }
  }
  return [unknown('BRAKE_MOUNT', `Unhandled mount ${m.type}`)];
};
const holderBrake = (mountsPath: string, who: string): RuleFn => bestOfMounts(mountsPath, who, singleBrakeMount(who), [['brakeType', 'brake']]);

const brakeLever: RuleFn = (brake, lever) => {
  const n = need('BRAKE_LEVER', [[brake, 'brakeActuation', 'brake'], [lever, 'brakeActuation', 'lever']]);
  if (n) return [n];
  if (brake.brakeActuation !== lever.brakeActuation) return [bad('BRAKE_LEVER', `${lever.brakeActuation} lever cannot drive ${brake.brakeActuation} brake`)];
  if (brake.brakeActuation === 'mechanical') {
    const m = need('BRAKE_PULL', [[brake, 'pull', 'brake'], [lever, 'pull', 'lever']]);
    if (m) return [m];
    if (brake.pull === lever.pull) return [ok('BRAKE_PULL', `${lever.pull} pull`)];
    if (brake.pull === 'long') return [cond('BRAKE_PULL', 'Short-pull lever with long-pull brake', ['pull converter (travel agent)'])];
    return [bad('BRAKE_PULL', 'Long-pull lever on short-pull brake — dangerously weak, no safe adapter')];
  }
  const m = need('HYDRAULIC', [[brake, 'fluid', 'brake'], [lever, 'fluid', 'lever'], [brake, 'hydraulicSystem', 'brake'], [lever, 'hydraulicSystem', 'lever']]);
  if (m) return [m];
  if (brake.fluid !== lever.fluid) return [bad('HYDRAULIC_FLUID', `Lever uses ${lever.fluid}, caliper uses ${brake.fluid} — mixing destroys seals`)];
  if (brake.hydraulicSystem.toLowerCase() !== lever.hydraulicSystem.toLowerCase()) return [cond('HYDRAULIC_SYSTEM', `Same fluid (${brake.fluid}) but ${lever.hydraulicSystem} lever with ${brake.hydraulicSystem} caliper`, ['mechanic bleed & test; hose fittings may differ'])];
  return [ok('HYDRAULIC', `${brake.hydraulicSystem} ${brake.fluid}`)];
};

const wheelBrake: RuleFn = (wheel, brake) => {
  const n = need('BRAKE_SURFACE', [[wheel, 'brakeSurface', 'wheel'], [brake, 'brakeType', 'brake']]);
  if (n) return [n];
  if (RIM_TYPES.has(brake.brakeType) && (wheel.brakeSurface === 'disc' || wheel.brakeSurface === 'none')) return [bad('BRAKE_SURFACE', 'Rim brake needs a rim with a braking surface')];
  if (DISC_TYPES.has(brake.brakeType)) {
    if (wheel.brakeSurface === 'rim' || wheel.brakeSurface === 'none' || wheel.discMount === 'none') return [bad('BRAKE_SURFACE', 'Disc brake needs a disc hub')];
    const d = need('BRAKE_SURFACE', [[wheel, 'discMount', 'wheel']]);
    if (d) return [d];
  }
  return [ok('BRAKE_SURFACE', 'Braking surface present')];
};

const wheelRotor: RuleFn = (wheel, rotor) => {
  const n = need('ROTOR_MOUNT', [[wheel, 'discMount', 'wheel'], [rotor, 'mount', 'rotor']]);
  if (n) return [n];
  if (wheel.discMount === 'none') return [bad('ROTOR_MOUNT', 'Hub has no disc mount')];
  if (wheel.discMount === rotor.mount) return [ok('ROTOR_MOUNT', rotor.mount)];
  if (wheel.discMount === 'centerlock' && rotor.mount === 'six_bolt') return [cond('ROTOR_MOUNT', '6-bolt rotor on Center Lock hub', ['Center Lock to 6-bolt adapter'])];
  return [bad('ROTOR_MOUNT', 'Center Lock rotor cannot fit a 6-bolt hub')];
};

const singleRotorMount = (who: string) => (m: Specs, _h: Specs, rotor: Specs): Finding[] => {
  if (!String(m.type).startsWith('DISC')) return [bad('ROTOR_SIZE', `A rotor needs a disc brake mount, ${who} has ${m.type}`)];
  if (m.baseRotorMm == null) return [unknown('ROTOR_SIZE', `Missing data: ${who} baseRotorMm`)];
  const max = m.maxRotorMm ?? m.baseRotorMm;
  const d = rotor.diameterMm;
  if (d === m.baseRotorMm) return [ok('ROTOR_SIZE', `${d}mm native`)];
  if (d < m.baseRotorMm) return [bad('ROTOR_SIZE', `${d}mm rotor is below ${who} native ${m.baseRotorMm}mm`)];
  if (d <= max) return [cond('ROTOR_SIZE', `${d}mm rotor on ${m.baseRotorMm}mm mount`, [`+${d - m.baseRotorMm}mm caliper adapter`])];
  return [bad('ROTOR_SIZE', `${d}mm rotor exceeds ${who} max ${max}mm`)];
};
const holderRotor = (mountsPath: string, who: string): RuleFn => bestOfMounts(mountsPath, who, singleRotorMount(who), [['diameterMm', 'rotor']]);

/** Caliper vs rotor: must be a disc caliper, and the (measured) rotor thickness must sit in the caliper's accepted range. */
const brakeRotor: RuleFn = (brake, rotor) => {
  if (!brake.brakeType) return [unknown('ROTOR_BRAKE', 'Missing data: brake.brakeType')];
  if (!DISC_TYPES.has(brake.brakeType)) return [bad('ROTOR_BRAKE', `${brake.brakeType} does not use a rotor`)];
  const t = rotor.currentThicknessMm ?? rotor.thicknessMm;
  const r = brake.rotorThicknessMm;
  if (t == null || r?.min == null || r?.max == null) return [unknown('ROTOR_THICKNESS', 'Missing data: rotor thickness or caliper rotor-thickness range')];
  const label = rotor.currentThicknessMm != null ? `measured ${t}mm` : `${t}mm`;
  if (rotor.minThicknessMm != null && t < rotor.minThicknessMm) return [bad('ROTOR_THICKNESS', `Rotor ${label} is below its wear limit ${rotor.minThicknessMm}mm`)];
  if (t < r.min) return [bad('ROTOR_THICKNESS', `Rotor ${label} is thinner than caliper minimum ${r.min}mm — pistons over-extend`)];
  if (t > r.max) return [bad('ROTOR_THICKNESS', `Rotor ${label} is thicker than caliper maximum ${r.max}mm — pads drag`)];
  return [ok('ROTOR_THICKNESS', `Rotor ${label} within caliper ${r.min}–${r.max}mm`)];
};

// ───────────────────────────── e-bike ─────────────────────────────

const frameDriveUnit: RuleFn = (frame, du) => {
  const n = need('MOTOR_MOUNT', [[du, 'mount', 'drive_unit']]);
  if (n) return [n];
  if (du.mount === 'BB_SHELL_KIT') {
    if (hasMotorMount(frame)) return [bad('MOTOR_MOUNT', 'Conversion kit needs a bottom bracket shell, frame has a motor mount')];
    const m = need('MOTOR_MOUNT', [[frame, 'bbShell.family', 'frame'], [frame, 'bbShell.widthMm', 'frame'], [du, 'bbShellFamily', 'drive_unit'], [du, 'bbShellWidthsMm', 'drive_unit']]);
    if (m) return [m];
    if (frame.bbShell.family !== du.bbShellFamily) return [bad('MOTOR_MOUNT', `Kit fits ${du.bbShellFamily} shells, frame is ${frame.bbShell.family}`)];
    if (!du.bbShellWidthsMm.some((w: number) => eq(w, frame.bbShell.widthMm))) return [bad('MOTOR_MOUNT', `Kit fits ${du.bbShellWidthsMm.join('/')}mm shells, frame is ${frame.bbShell.widthMm}mm`)];
    return [ok('MOTOR_MOUNT', `Conversion kit in ${frame.bbShell.family} ${frame.bbShell.widthMm}mm`), cond('MOTOR_CLEARANCE', 'Kit motor housing must clear chainstays / down-tube on this frame', ['test fit before sale'])];
  }
  if (!frame.motorMount) return [unknown('MOTOR_MOUNT', 'Missing data: frame.motorMount')];
  return frame.motorMount === du.mount ? [ok('MOTOR_MOUNT', du.mount)] : [bad('MOTOR_MOUNT', `Frame mount ${frame.motorMount}, motor ${du.mount}`)];
};

const driveUnitCrank: RuleFn = (du, crank) => {
  const n = need('MOTOR_CRANK', [[du, 'crankInterface', 'drive_unit'], [crank, 'spindleInterface', 'crank']]);
  if (n) return [n];
  return du.crankInterface === crank.spindleInterface ? [ok('MOTOR_CRANK', du.crankInterface)] : [bad('MOTOR_CRANK', `Motor spindle ${du.crankInterface}, crank ${crank.spindleInterface}`)];
};

const electricalMatch = (code: string, a: Specs, aw: string, b: Specs, bw: string): Finding[] => {
  const n = need(code, [[a, 'system', aw], [b, 'system', bw], [a, 'voltage', aw], [b, 'voltage', bw]]);
  if (n) return [n];
  if (a.voltage !== b.voltage) return [bad(code, `${aw} ${a.voltage}V, ${bw} ${b.voltage}V — never mix voltages`)];
  if (a.system === b.system) return [ok(code, `${a.system} ${a.voltage}V`)];
  if (a.system === 'GENERIC' || b.system === 'GENERIC') return [cond(code, `Generic ${bw === 'battery' ? 'battery' : 'component'} on ${a.system === 'GENERIC' ? b.system : a.system} system`, ['matching connector; BMS discharge ≥ controller current; bench test'])];
  return [bad(code, `${a.system} ${aw} with ${b.system} ${bw}`)];
};

/** One maker sells motor and battery as a matched system and publishes no currents. Everything else has to state them. */
const CLOSED_SYSTEMS = new Set(['BOSCH_CLASSIC', 'BOSCH_SMART', 'SHIMANO_STEPS', 'YAMAHA', 'BROSE']);

const driveUnitBattery: RuleFn = (du, bat) => {
  const out = electricalMatch('MOTOR_BATTERY', du, 'drive_unit', bat, 'battery');
  if (du.system === bat.system && CLOSED_SYSTEMS.has(du.system)) return out;
  const n = need('BATTERY_CURRENT', [[du, 'controllerMaxA', 'drive_unit'], [bat, 'maxDischargeA', 'battery']]);
  if (n) out.push(n);
  else if (bat.maxDischargeA < du.controllerMaxA) out.push(bad('BATTERY_CURRENT', `Battery delivers ${bat.maxDischargeA}A, the motor controller draws up to ${du.controllerMaxA}A: the battery will cut out or overheat`));
  return out;
};

const frameBattery: RuleFn = (frame, bat) => {
  const n = need('BATTERY_MOUNT', [[bat, 'mount', 'battery']]);
  if (n) return [n];
  if (bat.mount === 'REAR_RACK') return [cond('BATTERY_MOUNT', 'Rack battery', ['e-bike rated rear rack with rack-battery rail'])];
  if (bat.mount === 'BOTTLE_CAGE') {
    if (frame.downtubeBottleBosses === undefined) return [unknown('BATTERY_MOUNT', 'Missing data: frame.downtubeBottleBosses')];
    return frame.downtubeBottleBosses ? [cond('BATTERY_MOUNT', 'Down-tube battery on bottle bosses', ['check battery length clears the front derailleur/shock; use rivnut reinforcement if bosses are weak'])] : [bad('BATTERY_MOUNT', 'No down-tube bottle bosses for battery cradle')];
  }
  if (!frame.batteryMounts?.length) return [unknown('BATTERY_MOUNT', 'Missing data: frame.batteryMounts')];
  return frame.batteryMounts.includes(bat.mount) ? [ok('BATTERY_MOUNT', bat.mount)] : [bad('BATTERY_MOUNT', `Frame takes ${frame.batteryMounts.join('/')}, battery is ${bat.mount}`)];
};

const driveUnitDisplay: RuleFn = (du, disp) => {
  const n = need('DISPLAY', [[du, 'system', 'drive_unit'], [disp, 'system', 'display']]);
  if (n) return [n];
  if (du.system !== disp.system) return [bad('DISPLAY', `${disp.system} display on ${du.system} motor`)];
  return [ok('DISPLAY', du.system)];
};

// ───────────────────────────── connection graph ─────────────────────────────

export type Connection = { id: string; a: Slot; b: Slot; rule: RuleFn; label: string };

export const CONNECTIONS: Connection[] = [
  { id: 'frame-rear_shock', a: 'frame', b: 'rear_shock', rule: frameShock, label: 'Rear shock' },
  { id: 'frame-bb', a: 'frame', b: 'bottom_bracket', rule: frameBottomBracket, label: 'Bottom bracket shell' },
  { id: 'bb-crank', a: 'bottom_bracket', b: 'crankset', rule: bottomBracketCrank, label: 'Crank spindle' },
  { id: 'frame-crank', a: 'frame', b: 'crankset', rule: frameCrank, label: 'Spindle length vs shell, ring clearance' },
  { id: 'frame-headset', a: 'frame', b: 'headset', rule: frameHeadset, label: 'Head tube cups' },
  { id: 'frame-fork', a: 'frame', b: 'fork', rule: frameFork, label: 'Fork length & travel' },
  { id: 'frame-fork_steerer', a: 'frame', b: 'fork', rule: frameForkSteerer, label: 'Steerer & wheel size' },
  { id: 'fork-headset', a: 'fork', b: 'headset', rule: forkHeadset, label: 'Steerer & crown race' },
  { id: 'fork-stem', a: 'fork', b: 'stem', rule: forkStem, label: 'Stem on steerer' },
  { id: 'stem-handlebar', a: 'stem', b: 'handlebar', rule: stemHandlebar, label: 'Bar clamp' },
  { id: 'handlebar-shifter_rear', a: 'handlebar', b: 'shifter_rear', rule: handlebarControl, label: 'Control clamp' },
  { id: 'handlebar-shifter_front', a: 'handlebar', b: 'shifter_front', rule: handlebarControl, label: 'Control clamp' },
  { id: 'handlebar-brake_lever_front', a: 'handlebar', b: 'brake_lever_front', rule: handlebarControl, label: 'Control clamp' },
  { id: 'handlebar-brake_lever_rear', a: 'handlebar', b: 'brake_lever_rear', rule: handlebarControl, label: 'Control clamp' },
  { id: 'handlebar-dropper_remote', a: 'handlebar', b: 'dropper_remote', rule: handlebarControl, label: 'Dropper remote clamp' },
  { id: 'handlebar-ebike_display', a: 'handlebar', b: 'ebike_display', rule: handlebarDisplay, label: 'Display clamp' },
  { id: 'frame-shifter_rear', a: 'frame', b: 'shifter_rear', rule: frameDowntubeShifter, label: 'Down-tube shifter bosses' },
  { id: 'frame-shifter_front', a: 'frame', b: 'shifter_front', rule: frameDowntubeShifter, label: 'Down-tube shifter bosses' },
  { id: 'frame-seatpost', a: 'frame', b: 'seatpost', rule: frameSeatpost, label: 'Seatpost diameter, insertion, dropper routing' },
  { id: 'seatpost-saddle', a: 'seatpost', b: 'saddle', rule: seatpostSaddle, label: 'Saddle rails' },
  { id: 'seatpost-dropper_remote', a: 'seatpost', b: 'dropper_remote', rule: seatpostRemote, label: 'Dropper actuation' },
  { id: 'frame-wheel_rear', a: 'frame', b: 'wheel_rear', rule: holderWheel('rearAxle', 'wheelBsds', 'frame'), label: 'Rear axle & wheel size' },
  { id: 'frame-wheel_rear_hub', a: 'frame', b: 'wheel_rear', rule: frameRearHub, label: 'Coaster arm' },
  { id: 'frame-wheel_rear_brake', a: 'frame', b: 'wheel_rear', rule: holderWheelBrake('rearBrakeMounts', 'frame'), label: 'Rear wheel can be braked' },
  { id: 'fork-wheel_front', a: 'fork', b: 'wheel_front', rule: holderWheel('axle', 'wheelBsds', 'fork'), label: 'Front axle & wheel size' },
  { id: 'fork-wheel_front_brake', a: 'fork', b: 'wheel_front', rule: holderWheelBrake('brakeMounts', 'fork'), label: 'Front wheel can be braked' },
  { id: 'frame-tire_rear', a: 'frame', b: 'tire_rear', rule: holderTire('frame'), label: 'Rear tyre size & clearance' },
  { id: 'fork-tire_front', a: 'fork', b: 'tire_front', rule: holderTire('fork'), label: 'Front tyre size & clearance' },
  { id: 'wheel_front-tire_front', a: 'wheel_front', b: 'tire_front', rule: wheelTire, label: 'Tyre on rim' },
  { id: 'wheel_rear-tire_rear', a: 'wheel_rear', b: 'tire_rear', rule: wheelTire, label: 'Tyre on rim' },
  { id: 'wheel_rear-cassette', a: 'wheel_rear', b: 'cassette', rule: wheelCassette, label: 'Freehub / cog interface' },
  { id: 'wheel_rear-shifter_rear', a: 'wheel_rear', b: 'shifter_rear', rule: wheelShifter, label: 'Internal hub shifter' },
  { id: 'wheel_rear-rear_derailleur', a: 'wheel_rear', b: 'rear_derailleur', rule: wheelRd, label: 'Derailleur vs hub type' },
  { id: 'cassette-chain', a: 'cassette', b: 'chain', rule: cassetteChain, label: 'Chain width' },
  { id: 'crankset-chain', a: 'crankset', b: 'chain', rule: crankChain, label: 'Chainring width' },
  { id: 'cassette-rear_derailleur', a: 'cassette', b: 'rear_derailleur', rule: cassetteRd, label: 'Derailleur range' },
  { id: 'shifter_rear-rear_derailleur', a: 'shifter_rear', b: 'rear_derailleur', rule: shifterRd, label: 'Rear cable pull' },
  { id: 'shifter_rear-cassette', a: 'shifter_rear', b: 'cassette', rule: shifterCassette, label: 'Shifter speeds' },
  { id: 'frame-rear_derailleur', a: 'frame', b: 'rear_derailleur', rule: frameRd, label: 'Derailleur hanger' },
  { id: 'frame-front_derailleur', a: 'frame', b: 'front_derailleur', rule: frameFd, label: 'Front derailleur mount' },
  { id: 'crankset-front_derailleur', a: 'crankset', b: 'front_derailleur', rule: crankFd, label: 'Front derailleur ring range' },
  { id: 'shifter_front-front_derailleur', a: 'shifter_front', b: 'front_derailleur', rule: shifterFd, label: 'Front cable pull' },
  { id: 'fork-brake_front', a: 'fork', b: 'brake_front', rule: holderBrake('brakeMounts', 'fork'), label: 'Front brake mount' },
  { id: 'frame-brake_rear', a: 'frame', b: 'brake_rear', rule: holderBrake('rearBrakeMounts', 'frame'), label: 'Rear brake mount' },
  { id: 'brake_front-brake_lever_front', a: 'brake_front', b: 'brake_lever_front', rule: brakeLever, label: 'Front brake actuation' },
  { id: 'brake_rear-brake_lever_rear', a: 'brake_rear', b: 'brake_lever_rear', rule: brakeLever, label: 'Rear brake actuation' },
  { id: 'wheel_front-brake_front', a: 'wheel_front', b: 'brake_front', rule: wheelBrake, label: 'Front braking surface' },
  { id: 'wheel_rear-brake_rear', a: 'wheel_rear', b: 'brake_rear', rule: wheelBrake, label: 'Rear braking surface' },
  { id: 'wheel_front-rotor_front', a: 'wheel_front', b: 'rotor_front', rule: wheelRotor, label: 'Front rotor mount' },
  { id: 'wheel_rear-rotor_rear', a: 'wheel_rear', b: 'rotor_rear', rule: wheelRotor, label: 'Rear rotor mount' },
  { id: 'fork-rotor_front', a: 'fork', b: 'rotor_front', rule: holderRotor('brakeMounts', 'fork'), label: 'Front rotor size' },
  { id: 'frame-rotor_rear', a: 'frame', b: 'rotor_rear', rule: holderRotor('rearBrakeMounts', 'frame'), label: 'Rear rotor size' },
  { id: 'brake_front-rotor_front', a: 'brake_front', b: 'rotor_front', rule: brakeRotor, label: 'Front caliper vs rotor' },
  { id: 'brake_rear-rotor_rear', a: 'brake_rear', b: 'rotor_rear', rule: brakeRotor, label: 'Rear caliper vs rotor' },
  { id: 'frame-drive_unit', a: 'frame', b: 'drive_unit', rule: frameDriveUnit, label: 'Motor mount' },
  { id: 'drive_unit-crankset', a: 'drive_unit', b: 'crankset', rule: driveUnitCrank, label: 'Motor crank spindle' },
  { id: 'drive_unit-battery', a: 'drive_unit', b: 'battery', rule: driveUnitBattery, label: 'Motor ↔ battery' },
  { id: 'frame-battery', a: 'frame', b: 'battery', rule: frameBattery, label: 'Battery mount' },
  { id: 'drive_unit-ebike_display', a: 'drive_unit', b: 'ebike_display', rule: driveUnitDisplay, label: 'Motor ↔ display' },
];

/** Bump whenever rule logic changes; stored compat edges with an older version are rebuilt. */
export const RULES_VERSION = 9;
