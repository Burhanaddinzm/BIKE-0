import { z } from 'zod';
import { config } from '../config.js';
import { checkBuild } from '../domain/engine.js';
import { allowedSlots, isSlot, PART_TYPES, plainName, SLOTS, type PartType, type Slot } from '../domain/partTypes.js';
import { audit, getPool, tx, type Db } from '../db/pool.js';
import { badRequest, notFound } from '../lib/errors.js';
import { searchWords } from '../lib/query.js';
import { loadBikeModel } from './builds.js';
import { parseListing } from '../ai/ruleParser.js';
import { categorize } from './categorize.js';
import { createItem } from './inventory.js';

// ───────────────────────────── bike models ─────────────────────────────

export const bikeModelInput = z.object({
  brand: z.string().min(1),
  model: z.string().min(1),
  yearFrom: z.number().int().nullish(),
  yearTo: z.number().int().nullish(),
  category: z.string().nullish(),
  kind: z.enum(['retail', 'archetype']).default('retail'),
  notes: z.string().nullish(),
  components: z.record(z.string(), z.string().uuid()).default({}), // slot → catalog part id
});

export const createBikeModel = (input: z.infer<typeof bikeModelInput>, actor?: string) => tx(async (db) => {
  for (const s of Object.keys(input.components)) if (!isSlot(s)) throw badRequest(`Unknown slot ${s}`);
  const m = (await db.query(
    `insert into bike_models (brand, model, year_from, year_to, category, kind, notes) values ($1,$2,$3,$4,$5,$6,$7) returning *`,
    [input.brand, input.model, input.yearFrom ?? null, input.yearTo ?? null, input.category ?? null, input.kind, input.notes ?? null])).rows[0];
  for (const [slot, partId] of Object.entries(input.components)) {
    const p = (await db.query('select part_type, specs from catalog_parts where id = $1', [partId])).rows[0];
    if (!p) throw notFound('Catalog part', partId);
    if (!allowedSlots(p.part_type, p.specs).includes(slot as Slot)) throw badRequest(`${p.part_type} cannot occupy ${slot}`);
    await db.query('insert into bike_model_components (bike_model_id, slot, catalog_part_id) values ($1,$2,$3)', [m.id, slot, partId]);
  }
  await audit(db, 'bike_model', m.id, 'create', { components: Object.keys(input.components).length }, actor);
  return m;
});

export const listBikeModels = async (db: Db, q: { search?: string; kind?: string }) =>
  (await db.query(
    `select m.*, (select count(*)::int from bike_model_components c where c.bike_model_id = m.id) as component_count
     from bike_models m where ($1::text[] is null or concat_ws(' ', m.brand, m.model, m.year_from, m.year_to) ilike all ($1::text[])) and ($2::text is null or m.kind = $2)
     order by m.kind, m.brand, m.model, m.year_from`, [searchWords(q.search), q.kind ?? null])).rows;

/** Bike model with its components and a self-consistency check of the stock build. */
export const getBikeModel = async (db: Db, id: string) => {
  const l = await loadBikeModel(db, id);
  return { ...l.model, components: l.display, consistency: checkBuild(l.assignments) };
};

// ───────────────────────────── donor bikes ─────────────────────────────

export const donorInput = z.object({
  bikeModelId: z.string().uuid().nullish(),
  description: z.string().min(1).max(2000),
  acquisitionCost: z.number().int().min(0).default(0),
  currency: z.string().length(3).toUpperCase().default(config.defaultCurrency),
  notes: z.string().nullish(),
});

export const createDonor = async (db: Db, input: z.infer<typeof donorInput>, actor?: string) => {
  const r = await db.query(
    `insert into donor_bikes (bike_model_id, description, acquisition_cost, currency, notes) values ($1,$2,$3,$4,$5) returning *`,
    [input.bikeModelId ?? null, input.description, input.acquisitionCost, input.currency, input.notes ?? null]);
  await audit(db, 'donor_bike', r.rows[0].id, 'create', input, actor);
  return r.rows[0];
};

export const getDonor = async (db: Db, id: string) => {
  const d = (await db.query('select * from donor_bikes where id = $1', [id])).rows[0];
  if (!d) throw notFound('Donor bike', id);
  const items = (await db.query(
    `select i.id, i.sku, i.status, i.part_type, i.cost, i.price, i.currency, c.brand, c.model from inventory_items i left join catalog_parts c on c.id = i.catalog_part_id
     where i.donor_bike_id = $1 order by i.sku`, [id])).rows;
  const worth = (...statuses: string[]) => items.filter((i) => statuses.includes(i.status) && i.currency === d.currency).reduce((s, i) => s + (i.price ?? 0), 0);
  return { ...d, items, economics: { acquisitionCost: d.acquisition_cost, listedValue: worth('listed', 'reserved'), soldValue: worth('sold') } };
};

export const listDonors = async (db: Db) =>
  (await db.query(`select d.*, m.brand as model_brand, m.model as model_name, (select count(*)::int from inventory_items i where i.donor_bike_id = d.id) as item_count
                   from donor_bikes d left join bike_models m on m.id = d.bike_model_id order by d.created_at desc`)).rows;

