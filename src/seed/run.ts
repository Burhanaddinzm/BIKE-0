import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { missingFields, validateSpecs } from '../domain/partTypes.js';
import { closePool, getPool, tx } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { rebuildAllEdges, syncInterfaces } from '../services/graph.js';
import { bikeNotes, SEED_BIKES, SEED_PARTS } from './catalog.js';

/**
 * Idempotent seed. Re-running updates specs in place.
 *   npm run seed                 → generic/definitional parts verified, branded parts needs_review
 *   npm run seed -- --trust-all  → everything verified (local demos ONLY — never in production)
 */
export const seed = async (pool: pg.Pool = getPool(), opts: { trustAll?: boolean } = {}) => {
  await migrate(pool);
  const ids = new Map<string, string>();
  await tx(async (db) => {
    for (const p of SEED_PARTS) {
      const v = validateSpecs(p.partType, p.specs);
      if (!v.ok) throw new Error(`Seed part ${p.key} invalid: ${JSON.stringify(v.errors)}`);
      const missing = missingFields(p.partType, v.specs);
      const trusted = (p.trust || opts.trustAll) && missing.length === 0;
      if ((p.trust || opts.trustAll) && missing.length) console.warn(`! ${p.key} cannot be verified, missing: ${missing.join(', ')}`);
      const status = trusted ? 'verified' : missing.length ? 'draft' : 'needs_review';
      const r = await db.query(
        `insert into catalog_parts (part_type, brand, model, model_code, specs, spec_status, source, origin, verified_by, verified_at)
         values ($1,$2,$3,$4,$5,$6,'seed',$7,$8,$9)
         on conflict (part_type, lower(brand), lower(coalesce(model_code, model)))
         do update set model = excluded.model, specs = excluded.specs, spec_status = excluded.spec_status, origin = excluded.origin,
                       verified_by = excluded.verified_by, verified_at = excluded.verified_at, updated_at = now()
         returning id`,
        [p.partType, p.brand, p.model, p.modelCode ?? null, v.specs, status, p.origin ?? null, trusted ? (p.trust ? 'seed:definitional' : 'seed:trust-all') : null, trusted ? new Date() : null],
      );
      ids.set(p.key, r.rows[0].id);
      await syncInterfaces(db, r.rows[0].id, p.partType, v.specs);
    }
    for (const b of SEED_BIKES) {
      const r = await db.query(
        `insert into bike_models (brand, model, year_from, year_to, category, kind, notes, spec_status)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (lower(brand), lower(model), coalesce(year_from, 0))
         do update set year_to = excluded.year_to, category = excluded.category, kind = excluded.kind, notes = excluded.notes, spec_status = excluded.spec_status
         returning id`,
        [b.brand, b.model, b.yearFrom ?? null, b.yearTo ?? null, b.category, b.kind, bikeNotes(b), opts.trustAll ? 'verified' : 'needs_review'],
      );
      const bikeId = r.rows[0].id;
      await db.query('delete from bike_model_components where bike_model_id = $1', [bikeId]);
      for (const [slot, key] of Object.entries(b.components)) {
        const partId = ids.get(key);
        if (!partId) throw new Error(`Bike ${b.model}: unknown component key ${key}`);
        await db.query('insert into bike_model_components (bike_model_id, slot, catalog_part_id) values ($1,$2,$3)', [bikeId, slot, partId]);
      }
    }
  }, pool);
  const graph = await rebuildAllEdges(pool);
  return { catalogParts: graph.parts, bikes: SEED_BIKES.length, compatEdges: graph.edges };
};

/** --if-empty: seed only a fresh database (safe on every container start; never overwrites your verifications). */
const main = async () => {
  if (process.argv.includes('--if-empty')) {
    await migrate(getPool());
    const n = (await getPool().query('select count(*)::int as n from catalog_parts')).rows[0].n;
    if (n > 0) return `Catalog already has ${n} parts, seed skipped`;
  }
  return seed(getPool(), { trustAll: process.argv.includes('--trust-all') });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then((r) => console.log(typeof r === 'string' ? r : `Seeded ${JSON.stringify(r)}`))
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(closePool);
}
