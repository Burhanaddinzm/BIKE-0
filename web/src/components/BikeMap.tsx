import { label } from '../lib/api';
import type { Verdict } from './ui';

/**
 * Side-view bike drawn as a graph (the Bike[0] mark, made functional): every build slot is a node
 * placed where that part lives on a real bike, coloured by the worst verdict of the checks touching it.
 */
const P: Record<string, [number, number]> = {
  rear_shock: [330, 255], wheel_rear: [200, 330], tire_rear: [82, 330], cassette: [224, 346], rear_derailleur: [214, 392], rotor_rear: [176, 350], brake_rear: [236, 222],
  frame: [430, 232], seatpost: [322, 168], saddle: [300, 118], dropper_remote: [498, 70],
  bottom_bracket: [372, 338], crankset: [396, 374], chain: [292, 368], front_derailleur: [352, 294], drive_unit: [404, 316], battery: [462, 284],
  headset: [548, 190], fork: [580, 272], stem: [556, 146], handlebar: [590, 116], ebike_display: [560, 86],
  shifter_rear: [626, 104], shifter_front: [530, 106], brake_lever_front: [656, 124], brake_lever_rear: [508, 132],
  wheel_front: [610, 330], tire_front: [728, 330], brake_front: [604, 214], rotor_front: [634, 350],
};
/** Names written under their dot: above it they would cover the wheel hubs and the chainstay parts. */
const LABEL_BELOW = new Set(['rotor_rear', 'rotor_front', 'cassette', 'rear_derailleur', 'chain', 'crankset']);
const VERDICT_WORDS: Record<string, string> = { compatible: 'fits', conditional: 'fits with kit', unknown: 'data missing', incompatible: 'does not fit', none: 'filled, nothing to check it against yet' };
const OPTIONAL_UNLESS_USED = new Set(['dropper_remote', 'drive_unit', 'battery', 'ebike_display', 'rotor_front', 'rotor_rear', 'front_derailleur', 'shifter_front', 'rear_derailleur', 'shifter_rear', 'rear_shock']);

type Props = {
  filled: Set<string>;
  required: Set<string>;
  verdicts: Record<string, Verdict | undefined>;
  selected?: string | null;
  onSelect?: (slot: string) => void;
};

export const BikeMap = ({ filled, required, verdicts, selected, onSelect }: Props) => {
  const visible = Object.keys(P).filter((s) => filled.has(s) || required.has(s) || !OPTIONAL_UNLESS_USED.has(s));
  return (
    <figure className="bikemap">
      <svg viewBox="50 46 720 412" role="group" aria-label="Build slots on a bike diagram">
        <g className="bm-outline" aria-hidden>
          <circle cx="200" cy="330" r="118" />
          <circle cx="610" cy="330" r="118" />
          <circle cx="200" cy="330" r="104" className="bm-rim" />
          <circle cx="610" cy="330" r="104" className="bm-rim" />
          <path d="M372 338 L322 168 L548 176 L556 214 Z" />
          <path d="M372 338 L200 330 L322 168" />
          <path d="M556 214 L610 330" />
          <path d="M548 176 L556 146 L590 116" />
          <path d="M322 168 L300 118" />
          <path d="M268 112 h64" className="bm-saddle" />
          <path d="M372 338 L224 346" className="bm-chain" />
        </g>
        {visible.map((slot) => {
          const [x, y] = P[slot]!;
          const isFilled = filled.has(slot);
          const v = verdicts[slot];
          const state = isFilled ? v ?? 'filled' : required.has(slot) ? 'missing' : 'empty';
          const isSel = selected === slot;
          return (
            <g
              key={slot}
              className={`bm-node bm-${state}${isSel ? ' bm-selected' : ''}`}
              transform={`translate(${x} ${y})`}
              tabIndex={onSelect ? 0 : -1}
              role={onSelect ? 'button' : undefined}
              aria-label={`${label(slot)}: ${isFilled ? VERDICT_WORDS[v ?? 'none'] : required.has(slot) ? 'still needed' : 'empty'}`}
              onClick={() => onSelect?.(slot)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(slot); } }}
            >
              <circle r={20} className="bm-hit" />
              <circle r={isSel ? 13 : 10} className="bm-dot" />
              {isSel && <circle r={19} className="bm-ring" />}
              <text y={LABEL_BELOW.has(slot) ? (isSel ? 31 : 24) : -17} className="bm-label">{label(slot)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="bm-legend">
        <span><i className="lg lg-compatible" />Fits</span>
        <span><i className="lg lg-conditional" />Fits with kit</span>
        <span><i className="lg lg-unknown" />Data missing</span>
        <span><i className="lg lg-incompatible" />Does not fit</span>
        <span><i className="lg lg-missing" />Required, empty</span>
        {visible.some((slot) => filled.has(slot) && !verdicts[slot]) && <span><i className="lg lg-filled" />Filled, nothing to compare yet</span>}
      </figcaption>
    </figure>
  );
};

/** Worst verdict per slot from a build report's connection and rule results. */
export const slotVerdicts = (checks: { slots: string[]; verdict: Verdict; applies?: boolean }[], filled: Set<string>) => {
  const order: Verdict[] = ['compatible', 'conditional', 'unknown', 'incompatible'];
  const out: Record<string, Verdict> = {};
  for (const c of checks) {
    if (c.applies === false) continue; // nothing was compared
    for (const s of c.slots) {
      if (!filled.has(s)) continue;
      if (!out[s] || order.indexOf(c.verdict) > order.indexOf(out[s]!)) out[s] = c.verdict;
    }
  }
  return out;
};
