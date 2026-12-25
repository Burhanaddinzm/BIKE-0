import { z } from 'zod';
import type { Specs } from '../domain/partTypes.js';
import type { Db } from '../db/pool.js';
import { badRequest, notFound } from '../lib/errors.js';
import { effectiveSpecs } from './inventory.js';

/**
 * Rider fit — mechanical feasibility only, not a bike fit.
 * Checks standover clearance and whether a seatpost can reach the rider's saddle height
 * without exceeding its minimum insertion or bottoming out. Every assumption is returned with the result.
 */
export const STANDOVER_MIN_MM: Record<string, number> = { road: 20, gravel: 30, hybrid: 30, city: 30, mtb: 50 };
export const SADDLE_HEIGHT_FACTOR = 0.883; // BB centre → saddle top ≈ inseam × 0.883 (LeMond)
export const DEFAULT_SADDLE_STACK_MM = 50; // rail clamp → saddle top

export const riderInput = z.object({
  heightCm: z.number().min(100).max(230).optional(), // kept with the request for the record; no check uses it
  inseamCm: z.number().min(50).max(110),
  saddleHeightMm: z.number().min(500).max(1000).optional(), // known saddle height overrides the formula
});
const ref = z.object({ catalogPartId: z.string().uuid().optional(), inventoryItemId: z.string().uuid().optional() }).refine((r) => !!r.catalogPartId !== !!r.inventoryItemId, 'exactly one of catalogPartId / inventoryItemId');
export const fitCheckInput = z.object({
  rider: riderInput,
  discipline: z.enum(['road', 'gravel', 'hybrid', 'city', 'mtb']),
  frame: ref,
  seatpost: ref.optional(),
  saddleStackMm: z.number().min(20).max(100).default(DEFAULT_SADDLE_STACK_MM),
});

type Check = { check: string; verdict: 'compatible' | 'conditional' | 'incompatible' | 'unknown'; message: string };

const loadSpecs = async (db: Db, r: { catalogPartId?: string; inventoryItemId?: string }, type: string): Promise<Specs> => {
  if (r.catalogPartId) {
    const row = (await db.query('select part_type, specs from catalog_parts where id = $1', [r.catalogPartId])).rows[0];
    if (!row) throw notFound('Catalog part', r.catalogPartId);
    if (row.part_type !== type) throw badRequest(`Expected a ${type}, got ${row.part_type}`);
    return row.specs;
  }
  const row = (await db.query('select i.*, c.part_type as c_part_type, c.specs as c_specs from inventory_items i join catalog_parts c on c.id = i.catalog_part_id where i.id = $1', [r.inventoryItemId])).rows[0];
  if (!row) throw notFound('Inventory item', r.inventoryItemId);
  if (row.c_part_type !== type) throw badRequest(`Expected a ${type}, got ${row.c_part_type}`);
  return effectiveSpecs(row);
};