/** Relative value weights used to spread a donor bike's purchase price over its parts (for margin tracking). */
const COST_WEIGHT: Record<PartType, number> = {
  drive_unit: 30, battery: 30, frame: 25, fork: 12, wheel: 10, rear_shock: 8, crankset: 6, rear_derailleur: 5, integrated_lever: 6, ebike_display: 4,
  shifter: 3, brake: 3, cassette: 3, front_derailleur: 2, handlebar: 2, stem: 2, seatpost: 2, saddle: 2, tire: 2,
  bottom_bracket: 1, chain: 1, headset: 1, brake_lever: 1, rotor: 1, dropper_remote: 1,
};

const spreadCost = (total: number, types: PartType[]) => {
  const ws = types.map((t) => COST_WEIGHT[t]);
  const sum = ws.reduce((a, b) => a + b, 0) || 1;
  const costs = ws.map((w) => Math.floor((total * w) / sum));
  if (costs.length) costs[0]! += total - costs.reduce((a, b) => a + b, 0);
  return costs;
};

export const stripInput = z.object({
  mode: z.enum(['from_model', 'manual']),
  /** from_model: which slots were actually recovered (default: all). Missing/broken parts are simply not listed. */
  slots: z.array(z.string()).optional(),
  /** manual: one entry per recovered part */
  parts: z.array(z.object({ description: z.string().min(3), partTypeHint: z.enum(PART_TYPES as [PartType, ...PartType[]]).optional() })).optional(),
  autoCategorize: z.boolean().default(true),
  locationBin: z.string().max(40).optional(),
});

/**
 * Strip a donor bike into inventory.
 * from_model: the bike model is known → items are created already linked to catalog parts (fastest intake).
 * manual: free-text per part → AI categorisation runs queue for human review.
 * Either way every item still has to be measured, graded, photographed and verified before sale.
 */
export const stripDonor = async (donorId: string, input: z.infer<typeof stripInput>, actor?: string) => {
  const donor = (await getPool().query('select * from donor_bikes where id = $1', [donorId])).rows[0];
  if (!donor) throw notFound('Donor bike', donorId);
  if (donor.status === 'stripped' || donor.status === 'scrapped') throw badRequest(`Donor bike already ${donor.status}`);

  if (input.mode === 'from_model') {
    if (!donor.bike_model_id) throw badRequest('Donor has no bike model; use manual mode or set bikeModelId');
    return tx(async (db) => {
      const comps = (await db.query('select bmc.slot, c.id, c.part_type from bike_model_components bmc join catalog_parts c on c.id = bmc.catalog_part_id where bmc.bike_model_id = $1', [donor.bike_model_id])).rows
        .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)); // item numbers always follow the same order: frame first
      const wanted = input.slots ? new Set(input.slots) : null;
      if (input.slots) for (const s of input.slots) if (!isSlot(s)) throw badRequest(`Unknown slot ${s}. Valid: ${SLOTS.join(', ')}`);
      // one physical item per catalog part per side (an STI lever in shifter_rear + brake_lever_rear is ONE item)
      const seen = new Map<string, { slot: string; id: string; part_type: PartType }>();
      for (const c of comps) {
        if (wanted && !wanted.has(c.slot)) continue;
        const key = ['wheel', 'tire', 'brake', 'rotor', 'brake_lever'].includes(c.part_type) ? `${c.id}:${c.slot}` : c.id;
        if (!seen.has(key)) seen.set(key, c);
      }
      const list = [...seen.values()];
      const costs = spreadCost(donor.acquisition_cost, list.map((c) => c.part_type));
      const items = [];
      for (const [i, c] of list.entries()) {
        items.push(await createItem(db, {
          source: 'used', catalogPartId: c.id, donorBikeId: donorId, cost: costs[i]!, currency: donor.currency,
          locationBin: input.locationBin ?? null, photos: [], measurements: {}, rawDescription: `From donor: ${donor.description} (${plainName(c.slot)})`,
        }, actor));
      }
      await db.query(`update donor_bikes set status='stripped' where id=$1`, [donorId]);
      await audit(db, 'donor_bike', donorId, 'strip', { mode: 'from_model', items: items.length }, actor);
      return { donorId, items, categorizationRuns: [] };
    });
  }

  if (!input.parts?.length) throw badRequest('manual mode needs parts[]');
  const created = await tx(async (db) => {
    // A line that reads like a frame carries a frame's share of the price; one nobody can place counts as a small part.
    const costs = spreadCost(donor.acquisition_cost, input.parts!.map((p) => p.partTypeHint ?? parseListing(p.description).partType?.value ?? 'saddle'));
    const out = [];
    for (const [i, p] of input.parts!.entries()) {
      out.push(await createItem(db, { source: 'used', donorBikeId: donorId, rawDescription: p.description, cost: costs[i]!, currency: donor.currency, locationBin: input.locationBin ?? null, photos: [], measurements: {} }, actor));
    }
    await db.query(`update donor_bikes set status='stripped' where id=$1`, [donorId]);
    await audit(db, 'donor_bike', donorId, 'strip', { mode: 'manual', items: out.length }, actor);
    return out;
  });
  const runs = [];
  if (input.autoCategorize) {
    for (const [i, item] of created.entries()) {
      try { runs.push(await categorize({ text: input.parts[i]!.description, partTypeHint: input.parts[i]!.partTypeHint }, item.id, actor)); }
      catch (e) { runs.push({ inventoryItemId: item.id, error: (e as Error).message }); }
    }
  }
  return { donorId, items: created, categorizationRuns: runs };
};

