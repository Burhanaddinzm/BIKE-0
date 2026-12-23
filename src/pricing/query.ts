import type { PartType } from '../domain/partTypes.js';

/**
 * Turns a catalog part into a shop search, plus the test a result must pass before its price counts.
 * Search engines return neighbours (pads for that caliper, a groupset with that derailleur, the next model up),
 * so an average is only as good as this filter. When in doubt a result is left out.
 */
export type PricedPart = { partType: PartType; brand: string; model: string; modelCode?: string | null; specs: Record<string, any> };
export type PriceQuery = {
  q: string;
  /** exact: this part number. similar: parts of the same kind and size, because the part has no number of its own. */
  basis: 'exact' | 'similar';
  /** True when the title is this part. */
  matches: (title: string) => boolean;
  /** True when it also names the variant (11-32, 68x122.5, 8R). Preferred when enough shops do. */
  prefers?: (title: string) => boolean;
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Lower case, plain quotes and ×, no spaces around x: `29" × 2.25"` → `29x2.25`. */
export const normTitle = (t: string) =>
  t.toLowerCase().replace(/[×✕]/g, 'x').replace(/["″”“']/g, '').replace(/[–—]/g, '-').replace(/(\d)\s*x\s*(\d)/g, '$1x$2').replace(/(\d)[\s-]*(?:speed|spd)\b/g, '$1-speed').replace(/\s+/g, ' ').trim();

/** Whole words, or whole numbers with an optional unit: 27.2 matches 27.2mm but not 127.2 or 27.25. */
const has = (t: string, term: string) => new RegExp(`(?<![a-z0-9]|\\d\\.)${esc(term)}(?:s|t|mm)?(?![a-z0-9]|\\.\\d)`).test(t);
const any = (t: string, terms: string[]) => terms.some((x) => has(t, x));

const NOUN: Record<PartType, string[]> = {
  frame: ['frame', 'frameset'], fork: ['fork'], headset: ['headset'], stem: ['stem'], handlebar: ['handlebar', 'handle bar', 'bar'],
  seatpost: ['seatpost', 'seat post'], saddle: ['saddle', 'seat'], bottom_bracket: ['bottom bracket', 'bb'],
  crankset: ['crankset', 'crank', 'chainset'], chain: ['chain'], cassette: ['cassette', 'freewheel', 'sprocket', 'cog'],
  rear_derailleur: ['derailleur', 'mech'], front_derailleur: ['derailleur', 'mech'], shifter: ['shifter', 'shift lever', 'gear lever'],
  integrated_lever: ['shifter', 'lever', 'sti', 'ez-fire', 'ez fire'], brake_lever: ['lever'], brake: ['brake', 'caliper'],
  rotor: ['rotor', 'disc', 'disk'], wheel: ['wheel'], tire: ['tire', 'tyre'], dropper_remote: ['remote', 'lever'],
  drive_unit: ['motor', 'mid-drive', 'mid drive', 'kit'], battery: ['battery'], ebike_display: ['display'], rear_shock: ['shock'],
} as Record<PartType, string[]>;

/** Never the part itself: consumables, spares, bundles, second-hand. Skipped when the part's own name has the word. */
const NOT_THE_PART = [
  'pad', 'bleed', 'hose', 'screw', 'bolt', 'spring', 'jockey', 'pulley', 'hanger', 'cover', 'protector', 'guard', 'sticker', 'decal', 'manual',
  'tool', 'remover', 'puller', 'extractor', 'bag', 'phone mount', 'holder', 'replacement for', 'spare part',
  'small part', 'lockring', 'inner tube', 'tube', 'groupset', 'group set', 'set', 'kit', 'pair', 'bundle', 'lot of', 'combo', 'wheelset', '2 pack', '2pcs', '2 pcs',
  'used', 'refurbished', 'pre-owned', 'preowned', 'second hand', 'second-hand', 'for parts', 'toy', 'kids',
];
/** "Pads for Shimano" is not a Shimano part, but "KMC chain for Shimano" is a KMC one. */
const FITS_BRAND = ['compatible with', 'for shimano', 'for sram', 'fits shimano', 'fits sram'];
/** Words that turn a result into the other half of the same product family. */
const WRONG_HALF: Partial<Record<PartType, string[]>> = {
  brake: ['lever'], brake_lever: ['caliper', 'shifter'], shifter: ['derailleur'], rear_derailleur: ['front', 'shifter'], front_derailleur: ['rear', 'shifter'],
  handlebar: ['stem', 'tape', 'grip', 'end', 'end plug'], stem: ['handlebar', 'cap', 'riser', 'extender', 'valve'], seatpost: ['clamp', 'shim', 'saddle', 'dropper'],
  saddle: ['seatpost', 'seat post', 'clamp'], wheel: ['tire', 'tyre', 'training'], tire: ['liner', 'lever', 'sealant', 'wheel'], fork: ['boot', 'seal', 'oil'],
  crankset: ['bottom bracket', 'crank arm', 'arm only'], headset: ['spacer', 'stem', 'press', 'bearing only'], rotor: ['caliper', 'adapter'], frame: ['pump', 'lock'],
  chain: ['chain link', 'missinglink', 'connector', 'cleaner', 'lube', 'cassette', 'checker', 'whip'], cassette: ['chain'], battery: ['charger'],
};
/** Other component part numbers in the title mean a bundle: "BL-MT200 / BR-MT200". */
const CODE = /(?<![a-z0-9])(?:rd|fd|fc|cs|cn|sl|st|br|bl|bb|rt|sm|mf|hd|md)-?[a-z]{1,2}\d{2,4}/g;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "36/22" and "36-22", "v-brake" and "v brake". */
const spellings = (w: string) => [...new Set([w, w.replace(/\//g, '-'), w.replace(/(\d)-(?=\d)/g, '$1/'), ...(/\d/.test(w) ? [] : [w.replace(/-/g, ' ')])])];
const loose = (code: string) => esc(code.toLowerCase()).replace(/\\?[-\s]+/g, '[-\\s]*');
const codeRe = (code: string) => new RegExp(`(?<![a-z0-9])${loose(code)}(?![a-z0-9]|\\.\\d)`);

const clean = (part: PricedPart) => {
  const own = normTitle(`${part.brand} ${part.model} ${part.modelCode ?? ''}`);
  const banned = [...NOT_THE_PART, ...(/^(shimano|sram)$/i.test(part.brand) ? FITS_BRAND : []), ...(WRONG_HALF[part.partType] ?? [])].filter((w) => !has(own, w) && !(NOUN[part.partType] ?? []).includes(w));
  return (t: string) => !any(t, banned);
};

const exactQuery = (part: PricedPart, code: string): PriceQuery => {
  const [head = code, ...rest] = code.split(/\s+/);
  // RD-M3000-SGS → RD-M3000: shops often drop the variant. The variant is preferred, not required.
  const core = head.match(/^[A-Za-z]{2}-[A-Za-z]{0,2}\d{2,4}[A-Za-z]?(?=-|$)/)?.[0] ?? head;
  const short = core.match(/^[A-Za-z]{2}-(.{4,})$/)?.[1]; // "Shimano Altus M310 rear derailleur"
  const brand = normTitle(part.brand);
  const nouns = NOUN[part.partType];
  const ok = clean(part);
  const variant = [head.slice(core.length).replace(/^-/, ''), ...rest].filter(Boolean);
  return {
    q: `${part.brand} ${code}${squash(core).length < 6 ? ` ${nouns[0]}` : ''}`,
    basis: 'exact',
    matches: (title) => {
      const t = normTitle(title);
      if (!ok(t)) return false;
      if ((t.match(CODE) ?? []).some((c) => !squash(c).startsWith(squash(core)) && !squash(core).startsWith(squash(c)))) return false;
      if (codeRe(core).test(t)) return squash(core).length >= 6 || (has(t, brand) && any(t, nouns));
      return !!short && codeRe(short).test(t) && has(t, brand) && any(t, nouns);
    },
    ...(variant.length ? { prefers: (title: string) => { const t = normTitle(title); return variant.every((v) => any(t, spellings(v.toLowerCase()))); } } : {}),
  };
};

const INCH: Record<number, string[]> = { 559: ['26'], 584: ['27.5', '650b'], 622: ['29', '700c', '700'], 630: ['27'] };
const TIRE_INCHES = [1.25, 1.5, 1.75, 1.9, 1.95, 2, 2.1, 2.125, 2.2, 2.25, 2.3, 2.35, 2.4, 2.5, 2.6];

/** Words that make a no-name part what it is. */
const KEY_WORDS = ['v-brake', 'friction', 'single-speed', 'track', 'flip-flop', 'dual-pivot', 'single-pivot', 'dropper', 'external', 'coaster', 'quill'];

/** Parts known by a name: "XCT30 HLO 29" coil, lockout" → search "XCT30 HLO 29 coil", require SR Suntour, XCT30 and the size. */
const named = (p: PricedPart): { q: string; need: string[][]; avoid?: string[] } | null => {
  const text = normTitle(p.model.replace(/\([^)]*\)/g, ' ').split(',')[0]!.replace(/ as fitted.*/i, ''));
  const words = text.split(' ').filter(Boolean);
  if (!words.length) return null;
  const noun = NOUN[p.partType];
  const branded = p.brand !== 'Generic';
  const side = p.partType === 'front_derailleur' ? 'front' : p.partType === 'rear_derailleur' ? 'rear' : null;
  const code = words.find((w) => /^[a-z]+-?\d+[a-z]*$/.test(w));
  const ranges = p.partType === 'brake' ? [] : words.filter((w) => /^\d\d[-/]\d\d/.test(w) || (!branded && /^\d\d+[a-z]{1,2}$/.test(w)));
  const wheel = p.partType === 'fork' ? words.filter((w) => ['26', '27.5', '29', '700c'].includes(w)).slice(0, 1) : [];
  const keys = branded ? [] : KEY_WORDS.filter((k) => any(normTitle(p.model), spellings(k)));
  const tail = any(text, noun) ? '' : ` ${noun[0]}`;
  return {
    q: `${branded ? `${p.brand} ` : ''}${text}${side && !has(text, side) ? ` ${side}` : ''}${tail}`,
    need: [noun, ...(side ? [[side]] : []), ...(branded ? [[normTitle(p.brand).split(' ').at(-1)!], [code ?? words[0]!]] : []), ...[...ranges, ...wheel, ...keys].map(spellings)],
  };
};

/** Search words and required words for parts described by size instead of a number. Each group needs one hit. */
const similarTerms = (p: PricedPart): { q: string; need: string[][]; avoid?: string[] } | null => {
  const s = p.specs ?? {};
  const noun = NOUN[p.partType];
  const mm = (v: unknown) => (typeof v === 'number' ? String(v) : undefined);
  switch (p.partType) {
    case 'seatpost': { const d = mm(s.diameterMm) ?? p.model.match(/\d\d\.\d/)?.[0]; if (!d) return null;
      const dropper = /dropper/i.test(p.model);
      return { q: `${d}mm ${dropper ? 'dropper ' : ''}bike seatpost`, need: [noun, [d, `${d}mm`], ...(dropper ? [['dropper']] : [])], avoid: dropper ? [] : ['carbon'] }; }
    case 'saddle': return { q: 'bike saddle steel rails', need: [noun, ['bike', 'bicycle', 'mtb', 'cycling', 'road']], avoid: ['carbon'] };
    case 'handlebar': case 'stem': {
      const clamp = p.model.match(/(25\.4|31\.8)(?!.*(25\.4|31\.8))/)?.[1]; if (!clamp) return null;
      const kind = p.partType === 'stem' ? (/quill/i.test(p.model) ? ['quill'] : null) : (p.model.match(/flat|riser|drop|cruiser/i) ?? ['flat']).map((x) => x.toLowerCase());
      return { q: `${kind?.[0] ?? ''} ${p.partType === 'stem' ? 'bike stem' : 'handlebar'} ${clamp}mm`.trim(), need: [noun, [clamp, `${clamp}mm`], ...(kind ? [kind] : [])], avoid: ['carbon', ...(p.partType === 'stem' && !kind ? ['quill'] : [])] };
    }
    case 'headset': {
      const cups = [...new Set((p.model.match(/\b(ZS|EC|IS)\d\d/g) ?? []).map((x) => x.toLowerCase()))];
      if (cups.length) return { q: `${cups.join(' ')} bike headset${/threaded/i.test(p.model) && !/threadless/i.test(p.model) ? ' threaded' : ''}`, need: [noun, ...cups.map((c) => [c])] };
      return { q: '1 inch threaded headset', need: [noun, ['threaded'], ['1', '1in', '1 inch']] };
    }
    case 'rotor': { const d = p.model.match(/\b(1[4-9]\d|20\d)mm/)?.[1]; if (!d) return null;
      const cl = /center ?lock/i.test(p.model);
      return { q: `${d}mm ${cl ? 'center lock' : '6 bolt'} disc brake rotor`, need: [['rotor'], [d, `${d}mm`], cl ? ['center lock', 'centerlock', 'centre lock', 'centrelock'] : ['6 bolt', '6-bolt', 'six bolt', 'is']] }; }
    case 'tire': { const w = Number(s.widthMm), b = Number(s.bsd); if (!INCH[b] || !w) return null;
      const inches = TIRE_INCHES.filter((i) => Math.abs(i * 25.4 - w) <= 1.6).map(String);
      const dia = INCH[b]!;
      const wide = b !== 622 || w >= 45;
      const sizes = [`${w}-${b}`, ...(b === 622 && w < 50 ? [`700x${w}c`, `700x${w}`, `700cx${w}`] : []), ...(b === 630 ? ['27x1-1/4', '27x1 1/4', '27x1.25'] : []),
        ...(wide ? inches.flatMap((i) => [`${dia[0]}x${i}`, `${dia[0]}x${Number(i).toFixed(2)}`, `${dia[0]}x${Number(i).toFixed(1)}`]) : [])];
      return { q: wide && inches[0] ? `${dia[0]}x${inches[Math.floor((inches.length - 1) / 2)]} bike tire` : `700x${w}c bike tire`, need: [noun, [...new Set(sizes)]], avoid: ['tubular'] }; }
    case 'wheel': { const dia = INCH[Number(s.bsd)]; if (!dia || p.brand !== 'Generic' || /flip-flop|coaster/i.test(p.model)) return named(p);
      const thru = s.axle?.kind === 'thru';
      const front = s.position === 'front', disc = s.brakeSurface === 'disc';
      const size = Number(s.bsd) === 622 && /700c/i.test(p.model) ? ['700c', '700'] : Number(s.bsd) === 622 ? ['29', '29er', '29in'] : dia.flatMap((d) => [d, `${d}in`]);
      return { q: `${size[0]} ${front ? 'front' : 'rear'} bike wheel ${disc ? 'disc' : 'rim brake'}${thru ? ' thru axle' : ''}`, need: [noun, size, ...(thru ? [['thru', 'thru-axle', '12x100', '12x142']] : []), [front ? 'front' : 'rear'], ...(disc ? [['disc', 'disk']] : [])], avoid: [front ? 'rear' : 'front', ...(disc ? [] : ['disc', 'disk']), 'carbon'] }; }
    default: return named(p);
  }
};

/** Null: the part has no name or size a shop could list (a "1990s steel MTB frame"), so no estimate is attempted. */
export const priceQuery = (part: PricedPart): PriceQuery | null => {
  if (part.brand === 'Archetype') return null;
  const code = part.modelCode ?? part.model.match(/\b[A-Z]{2}-[A-Z]{1,2}\d{2,4}\b/)?.[0];
  if (code) return exactQuery(part, code);
  const t = similarTerms(part);
  if (!t) return null;
  const ok = clean(part);
  return { q: t.q, basis: 'similar', matches: (title) => { const x = normTitle(title); return ok(x) && !any(x, t.avoid ?? []) && t.need.every((g) => any(x, g)); } };
};
