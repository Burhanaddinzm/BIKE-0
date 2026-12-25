import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { checkBuild, type Assignments } from '../domain/engine.js';
import { allowedSlots, isPartType, isSlot, missingFields, validateSpecs, type PartType, type Slot, type Specs } from '../domain/partTypes.js';

/**
 * Bike packs: bikes (and any parts they need) as data files instead of TypeScript.
 *
 * A pack is JSON:
 *   { "parts": [ { key, partType, brand, model, modelCode?, origin?, trust?, specs } ],
 *     "bikes": [ { brand, model, yearFrom?, yearTo?, category, kind?, notes?, sources, unverified?, components } ] }
 * or a single bike object with its own "parts" list. The same thing can come as CSV: a bikes sheet
 * (one row per bike, one column per slot) and an optional parts sheet (one row per part, specs as
 * JSON and/or "spec.<path>" columns). See docs/ADDING_BIKES.md.
 *
 * Component values are part references: a key defined in the pack, a built-in seed key, or (when
 * importing into a running shop) an exact part number or "Brand Model" already in the catalog.
 *
 * checkPack() runs the same gates as the seed invariants, with messages a non-programmer can act on.
 */

/** Same set the fit tool's discipline accepts. */
export const BIKE_CATEGORIES = ['mtb', 'hybrid', 'road', 'gravel', 'city'] as const;

const partSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9_.-]*$/, 'use lowercase letters, digits, _ . - (e.g. frame_trek_fx3_g4)'),
  partType: z.string(),
  brand: z.string().min(1),
  model: z.string().min(1),
  modelCode: z.string().min(1).optional(),
  origin: z.enum(['oem', 'aftermarket', 'china_generic']).optional(),
  trust: z.boolean().optional(),
  specs: z.record(z.string(), z.any()),
}).strict();

const bikeSchema = z.object({
  brand: z.string().min(1),
  model: z.string().min(1),
  yearFrom: z.number().int().min(1900).max(2100).optional(),
  yearTo: z.number().int().min(1900).max(2100).optional(),
  category: z.enum(BIKE_CATEGORIES),
  kind: z.enum(['retail', 'archetype']).default('retail'),
  notes: z.string().default(''),
  sources: z.array(z.string().url('must be a full link starting with https://')).default([]),
  unverified: z.array(z.string().min(1)).default([]),
  components: z.record(z.string(), z.string().min(1)),
}).strict();

const packSchema = z.object({ parts: z.array(partSchema).default([]), bikes: z.array(bikeSchema).default([]) }).strict();

export type PackPart = z.infer<typeof partSchema> & { partType: PartType };
export type PackBike = z.infer<typeof bikeSchema>;
export type Pack = { parts: PackPart[]; bikes: PackBike[] };
export type Issue = { level: 'error' | 'warning'; where: string; message: string };

/** A part the pack can point at but does not define. */
export type KnownPart = { partType: PartType; specs: Specs; label: string };
export type Resolver = (ref: string) => KnownPart | 'ambiguous' | undefined;

const zIssues = (e: z.ZodError, prefix: string): Issue[] =>
  e.issues.map((i) => ({ level: 'error', where: [prefix, ...i.path.map(String)].filter(Boolean).join('.'), message: i.message }));

/** Parse a JSON pack (or a single bike with its own parts). Never throws: problems come back as issues. */
export const parsePackJson = (raw: unknown, where = ''): { pack?: Pack; issues: Issue[] } => {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch (e: any) { return { issues: [{ level: 'error', where, message: `Not valid JSON: ${e.message}` }] }; }
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && 'components' in data) {
    const { parts, ...bike } = data as any;
    data = { parts: parts ?? [], bikes: [bike] };
  }
  const r = packSchema.safeParse(data);
  if (!r.success) return { issues: zIssues(r.error, where) };
  const issues: Issue[] = [];
  r.data.parts.forEach((p, i) => { if (!isPartType(p.partType)) issues.push({ level: 'error', where: `${where}parts[${i}] (${p.key})`, message: `Unknown part type "${p.partType}"` }); });
  return { pack: r.data as Pack, issues };
};

// ───────────────────────────── CSV ─────────────────────────────

/**
 * What separates the cells. Excel writes semicolons wherever the comma is the decimal sign (Poland, Germany,
 * Azerbaijan…), and tabs when cells are pasted. The heading row decides: column names never contain any of them.
 */
export const csvSeparator = (text: string): ',' | ';' | '\t' => {
  const head = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const count = (c: string) => head.split(c).length - 1;
  return count(';') > count(',') ? ';' : count('\t') > count(',') ? '\t' : ',';
};

/** RFC 4180: quoted fields, doubled quotes, separators and newlines inside quotes. */
export const parseCsv = (text: string, sep: string = csvSeparator(text)): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
};

