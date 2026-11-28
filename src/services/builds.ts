import { z } from 'zod';
import { checkBuild, evaluateCandidate, type Assignments, type BuildPart } from '../domain/engine.js';
import { allowedSlots, isSlot, partTypesForSlot, SLOTS, type PartType, type Slot } from '../domain/partTypes.js';
import { CONNECTIONS, VERDICTS } from '../domain/rules.js';
import { audit, tx, type Db } from '../db/pool.js';
import { badRequest, notFound } from '../lib/errors.js';
import { qbool } from '../lib/query.js';
import { effectiveSpecs, toItemDto } from './inventory.js';
import { toCatalogDto } from './catalog.js';

const VERIFIED_ITEM = new Set(['verified', 'listed', 'reserved', 'sold']);
const SCAN_BATCH = 500;
const MAX_SCAN = Number(process.env.CANDIDATE_MAX_SCAN ?? 50000);

const fromCatalogRow = (r: any): BuildPart => ({ ref: r.id, partType: r.part_type, specs: r.specs, verified: r.spec_status === 'verified', physical: false });
const fromItemRow = (r: any): BuildPart => ({
  ref: r.id, partType: r.c_part_type, specs: effectiveSpecs(r), verified: r.c_spec_status === 'verified' && VERIFIED_ITEM.has(r.status), physical: true,
});

const ITEM_SELECT = `select i.*, c.part_type as c_part_type, c.brand as c_brand, c.model as c_model, c.model_code as c_model_code, c.specs as c_specs, c.spec_status as c_spec_status
  from inventory_items i join catalog_parts c on c.id = i.catalog_part_id`;

type Loaded = { assignments: Assignments; catalogIds: Partial<Record<Slot, string>>; display: Record<string, unknown> };

export const loadBuild = async (db: Db, buildId: string): Promise<Loaded & { build: any }> => {
  const build = (await db.query('select * from builds where id = $1', [buildId])).rows[0];
  if (!build) throw notFound('Build', buildId);
  const slots = (await db.query('select * from build_slots where build_id = $1', [buildId])).rows;
  const out: Loaded = { assignments: {}, catalogIds: {}, display: {} };
  for (const s of slots) {
    if (s.inventory_item_id) {
      const r = (await db.query(`${ITEM_SELECT} where i.id = $1`, [s.inventory_item_id])).rows[0];
      out.assignments[s.slot as Slot] = fromItemRow(r);
      out.catalogIds[s.slot as Slot] = r.catalog_part_id;
      out.display[s.slot] = { kind: 'inventory', item: toItemDto(r) };
    } else {
      const r = (await db.query('select * from catalog_parts where id = $1', [s.catalog_part_id])).rows[0];
      out.assignments[s.slot as Slot] = fromCatalogRow(r);
      out.catalogIds[s.slot as Slot] = r.id;
      out.display[s.slot] = { kind: 'catalog', part: toCatalogDto(r) };
    }
  }
  return { ...out, build };
};

export const loadBikeModel = async (db: Db, bikeModelId: string): Promise<Loaded & { model: any }> => {
  const model = (await db.query('select * from bike_models where id = $1', [bikeModelId])).rows[0];
  if (!model) throw notFound('Bike model', bikeModelId);
  const rows = (await db.query('select bmc.slot, c.* from bike_model_components bmc join catalog_parts c on c.id = bmc.catalog_part_id where bmc.bike_model_id = $1', [bikeModelId])).rows;
  const out: Loaded = { assignments: {}, catalogIds: {}, display: {} };
  for (const r of rows) {
    out.assignments[r.slot as Slot] = fromCatalogRow(r);
    out.catalogIds[r.slot as Slot] = r.id;
    out.display[r.slot] = { kind: 'catalog', part: toCatalogDto(r) };
  }
  return { ...out, model };
};

