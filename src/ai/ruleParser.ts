import type { PartType, Specs } from '../domain/partTypes.js';

/**
 * Deterministic first pass. Free, offline, explainable. Extracts what can be read with certainty
 * from a listing title / label / intake note. The LLM only fills what this cannot.
 */
export type ParsedField = { path: string; value: unknown; confidence: number; evidence: string };
export type ParseResult = {
  partType?: { value: PartType; confidence: number; evidence: string };
  brand?: { value: string; confidence: number };
  modelCode?: string;
  series?: string;
  fields: ParsedField[];
  /** Typos and trade slang rewritten before parsing, e.g. "derailer → derailleur". */
  corrections?: string[];
};

const BRANDS = [
  'Shimano', 'SRAM', 'Campagnolo', 'microSHIFT', 'SunRace', 'KMC', 'Tektro', 'Avid', 'Hayes', 'Magura', 'TRP', 'Clarks', 'Promax',
  'RockShox', 'Fox', 'SR Suntour', 'Suntour', 'Mavic', 'DT Swiss', 'Alexrims', 'WTB', 'Schwalbe', 'Continental', 'Maxxis', 'Kenda',
  'CST', 'Michelin', 'Vittoria', 'Truvativ', 'FSA', 'Prowheel', 'Race Face', 'Ritchey', 'Kalloy', 'Uno', 'Selle Italia', 'Velo',
  'Bontrager', 'Giant', 'Trek', 'Specialized', 'Cannondale', 'Decathlon', 'Btwin', 'Rockrider', 'Merida', 'Cube', 'Kross', 'Romet',
  'ZTTO', 'Deckas', 'Litepro', 'LTWOO', 'Box', 'Sensah', 'Jagwire', 'Zoom', 'Neco', 'Tange', 'Stronglight', 'Sugino', 'Miche', 'Novatec',
];

/** Brand names that are also ordinary words ("original box", "giant savings"): only matched when capitalised. */
const WORD_BRANDS = new Set(['Box', 'Velo', 'Zoom', 'Uno', 'Giant', 'Fox', 'Cube', 'Trek', 'Neco', 'Kross', 'Merida', 'Tange']);

/**
 * The part a listing is about is the FIRST part noun in it ("disc brake … 160mm rotor" is a brake,
 * "160mm rotor for disc brake" is a rotor). Ties at the same position go to the earlier entry,
 * so more specific phrases come first.
 */
const TYPE_KEYWORDS: [RegExp, PartType][] = [
  [/\bdropper (lever|remote)\b/i, 'dropper_remote'],
  [/\b(rear shock|shock absorber|air shock|coil shock|monarch|super deluxe|deluxe (select|ultimate)|float (dps|dpx2|x2|x)|dpx2|dhx2?|vivid|raidon|unair|edge plus)\b/i, 'rear_shock'],
  [/\b(display|bafang dpc|c961|kd\d{2,3})\b/i, 'ebike_display'],
  [/\b(battery|akku|\d{3,4}\s?wh)\b/i, 'battery'],
  [/\b(mid[- ]?drive|bbs0?[12]|bbshd|tsdz\d?|drive unit|e-?bike motor)\b/i, 'drive_unit'],
  [/\bhub motor\b/i, 'wheel'],
  [/\bdropper\b/i, 'seatpost'],
  [/\b(sti|brifters?|dual[- ]control|shift(?:er)?[\/ -]brake lever|ergopower|double ?tap)\b/i, 'integrated_lever'],
  [/\brear (derailleur|mech)\b|\brd\b/i, 'rear_derailleur'],
  [/\bfront (derailleur|mech)\b|\bfd\b/i, 'front_derailleur'],
  [/\b(?:(?:v-?|disc |hydraulic |mechanical )?brake levers?)\b/i, 'brake_lever'],
  [/\b(disc brake rotors?|disc rotors?|rotors?|brake discs?)\b/i, 'rotor'],
  [/\b(bottom bracket|bb cups?|cartridge bb)\b/i, 'bottom_bracket'],
  [/\b(cranks?(set)?|chainset)\b/i, 'crankset'],
  [/\b(cassette|freewheel|sprockets?)\b/i, 'cassette'],
  [/\bchain\b(?!\s?(rings?|guard|stay|line|tool|checker|keeper|catcher|device))/i, 'chain'],
  [/\b(shifters?|trigger|grip ?shift|thumb ?shifter|shift lever)\b/i, 'shifter'],
  [/\b(v-?brakes?|calipers?|cantilevers?|disc brakes?|brake set|brake caliper|rim brakes?)\b/i, 'brake'],
  [/\b(tyres?|tires?)\b(?!\s?(levers?|pumps?|boots?|patch(es)?|sealant|plugs?|inserts?|pressure))/i, 'tire'],
  [/\b(wheel|wheelset|rim)\b(?!\s?(brakes?|tape|strip|magnet|reflector))/i, 'wheel'],
  [/\bfork\b/i, 'fork'],
  [/\bshock\b(?!\s?(fork|pump))/i, 'rear_shock'],
  [/\bheadset\b/i, 'headset'],
  [/\bstem\b/i, 'stem'],
  [/\b(handlebars?|drop bar|riser bar|flat bar|bars?)\b(?!\s?(clamp|ends?|tape|grips?|bore|bag|mount))/i, 'handlebar'],
  [/\b(seat ?post|seatpin)\b/i, 'seatpost'],
  [/\bsaddles?\b/i, 'saddle'],
  [/\bframe(set)?\b/i, 'frame'],
];

/** Shimano part-number prefixes. */
const SHIMANO_PREFIX: Record<string, PartType> = {
  RD: 'rear_derailleur', FD: 'front_derailleur', FC: 'crankset', BB: 'bottom_bracket', CS: 'cassette', CN: 'chain',
  SL: 'shifter', ST: 'integrated_lever', BR: 'brake', BL: 'brake_lever', WH: 'wheel', 'SM-RT': 'rotor', RT: 'rotor',
};