/** A spreadsheet cell → JSON value: numbers (27.2 or 27,2), true/false in any case, JSON for [..]/{..}, "a; b" lists. */
export const cellValue = (raw: string): unknown => {
  const v = raw.trim();
  if (v === '') return undefined;
  if (/^[[{]/.test(v)) return JSON.parse(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true'; // Excel rewrites them as TRUE and FALSE
  // A decimal comma has one or two digits after it. "1,000" could be one or a thousand: left as text, so the check asks.
  if (/^-?\d+(\.\d+|,\d{1,2})?$/.test(v)) return Number(v.replace(',', '.'));
  if (v.includes(';')) return v.split(';').map((x) => cellValue(x)).filter((x) => x !== undefined);
  return v;
};

const setPath = (o: any, path: string, v: unknown) => {
  const keys = path.split('.');
  let cur = o;
  keys.slice(0, -1).forEach((k) => { cur = cur[k] ??= {}; });
  cur[keys[keys.length - 1]!] = v;
};

const table = (text: string) => {
  const [head, ...rows] = parseCsv(text);
  const cols = (head ?? []).map((h) => h.trim());
  return { cols, rows: rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? '']))) };
};

const BIKE_COLS = new Set(['brand', 'model', 'year_from', 'year_to', 'category', 'kind', 'notes', 'sources', 'unverified']);
const PART_COLS = new Set(['key', 'part_type', 'brand', 'model', 'model_code', 'origin', 'trust', 'specs']);
const list = (cell?: string) => (cell ?? '').split('|').map((x) => x.trim()).filter(Boolean);

/** Bikes sheet (+ optional parts sheet) → pack. Row numbers in issues are spreadsheet rows (header = 1). */
export const parsePackCsv = (bikesCsv: string, partsCsv = '', where = ''): { pack?: Pack; issues: Issue[] } => {
  const issues: Issue[] = [];
  const parts: any[] = [];
  if (partsCsv.trim()) {
    const t = table(partsCsv);
    t.cols.filter((c) => !PART_COLS.has(c) && !c.startsWith('spec.')).forEach((c) =>
      issues.push({ level: 'error', where: `${where}parts sheet`, message: `Unknown column "${c}". Use ${[...PART_COLS].join(', ')} or spec.<field>, e.g. spec.seatTubeIdMm` }));
    t.rows.forEach((r, i) => {
      const at = `${where}parts sheet row ${i + 2}`;
      try {
        const specs = r.specs?.trim() ? JSON.parse(r.specs) : {};
        Object.entries(r).forEach(([c, v]) => { if (c.startsWith('spec.')) { const val = cellValue(v); if (val !== undefined) setPath(specs, c.slice(5), val); } });
        parts.push({ key: r.key?.trim(), partType: r.part_type?.trim(), brand: r.brand?.trim(), model: r.model?.trim(), modelCode: r.model_code?.trim() || undefined, origin: r.origin?.trim() || undefined, trust: r.trust?.trim() ? r.trust.trim().toLowerCase() === 'true' : undefined, specs });
      } catch (e: any) { issues.push({ level: 'error', where: at, message: `A cell is not valid JSON: ${e.message}` }); }
    });
  }
  const t = table(bikesCsv);
  t.cols.filter((c) => !BIKE_COLS.has(c) && !isSlot(c)).forEach((c) =>
    issues.push({ level: 'error', where: `${where}bikes sheet`, message: `Unknown column "${c}". Use ${[...BIKE_COLS].join(', ')} or a slot name (frame, fork, crankset, …)` }));
  const bikes = t.rows.map((r) => ({
    brand: r.brand?.trim(), model: r.model?.trim(),
    yearFrom: cellValue(r.year_from ?? '') as number | undefined, yearTo: cellValue(r.year_to ?? '') as number | undefined,
    category: r.category?.trim(), kind: r.kind?.trim() || undefined, notes: r.notes?.trim() || undefined,
    sources: list(r.sources), unverified: list(r.unverified),
    components: Object.fromEntries(Object.entries(r).filter(([c, v]) => isSlot(c) && v.trim()).map(([c, v]) => [c, v.trim()])),
  }));
  if (issues.length) return { issues };
  const parsed = parsePackJson({ parts, bikes }, where);
  // zod paths say bikes[3] / parts[1]: point at spreadsheet rows instead.
  parsed.issues.forEach((i) => { i.where = i.where.replace(/bikes\.(\d+)/, (_, n) => `bikes sheet row ${Number(n) + 2}`).replace(/parts\.(\d+)/, (_, n) => `parts sheet row ${Number(n) + 2}`); });
  return parsed;
};

// ───────────────────────────── checks ─────────────────────────────