export const fitChecks = (rider: z.infer<typeof riderInput>, discipline: string, frame: Specs, post: Specs | null, saddleStackMm = DEFAULT_SADDLE_STACK_MM) => {
  const checks: Check[] = [];
  const g = frame.geometry ?? {};
  const inseamMm = rider.inseamCm * 10;
  const saddleHeight = rider.saddleHeightMm ?? Math.round(inseamMm * SADDLE_HEIGHT_FACTOR);
  const minClear = STANDOVER_MIN_MM[discipline] ?? 30;
  const riding = discipline === 'mtb' ? 'MTB' : discipline;

  if (g.standoverMm == null) checks.push({ check: 'standover', verdict: 'unknown', message: 'Frame standover height unknown' });
  else {
    const clear = inseamMm - g.standoverMm;
    checks.push(clear >= minClear
      ? { check: 'standover', verdict: 'compatible', message: `${clear}mm clearance (≥ ${minClear}mm for ${riding})` }
      : clear >= minClear - 15
        ? { check: 'standover', verdict: 'conditional', message: `${clear}mm clearance — tight for ${riding} (want ${minClear}mm)` }
        : { check: 'standover', verdict: 'incompatible', message: `${clear}mm clearance — frame too tall for this rider` });
  }

  if (g.seatTubeLengthMm == null) checks.push({ check: 'saddle_height', verdict: 'unknown', message: 'Frame seat tube length unknown' });
  else {
    const exposure = saddleHeight - g.seatTubeLengthMm - saddleStackMm;
    if (exposure < 0) checks.push({ check: 'saddle_height', verdict: 'incompatible', message: `Saddle height ${saddleHeight}mm is below the seat tube top + saddle — frame too big` });
    else if (!post) checks.push({ check: 'saddle_height', verdict: 'compatible', message: `Needs ~${exposure}mm of post above the seat tube` });
    else if (post.lengthMm == null || post.minInsertionMm == null) checks.push({ check: 'seatpost_reach', verdict: 'unknown', message: 'Seatpost length / min insertion unknown' });
    else {
      const maxExposure = post.lengthMm - post.minInsertionMm;
      const deepest = post.dropper ? post.insertionLengthMm ?? post.lengthMm : Math.min(post.lengthMm, frame.maxInsertionMm ?? post.lengthMm);
      const minExposure = post.lengthMm - Math.min(deepest, frame.maxInsertionMm ?? deepest);
      if (exposure > maxExposure) checks.push({ check: 'seatpost_reach', verdict: 'incompatible', message: `Needs ${exposure}mm exposed, post allows ${maxExposure}mm before min-insertion — unsafe, use a longer post` });
      else if (exposure < minExposure) checks.push({ check: 'seatpost_reach', verdict: 'incompatible', message: `Needs ${exposure}mm exposed, post cannot go lower than ${minExposure}mm in this frame` });
      else checks.push({ check: 'seatpost_reach', verdict: 'compatible', message: `${exposure}mm exposed (range ${minExposure}–${maxExposure}mm)` });
    }
  }
  const order = ['compatible', 'conditional', 'unknown', 'incompatible'];
  const verdict = checks.reduce((w, c) => (order.indexOf(c.verdict) > order.indexOf(w) ? c.verdict : w), 'compatible' as Check['verdict']);
  return {
    verdict,
    saddleHeightMm: saddleHeight,
    checks,
    assumptions: [
      rider.saddleHeightMm ? 'Saddle height supplied by rider' : `Saddle height = inseam × ${SADDLE_HEIGHT_FACTOR}`,
      `Saddle stack ${saddleStackMm}mm`, `Standover minimum ${minClear}mm for ${riding}`,
      'Reach, stack and handlebar position are not judged: that is a fitting decision',
    ],
  };
};

export const fitCheck = async (db: Db, input: z.infer<typeof fitCheckInput>) => {
  const frame = await loadSpecs(db, input.frame, 'frame');
  const post = input.seatpost ? await loadSpecs(db, input.seatpost, 'seatpost') : null;
  return fitChecks(input.rider, input.discipline, frame, post, input.saddleStackMm);
};

export const fitSearchInput = z.object({
  rider: riderInput,
  discipline: z.enum(['road', 'gravel', 'hybrid', 'city', 'mtb']),
  scope: z.enum(['inventory', 'catalog']).default('inventory'),
  includeUnknown: z.boolean().default(false),
});

/** Frames in stock (or in the catalog) whose geometry suits the rider. */
export const fitSearch = async (db: Db, q: z.infer<typeof fitSearchInput>) => {
  const rows = q.scope === 'catalog'
    ? (await db.query(`select id, brand, model, specs from catalog_parts where part_type = 'frame' order by brand, model`)).rows.map((r) => ({ ref: { catalogPartId: r.id }, label: `${r.brand} ${r.model}`, specs: r.specs }))
    : (await db.query(`select i.*, c.brand as c_brand, c.model as c_model, c.part_type as c_part_type, c.specs as c_specs from inventory_items i join catalog_parts c on c.id = i.catalog_part_id where c.part_type = 'frame' and i.status in ('verified','listed') order by c.brand, c.model, i.sku`)).rows
      .map((r) => ({ ref: { inventoryItemId: r.id, sku: r.sku, price: r.price }, label: `${r.c_brand} ${r.c_model}`, specs: effectiveSpecs(r) }));
  return rows
    .map((r) => ({ ...r.ref, label: r.label, sizeLabel: r.specs.sizeLabel ?? null, ...fitChecks(q.rider, q.discipline, r.specs, null) }))
    .filter((r) => r.verdict === 'compatible' || r.verdict === 'conditional' || (q.includeUnknown && r.verdict === 'unknown'))
    .map(({ assumptions: _a, ...r }) => r);
};