/** Shimano series → group, speeds, rear actuation. Series-level knowledge: reviewer still confirms. */
const SHIMANO_SERIES: Record<string, { group: string; speeds: number; rd: string; fd?: string }> = {
  TY300: { group: 'Tourney', speeds: 7, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  TX800: { group: 'Tourney', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M310: { group: 'Altus', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M315: { group: 'Altus', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M370: { group: 'Altus', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M2000: { group: 'Altus', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M360: { group: 'Acera', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M390: { group: 'Acera', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M3000: { group: 'Acera', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M430: { group: 'Alivio', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M4000: { group: 'Alivio', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M590: { group: 'Deore', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M591: { group: 'Deore', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M771: { group: 'Deore XT', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M772: { group: 'Deore XT', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M773: { group: 'Deore XT', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M592: { group: 'Deore', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M660: { group: 'SLX', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M770: { group: 'Deore XT', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  M610: { group: 'Deore', speeds: 10, rd: 'SHIMANO_MTB_10', fd: 'SHIMANO_MTB_10' },
  M6000: { group: 'Deore', speeds: 10, rd: 'SHIMANO_MTB_10', fd: 'SHIMANO_MTB_10' },
  M670: { group: 'SLX', speeds: 10, rd: 'SHIMANO_MTB_10', fd: 'SHIMANO_MTB_10' },
  M780: { group: 'Deore XT', speeds: 10, rd: 'SHIMANO_MTB_10', fd: 'SHIMANO_MTB_10' },
  M5100: { group: 'Deore', speeds: 11, rd: 'SHIMANO_MTB_11' },
  M7000: { group: 'SLX', speeds: 11, rd: 'SHIMANO_MTB_11', fd: 'SHIMANO_MTB_11' },
  M8000: { group: 'Deore XT', speeds: 11, rd: 'SHIMANO_MTB_11', fd: 'SHIMANO_MTB_11' },
  M6100: { group: 'Deore', speeds: 12, rd: 'SHIMANO_MTB_12' },
  M7100: { group: 'SLX', speeds: 12, rd: 'SHIMANO_MTB_12' },
  M8100: { group: 'Deore XT', speeds: 12, rd: 'SHIMANO_MTB_12' },
  '2400': { group: 'Claris', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  R2000: { group: 'Claris', speeds: 8, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '3500': { group: 'Sora', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  R3000: { group: 'Sora', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '4600': { group: 'Tiagra', speeds: 10, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '4700': { group: 'Tiagra', speeds: 10, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  '5700': { group: '105', speeds: 10, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '5800': { group: '105', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  R7000: { group: '105', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  '6700': { group: 'Ultegra', speeds: 10, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '6800': { group: 'Ultegra', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  R8000: { group: 'Ultegra', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  '5600': { group: '105', speeds: 10, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  '6600': { group: 'Ultegra', speeds: 10, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  R9000: { group: 'Dura-Ace', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  '9000': { group: 'Dura-Ace', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  R9100: { group: 'Dura-Ace', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  A070: { group: 'Tourney', speeds: 7, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_ROAD_LEGACY' },
  M2010: { group: 'Altus', speeds: 9, rd: 'SHIMANO_LEGACY', fd: 'SHIMANO_MTB_LEGACY' },
  RX400: { group: 'GRX', speeds: 10, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  RX600: { group: 'GRX', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  RX810: { group: 'GRX', speeds: 11, rd: 'SHIMANO_ROAD_11', fd: 'SHIMANO_ROAD_11' },
  RX812: { group: 'GRX', speeds: 11, rd: 'SHIMANO_ROAD_11' },
  U4000: { group: 'CUES', speeds: 9, rd: 'SHIMANO_LINKGLIDE' },
  U6000: { group: 'CUES', speeds: 10, rd: 'SHIMANO_LINKGLIDE' },
  U8000: { group: 'CUES', speeds: 11, rd: 'SHIMANO_LINKGLIDE' },
  M5130: { group: 'Deore LinkGlide', speeds: 11, rd: 'SHIMANO_LINKGLIDE' },
  M8130: { group: 'XT LinkGlide', speeds: 11, rd: 'SHIMANO_LINKGLIDE' },
};

/** Non-Shimano drivetrain families: group keyword → rear pull family (+ speeds when the group implies one). */
/** needsBrand: the group name is an ordinary word ("red", "force") or a common code, so only trust it when the brand is named. */
const OTHER_GROUPS: { re: RegExp; brand: string; rd: string; speeds?: number; conf: number; note: string; needsBrand?: boolean }[] = [
  { re: /\b(sx|nx|gx|x01|xx1)\s?eagle\b|\beagle\b/i, brand: 'SRAM', rd: 'SRAM_1_1', speeds: 12, conf: 0.8, note: 'SRAM Eagle (1:1)' },
  { re: /\b(x[3-9]|x0|sx|nx|gx|x01|xx1)\b/i, brand: 'SRAM', rd: 'SRAM_1_1', conf: 0.75, note: 'SRAM MTB (1:1)' },
  { re: /\b(apex|rival|force|red)\b(?!.*\b(axs|etap)\b)/i, brand: 'SRAM', rd: 'SRAM_EXACT_ROAD', conf: 0.7, note: 'SRAM road mechanical (Exact Actuation)', needsBrand: true },
  { re: /\badvent\s?x\b/i, brand: 'microSHIFT', rd: 'MICROSHIFT_ADVENT_X', speeds: 10, conf: 0.85, note: 'microSHIFT Advent X' },
  { re: /\badvent\b/i, brand: 'microSHIFT', rd: 'MICROSHIFT_ADVENT', speeds: 9, conf: 0.85, note: 'microSHIFT Advent' },
  { re: /\bacolyte\b/i, brand: 'microSHIFT', rd: 'MICROSHIFT_ACOLYTE', speeds: 8, conf: 0.85, note: 'microSHIFT Acolyte' },
  { re: /\b(r8|r9|r10|mezzo|marvo|xle)\b/i, brand: 'microSHIFT', rd: 'SHIMANO_LEGACY', conf: 0.6, note: 'microSHIFT Shimano-compatible line', needsBrand: true },
];

const IGH: { re: RegExp; act: string; gears: number }[] = [
  { re: /\bnexus\s?3\b/i, act: 'SHIMANO_NEXUS_3', gears: 3 }, { re: /\bnexus\s?7\b/i, act: 'SHIMANO_NEXUS_7', gears: 7 },
  { re: /\b(nexus|alfine)\s?8\b/i, act: 'SHIMANO_NEXUS_8', gears: 8 }, { re: /\balfine\s?11\b/i, act: 'SHIMANO_ALFINE_11', gears: 11 },
  { re: /\bsturmey.*\b(aw|3[- ]?speed|s-?rf3)\b/i, act: 'STURMEY_3', gears: 3 }, { re: /\bsturmey.*\b5[- ]?speed\b/i, act: 'STURMEY_5', gears: 5 },
  { re: /\brohloff\b/i, act: 'ROHLOFF_14', gears: 14 }, { re: /\b(i-?motion|spectro)\s?3\b/i, act: 'SRAM_IMOTION_3', gears: 3 },
];

const BSD_BY_NAME: [RegExp, number, number][] = [
  [/\b700\s?c\b|\b700\s?x\s?\d{2}|\b28["”]|\b29(er|["”])/i, 622, 0.9],
  [/\b29\b(?!\s?(mm|t\b|teeth))/i, 622, 0.75], // only consulted for wheels, tyres, forks and frames
  [/\b(28|29)\s?(inch|in\b|″|'')/i, 622, 0.85],
  [/\b(650\s?b|27\.5)\b/i, 584, 0.9],
  [/\b27["”]|\b27\s?(inch|in\b)|\b27\s?x\s?1\b/i, 630, 0.8],
  [/\b26["”]|\b26\s?x\s?\d|\b26\s?(inch|in\b)/i, 559, 0.85],
  [/\b26\b(?!\s?(mm|t\b|teeth))/i, 559, 0.75],
  [/\b650\s?c\b/i, 571, 0.9],
  [/\b24["”]|\b24\s?x\s?\d|\b24\s?(inch|in\b)/i, 507, 0.8],
  [/\b20["”]|\b20\s?x\s?\d|\b20\s?(inch|in\b)/i, 406, 0.7],
];

/** Inch tyre widths → the ETRTO width printed on the sidewall. Unlisted inch sizes are approximated with low confidence. */
const INCH_TYRE_MM: Record<string, number> = {
  '1': 25, '1.25': 32, '1.375': 37, '1.5': 40, '1.75': 47, '1.95': 50, '2': 50, '2.1': 54, '2.125': 57, '2.2': 56,
  '2.25': 57, '2.3': 58, '2.35': 60, '2.4': 61, '2.5': 64, '2.6': 66, '2.8': 71, '3': 76,
};
const SEATPOST_MM = [25.4, 26.0, 26.2, 26.4, 26.6, 26.8, 27.0, 27.2, 28.6, 29.2, 29.4, 29.6, 30.0, 30.2, 30.4, 30.6, 30.8, 30.9, 31.4, 31.6, 31.8, 33.9, 34.9];
const BAR_CLAMP_MM = [25.4, 26.0, 31.8, 35.0];
const FD_CLAMP_MM = [28.6, 31.8, 34.9];
/** Imperial shock sizes (eye-to-eye x stroke, inches) → metric as published. */
const IMPERIAL_SHOCK: Record<string, [number, number]> = {
  '6.5x1.5': [165, 38], '7.5x2': [190, 51], '7.5x2.0': [190, 51], '7.875x2': [200, 51], '7.875x2.0': [200, 51],
  '7.875x2.25': [200, 57], '8.5x2.5': [216, 63], '8.75x2.75': [222, 70], '9.5x3': [241, 76], '9.5x3.0': [241, 76], '10.5x3.5': [267, 89],
};

// ───────────────────────── typo tolerance and trade slang ─────────────────────────

/** Part vocabulary that typos are corrected towards. */
const VOCAB = [
  'derailleur', 'cassette', 'sprocket', 'sprockets', 'freewheel', 'shifter', 'shifters', 'lever', 'levers', 'crankset', 'chainset',
  'chainring', 'bracket', 'handlebar', 'handlebars', 'seatpost', 'saddle', 'caliper', 'calipers', 'cantilever', 'cantilevers',
  'rotor', 'rotors', 'brake', 'brakes', 'tyre', 'tyres', 'tire', 'tires', 'wheel', 'wheelset', 'suspension', 'hydraulic',
  'mechanical', 'threadless', 'threaded', 'dropper', 'droppers', 'battery', 'display', 'centerlock', 'headset', 'travel', 'trigger', 'hardtail',
  'saddles', 'wheels', 'wheelsets', 'chainrings', 'derailleurs', 'cassettes', 'seatposts', 'headsets', 'batteries', 'triggers',
];
/** Real words a correction must never touch, though they are one edit away from a part word. */
const PROTECT = new Set([
  'level', 'levels', 'liver', 'lover', 'lovers', 'tired', 'tiles', 'wheat', 'cable', 'cables', 'clamp', 'brand', 'brace', 'braked',
  'travels', 'triggered', 'motor', 'motors', 'rotary', 'rotate', 'single', 'triple', 'double', 'folding', 'silver', 'black', 'white',
  'shifted', 'shifting', 'handle', 'handles', 'saddled', 'battered', 'dropped', 'drops', 'flame', 'blame', 'frames',
]);

/** Optimal string alignment distance (Levenshtein + adjacent transpositions). */
const editDistance = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
};

/** One unambiguous part word within 1 edit (2 for long words), same first letter; otherwise no correction. */
export const correctWord = (word: string): string | null => {
  const w = word.toLowerCase();
  if (w.length < 5 || VOCAB.includes(w) || PROTECT.has(w)) return null;
  const max = w.length >= 8 ? 2 : 1;
  let best: { word: string; d: number } | null = null, tie = false;
  for (const v of VOCAB) {
    if (v[0] !== w[0] || Math.abs(v.length - w.length) > max) continue;
    const d = editDistance(w, v);
    if (d > max) continue;
    if (!best || d < best.d) { best = { word: v, d }; tie = false; }
    else if (d === best.d && v !== best.word && v.replace(/s$/, '') !== best.word.replace(/s$/, '')) tie = true;
  }
  return best && !tie ? best.word : null;
};

/** Trade slang and abbreviations rewritten to the terms the parser reads. */
const SLANG: [RegExp, string][] = [
  [/\bback wheel\b/gi, 'rear wheel'],
  [/\bRH\b/g, 'right'], [/\bright[- ]hand\b/gi, 'right'],
  [/\bLH\b/g, 'left'], [/\bleft[- ]hand\b/gi, 'left'],
  [/\bbb\b(?!-?[a-z]{0,3}\d)/gi, 'bottom bracket'], // not "BB-UN55" / "BB-7900" (part numbers)
  [/\bmid[- ]?motor\b/gi, 'mid drive'],
  [/\bv brakes?\b/gi, 'v-brake'],
  [/\badjustable[- ]height\s+seat ?post\b/gi, 'dropper seatpost'],
  [/\b(\d{1,2})\s?sp\b/gi, '$1 speed'],
  [/\bderailleur,?\s+rear\b/gi, 'rear derailleur'], [/\bderailleur,?\s+front\b/gi, 'front derailleur'],
];

export const normalizeListing = (raw: string): { text: string; corrections: string[] } => {
  const corrections: string[] = [];
  let text = raw.replace(/\s+/g, ' ').trim().replace(/\b[a-zA-Z]{5,}\b/g, (w) => {
    const c = correctWord(w);
    if (c) corrections.push(`${w} → ${c}`);
    return c ?? w;
  });
  for (const [re, to] of SLANG) text = text.replace(re, (m, ...g) => {
    const out = to.replace(/\$(\d)/g, (_, i) => String(g[Number(i) - 1]));
    if (out.toLowerCase() !== m.toLowerCase()) corrections.push(`${m} → ${out}`);
    return out;
  });
  return { text, corrections };
};

/** Tyre makers: a size like "26in 2.1" next to one of these is a tyre even without the word. */
const TYRE_BRANDS = /\b(schwalbe|continental|maxxis|kenda|wtb|michelin|vittoria|panaracer|cst|hutchinson|pirelli|vee)\b/i;

export const parseListing = (raw: string): ParseResult => {
  const { text, corrections } = normalizeListing(raw);
  const res: ParseResult = { fields: [], ...(corrections.length ? { corrections } : {}) };
  const add = (path: string, value: unknown, confidence: number, evidence: string) => res.fields.push({ path, value, confidence, evidence });

  const brand = BRANDS.find((b) => new RegExp(`\\b${b.replace(/ /g, '\\s?')}\\b`, WORD_BRANDS.has(b) ? '' : 'i').test(text));
  if (brand) res.brand = { value: brand === 'Suntour' ? 'SR Suntour' : brand, confidence: 0.95 };

  // Shimano part numbers: RD-M591, FC-R2000, SM-RT30, ST-2400 …
  const rawCode = text.match(/\b(SM-RT|RD|FD|FC|BB|CS|CN|SL|ST|BR|BL|WH|RT)-?([A-Z]{0,3}\d{2,4}[A-Z]{0,3})\b/i);
  // Without a hyphen ("BBS02", "ST1") only trust it as a Shimano code when Shimano is named.
  const code = rawCode && (rawCode[0].includes('-') || /shimano/i.test(text)) ? rawCode : null;
  if (code) {
    const prefix = code[1]!.toUpperCase();
    res.modelCode = code[0].includes('-') ? code[0].toUpperCase() : `${prefix}-${code[2]!.toUpperCase()}`;
    const t = SHIMANO_PREFIX[prefix];
    if (t) res.partType = { value: t, confidence: 0.97, evidence: `Shimano part number ${res.modelCode}` };
    res.brand ??= { value: 'Shimano', confidence: 0.85 };
    const seriesKey = code[2]!.toUpperCase().replace(/^(M\d{3,4}|RX\d{3}|R\d{4}|U\d{4}|A\d{3}|\d{4}|TY\d{3}|TX\d{3}).*$/, '$1');
    const series = SHIMANO_SERIES[seriesKey];
    if (series && t) {
      res.series = `${series.group} ${seriesKey}`;
      if (t === 'rear_derailleur') { add('speeds', [series.speeds], 0.8, res.series); add('actuation', series.rd, 0.8, res.series); }
      if (t === 'shifter' || t === 'integrated_lever') {
        if (/\b(left|front)\b/i.test(text)) { add('position', 'front', 0.85, 'left/front in text'); if (series.fd) add('actuation', series.fd, 0.75, res.series); }
        else if (/\b(right|rear)\b/i.test(text)) { add('position', 'rear', 0.85, 'right/rear in text'); add('speeds', series.speeds, 0.8, res.series); add('actuation', series.rd, 0.8, res.series); }
      }
      if (t === 'front_derailleur' && series.fd) add('actuation', series.fd, 0.75, res.series);
      if (t === 'cassette' || t === 'chain') add('speeds', series.speeds, 0.8, res.series);
    }
  }

  // Other manufacturers' part numbers with a hyphen: PC-971, HD-M275, MD-M280, XCT-30 …
  if (!res.modelCode) {
    const generic = text.match(/\b([A-Z]{1,4}-[A-Z]?\d{2,4}[A-Z0-9]{0,4})\b/);
    if (generic) res.modelCode = generic[1]!;
  }

  if (!res.partType) {
    const igh = IGH.find((g) => g.re.test(text));
    if (igh && /\b(shifter|grip|twist)\b/i.test(text)) res.partType = { value: 'shifter', confidence: 0.85, evidence: 'internal hub shifter' };
    else if (igh && /\b(hub|wheel)\b/i.test(text)) res.partType = { value: 'wheel', confidence: 0.85, evidence: 'internal gear hub' };
  }
  if (!res.partType) {
    let best: { at: number; word: string; type: PartType } | null = null;
    for (const [re, t] of TYPE_KEYWORDS) {
      const m = re.exec(text);
      if (m && (!best || m.index < best.at)) best = { at: m.index, word: m[0], type: t };
    }
    if (best) {
      const corrected = corrections.some((c) => c.toLowerCase().endsWith(`→ ${best!.word.toLowerCase()}`) || c.toLowerCase().includes(`→ ${best!.word.toLowerCase().split(' ').pop()}`));
      res.partType = { value: best.type, confidence: corrected ? 0.75 : 0.8, evidence: `keyword ${best.word}${corrected ? ' (typo corrected)' : ''}` };
    }
  }
  // "kenda 26in 2.1 knobby": a tyre size next to a tyre maker or tread word, without the word "tyre"
  if (!res.partType && (TYRE_BRANDS.test(text) || /\b(knobby|knobbly|slick|tread)\b/i.test(text))
    && /\b(1[2468]|20|24|26|27\.5|28|29)\s?(?:in|inch|["”])?\s?x?\s?[12][.,]\d{1,3}\b|\b700\s?x\s?\d{2}\s?c?\b/i.test(text)) {
    res.partType = { value: 'tire', confidence: 0.7, evidence: 'tyre size next to a tyre maker or tread word' };
  }
  const type = res.partType?.value;
  const has = (path: string) => res.fields.some((f) => f.path === path);

  // non-Shimano drivetrain families
  if (!res.series && (type === 'rear_derailleur' || type === 'shifter' || type === 'integrated_lever')) {
    const g = OTHER_GROUPS.find((x) => x.re.test(text) && (res.brand ? res.brand.value.toLowerCase() === x.brand.toLowerCase() : !x.needsBrand));
    if (g) {
      res.brand ??= { value: g.brand, confidence: 0.8 };
      res.series = g.note;
      const isLeft = /\b(left|front)\b/i.test(text);
      if (type !== 'rear_derailleur' && !isLeft) add('position', 'rear', 0.7, 'assumed rear (no left/front in text)');
      if (type === 'rear_derailleur' || !isLeft) {
        add('actuation', g.rd, g.conf, g.note);
        if (g.speeds) add('speeds', type === 'rear_derailleur' ? [g.speeds] : g.speeds, g.conf, g.note);
      }
    }
  }

  // shifter side, when a part number did not already say it; "left right pair" says nothing
  if ((type === 'shifter' || type === 'integrated_lever') && !has('position')) {
    const left = /\b(left|front)\b/i.test(text), right = /\b(right|rear)\b/i.test(text);
    if (left && !right) add('position', 'front', 0.85, 'left/front in text');
    else if (right && !left) add('position', 'rear', 0.85, 'right/rear in text');
  }

  // internal gear hubs, coaster brakes, single speed / fixed
  const igh = IGH.find((g) => g.re.test(text));
  if (igh && type === 'wheel') { add('hubGearing', 'internal', 0.9, igh.act); add('ighActuation', igh.act, 0.9, igh.act); add('internalGears', igh.gears, 0.9, igh.act); add('position', 'rear', 0.9, 'internal hub'); }
  if (igh && type === 'shifter') { add('position', 'rear', 0.9, 'hub shifter'); add('actuation', igh.act, 0.85, igh.act); add('speeds', igh.gears, 0.85, igh.act); add('indexing', 'indexed', 0.9, 'hub shifter'); }
  if (type === 'wheel' && /\b(coaster|back[- ]?pedal|torpedo)\b/i.test(text)) { add('coasterBrake', true, 0.9, 'coaster brake'); add('position', 'rear', 0.9, 'coaster'); }
  if (type === 'wheel' && /\b(flip[- ]?flop|fixed|fixie|track hub)\b/i.test(text)) { add('freehub', 'TRACK_FIXED', 0.85, 'track/flip-flop hub'); add('position', 'rear', 0.85, 'track hub'); }
  const ssw = text.match(/\b(1\/8|3\/32)\s?["”]?/);
  if (ssw && (type === 'chain' || type === 'cassette' || type === 'crankset')) {
    if (type === 'chain') { add('speeds', 1, 0.8, 'single-speed width'); add('widthIn', ssw[1], 0.9, ssw[0]); }
    if (type === 'cassette') { add('speeds', 1, 0.8, 'single cog'); add('cogWidthIn', ssw[1], 0.9, ssw[0]); }
    if (type === 'crankset') { add('speeds', [1], 0.8, 'single-speed ring'); add('ringWidthIn', ssw[1], 0.9, ssw[0]); }
  }
  if (type === 'cassette' && /\btrack cog\b/i.test(text)) add('mount', 'TRACK_COG', 0.9, 'track cog');
  if (type === 'cassette' && /\b(nexus|alfine) sprocket\b/i.test(text)) add('mount', 'NEXUS_SPROCKET', 0.85, 'Nexus sprocket');
  if (type === 'cassette' && /\b3[- ]?spline\b/i.test(text)) add('mount', 'THREE_SPLINE', 0.85, '3-spline');

  // rear shocks: 210x50, 210 x 52.5mm, 7.875x2.0, "165mm eye to eye 38mm stroke"
  if (type === 'rear_shock' || type === 'frame') {
    let e2e: number | undefined, stroke: number | undefined, ev = '';
    const metric = text.match(/\b(1[2-9]\d|2\d\d)\s?(?:mm)?\s?x\s?(\d{2}(?:[.,]\d)?)\s?(?:mm)?\b/i);
    const imperial = text.match(/\b(\d{1,2}\.\d{1,3})\s?["”]?\s?x\s?(\d(?:\.\d{1,2})?)\s?["”]?/);
    const words = [text.match(/\b(1[2-9]\d|2\d\d)\s?mm\s?(?:eye[- ]to[- ]eye|e2e|length)\b/i), text.match(/\b(\d{2}(?:[.,]\d)?)\s?mm\s?stroke\b/i)] as const;
    if (metric && Number(metric[2]!.replace(',', '.')) >= 20 && Number(metric[2]!.replace(',', '.')) <= 90) { e2e = Number(metric[1]); stroke = Number(metric[2]!.replace(',', '.')); ev = metric[0]; }
    else if (imperial && IMPERIAL_SHOCK[`${Number(imperial[1])}x${imperial[2]}`]) {
      [e2e, stroke] = IMPERIAL_SHOCK[`${Number(imperial[1])}x${imperial[2]}`]!; ev = `${imperial[0]} (imperial)`;
    } else if (words[0] && words[1]) { e2e = Number(words[0][1]); stroke = Number(words[1][1]!.replace(',', '.')); ev = `${words[0][0]}, ${words[1][0]}`; }
    const trunnion = /\btrunnion\b/i.test(text);
    const p = type === 'frame' ? 'rearShock.' : '';
    if (type === 'frame') {
      if (/\b(full[- ]?sus(p(ension)?)?|full[- ]?suss|dual[- ]suspension|fs frame|softail|soft[- ]tail)\b/i.test(text)) add('rearSuspension', 'full', 0.9, 'full suspension');
      else if (/\b(hard ?tail|rigid)\b/i.test(text)) add('rearSuspension', 'none', 0.85, 'hardtail/rigid');
      else if (/\b(road|track|fixie|fixed[- ]gear|city|dutch|touring|step[- ]through|gravel|cyclocross)\b/i.test(text)) add('rearSuspension', 'none', 0.75, 'road/city/track frame');
    }
    const full = type === 'rear_shock' || res.fields.some((f) => f.path === 'rearSuspension' && f.value === 'full');
    if (full && e2e != null && stroke != null) { add(`${p}eyeToEyeMm`, e2e, 0.9, ev); add(`${p}strokeMm`, stroke, 0.9, ev); }
    if (full && trunnion) add(`${p}mount`, 'trunnion', 0.9, 'trunnion');
  }

  // e-bike
  const volts = text.match(/\b(24|36|48|52)\s?v\b/i);
  if (type === 'drive_unit' || type === 'battery') { if (volts) add('voltage', Number(volts[1]), 0.9, volts[0]); }
  if (type === 'wheel' && /\bhub motor\b/i.test(text)) { add('hubMotor', { ...(volts ? { voltage: Number(volts[1]) } : {}), system: 'GENERIC' }, 0.7, 'hub motor'); }
  if (type === 'drive_unit' && /\bbbs0?[12]|bbshd\b/i.test(text)) { add('system', 'BAFANG', 0.9, 'Bafang BBS'); add('mount', 'BB_SHELL_KIT', 0.9, 'BB-shell kit'); add('bbShellFamily', 'BSA', 0.75, 'BBS fits threaded BSA shells'); res.brand ??= { value: 'Bafang', confidence: 0.9 }; }
  if (type === 'drive_unit' && /\btsdz\d?\b/i.test(text)) { add('system', 'TONGSHENG', 0.9, 'Tongsheng TSDZ'); add('mount', 'BB_SHELL_KIT', 0.9, 'BB-shell kit'); res.brand ??= { value: 'Tongsheng', confidence: 0.9 }; }
  const pw = text.match(/\b(250|350|500|750|1000)\s?w\b/i);
  if (pw && type === 'drive_unit') add('powerW', Number(pw[1]), 0.9, pw[0]);
  const wh = text.match(/\b(\d{3,4})\s?wh\b/i);
  if (wh && type === 'battery') add('capacityWh', Number(wh[1]), 0.9, wh[0]);
  if (type === 'battery' && /\b(hailong|down[- ]?tube|bottle)\b/i.test(text)) add('mount', 'BOTTLE_CAGE', 0.8, 'down-tube battery');
  if (type === 'battery' && /\brack\b/i.test(text)) add('mount', 'REAR_RACK', 0.8, 'rack battery');

  // dropper posts
  if (type === 'seatpost' && /\bdropper\b/i.test(text)) {
    add('dropper', true, 0.95, 'dropper');
    if (/\bwireless|axs\b/i.test(text)) add('dropperActuation', 'wireless', 0.85, 'wireless');
    else if (/\bhydraulic\b/i.test(text)) add('dropperActuation', 'hydraulic', 0.85, 'hydraulic');
    else if (/\bcable\b/i.test(text)) add('dropperActuation', 'cable', 0.85, 'cable');
    if (/\binternal\b|stealth/i.test(text)) add('dropperRouting', 'internal', 0.85, 'internal');
    else if (/\bexternal\b/i.test(text)) add('dropperRouting', 'external', 0.85, 'external');
    const st = text.match(/\b(\d{2,3})\s?mm\s?(travel|drop|stroke)\b/i);
    if (st) add('strokeMm', Number(st[1]), 0.9, st[0]);
  }
  if (type === 'dropper_remote') {
    if (/\bhydraulic\b/i.test(text)) add('actuation', 'hydraulic', 0.85, 'hydraulic');
    else if (/\bwireless|axs\b/i.test(text)) add('actuation', 'wireless', 0.85, 'wireless');
    else add('actuation', 'cable', 0.6, 'assumed cable');
  }

  // speeds
  const sp = text.match(/\b(\d{1,2})\s?(?:-|\s)?(?:speed|spd|s)\b/i) ?? text.match(/\b(\d{1,2})\s?x\s?(?:\d{1,2})?\s?speed/i);
  if (sp && !has('speeds')) {
    const n = Number(sp[1]);
    if (n >= 5 && n <= 13) {
      if (type === 'rear_derailleur') add('speeds', [n], 0.85, sp[0]);
      else if (type === 'crankset') add('speeds', [n], 0.75, sp[0]);
      else if (type === 'cassette' || type === 'chain' || type === 'shifter' || type === 'integrated_lever') add('speeds', n, 0.85, sp[0]);
    }
  }

  // Shimano 6- to 9-speed rear shifting shares one cable pull (road and MTB): certain from brand + speeds.
  const spd = res.fields.find((f) => f.path === 'speeds')?.value;
  const nSpd = Array.isArray(spd) ? spd[0] : spd;
  const rearSide = type === 'rear_derailleur' || ((type === 'shifter' || type === 'integrated_lever') && res.fields.some((f) => f.path === 'position' && f.value === 'rear'));
  if (res.brand?.value === 'Shimano' && rearSide && !has('actuation') && typeof nSpd === 'number' && nSpd >= 6 && nSpd <= 9) {
    add('actuation', 'SHIMANO_LEGACY', 0.8, `Shimano ${nSpd}-speed = legacy pull`);
  }

  // cog range 11-34, 11t-34t
  const cogs = text.match(/\b(1[0-4]|9)\s?t?\s?-\s?(2[1-9]|[3-5]\d)\s?t?\b/i);
  if (cogs && type === 'cassette') { add('minCog', Number(cogs[1]), 0.9, cogs[0]); add('maxCog', Number(cogs[2]), 0.9, cogs[0]); }

  // chainrings 50/34, 42/32/22, 1x 32T
  const rings = text.match(/\b([2-5]\d)\s?[\/-]\s?([2-5]\d)(?:\s?[\/-]\s?([2-5]\d))?\s?t?\b/);
  if (rings && type === 'crankset') {
    const r = rings.slice(1).filter(Boolean).map(Number);
    if (new Set(r).size === r.length) add('chainrings', r.sort((a, b) => a - b), 0.85, rings[0]);
  }
  // crank arm length: only the standard lengths, so a chainring or spindle number is never read as one
  const arm = type === 'crankset' && text.match(/\b(152|155|160|162\.5|165|167\.5|170|172\.5|175|177\.5|180)\s?(?:mm)?(?![\d.\/-])/);
  if (arm) add('armLengthMm', Number(arm[1]), 0.8, arm[0]);

  // diameters
  // Diameters: only standard sizes count, so "22.2" grips or "27.5" wheels are not read as a clamp or post size.
  const dia = [...text.matchAll(/\b(2[2-9]|3[0-5])[.,](\d)\s?(?:mm)?(?![\d.])/g)].map((m) => Number(`${m[1]}.${m[2]}`));
  const std = (list: number[]) => dia.find((d) => list.includes(d));
  if (type === 'seatpost' && std(SEATPOST_MM)) add('diameterMm', std(SEATPOST_MM), 0.9, `${std(SEATPOST_MM)}`);
  if (type === 'handlebar' && std(BAR_CLAMP_MM)) add('clampMm', std(BAR_CLAMP_MM), 0.85, `${std(BAR_CLAMP_MM)}`);
  if (type === 'stem' && std(BAR_CLAMP_MM)) add('barClampMm', std(BAR_CLAMP_MM), 0.8, `${std(BAR_CLAMP_MM)}`);
  if (type === 'front_derailleur' && std(FD_CLAMP_MM)) { add('mount', 'clamp', 0.85, `${std(FD_CLAMP_MM)} clamp`); add('clampDiametersMm', [std(FD_CLAMP_MM)], 0.85, `${std(FD_CLAMP_MM)}`); }
  if (/\b35\s?mm\b/.test(text) && (type === 'handlebar' || type === 'stem') && !has(type === 'stem' ? 'barClampMm' : 'clampMm')) add(type === 'stem' ? 'barClampMm' : 'clampMm', 35, 0.75, '35mm');

  // wheel size / tyre
  if (type === 'wheel' || type === 'tire' || type === 'fork' || type === 'frame') {
    const bsd = text.match(/\b(\d{2,3})\s?-\s?(\d{3})\b/); // ETRTO 37-622
    if (bsd && [622, 584, 559, 571, 507, 406, 630, 590].includes(Number(bsd[2]))) {
      const path = type === 'wheel' || type === 'tire' ? 'bsd' : 'wheelBsds';
      add(path, path === 'bsd' ? Number(bsd[2]) : [Number(bsd[2])], 0.97, bsd[0]);
      if (type === 'tire') add('widthMm', Number(bsd[1]), 0.95, bsd[0]);
    } else {
      const hit = BSD_BY_NAME.find(([re]) => re.test(text));
      if (hit) add(type === 'wheel' || type === 'tire' ? 'bsd' : 'wheelBsds', type === 'wheel' || type === 'tire' ? hit[1] : [hit[1]], hit[2], text.match(hit[0])![0]);
      const w = text.match(/\b(?:700|26|27\.5|29|28)\s?x\s?(\d{2}(?:[.,]\d+)?)\s?(c|mm)?\b/i) ?? text.match(/\bx\s?(\d(?:[.,]\d+)?)["”]?/i)
        ?? text.match(/\b(?:20|24|26|27\.5|28|29)\s?(?:in|inch|["”])\s?([12][.,]\d{1,3})\b/i);
      if (w && type === 'tire') {
        const raw = w[1]!.replace(',', '.');
        const v = Number(raw);
        const known = INCH_TYRE_MM[String(v)];
        if (v < 5 && known) add('widthMm', known, 0.75, `${w[0]} (inch size → ETRTO ${known})`);
        else if (v < 5) add('widthMm', Math.round(v * 25.4), 0.6, `${w[0]} (inch → mm, approximate)`);
        else add('widthMm', v, 0.9, w[0]);
      }
      const mmw = !w && text.match(/\b(2[3-9]|[3-6]\d|7[0-6])\s?mm\b/);
      if (mmw && type === 'tire') add('widthMm', Number(mmw[1]), 0.8, mmw[0]);
    }
  }

  // axles
  if (type === 'wheel' || type === 'fork' || type === 'frame') {
    const path = type === 'frame' ? 'rearAxle' : 'axle';
    const thru = text.match(/\b(1[025])\s?x\s?(1[0-5]\d)\b/) ?? text.match(/\b(1[0-5]\d)\s?x\s?(1[025])\b/);
    if (thru) {
      const [a, b] = [Number(thru[1]), Number(thru[2])];
      const [dia2, oln] = a < 30 ? [a, b] : [b, a];
      add(path, { kind: 'thru', olnMm: oln, diameterMm: dia2 }, 0.85, thru[0]);
    } else if (/\b(qr|quick[- ]release)\b/i.test(text)) {
      const oln = text.match(/\b(100|130|135)\s?mm\b/);
      if (oln) add(path, { kind: 'open', olnMm: Number(oln[1]) }, 0.85, `QR ${oln[0]}`);
    }
  }

  // bottom bracket / cranks
  if (type === 'bottom_bracket' || type === 'crankset') {
    const iface: [RegExp, string][] = [[/hollow\s?tech\s?(ii|2)?|\b24\s?mm spindle/i, 'HOLLOWTECH_II'], [/\bdub\b/i, 'DUB'], [/\bgxp\b/i, 'GXP'], [/octalink/i, 'OCTALINK_V2'], [/\bisis\b/i, 'ISIS'], [/square\s?taper|\bjis\b/i, 'SQUARE_TAPER_JIS']];
    const hit = iface.find(([re]) => re.test(text));
    if (hit) add(type === 'bottom_bracket' ? 'crankInterface' : 'spindleInterface', hit[1], hit[1] === 'SQUARE_TAPER_JIS' && !/jis/i.test(text) ? 0.6 : 0.85, text.match(hit[0])![0]);
    if (type === 'bottom_bracket') {
      if (/\b(bsa|english|1\.37)\b/i.test(text)) add('shellFamily', 'BSA', 0.9, 'BSA');
      else if (/\bitalian\b/i.test(text)) add('shellFamily', 'ITALIAN', 0.9, 'Italian');
      else if (/\b(bb86|bb92|bb89)/i.test(text)) add('shellFamily', 'PF41', 0.9, 'press-fit 41');
      else if (/\bt47\b/i.test(text)) add('shellFamily', 'T47', 0.9, 'T47');
      const sxs = text.match(/\b(68|73|83|100)\s?(?:mm)?\s?x\s?(1[01]\d|12\d)(?:[.,](\d))?\b/);
      if (sxs) { add('shellWidthsMm', [Number(sxs[1])], 0.85, sxs[0]); add('spindleLengthMm', Number(`${sxs[2]}${sxs[3] ? `.${sxs[3]}` : ''}`), 0.85, sxs[0]); }
      const sl = !sxs && text.match(/\b(1[01]\d|12\d)(?:[.,](\d))?\s?mm\b/);
      if (sl) add('spindleLengthMm', Number(`${sl[1]}${sl[2] ? `.${sl[2]}` : ''}`), 0.85, sl[0]);
      const sw = !sxs && text.match(/\b(68|73|83)\s?(?:\/\s?(68|73))?\s?mm\b/);
      if (sw) add('shellWidthsMm', sw.slice(1).filter(Boolean).map(Number), 0.85, sw[0]);
    }
  }

  // lengths
  if (type === 'fork') {
    const tr = text.match(/\b(\d{2,3})\s?mm\s?(?:of\s)?travel\b/i);
    if (tr && Number(tr[1]) >= 50 && Number(tr[1]) <= 200) add('travelMm', Number(tr[1]), 0.9, tr[0]);
  }
  if (type === 'seatpost' && !has('lengthMm')) {
    const len = text.match(/\bx\s?(2[5-9]\d|[34]\d\d|500)\s?(?:mm)?\b/i) ?? text.match(/\b(2[5-9]\d|[34]\d\d|500)\s?mm\b/i);
    if (len) add('lengthMm', Number(len[1]), 0.8, len[0]);
  }
  if (type === 'stem') {
    const len = text.match(/\b(3[5-9]|[4-9]\d|1[0-4]\d|150)\s?mm\b/i);
    if (len) add('lengthMm', Number(len[1]), 0.8, len[0]);
  }
  if (type === 'handlebar') {
    const wd = text.match(/\b([5-8]\d\d)\s?(?:mm|wide|width)?\b/i);
    if (wd) add('widthMm', Number(wd[1]), 0.8, wd[0]);
  }

  // hydraulic brake fluid is fixed by the maker: Shimano and Magura use mineral oil, SRAM / Avid / Hayes / Formula DOT
  if ((type === 'brake' || type === 'brake_lever' || type === 'integrated_lever') && /\bhydraulic\b/i.test(text) && !/\b(mineral|dot)\b/i.test(text)) {
    if (res.brand && ['Shimano', 'Magura'].includes(res.brand.value)) add('fluid', 'mineral', 0.85, `${res.brand.value} hydraulics use mineral oil`);
    else if (res.brand && ['SRAM', 'Avid', 'Hayes', 'Formula'].includes(res.brand.value)) add('fluid', 'dot', 0.85, `${res.brand.value} hydraulics use DOT fluid`);
  }
  if (type === 'brake_lever' && /\bv-?brake/i.test(text)) add('pull', 'long', 0.85, 'V-brake levers = long pull');

  // brakes
  if (type === 'brake') {
    // A disc caliper is not a rim caliper, and a hydraulic rim brake (Magura HS) is not a disc brake.
    const disc = /\bdisc\b|\bpost[- ]mount|\bflat[- ]mount|\bIS[- ]mount/i.test(text);
    if (/\bhydraulic\b/i.test(text) && !/\brim\b/i.test(text)) add('brakeType', 'disc_hydraulic', 0.9, 'hydraulic');
    else if (/\b(mechanical|mech)\b.*\bdisc|\bdisc\b.*\b(mechanical|mech)\b|\bcable disc/i.test(text)) add('brakeType', 'disc_mechanical', 0.85, 'mechanical disc');
    else if (/\bv-?brake/i.test(text)) { add('brakeType', 'v_brake', 0.9, 'v-brake'); add('pull', 'long', 0.85, 'v-brake = long pull'); }
    else if (/\bmini\s?v/i.test(text)) { add('brakeType', 'mini_v', 0.9, 'mini v'); add('pull', 'short', 0.8, 'mini-V = short pull'); }
    else if (/\bcantilever/i.test(text)) { add('brakeType', 'cantilever', 0.9, 'cantilever'); add('pull', 'short', 0.8, 'cantilever = short pull'); }
    else if (/\bcaliper/i.test(text) && !disc) { add('brakeType', 'rim_caliper', 0.8, 'caliper'); add('pull', 'short', 0.8, 'road caliper = short pull'); }
    if (/\bpost[- ]mount/i.test(text)) add('caliperMount', 'post', 0.85, 'post mount');
    if (/\bflat[- ]mount/i.test(text)) add('caliperMount', 'flat', 0.85, 'flat mount');
    if (/\bmineral\b/i.test(text)) add('fluid', 'mineral', 0.9, 'mineral');
    if (/\bdot\b/i.test(text)) add('fluid', 'dot', 0.9, 'DOT');
  }
  if (type === 'rotor') {
    const d = text.match(/\b(140|160|180|183|203|200|220)(?:\s?mm)?\b/);
    if (d) add('diameterMm', Number(d[1]), 0.9, d[0]);
    if (/center\s?lock|centre\s?lock/i.test(text)) add('mount', 'centerlock', 0.95, 'center lock');
    else if (/6[- ]?bolt|six[- ]bolt/i.test(text)) add('mount', 'six_bolt', 0.95, '6-bolt');
  }
  if (type === 'wheel') {
    if (/\bfront\b/i.test(text)) add('position', 'front', 0.9, 'front');
    else if (/\brear\b/i.test(text)) add('position', 'rear', 0.9, 'rear');
    if (/center\s?lock|centre\s?lock/i.test(text)) add('discMount', 'centerlock', 0.9, 'center lock');
    else if (/6[- ]?bolt|six[- ]bolt/i.test(text)) add('discMount', 'six_bolt', 0.9, '6-bolt');
    if (/\bfreewheel\b|\bthreaded hub\b/i.test(text)) add('freehub', 'FREEWHEEL_THREADED', 0.75, 'freewheel');
    else if (/\bxd\b/i.test(text)) add('freehub', 'XD', 0.8, 'XD');
    else if (/micro\s?spline/i.test(text)) add('freehub', 'MICROSPLINE', 0.9, 'Micro Spline');
  }
  if (type === 'cassette') {
    if (/\bfreewheel\b|\bmega\s?range\b.*thread|threaded/i.test(text)) add('mount', 'FREEWHEEL_THREADED', 0.85, 'freewheel');
    else if (/micro\s?spline/i.test(text)) add('mount', 'MICROSPLINE', 0.9, 'Micro Spline');
    else if (/\bxd\b/i.test(text)) add('mount', 'XD', 0.85, 'XD');
  }
  return res;
};

/** Turn parsed dotted paths into a nested specs object. */
export const fieldsToSpecs = (fields: { path: string; value: unknown }[]): Specs => {
  const out: Specs = {};
  for (const f of fields) {
    const parts = f.path.split('.');
    let o = out;
    parts.slice(0, -1).forEach((p) => (o = o[p] ??= {}));
    o[parts.at(-1)!] = f.value;
  }
  return out;
};