export const candidateQuery = z.object({
  slot: z.string().refine(isSlot, 'unknown slot'),
  scope: z.enum(['inventory', 'catalog']).default('inventory'),
  includeUnverified: qbool(false),
  includeConditional: qbool(true),
  source: z.enum(['used', 'new_china', 'new_oem', 'new_aftermarket']).optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type CandidateQuery = z.infer<typeof candidateQuery>;

/**
 * Two-stage search:
 *  1. SQL prefilter through materialised compat_edges against every filled neighbour (graph traversal).
 *  2. Full engine evaluation on effective (measured) specs, including multi-part rules.
 */
export const findCandidates = async (db: Db, loaded: Loaded, q: CandidateQuery, excludeItemIds: string[] = []) => {
  const slot = q.slot as Slot;
  const types = partTypesForSlot(slot);
  const params: unknown[] = [types];
  const where: string[] = ['c.part_type = any($1)'];
  // prefilter via graph edges for each filled neighbour
  for (const conn of CONNECTIONS) {
    const side = conn.a === slot ? 'a' : conn.b === slot ? 'b' : null;
    if (!side) continue;
    const nSlot = side === 'a' ? conn.b : conn.a;
    const nId = loaded.catalogIds[nSlot];
    if (!nId) continue;
    params.push(conn.id, nId);
    const ci = params.length - 1, ni = params.length;
    where.push(side === 'a'
      ? `exists (select 1 from compat_edges e where e.connection = $${ci} and e.part_a = c.id and e.part_b = $${ni})`
      : `exists (select 1 from compat_edges e where e.connection = $${ci} and e.part_b = c.id and e.part_a = $${ni})`);
  }

  let sql: string;
  if (q.scope === 'catalog') {
    if (!q.includeUnverified) where.push(`c.spec_status = 'verified'`);
    sql = `select c.* from catalog_parts c where ${where.join(' and ')} order by c.id`;
  } else {
    params.push(q.includeUnverified ? ['categorized', 'measured', 'verified', 'listed'] : ['verified', 'listed']);
    where.push(`i.status = any($${params.length})`);
    params.push(excludeItemIds);
    where.push(`not (i.id = any($${params.length}::uuid[]))`);
    if (q.source) { params.push(q.source); where.push(`i.source = $${params.length}`); }
    if (q.maxPrice) { params.push(q.maxPrice); where.push(`i.price <= $${params.length}`); }
    sql = `${ITEM_SELECT} where ${where.join(' and ')} order by i.price nulls last, i.id`;
  }
  // Batched scan: every graph-prefiltered row is evaluated (no silent cap) up to MAX_SCAN, which is reported.
  const rows: any[] = [];
  let truncated = false;
  for (let offset = 0; ; offset += SCAN_BATCH) {
    const batch = (await db.query(`${sql} limit ${SCAN_BATCH} offset ${offset}`, params)).rows;
    rows.push(...batch);
    if (batch.length < SCAN_BATCH) break;
    if (rows.length >= MAX_SCAN) { truncated = true; break; }
  }

  const base: Assignments = { ...loaded.assignments };
  delete base[slot];
  const results = rows
    .map((r) => {
      const part = q.scope === 'catalog' ? fromCatalogRow(r) : fromItemRow(r);
      if (!allowedSlots(part.partType as PartType, part.specs).includes(slot)) return null;
      const report = evaluateCandidate(base, slot, part);
      return { report, row: r };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .filter(({ report }) => report.verdict === 'compatible' || (q.includeConditional && report.verdict === 'conditional') || (q.includeUnverified && report.verdict === 'unknown'))
    .sort((x, y) =>
      Number(y.report.guaranteedFit) - Number(x.report.guaranteedFit)
      || VERDICTS.indexOf(x.report.verdict) - VERDICTS.indexOf(y.report.verdict)
      || (x.row.price ?? Infinity) - (y.row.price ?? Infinity))
    .slice(0, q.limit);

  return {
    slot,
    filledNeighbours: Object.keys(loaded.catalogIds).filter((s) => s !== slot),
    scanned: rows.length,
    truncated,
    count: results.length,
    candidates: results.map(({ report, row }) => ({
      ...(q.scope === 'catalog' ? { catalogPart: toCatalogDto(row) } : { item: toItemDto(row) }),
      verdict: report.verdict,
      guaranteedFit: report.guaranteedFit,
      requires: report.requires,
      checks: [...report.connections, ...report.buildRules],
    })),
  };
};

// ───────────────────────────── build CRUD ─────────────────────────────

export const createBuild = async (db: Db, input: { name: string; notes?: string | null }, actor?: string) => {
  const r = await db.query(`insert into builds (name, notes) values ($1, $2) returning *`, [input.name, input.notes ?? null]);
  await audit(db, 'build', r.rows[0].id, 'create', input, actor);
  return r.rows[0];
};

/** Start a build from a retail bike: every slot is pre-filled with the stock catalog part. */
export const buildFromBikeModel = (bikeModelId: string, name: string | undefined, actor?: string) => tx(async (db) => {
  const m = (await db.query('select * from bike_models where id = $1', [bikeModelId])).rows[0];
  if (!m) throw notFound('Bike model', bikeModelId);
  const b = (await db.query(`insert into builds (name, kind, bike_model_id) values ($1, 'retail', $2) returning *`, [name ?? `${m.brand} ${m.model}`, bikeModelId])).rows[0];
  await db.query(`insert into build_slots (build_id, slot, catalog_part_id) select $1, slot, catalog_part_id from bike_model_components where bike_model_id = $2`, [b.id, bikeModelId]);
  await audit(db, 'build', b.id, 'create_from_model', { bikeModelId }, actor);
  return b;
});

export const setSlot = (buildId: string, slot: string, ref: { inventoryItemId?: string; catalogPartId?: string }, actor?: string) => tx(async (db) => {
  if (!isSlot(slot)) throw badRequest(`Unknown slot ${slot}. Valid: ${SLOTS.join(', ')}`);
  if (!!ref.inventoryItemId === !!ref.catalogPartId) throw badRequest('Provide exactly one of inventoryItemId or catalogPartId');
  if (!(await db.query('select 1 from builds where id = $1', [buildId])).rowCount) throw notFound('Build', buildId);
  let part: BuildPart;
  if (ref.inventoryItemId) {
    const r = (await db.query(`${ITEM_SELECT} where i.id = $1`, [ref.inventoryItemId])).rows[0];
    if (!r) throw badRequest('Inventory item not found or not categorised yet');
    if (['sold', 'scrapped'].includes(r.status)) throw badRequest(`Item is ${r.status}`);
    const used = (await db.query('select build_id, slot from build_slots where inventory_item_id = $1 and build_id <> $2', [ref.inventoryItemId, buildId])).rows;
    if (used.length) throw badRequest(`Item already allocated to build ${used[0].build_id} (${used[0].slot})`);
    part = fromItemRow(r);
  } else {
    const r = (await db.query('select * from catalog_parts where id = $1', [ref.catalogPartId])).rows[0];
    if (!r) throw notFound('Catalog part', ref.catalogPartId);
    part = fromCatalogRow(r);
  }
  if (!allowedSlots(part.partType, part.specs).includes(slot)) throw badRequest(`${part.partType} cannot occupy ${slot}. Allowed: ${allowedSlots(part.partType, part.specs).join(', ')}`);
  await db.query(
    `insert into build_slots (build_id, slot, catalog_part_id, inventory_item_id) values ($1,$2,$3,$4)
     on conflict (build_id, slot) do update set catalog_part_id = excluded.catalog_part_id, inventory_item_id = excluded.inventory_item_id`,
    [buildId, slot, ref.catalogPartId ?? null, ref.inventoryItemId ?? null],
  );
  await audit(db, 'build', buildId, 'set_slot', { slot, ...ref }, actor);
  return { buildId, slot, ...ref };
});

export const clearSlot = async (db: Db, buildId: string, slot: string) => {
  await db.query('delete from build_slots where build_id = $1 and slot = $2', [buildId, slot]);
};

export const buildReport = async (db: Db, buildId: string) => {
  const l = await loadBuild(db, buildId);
  return { build: l.build, slots: l.display, report: checkBuild(l.assignments) };
};

export const allocatedItemIds = async (db: Db, exceptBuildId?: string) =>
  (await db.query('select inventory_item_id from build_slots where inventory_item_id is not null and ($1::uuid is null or build_id <> $1)', [exceptBuildId ?? null])).rows.map((r) => r.inventory_item_id);
