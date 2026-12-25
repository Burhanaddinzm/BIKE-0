import { z } from 'zod';
import { isPartType, missingFields, validateSpecs, PART_TYPES, type PartType } from '../domain/partTypes.js';
import { audit, tx, type Db } from '../db/pool.js';
import { badRequest, conflict, gate, notFound } from '../lib/errors.js';
import { searchWords } from '../lib/query.js';
import { recomputePartEdges, syncInterfaces } from './graph.js';

export const catalogInput = z.object({
  partType: z.enum(PART_TYPES as [PartType, ...PartType[]]),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(160),
  modelCode: z.string().max(80).nullish(),
  yearFrom: z.number().int().min(1900).max(2100).nullish(),
  yearTo: z.number().int().min(1900).max(2100).nullish(),
  specs: z.record(z.string(), z.any()).default({}),
  origin: z.enum(['oem', 'aftermarket', 'china_generic']).nullish(),
  source: z.enum(['seed', 'ai', 'manual', 'import']).default('manual'),
  notes: z.string().max(4000).nullish(),
});
export type CatalogInput = z.infer<typeof catalogInput>;

export const toCatalogDto = (r: any) => r && ({
  id: r.id,
  partType: r.part_type,
  brand: r.brand,
  model: r.model,
  modelCode: r.model_code,
  yearFrom: r.year_from,
  yearTo: r.year_to,
  specs: r.specs,
  specStatus: r.spec_status,
  source: r.source,
  origin: r.origin,
  missingFields: isPartType(r.part_type) ? missingFields(r.part_type, r.specs) : [],
  verifiedBy: r.verified_by,
  verifiedAt: r.verified_at,
  notes: r.notes,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const checkedSpecs = (type: PartType, specs: unknown) => {
  const v = validateSpecs(type, specs);
  if (!v.ok) throw badRequest(`Invalid ${type} specs`, v.errors);
  return v.specs;
};

export const createCatalogPart = async (db: Db, input: CatalogInput, actor?: string) => {
  const specs = checkedSpecs(input.partType, input.specs);
  const status = missingFields(input.partType, specs).length ? 'draft' : 'needs_review';
  try {
    const r = await db.query(
      `insert into catalog_parts (part_type, brand, model, model_code, year_from, year_to, specs, spec_status, source, origin, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [input.partType, input.brand, input.model, input.modelCode ?? null, input.yearFrom ?? null, input.yearTo ?? null, specs, status, input.source, input.origin ?? null, input.notes ?? null],
    );
    const row = r.rows[0];
    await syncInterfaces(db, row.id, input.partType, specs);
    await recomputePartEdges(db, row.id);
    await audit(db, 'catalog_part', row.id, 'create', { source: input.source }, actor);
    return toCatalogDto(row);
  } catch (e: any) {
    if (e.code === '23505') throw conflict(`Catalog part already exists: ${input.brand} ${input.modelCode ?? input.model} (${input.partType})`);
    throw e;
  }
};

export const getCatalogPart = async (db: Db, id: string) => {
  const r = await db.query('select * from catalog_parts where id = $1', [id]);
  if (!r.rows[0]) throw notFound('Catalog part', id);
  return toCatalogDto(r.rows[0]);
};

export const listCatalogParts = async (db: Db, q: { partType?: string; brand?: string; search?: string; specStatus?: string; limit: number; offset: number }) => {
  const r = await db.query(
    `select *, count(*) over() as total from catalog_parts
     where ($1::text is null or part_type = $1)
       and ($2::text is null or lower(brand) = lower($2))
       and ($3::text[] is null or (brand || ' ' || model || ' ' || coalesce(model_code,'')) ilike all ($3::text[]))
       and ($4::text is null or spec_status = $4)
     order by part_type, brand, model, id limit $5 offset $6`,
    [q.partType ?? null, q.brand ?? null, searchWords(q.search), q.specStatus ?? null, q.limit, q.offset],
  );
  return { total: Number(r.rows[0]?.total ?? 0), items: r.rows.map(toCatalogDto) };
};

/** Key order says nothing about a spec: jsonb hands keys back in its own order. */
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`
      : JSON.stringify(v);

/**
 * A verification covers these specs under this brand and part number. Change either and a person has to look again:
 * the part goes back to needs_review and stock built on it back to measured. Saving without changing them, or
 * tidying the name or notes, keeps the verification.
 */
export const updateCatalogPart = (id: string, patch: Partial<CatalogInput>, actor?: string) => tx(async (db) => {
  const cur = (await db.query('select * from catalog_parts where id = $1 for update', [id])).rows[0];
  if (!cur) throw notFound('Catalog part', id);
  const type = (patch.partType ?? cur.part_type) as PartType;
  const specs = patch.specs !== undefined || type !== cur.part_type ? checkedSpecs(type, patch.specs ?? cur.specs) : cur.specs;
  const specsChanged = type !== cur.part_type || canonical(specs) !== canonical(cur.specs);
  const same = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const identityChanged = (patch.brand !== undefined && !same(patch.brand, cur.brand)) || (patch.modelCode !== undefined && !same(patch.modelCode, cur.model_code));
  const recheck = specsChanged || identityChanged;
  const status = recheck ? (missingFields(type, specs).length ? 'draft' : 'needs_review') : cur.spec_status;
  const r = await db.query(
    `update catalog_parts set part_type=$2, brand=$3, model=$4, model_code=$5, year_from=$6, year_to=$7, specs=$8, spec_status=$9,
       origin=$10, notes=$11, verified_by = case when $9 = 'verified' then verified_by end, verified_at = case when $9 = 'verified' then verified_at end, updated_at=now()
     where id=$1 returning *`,
    [id, type, patch.brand ?? cur.brand, patch.model ?? cur.model, patch.modelCode !== undefined ? patch.modelCode : cur.model_code,
      patch.yearFrom !== undefined ? patch.yearFrom : cur.year_from, patch.yearTo !== undefined ? patch.yearTo : cur.year_to, specs, status,
      patch.origin !== undefined ? patch.origin : cur.origin, patch.notes !== undefined ? patch.notes : cur.notes],
  ).catch((e: any) => {
    if (e.code === '23505') throw conflict(`Another ${type.replace(/_/g, ' ')} in the catalog already has this brand and part number`);
    throw e;
  });
  if (specsChanged) {
    await syncInterfaces(db, id, type, specs);
    await recomputePartEdges(db, id);
  }
  // Items verified against the old data are no longer verified. A reserved one stays reserved and is stopped at "sold".
  if (recheck) await db.query(`update inventory_items set status='measured', verified_by=null, verified_at=null, updated_at=now() where catalog_part_id=$1 and status in ('verified','listed')`, [id]);
  if (type !== cur.part_type) await db.query('update inventory_items set part_type=$2, updated_at=now() where catalog_part_id=$1', [id, type]);
  await audit(db, 'catalog_part', id, 'update', { specsChanged, ...(identityChanged ? { from: { brand: cur.brand, modelCode: cur.model_code } } : {}), before: specsChanged ? cur.specs : undefined }, actor);
  return toCatalogDto(r.rows[0]);
});

/** Human sign-off. Refused while any required field is missing. */
export const verifyCatalogPart = async (db: Db, id: string, verifier: string, reference?: string) => {
  const cur = (await db.query('select * from catalog_parts where id = $1', [id])).rows[0];
  if (!cur) throw notFound('Catalog part', id);
  const missing = missingFields(cur.part_type, cur.specs);
  if (missing.length) throw gate('Cannot verify: specification incomplete', missing.map((m) => `missing ${m}`));
  const r = await db.query(`update catalog_parts set spec_status='verified', verified_by=$2, verified_at=now(), updated_at=now() where id=$1 returning *`, [id, verifier]);
  await audit(db, 'catalog_part', id, 'verify', { reference }, verifier);
  return toCatalogDto(r.rows[0]);
};

/** Exact part-number matches first, then variants sharing the prefix (BB-UN300 → BB-UN300 68x122.5). */
export const findCatalogByCode = async (db: Db, modelCode: string, partType?: string) =>
  (await db.query(
    `with n as (select regexp_replace(lower($1), '[^a-z0-9]', '', 'g') as code)
     select c.*, regexp_replace(lower(c.model_code), '[^a-z0-9]', '', 'g') = n.code as exact
     from catalog_parts c, n
     where c.model_code is not null and length(n.code) >= 4
       and regexp_replace(lower(c.model_code), '[^a-z0-9]', '', 'g') like n.code || '%'
       and ($2::text is null or c.part_type = $2)
     order by exact desc, c.spec_status = 'verified' desc, c.model_code limit 10`,
    [modelCode, partType ?? null])).rows.map((r) => ({ ...toCatalogDto(r), exactCodeMatch: r.exact as boolean }));
