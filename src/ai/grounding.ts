import type { Specs } from '../domain/partTypes.js';

/**
 * Grounding: a model's answer is only kept where the input supports it.
 *
 * Measured on qwen2.5:7b (npm run ai:eval): small models ignore "omit if unsure" and fill gaps with
 * plausible guesses: a brand of "UNBRANDED", a Shimano actuation for an unbranded derailleur, a bar clamp
 * read from a grip size. Prompting does not fix that; checking does. Rules:
 *   - brand / part number: must appear in the text, unless photos were sent (transcription is the point)
 *   - numbers: must appear in the text, unless a grounded part number lets the model know them
 *   - enum values and booleans: a word of the value (or of the field name, for booleans) must appear in
 *     the text, or the brand / part number must be grounded
 * Anything else is dropped with a reason. Dropped means missing, and missing is safe.
 */

const PLACEHOLDER_BRAND = /^(unbranded|no[- ]?brand|generic|unknown|n\/?a|none|null|oem|other|various|-+)$/i;

/**
 * Words that support a setting without naming it in English: Polish marketplace vocabulary and terms that
 * imply a value with certainty (a V-brake is long pull, a Nexus hub is internally geared). They only let a
 * model value through; they never create one.
 */
const IMPLIED_WORDS: [RegExp, string[]][] = [
  [/torped/i, ['coaster', 'brake']], [/tarczow/i, ['disc']], [/mechaniczn/i, ['mechanical']], [/hydrauliczn/i, ['hydraulic']],
  [/przedni|przód|przod/i, ['front']], [/tyln|tył\b|tyl\b/i, ['rear']], [/\bpraw[aey]\b/i, ['rear', 'right']], [/\blew[aey]\b/i, ['front', 'left']],
  [/obejm/i, ['clamp']], [/amortyz/i, ['suspension']], [/sztywn/i, ['rigid']], [/szosow/i, ['road']],
  [/stalow/i, ['steel']], [/aluminiow/i, ['aluminium', 'aluminum', 'alloy']], [/regulowan/i, ['dropper']],
  [/\bv-?brake/i, ['long', 'rim']], [/\b(nexus|alfine|sturmey|rohloff|sram i-?motion)\b/i, ['internal']],
];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
/** Numbers in the text, except those that describe something else ("22.2 grips" is not a bar clamp). */
const numbersIn = (text: string) => new Set([...text.replace(/,/g, '.').matchAll(/\d+(?:\.\d+)?(?!\s?(?:mm)?\s?grips?\b)(?![\d.])/gi)].map((m) => Number(m[0])));

export const cleanBrand = (v: unknown): string | null => (typeof v === 'string' && v.trim() && !PLACEHOLDER_BRAND.test(v.trim()) ? v.trim() : null);

export type GroundingContext = { text: string; photos: boolean; brand: string | null; modelCode: string | null };

export const groundIdentity = (text: string, photos: boolean, brand: unknown, modelCode: unknown) => {
  const t = squash(text);
  const b = cleanBrand(brand);
  const c = typeof modelCode === 'string' && modelCode.trim() ? modelCode.trim() : null;
  return {
    brand: b && (photos || t.includes(squash(b))) ? b : null,
    modelCode: c && squash(c).length >= 3 && (photos || t.includes(squash(c))) ? c : null,
    droppedBrand: b && !photos && !t.includes(squash(b)) ? b : null,
    droppedCode: c && !photos && !t.includes(squash(c)) ? c : null,
  };
};

/** Returns the model specs with ungrounded leaves removed, and why each was removed. */
export const groundSpecs = (specs: Specs, ctx: GroundingContext): { specs: Specs; dropped: string[] } => {
  const textWords = new Set([...words(ctx.text), ...IMPLIED_WORDS.flatMap(([re, w]) => (re.test(ctx.text) ? w : []))]);
  const nums = numbersIn(ctx.text);
  const identity = !!(ctx.brand || ctx.modelCode);
  const dropped: string[] = [];

  const keepLeaf = (path: string, key: string, v: unknown): boolean => {
    if (typeof v === 'number') return nums.has(v) || !!ctx.modelCode;
    if (typeof v === 'boolean') return identity || words(key).some((w) => textWords.has(w));
    if (typeof v === 'string') return identity || words(v).some((w) => textWords.has(w)) || squash(ctx.text).includes(squash(v));
    return true;
  };

  const walk = (o: Specs, prefix: string): Specs => {
    const out: Specs = {};
    for (const [k, v] of Object.entries(o)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const inner = walk(v as Specs, path);
        if (Object.keys(inner).length) out[k] = inner;
      } else if (Array.isArray(v)) {
        const bad = v.filter((x) => !keepLeaf(path, k, x));
        if (bad.length) dropped.push(`${path}=${JSON.stringify(v)}: not supported by the text`);
        else out[k] = v;
      } else if (keepLeaf(path, k, v)) out[k] = v;
      else dropped.push(`${path}=${JSON.stringify(v)}: not supported by the text`);
    }
    return out;
  };
  return { specs: walk(specs, ''), dropped };
};
