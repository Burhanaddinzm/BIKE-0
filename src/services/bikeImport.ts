import { z } from 'zod';
import { validateSpecs, type PartType, type Specs } from '../domain/partTypes.js';
import { audit, tx, type Db } from '../db/pool.js';
import { badRequest } from '../lib/errors.js';
import { bikeNotes, SEED_PARTS } from '../seed/catalog.js';
import { checkPack, parsePackCsv, parsePackJson, type Issue, type KnownPart, type Pack } from '../seed/packs.js';
import { createCatalogPart } from './catalog.js';

/**
 * Import bikes from a pack (JSON, or a bikes CSV plus an optional parts CSV) into a running shop.
 * dryRun (the default) only reports: per bike, whether the stock build checks out and which parts
 * would be created. Nothing is written unless every bike passes.
 *
 * Imported parts and bikes are never verified: they land as needs_review (or draft when a required
 * field is missing) and go through the normal review.
 */
export const importInput = z.object({
  json: z.unknown().optional(),
  bikesCsv: z.string().optional(),
  partsCsv: z.string().optional(),
  dryRun: z.boolean().default(true),
}).refine((x) => x.json !== undefined || x.bikesCsv, 'Send json, or bikesCsv (and optionally partsCsv)');

type Row = { id: string; part_type: PartType; brand: string; model: string; model_code: string | null; specs: Specs; spec_status: string };
type Known = KnownPart & { id: string; status: string };

const identity = (partType: string, brand: string, model: string, modelCode?: string | null) =>
  `${partType}|${brand.toLowerCase()}|${(modelCode ?? model).toLowerCase()}`;

export const importBikes = async (db: Db, input: z.infer<typeof importInput>, actor?: string) => {
  const parsed = input.json !== undefined ? parsePackJson(input.json) : parsePackCsv(input.bikesCsv ?? '', input.partsCsv ?? '');
  if (!parsed.pack) return { ok: false, dryRun: input.dryRun, issues: parsed.issues, bikes: [], newParts: [], reusedParts: [] };
  const pack: Pack = parsed.pack;

  const rows = (await db.query<Row>('select id, part_type, brand, model, model_code, specs, spec_status from catalog_parts')).rows;
  const byIdentity = new Map(rows.map((r) => [identity(r.part_type, r.brand, r.model, r.model_code), r]));
  const known = (r: Row): Known => ({ id: r.id, status: r.spec_status, partType: r.part_type, specs: r.specs, label: `${r.brand} ${r.model}` });

  // reference → catalog rows: seed key, part number, "Brand Model"
  const idx = new Map<string, Known[]>();
  const add = (k: string | null | undefined, v: Known) => { if (k) idx.set(k.toLowerCase(), [...(idx.get(k.toLowerCase()) ?? []).filter((x) => x.id !== v.id), v]); };
  for (const r of rows) { add(r.model_code, known(r)); add(`${r.brand} ${r.model}`, known(r)); }
  const seedKey = new Map<string, Known>();
  for (const p of SEED_PARTS) { const r = byIdentity.get(identity(p.partType, p.brand, p.model, p.modelCode)); if (r) seedKey.set(p.key, known(r)); }

  // Pack parts already in the catalog are reused, not duplicated.
  const issues: Issue[] = [...parsed.issues];
  const reused = new Map<string, Known>();
  const fresh = pack.parts.filter((p) => {
    const r = byIdentity.get(identity(p.partType, p.brand, p.model, p.modelCode));
    if (!r) return true;
    reused.set(p.key, known(r));
    issues.push({ level: 'warning', where: `parts › ${p.key}`, message: `Already in the catalog as ${r.brand} ${r.model}: the existing part is used` });
    return false;
  });

  const resolve = (ref: string) => {
    const hit = reused.get(ref) ?? seedKey.get(ref);
    if (hit) return hit;
    const hits = idx.get(ref.toLowerCase());
    return !hits ? undefined : hits.length === 1 ? hits[0] : 'ambiguous' as const;
  };
  const report = checkPack({ parts: fresh, bikes: pack.bikes }, resolve, { isKnownKey: (k) => seedKey.has(k) });
  issues.push(...report.issues);

  for (const b of report.bikes) {
    const exists = await db.query('select 1 from bike_models where lower(brand) = lower($1) and lower(model) = lower($2) and coalesce(year_from, 0) = $3', [b.bike.brand, b.bike.model, b.bike.yearFrom ?? 0]);
    if (exists.rowCount) b.issues.push({ level: 'error', where: `${b.bike.brand} ${b.bike.model}`, message: 'This bike (brand, model and first year) is already in the catalog' });
  }
  const ok = report.ok && report.bikes.every((b) => b.issues.every((i) => i.level !== 'error'));
  const summary = {
    ok, dryRun: input.dryRun, issues,
    newParts: fresh.map((p) => ({ key: p.key, partType: p.partType, brand: p.brand, model: p.model, modelCode: p.modelCode ?? null })),
    reusedParts: [...reused].map(([key, k]) => ({ key, id: k.id, label: k.label })),
    bikes: report.bikes.map((b) => ({
      brand: b.bike.brand, model: b.bike.model, yearFrom: b.bike.yearFrom ?? null, category: b.bike.category,
      verdict: b.verdict ?? null, requires: b.requires, issues: b.issues,
      components: Object.fromEntries(Object.entries(b.components).map(([slot, c]) => [slot, { ref: c.ref, label: c.part.label, existing: !c.packKey }])),
    })),
    created: null as null | { bikes: { id: string; brand: string; model: string }[]; parts: number },
  };
  if (input.dryRun || !ok) return summary;
  if (pack.bikes.length === 0) throw badRequest('The pack has no bikes');

  summary.created = await tx(async (c) => {
    const ids = new Map<string, string>();
    for (const p of fresh) {
      const v = validateSpecs(p.partType, p.specs);
      if (!v.ok) throw badRequest(`Part ${p.key} has invalid specs`);
      const r = await createCatalogPart(c, { partType: p.partType, brand: p.brand, model: p.model, modelCode: p.modelCode, specs: v.specs, origin: p.origin, source: 'import' }, actor);
      ids.set(p.key, r.id);
    }
    const created: { id: string; brand: string; model: string }[] = [];
    for (const b of report.bikes) {
      const m = (await c.query(
        `insert into bike_models (brand, model, year_from, year_to, category, kind, notes, spec_status) values ($1,$2,$3,$4,$5,$6,$7,'needs_review') returning id`,
        [b.bike.brand, b.bike.model, b.bike.yearFrom ?? null, b.bike.yearTo ?? null, b.bike.category, b.bike.kind, bikeNotes(b.bike)])).rows[0];
      for (const [slot, comp] of Object.entries(b.components)) {
        const partId = comp.packKey ? ids.get(comp.packKey) : (comp.part as Known).id;
        if (!partId) throw badRequest(`${b.bike.model} ${slot}: part ${comp.ref} was not created`);
        await c.query('insert into bike_model_components (bike_model_id, slot, catalog_part_id) values ($1,$2,$3)', [m.id, slot, partId]);
      }
      await audit(c, 'bike_model', m.id, 'import', { components: Object.keys(b.components).length }, actor);
      created.push({ id: m.id, brand: b.bike.brand, model: b.bike.model });
    }
    return { bikes: created, parts: fresh.length };
  });
  return summary;
};
