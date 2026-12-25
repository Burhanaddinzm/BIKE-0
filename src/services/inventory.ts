import { z } from 'zod';
import { config } from '../config.js';
import {
  deepMerge, getPath, isPartType, MEASUREMENT_RULES, measurementOverrides, missingFields, type PartType, type Specs,
} from '../domain/partTypes.js';
import { audit, tx, type Db } from '../db/pool.js';
import { badRequest, gate, notFound } from '../lib/errors.js';
import { searchWords } from '../lib/query.js';

export const ITEM_STATUSES = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold', 'scrapped'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** Allowed transitions. Gates are enforced in `transitionItem`. */
const TRANSITIONS: Record<ItemStatus, ItemStatus[]> = {
  intake: ['categorized', 'scrapped'],
  categorized: ['measured', 'verified', 'scrapped'],
  measured: ['verified', 'categorized', 'scrapped'],
  verified: ['listed', 'measured', 'scrapped'],
  listed: ['reserved', 'verified', 'scrapped'],
  // back to the bench when the sale falls through because the data behind the part turned out wrong
  reserved: ['sold', 'listed', 'measured', 'scrapped'],
  sold: [],
  scrapped: [],
};

/** Physical measurement is mandatory for used and generic-import parts — the highest mislabel risk. */
const needsMeasurement = (source: string) => source === 'used' || source === 'new_china';

/** Uploaded photos are /v1/photos/…; a web address is accepted for shops that host their own. */
const photoRef = z.string().max(2000).regex(/^(https?:\/\/|\/(?!\/))\S+$/, 'must be an uploaded photo (/v1/photos/…) or a web address');

export const itemInput = z.object({
  source: z.enum(['used', 'new_china', 'new_oem', 'new_aftermarket']),
  catalogPartId: z.string().uuid().nullish(),
  donorBikeId: z.string().uuid().nullish(),
  rawDescription: z.string().max(2000).nullish(),
  conditionGrade: z.enum(['new', 'A', 'B', 'C']).nullish(),
  cost: z.number().int().min(0).default(0),
  price: z.number().int().positive().nullish(),
  currency: z.string().length(3).toUpperCase().default(config.defaultCurrency),
  locationBin: z.string().max(40).nullish(),
  photos: z.array(photoRef).default([]),
  measurements: z.record(z.string(), z.number()).default({}),
  notes: z.string().max(4000).nullish(),
});
export type ItemInput = z.infer<typeof itemInput>;

const SELECT = `select i.*, c.part_type as c_part_type, c.brand as c_brand, c.model as c_model, c.model_code as c_model_code,
  c.specs as c_specs, c.spec_status as c_spec_status
  from inventory_items i left join catalog_parts c on c.id = i.catalog_part_id`;

export const effectiveSpecs = (row: any): Specs =>
  row.c_specs && isPartType(row.c_part_type) ? deepMerge(row.c_specs, measurementOverrides(row.c_part_type, row.measurements ?? {})) : {};

