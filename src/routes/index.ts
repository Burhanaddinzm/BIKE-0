import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { checkBuild, checkPair, type Assignments } from '../domain/engine.js';
import {
  allowedSlots, isPartType, isSlot, MEASUREMENT_RULES, PART_TYPES, REQUIRED_FIELDS, SLOTS, validateSpecs, type PartType, type Slot,
} from '../domain/partTypes.js';
import { CONNECTIONS, RULES_VERSION } from '../domain/rules.js';
import { ALL_STANDARDS } from '../domain/standards.js';
import { getPool, tx } from '../db/pool.js';
import { config } from '../config.js';
import { badRequest } from '../lib/errors.js';
import { qbool } from '../lib/query.js';
import * as builds from '../services/builds.js';
import * as catalog from '../services/catalog.js';
import * as cat from '../services/categorize.js';
import * as graph from '../services/graph.js';
import * as intake from '../services/intake.js';
import * as bikeImport from '../services/bikeImport.js';
import { readTemplate, TEMPLATES } from '../seed/packs.js';
import * as inv from '../services/inventory.js';
import * as listing from '../services/listing.js';
import * as fit from '../services/fit.js';
import * as photos from '../services/photos.js';
import * as prices from '../services/prices.js';
import { DEFAULT_TIRE_RIM_TABLE, getTireRimTable } from '../domain/rules.js';

const parse = <T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> => {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('Validation failed', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
};
/** Who did it, for the audit trail. Headers only carry Latin letters, so the web app sends names like "Əli" percent-encoded. */
const actor = (req: FastifyRequest) => {
  const raw = String(req.headers['x-actor'] ?? '').trim();
  let name = raw;
  try { name = decodeURIComponent(raw); } catch { /* a plain "100% Ali" from another client: keep it as it is */ }
  return name.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 80) || 'api';
};
const idParam = z.object({ id: z.string().uuid() });
const page = z.object({ limit: z.coerce.number().int().min(1).max(500).default(50), offset: z.coerce.number().int().min(0).default(0) });
const specPart = z.object({ partType: z.string().refine(isPartType, 'unknown part type'), specs: z.record(z.string(), z.any()).default({}) });