export type BikeReport = {
  bike: PackBike;
  /** slot → resolved part; packKey is set when the part is defined in this pack */
  components: Record<string, { ref: string; packKey?: string; part: KnownPart }>;
  verdict?: string;
  requires: string[];
  issues: Issue[];
};

/**
 * Check a pack against the gates the seed invariants enforce: valid specs, known slots, parts that
 * may occupy their slots, sources on retail bikes, and a stock build that is complete and buildable
 * (fits, or fits with named kit; never unknown or incompatible).
 */
export const checkPack = (pack: Pack, resolve: Resolver, opts: { isKnownKey?: (key: string) => boolean } = {}) => {
  const issues: Issue[] = [];
  const own = new Map<string, KnownPart>();
  /** part number and "Brand Model" of the pack's own parts → key */
  const ownAlias = new Map<string, string[]>();

  pack.parts.forEach((p, i) => {
    const at = `parts[${i}] ${p.key}`;
    if (own.has(p.key)) issues.push({ level: 'error', where: at, message: `Key "${p.key}" is used twice in this pack` });
    if (opts.isKnownKey?.(p.key)) issues.push({ level: 'error', where: at, message: `Key "${p.key}" already exists in the catalog. Use it in components instead of defining it again` });
    if (!isPartType(p.partType)) return;
    const v = validateSpecs(p.partType, p.specs);
    if (!v.ok) { v.errors.forEach((e: any) => issues.push({ level: 'error', where: `${at}.specs${e.path ? `.${e.path}` : ''}`, message: e.message ?? String(e) })); return; }
    const missing = missingFields(p.partType, v.specs);
    if (missing.length) issues.push({ level: 'warning', where: at, message: `Missing ${missing.join(', ')}: this part will be a draft and cannot back a fit` });
    if (p.trust && p.brand !== 'Generic') issues.push({ level: 'error', where: at, message: '"trust" is only for Generic definitional parts (a 27.2mm seatpost, a 40-622 tyre). Branded parts are always checked by a person' });
    own.set(p.key, { partType: p.partType, specs: v.specs, label: `${p.brand} ${p.model}` });
    for (const a of [p.modelCode, `${p.brand} ${p.model}`]) if (a) ownAlias.set(a.toLowerCase(), [...(ownAlias.get(a.toLowerCase()) ?? []), p.key]);
  });

  const bikes: BikeReport[] = pack.bikes.map((bike, i) => {
    const at = `${bike.brand} ${bike.model}`;
    const rep: BikeReport = { bike, components: {}, requires: [], issues: [] };
    const err = (where: string, message: string) => rep.issues.push({ level: 'error', where: `${at}${where ? ` › ${where}` : ''}`, message });
    if (bike.kind === 'retail' && bike.sources.length === 0) err('sources', 'Retail bikes need at least one source link (the maker’s spec sheet)');
    if (bike.yearFrom && bike.yearTo && bike.yearTo < bike.yearFrom) err('years', 'yearTo is before yearFrom');
    for (const [slot, ref] of Object.entries(bike.components)) {
      if (!isSlot(slot)) { err(slot, `"${slot}" is not a slot. Slots: frame, fork, headset, stem, handlebar, seatpost, saddle, bottom_bracket, crankset, chain, cassette, rear_derailleur, front_derailleur, shifter_rear, shifter_front, brake_lever_front, brake_lever_rear, wheel_front, wheel_rear, tire_front, tire_rear, brake_front, brake_rear, rotor_front, rotor_rear, …`); continue; }
      const aliases = ownAlias.get(ref.toLowerCase()) ?? [];
      const packKey = own.has(ref) ? ref : aliases.length === 1 ? aliases[0] : undefined;
      const part = aliases.length > 1 ? 'ambiguous' : packKey ? own.get(packKey) : resolve(ref);
      if (part === 'ambiguous') { err(slot, `"${ref}" matches more than one catalog part. Use the part key or exact part number`); continue; }
      if (!part) { err(slot, `No part "${ref}". Define it under parts, or use an existing key or part number`); continue; }
      if (!allowedSlots(part.partType, part.specs).includes(slot as Slot)) { err(slot, `${part.label} is a ${part.partType.replace(/_/g, ' ')} and cannot go in ${slot.replace(/_/g, ' ')}`); continue; }
      rep.components[slot] = { ref, packKey, part };
    }
    if (rep.issues.length === 0) {
      const as: Assignments = {};
      for (const [slot, { ref, part }] of Object.entries(rep.components)) as[slot as Slot] = { ref, partType: part.partType, specs: part.specs, verified: true, physical: false };
      const r = checkBuild(as);
      rep.verdict = r.verdict;
      rep.requires = r.requires;
      if (r.missingSlots.length) err('', `Stock build is missing: ${r.missingSlots.join(', ')}`);
      r.slotErrors.forEach((e) => err(e.slot, e.message));
      if (r.verdict === 'unknown' || r.verdict === 'incompatible') {
        [...r.connections, ...r.buildRules].filter((c) => c.verdict === 'unknown' || c.verdict === 'incompatible').forEach((c) =>
          c.findings.filter((f) => f.verdict !== 'compatible').forEach((f) => err(c.slots.join(' ↔ '), `${f.verdict === 'unknown' ? 'Missing data' : 'Does not fit'}: ${f.message}`)));
      }
    }
    void i;
    return rep;
  });

  return { issues, bikes, ok: [...issues, ...bikes.flatMap((b) => b.issues)].every((x) => x.level !== 'error') };
};