export const toItemDto = (r: any) => r && ({
  id: r.id,
  sku: r.sku,
  status: r.status,
  source: r.source,
  conditionGrade: r.condition_grade,
  partType: r.c_part_type ?? r.part_type,
  catalogPart: r.catalog_part_id ? { id: r.catalog_part_id, brand: r.c_brand, model: r.c_model, modelCode: r.c_model_code, specStatus: r.c_spec_status } : null,
  effectiveSpecs: effectiveSpecs(r),
  donorBikeId: r.donor_bike_id,
  rawDescription: r.raw_description,
  measurements: r.measurements,
  photos: r.photos,
  cost: r.cost,
  price: r.price,
  currency: r.currency,
  locationBin: r.location_bin,
  notes: r.notes,
  verifiedBy: r.verified_by,
  verifiedAt: r.verified_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const loadRow = async (db: Db, id: string, lock = false) => {
  const r = await db.query(`${SELECT} where i.id = $1${lock ? ' for update of i' : ''}`, [id]);
  if (!r.rows[0]) throw notFound('Inventory item', id);
  return r.rows[0];
};

/** The build a stock item is fitted in, if any. */
export type UsedIn = { buildId: string; name: string; slots: string[] };
const usedIn = async (db: Db, id: string): Promise<UsedIn | null> => {
  const rows = (await db.query('select s.slot, b.id, b.name from build_slots s join builds b on b.id = s.build_id where s.inventory_item_id = $1 order by s.slot', [id])).rows;
  return rows.length ? { buildId: rows[0].id, name: rows[0].name, slots: rows.map((r) => r.slot) } : null;
};

export const getItem = async (db: Db, id: string) => ({ ...toItemDto(await loadRow(db, id))!, usedIn: await usedIn(db, id) });

export const createItem = async (db: Db, input: ItemInput, actor?: string) => {
  let partType: string | null = null;
  if (input.catalogPartId) {
    const c = (await db.query('select part_type from catalog_parts where id = $1', [input.catalogPartId])).rows[0];
    if (!c) throw notFound('Catalog part', input.catalogPartId);
    partType = c.part_type;
  }
  const status: ItemStatus = input.catalogPartId ? 'categorized' : 'intake';
  const r = await db.query(
    `insert into inventory_items (part_type, catalog_part_id, donor_bike_id, source, condition_grade, status, raw_description, measurements, photos, cost, price, currency, location_bin, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
    [partType, input.catalogPartId ?? null, input.donorBikeId ?? null, input.source, input.conditionGrade ?? (input.source === 'used' ? null : 'new'), status,
      input.rawDescription ?? null, input.measurements, input.photos, input.cost, input.price ?? null, input.currency, input.locationBin ?? null, input.notes ?? null],
  );
  await audit(db, 'inventory_item', r.rows[0].id, 'create', { status }, actor);
  return getItem(db, r.rows[0].id);
};

export const listItems = async (db: Db, q: { status?: string; partType?: string; donorBikeId?: string; catalogPartId?: string; search?: string; limit: number; offset: number }) => {
  const r = await db.query(
    `${SELECT.replace('select i.*', 'select i.*, count(*) over() as total')}
     where ($1::text is null or i.status = $1)
       and ($2::text is null or coalesce(c.part_type, i.part_type) = $2)
       and ($3::uuid is null or i.donor_bike_id = $3)
       and ($4::uuid is null or i.catalog_part_id = $4)
       and ($5::text[] is null or concat_ws(' ', i.sku, i.raw_description, c.brand, c.model, c.model_code, i.location_bin, replace(coalesce(c.part_type, i.part_type), '_', ' ')) ilike all ($5::text[]))
     order by i.created_at desc, i.sku desc limit $6 offset $7`,
    [q.status ?? null, q.partType ?? null, q.donorBikeId ?? null, q.catalogPartId ?? null, searchWords(q.search), q.limit, q.offset],
  );
  return { total: Number(r.rows[0]?.total ?? 0), items: r.rows.map(toItemDto) };
};

export const itemPatch = z.object({
  conditionGrade: z.enum(['new', 'A', 'B', 'C']).optional(),
  price: z.number().int().positive().nullable().optional(),
  locationBin: z.string().max(40).nullable().optional(),
  photos: z.array(photoRef).optional(),
  notes: z.string().max(4000).nullable().optional(),
  cost: z.number().int().min(0).optional(),
});

export const updateItem = (id: string, patch: z.infer<typeof itemPatch>, actor?: string) => tx(async (db) => {
  const cur = await loadRow(db, id, true);
  if (['sold', 'scrapped'].includes(cur.status)) throw badRequest(`Item is ${cur.status}`);
  if (patch.conditionGrade && ['verified', 'listed', 'reserved'].includes(cur.status) && patch.conditionGrade !== cur.condition_grade) throw badRequest('Condition grade is locked after verification; move item back to measured first');
  if (patch.photos && ['verified', 'listed', 'reserved'].includes(cur.status)) throw badRequest(`Photos cannot be replaced while the item is ${cur.status}; upload more, or move it back to measured first`);
  if (patch.price === null && ['listed', 'reserved'].includes(cur.status)) throw badRequest(`A ${cur.status} item needs a price; take it off sale first`);
  await db.query(
    `update inventory_items set condition_grade = coalesce($2, condition_grade), price = case when $3::boolean then $4 else price end,
       location_bin = case when $5::boolean then $6 else location_bin end, photos = coalesce($7, photos),
       notes = case when $8::boolean then $9 else notes end, cost = coalesce($10, cost), updated_at = now() where id = $1`,
    [id, patch.conditionGrade ?? null, patch.price !== undefined, patch.price ?? null, patch.locationBin !== undefined, patch.locationBin ?? null,
      patch.photos ?? null, patch.notes !== undefined, patch.notes ?? null, patch.cost ?? null],
  );
  await audit(db, 'inventory_item', id, 'update', patch, actor);
  return getItem(db, id);
});

/** Link an item to a catalog part (manual categorisation or accepted AI suggestion). */
export const linkCatalogPart = async (db: Db, id: string, catalogPartId: string, actor?: string) => {
  const cur = await loadRow(db, id, true);
  if (!['intake', 'categorized', 'measured'].includes(cur.status)) throw badRequest(`Cannot recategorise an item in status ${cur.status}`);
  const c = (await db.query('select part_type from catalog_parts where id = $1', [catalogPartId])).rows[0];
  if (!c) throw notFound('Catalog part', catalogPartId);
  await db.query(`update inventory_items set catalog_part_id=$2, part_type=$3, status='categorized', updated_at=now() where id=$1`, [id, catalogPartId, c.part_type]);
  await audit(db, 'inventory_item', id, 'link_catalog', { catalogPartId, from: cur.catalog_part_id }, actor);
  return getItem(db, id);
};

// ───────────────────────────── zero-fault checks ─────────────────────────────

export type MeasurementCheck = { key: string; label: string; ok: boolean | null; message: string };

export const measurementChecks = (type: PartType, specs: Specs, m: Record<string, number>): MeasurementCheck[] => {
  const missing = missingFields(type, specs);
  return (MEASUREMENT_RULES[type] ?? []).map((r) => {
    const v = m[r.key];
    // A frame built around a motor has no bottom bracket shell to measure. Only "missing" when the part needs the spec.
    if (r.kind === 'matches' && getPath(specs, r.specPath) === undefined && !missing.includes(r.specPath)) return { key: r.key, label: r.label, ok: true, message: 'does not apply to this part' };
    if (v === undefined) return r.kind === 'record' && r.optional ? { key: r.key, label: r.label, ok: true, message: 'optional — not measured' } : { key: r.key, label: r.label, ok: null, message: 'not measured' };
    if (r.kind === 'record') return { key: r.key, label: r.label, ok: true, message: `recorded ${v}` };
    if (r.kind === 'matches') {
      const expected = getPath(specs, r.specPath);
      if (expected === undefined) return { key: r.key, label: r.label, ok: false, message: `catalog spec ${r.specPath} missing` };
      const ok = Math.abs(v - expected) <= r.toleranceMm + 1e-9;
      return { key: r.key, label: r.label, ok, message: ok ? `${v} matches ${expected}` : `measured ${v}, catalog says ${expected} (±${r.toleranceMm}) — wrong catalog link or mislabelled part` };
    }
    const limit = typeof r.limit === 'function' ? r.limit(specs) : r.limit;
    const ok = r.kind === 'max' ? v <= limit : v >= limit;
    return { key: r.key, label: r.label, ok, message: ok ? `${v} within limit ${limit}` : `${v} ${r.kind === 'max' ? 'exceeds' : 'below'} limit ${limit} — worn out` };
  });
};

/** Every reason this item cannot be sold under the no-return guarantee. Empty = sellable. */
export const verificationBlockers = (row: any): string[] => {
  const b: string[] = [];
  if (!row.catalog_part_id) return ['not identified yet: link it to a catalog part'];
  const type = row.c_part_type as PartType;
  if (row.c_spec_status !== 'verified') b.push(`the catalog part must be verified first (it is ${row.c_spec_status === 'draft' ? 'an incomplete draft' : 'waiting for review'})`);
  missingFields(type, row.c_specs).forEach((f) => b.push(`the catalog part is missing ${f}`));
  if (!row.condition_grade) b.push('condition grade not set');
  if ((row.photos?.length ?? 0) < config.minPhotosForListing) b.push(`needs at least ${config.minPhotosForListing} photos (has ${row.photos?.length ?? 0})`);
  if (needsMeasurement(row.source)) {
    for (const c of measurementChecks(type, effectiveSpecs(row), row.measurements ?? {})) {
      if (c.ok === null) b.push(`measurement missing: ${c.label}`);
      else if (!c.ok) b.push(`measurement failed: ${c.label} — ${c.message}`);
    }
  }
  return b;
};

export const sellability = async (db: Db, id: string) => {
  const row = await loadRow(db, id);
  const blockers = verificationBlockers(row);
  const listBlockers = [...blockers, ...(row.price ? [] : ['price not set'])];
  const build = await usedIn(db, id);
  return {
    status: row.status,
    verifiable: blockers.length === 0,
    listable: listBlockers.length === 0,
    blockers: listBlockers,
    /** Not a reason to refuse, but someone should know before advertising the part. */
    warnings: build ? [`Used in the build “${build.name}”: take it out before you sell it on its own`] : [],
    measurementChecks: row.catalog_part_id ? measurementChecks(row.c_part_type, effectiveSpecs(row), row.measurements ?? {}) : [],
  };
};

export const recordMeasurements = (id: string, measurements: Record<string, number>, actor?: string) => tx(async (db) => {
  const cur = await loadRow(db, id, true);
  if (!['intake', 'categorized', 'measured'].includes(cur.status)) throw badRequest(`Measurements are locked in status ${cur.status}; move back to measured first`);
  const merged = { ...(cur.measurements ?? {}), ...measurements };
  await db.query('update inventory_items set measurements=$2, updated_at=now() where id=$1', [id, merged]);
  await audit(db, 'inventory_item', id, 'measure', measurements, actor);
  const row = await loadRow(db, id);
  return { item: toItemDto(row), checks: row.catalog_part_id ? measurementChecks(row.c_part_type, effectiveSpecs(row), merged) : [] };
});

export const transitionItem = (id: string, to: ItemStatus, actor?: string) => tx(async (db) => {
  const row = await loadRow(db, id, true);
  const from = row.status as ItemStatus;
  if (!TRANSITIONS[from].includes(to)) throw badRequest(`Illegal transition ${from} → ${to}. Allowed: ${TRANSITIONS[from].join(', ') || 'none'}`);
  if (to === 'categorized' && !row.catalog_part_id) throw gate('Cannot categorise', ['link a catalog part first']);
  if (to === 'measured') {
    if (!row.catalog_part_id) throw gate('Cannot mark measured', ['not identified yet: link it to a catalog part']);
    const missing = measurementChecks(row.c_part_type, effectiveSpecs(row), row.measurements ?? {}).filter((c) => c.ok === null);
    if (missing.length) throw gate('Measurements incomplete', missing.map((c) => `measurement missing: ${c.label}`));
  }
  if (to === 'verified' && from !== 'listed') {
    if (from === 'categorized' && needsMeasurement(row.source)) throw gate('Used / generic parts must be measured first', ['transition to measured first']);
    const blockers = verificationBlockers(row);
    if (blockers.length) throw gate('Item fails zero-fault verification', blockers);
  }
  if (to === 'listed') {
    const blockers = [...verificationBlockers(row), ...(row.price ? [] : ['price not set'])];
    if (blockers.length) throw gate('Item cannot be listed', blockers);
  }
  // The last gate: the catalog data may have been corrected while the item sat reserved.
  if (to === 'sold') {
    const blockers = verificationBlockers(row);
    if (blockers.length) throw gate('Item cannot be sold', blockers);
  }
  // A scrapped part is gone, so a build that counted on it has an empty slot again.
  if (to === 'scrapped') await db.query('delete from build_slots where inventory_item_id = $1', [id]);
  await db.query(
    `update inventory_items set status=$2,
       verified_by = case when $2 = 'verified' and $4 <> 'listed' then $3 when $2 in ('measured','categorized') then null else verified_by end,
       verified_at = case when $2 = 'verified' and $4 <> 'listed' then now() when $2 in ('measured','categorized') then null else verified_at end,
       updated_at=now() where id=$1`,
    [id, to, actor ?? 'system', from],
  );
  await audit(db, 'inventory_item', id, 'transition', { from, to }, actor);
  return getItem(db, id);
});