export const registerRoutes = async (app: FastifyInstance) => {
  const db = getPool();
  const priced = async (r: Awaited<ReturnType<typeof builds.findCandidates>>) =>
    ({ ...r, candidates: await prices.withEstimates(db, r.candidates, (c: any) => c.catalogPart?.id ?? c.item?.catalogPart?.id) });

  app.get('/health', async () => {
    await db.query('select 1');
    return { ok: true, rulesVersion: RULES_VERSION };
  });

  /** Money is only added up in the shop's own currency: 100 USD plus 100 PLN is not 200 of anything. */
  app.get('/v1/stats', async () => {
    const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
    const cur = [config.defaultCurrency];
    const [catalog, inventory, review, donors, builds, bikes] = await Promise.all([
      one(`select spec_status as key, count(*)::int as n from catalog_parts group by 1`),
      one(`select status as key, count(*)::int as n,
             coalesce(sum(price) filter (where status in ('listed','reserved') and currency = $1), 0)::float8 as value,
             (count(price) filter (where status in ('listed','reserved') and currency <> $1))::int as other_currency
           from inventory_items group by 1`, cur),
      one(`select count(*)::int as n from categorization_runs where status = 'pending_review'`),
      one(`select status as key, count(*)::int as n, coalesce(sum(acquisition_cost) filter (where currency = $1), 0)::float8 as cost,
             (count(*) filter (where currency <> $1 and acquisition_cost > 0))::int as other_currency
           from donor_bikes group by 1`, cur),
      one(`select count(*)::int as n from builds`),
      one(`select kind as key, count(*)::int as n from bike_models group by 1`),
    ]);
    const recent = await one(`select a.entity, a.entity_id, a.action, a.actor, a.at from audit_log a order by a.id desc limit 40`);
    return { currency: config.defaultCurrency, catalog, inventory, pendingReview: review[0]?.n ?? 0, donors, builds: builds[0]?.n ?? 0, bikes, recent };
  });

  // ─────────── registry: everything a client needs to build forms ───────────
  app.get('/v1/registry', async () => ({
    rulesVersion: RULES_VERSION,
    currency: config.defaultCurrency,
    partTypes: PART_TYPES.map((t) => ({ type: t, slots: allowedSlots(t, {}), requiredFields: REQUIRED_FIELDS[t], measurements: (MEASUREMENT_RULES[t] ?? []).map(({ key, label, kind }) => ({ key, label, kind })) })),
    slots: SLOTS,
    connections: CONNECTIONS.map(({ id, a, b, label }) => ({ id, a, b, label })),
    standards: ALL_STANDARDS,
  }));

  // ─────────── stateless compatibility checks ───────────
  app.post('/v1/compat/check', async (req) => {
    const body = parse(z.object({
      a: specPart.extend({ slot: z.string().refine(isSlot) }).optional(),
      b: specPart.extend({ slot: z.string().refine(isSlot) }).optional(),
      build: z.record(z.string(), specPart).optional(),
    }), req.body);
    const clean = (p: { partType: string; specs: Record<string, unknown> }) => {
      const v = validateSpecs(p.partType as PartType, p.specs);
      if (!v.ok) throw badRequest(`Invalid ${p.partType} specs`, v.errors);
      return v.specs;
    };
    if (body.build) {
      const as: Assignments = {};
      for (const [slot, p] of Object.entries(body.build)) {
        if (!isSlot(slot)) throw badRequest(`Unknown slot ${slot}`);
        as[slot] = { ref: slot, partType: p.partType as PartType, specs: clean(p), verified: false, physical: false };
      }
      return checkBuild(as);
    }
    if (!body.a || !body.b) throw badRequest('Provide a+b or build');
    const results = checkPair(body.a.slot as Slot, clean(body.a), body.b.slot as Slot, clean(body.b));
    if (!results.length) throw badRequest(`No connection is defined between ${body.a.slot} and ${body.b.slot}`);
    return { results };
  });

  // ─────────── catalog ───────────
  app.get('/v1/catalog-parts', async (req) => {
    const r = await catalog.listCatalogParts(db, parse(page.extend({ partType: z.string().optional(), brand: z.string().optional(), search: z.string().optional(), specStatus: z.string().optional() }), req.query));
    return { ...r, items: await prices.withEstimates(db, r.items, (p: any) => p.id) };
  });
  app.post('/v1/catalog-parts', async (req, reply) => {
    const body = parse(catalog.catalogInput, req.body);
    reply.code(201);
    return tx((c) => catalog.createCatalogPart(c, body, actor(req)));
  });
  app.get('/v1/catalog-parts/:id', async (req) => {
    const p = await catalog.getCatalogPart(db, parse(idParam, req.params).id);
    return (await prices.withEstimates(db, [p], (x: any) => x.id))[0];
  });
  app.patch('/v1/catalog-parts/:id', async (req) => catalog.updateCatalogPart(parse(idParam, req.params).id, parse(catalog.catalogInput.partial(), req.body), actor(req)));
  app.post('/v1/catalog-parts/:id/verify', async (req) => {
    const body = parse(z.object({ reference: z.string().max(500).optional() }), req.body ?? {});
    return catalog.verifyCatalogPart(db, parse(idParam, req.params).id, actor(req), body.reference);
  });
  app.get('/v1/catalog-parts/:id/neighbours', async (req) =>
    graph.partNeighbours(db, parse(idParam, req.params).id, parse(z.object({ connection: z.string().optional(), verdict: z.enum(['compatible', 'conditional']).optional() }), req.query)));

  // ─────────── price estimates (never an asking price, never part of a verdict) ───────────
  app.get('/v1/catalog-parts/:id/price', async (req) => prices.partPrice(db, parse(idParam, req.params).id));
  app.post('/v1/catalog-parts/:id/price/refresh', async (req) => prices.refreshPart(db, parse(idParam, req.params).id));
  app.get('/v1/prices/status', async () => prices.priceStatus(db));

  // ─────────── graph ───────────
  app.get('/v1/graph/interfaces', async (req) => graph.listInterfaces(db, parse(z.object({ port: z.string().optional() }), req.query).port));
  app.get('/v1/graph/interfaces/:port/:value', async (req) => {
    const p = parse(z.object({ port: z.string(), value: z.string() }), req.params);
    return graph.partsOnInterface(db, p.port, decodeURIComponent(p.value));
  });
  app.get('/v1/graph/export', async (req) => graph.exportGraph(db, { includeCompat: parse(z.object({ compat: qbool(false) }), req.query).compat }));
  app.post('/v1/graph/rebuild', async () => graph.rebuildAllEdges(db));

  // ─────────── bike models ───────────
  app.get('/v1/bike-models', async (req) => prices.withValues(db, 'bike', await intake.listBikeModels(db, parse(z.object({ search: z.string().optional(), kind: z.string().optional() }), req.query))));
  app.post('/v1/bike-models', async (req, reply) => { reply.code(201); return intake.createBikeModel(parse(intake.bikeModelInput, req.body), actor(req)); });
  /** Bikes from a pack: JSON, or CSV sheets. dryRun (default) reports without writing. See docs/ADDING_BIKES.md. */
  app.post('/v1/bike-models/import', { bodyLimit: 10_000_000 }, async (req) => bikeImport.importBikes(db, parse(bikeImport.importInput, req.body), actor(req)));
  app.get('/v1/bike-models/import/templates/:name', async (req, reply) => {
    const { name } = parse(z.object({ name: z.enum(Object.keys(TEMPLATES) as [keyof typeof TEMPLATES, ...(keyof typeof TEMPLATES)[]]) }), req.params);
    reply.header('content-type', `${TEMPLATES[name]}; charset=utf-8`).header('content-disposition', `attachment; filename="${name}"`);
    return readTemplate(name);
  });
  app.get('/v1/bike-models/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    return { ...(await intake.getBikeModel(db, id)), value: (await prices.bikeValues(db, 'bike', [id])).get(id) ?? null };
  });
  /** "What in stock fits my <retail bike> as a replacement <slot>?" */
  app.get('/v1/bike-models/:id/fits', async (req) => {
    const loaded = await builds.loadBikeModel(db, parse(idParam, req.params).id);
    return priced(await builds.findCandidates(db, loaded, parse(builds.candidateQuery, req.query), await builds.allocatedItemIds(db)));
  });
  app.post('/v1/bike-models/:id/builds', async (req, reply) => {
    const body = parse(z.object({ name: z.string().optional() }), req.body ?? {});
    reply.code(201);
    return builds.buildFromBikeModel(parse(idParam, req.params).id, body.name, actor(req));
  });

  // ─────────── donor bikes / intake ───────────
  app.get('/v1/donor-bikes', async () => intake.listDonors(db));
  app.post('/v1/donor-bikes', async (req, reply) => { reply.code(201); return intake.createDonor(db, parse(intake.donorInput, req.body), actor(req)); });
  app.get('/v1/donor-bikes/:id', async (req) => intake.getDonor(db, parse(idParam, req.params).id));
  app.post('/v1/donor-bikes/:id/strip', async (req, reply) => { reply.code(201); return intake.stripDonor(parse(idParam, req.params).id, parse(intake.stripInput, req.body), actor(req)); });

  // ─────────── inventory ───────────
  app.get('/v1/inventory', async (req) => {
    const r = await inv.listItems(db, parse(page.extend({ status: z.string().optional(), partType: z.string().optional(), donorBikeId: z.string().uuid().optional(), catalogPartId: z.string().uuid().optional(), search: z.string().optional() }), req.query));
    return { ...r, items: await prices.withEstimates(db, r.items, (i: any) => i.catalogPart?.id) };
  });
  app.post('/v1/inventory', async (req, reply) => {
    const body = parse(inv.itemInput, req.body);
    reply.code(201);
    return tx((c) => inv.createItem(c, body, actor(req)));
  });
  app.get('/v1/inventory/:id', async (req) => inv.getItem(db, parse(idParam, req.params).id));
  app.patch('/v1/inventory/:id', async (req) => inv.updateItem(parse(idParam, req.params).id, parse(inv.itemPatch, req.body), actor(req)));
  app.post('/v1/inventory/:id/link', async (req) => {
    const { catalogPartId } = parse(z.object({ catalogPartId: z.string().uuid() }), req.body);
    return tx((c) => inv.linkCatalogPart(c, parse(idParam, req.params).id, catalogPartId, actor(req)));
  });
  app.post('/v1/inventory/:id/categorize', async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(cat.categorizeInput.partial({ text: true }), req.body ?? {});
    const item = await inv.getItem(db, id);
    const text = body.text ?? item.rawDescription ?? '';
    reply.code(201);
    return cat.categorize({ ...body, text }, id, actor(req)); // photo-only works when an AI provider is configured
  });
  app.post('/v1/inventory/:id/measurements', async (req) => inv.recordMeasurements(parse(idParam, req.params).id, parse(z.record(z.string(), z.number()), req.body), actor(req)));
  app.post('/v1/inventory/:id/transition', async (req) => inv.transitionItem(parse(idParam, req.params).id, parse(z.object({ to: z.enum(inv.ITEM_STATUSES) }), req.body).to, actor(req)));
  app.get('/v1/inventory/:id/sellability', async (req) => inv.sellability(db, parse(idParam, req.params).id));
  /** Reverse lookup for product pages: which known bikes does this physical part fit, and in which slot? */
  app.get('/v1/inventory/:id/compatible-bikes', async (req) => {
    const item = await inv.getItem(db, parse(idParam, req.params).id);
    if (!item.catalogPart) throw badRequest('Item not categorised');
    return listing.compatibleBikes(db, item);
  });
  /** Marketplace listing (title, description, fits-these-bikes). format=text|markdown returns ready-to-paste text. */
  app.get('/v1/inventory/:id/listing', async (req, reply) => {
    const { format } = parse(z.object({ format: z.enum(['json', 'text', 'markdown']).default('json') }), req.query);
    const l = await listing.buildListing(db, parse(idParam, req.params).id);
    if (format === 'json') return l;
    reply.header('content-type', `text/${format === 'text' ? 'plain' : 'markdown'}; charset=utf-8`);
    return format === 'text' ? l.text : l.markdown;
  });

  // ─────────── photos ───────────
  app.post('/v1/inventory/:id/photos', async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const file = await req.file();
    if (!file) throw badRequest('multipart field "file" required');
    const buf = await file.toBuffer();
    reply.code(201);
    return photos.addPhoto(id, buf, actor(req));
  });
  app.get('/v1/photos/:id', async (req, reply) => {
    const p = await photos.getPhoto(db, parse(idParam, req.params).id);
    reply.header('content-type', p.contentType).header('cache-control', 'private, max-age=86400');
    return reply.send(p.body);
  });
  app.delete('/v1/photos/:id', async (req, reply) => {
    await photos.deletePhoto(parse(idParam, req.params).id, actor(req));
    reply.code(204);
  });

  // ─────────── rider fit ───────────
  app.post('/v1/fit/check', async (req) => fit.fitCheck(db, parse(fit.fitCheckInput, req.body)));
  app.post('/v1/fit/frames', async (req) => fit.fitSearch(db, parse(fit.fitSearchInput, req.body)));

  // ─────────── settings ───────────
  app.get('/v1/settings/tire-rim-table', async () => ({ rows: getTireRimTable(), default: DEFAULT_TIRE_RIM_TABLE, format: '[innerRimWidthMm, minTireMm, maxTireMm]' }));
  app.put('/v1/settings/tire-rim-table', async (req) => {
    const { rows } = parse(z.object({ rows: z.array(z.tuple([z.number().positive(), z.number().positive(), z.number().positive()])).min(2) }), req.body);
    const rebuilt = await graph.saveTireRimTable(rows);
    return { rows: getTireRimTable(), graph: rebuilt };
  });

  // ─────────── AI categorisation ───────────
  app.post('/v1/categorize', async (req) => {
    const body = parse(cat.categorizeInput, req.body);
    return cat.runPipeline(body, db); // preview only, nothing stored
  });
  app.get('/v1/categorizations', async (req) => {
    const q = parse(z.object({ status: z.enum(['pending_review', 'accepted', 'rejected', 'auto_accepted']).default('pending_review'), limit: z.coerce.number().int().max(500).default(50) }), req.query);
    return cat.listRuns(db, q.status, q.limit);
  });
  app.post('/v1/categorizations/:id/accept', async (req) => cat.acceptRun(parse(idParam, req.params).id, parse(cat.acceptInput, req.body ?? {}), actor(req)));
  app.post('/v1/categorizations/:id/reject', async (req) => cat.rejectRun(db, parse(idParam, req.params).id, actor(req), parse(z.object({ reason: z.string().optional() }), req.body ?? {}).reason));

  // ─────────── builds (frankenstein + retail) ───────────
  app.get('/v1/builds', async () => prices.withValues(db, 'build',
    (await db.query(`select b.*, m.brand as model_brand, m.model as model_name, (select count(*)::int from build_slots s where s.build_id = b.id) as slot_count
                     from builds b left join bike_models m on m.id = b.bike_model_id order by b.created_at desc`)).rows));
  app.post('/v1/builds', async (req, reply) => { reply.code(201); return builds.createBuild(db, parse(z.object({ name: z.string().min(1), notes: z.string().nullish() }), req.body), actor(req)); });
  app.get('/v1/builds/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    return { ...(await builds.buildReport(db, id)), value: (await prices.bikeValues(db, 'build', [id])).get(id) ?? null };
  });
  app.delete('/v1/builds/:id', async (req, reply) => {
    await builds.deleteBuild(parse(idParam, req.params).id, actor(req));
    reply.code(204);
  });
  app.put('/v1/builds/:id/slots/:slot', async (req) => {
    const p = parse(z.object({ id: z.string().uuid(), slot: z.string() }), req.params);
    return builds.setSlot(p.id, p.slot, parse(z.object({ inventoryItemId: z.string().uuid().optional(), catalogPartId: z.string().uuid().optional() }), req.body), actor(req));
  });
  app.delete('/v1/builds/:id/slots/:slot', async (req, reply) => {
    const p = parse(z.object({ id: z.string().uuid(), slot: z.string() }), req.params);
    await builds.clearSlot(p.id, p.slot, actor(req));
    reply.code(204);
  });
  /** "Which parts in stock complete this slot of my frankenstein build?" */
  app.get('/v1/builds/:id/candidates', async (req) => {
    const { id } = parse(idParam, req.params);
    const q = parse(builds.candidateQuery, req.query);
    return priced(await builds.findCandidates(db, await builds.loadBuild(db, id), q, await builds.allocatedItemIds(db, { id, slot: q.slot })));
  });
};