// ───────────────────────────── repo folder ─────────────────────────────

export const PACK_DIR = new URL('../../catalog/bikes/', import.meta.url);
export const TEMPLATES = { 'bike-pack.json': 'application/json', 'bikes.csv': 'text/csv', 'parts.csv': 'text/csv' } as const;
/** Starter files for a new pack (catalog/templates/): a JSON pack, or a bikes sheet plus a parts sheet. */
export const readTemplate = (name: keyof typeof TEMPLATES) => readFileSync(new URL(`../../catalog/templates/${name}`, import.meta.url), 'utf8');

/**
 * Read every pack in catalog/bikes/: *.json, and *.bikes.csv with an optional *.parts.csv next to it.
 * Syntax and shape problems throw (with the file name): the seed must not start on a broken file.
 */
export const readPackDir = (dir: string | URL = PACK_DIR): { file: string; pack: Pack }[] => {
  const path = typeof dir === 'string' ? dir : dir.pathname;
  if (!existsSync(path)) return [];
  const files = readdirSync(path).sort();
  const out: { file: string; pack: Pack }[] = [];
  for (const f of files) {
    let r: { pack?: Pack; issues: Issue[] } | undefined;
    if (f.endsWith('.json')) r = parsePackJson(readFileSync(join(path, f), 'utf8'), `${f}: `);
    else if (f.endsWith('.bikes.csv')) {
      const partsFile = join(path, f.replace(/\.bikes\.csv$/, '.parts.csv'));
      r = parsePackCsv(readFileSync(join(path, f), 'utf8'), existsSync(partsFile) ? readFileSync(partsFile, 'utf8') : '', `${f}: `);
    }
    if (!r) continue;
    const errors = r.issues.filter((x) => x.level === 'error');
    if (errors.length || !r.pack) throw new Error(`catalog/bikes/${f} is invalid:\n${errors.map((e) => `  ${e.where}: ${e.message}`).join('\n')}`);
    out.push({ file: f, pack: r.pack });
  }
  return out;
};

/**
 * Resolve component references against a list of parts: exact key, then part number, then
 * "Brand Model" (case-insensitive). Two hits for the same reference are reported as ambiguous.
 */
export const makeResolver = (parts: { key?: string; partType: PartType; brand: string; model: string; modelCode?: string | null; specs: Specs }[]): Resolver => {
  const idx = new Map<string, KnownPart[]>();
  const add = (k: string | undefined | null, p: KnownPart) => { if (!k) return; const key = k.toLowerCase(); idx.set(key, [...(idx.get(key) ?? []), p]); };
  for (const p of parts) {
    const v = validateSpecs(p.partType, p.specs);
    const known: KnownPart = { partType: p.partType, specs: v.ok ? v.specs : p.specs, label: `${p.brand} ${p.model}` };
    if (p.key) { idx.set(`key:${p.key}`, [known]); }
    add(p.modelCode, known);
    add(`${p.brand} ${p.model}`, known);
  }
  return (ref) => {
    const byKey = idx.get(`key:${ref}`);
    if (byKey) return byKey[0];
    const hits = idx.get(ref.toLowerCase());
    if (!hits) return undefined;
    return hits.length === 1 ? hits[0] : 'ambiguous';
  };
};

/** Human-readable report for the CLI. */
export const formatReport = (name: string, r: ReturnType<typeof checkPack>): string => {
  const lines = [`${r.ok ? '✓' : '✗'} ${name}`];
  for (const i of r.issues) lines.push(`    ${i.level === 'error' ? 'error' : 'warn '}  ${i.where}: ${i.message}`);
  for (const b of r.bikes) {
    const label = `${b.bike.brand} ${b.bike.model}${b.bike.yearFrom ? ` (${b.bike.yearFrom})` : ''}`;
    const errs = b.issues.filter((x) => x.level === 'error');
    if (!errs.length) lines.push(`    ok     ${label}: ${b.verdict === 'conditional' ? `builds, needs ${b.requires.join(', ')}` : 'builds'}`);
    else for (const e of errs) lines.push(`    error  ${e.where}: ${e.message}`);
  }
  return lines.join('\n');
};
