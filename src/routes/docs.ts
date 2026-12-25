import type { FastifyInstance, RouteOptions } from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { z } from 'zod';
import { candidateQuery } from '../services/builds.js';
import { catalogInput } from '../services/catalog.js';
import { acceptInput, categorizeInput } from '../services/categorize.js';
import { fitCheckInput, fitSearchInput } from '../services/fit.js';
import { bikeModelInput, donorInput, stripInput } from '../services/intake.js';
import { ITEM_STATUSES, itemInput, itemPatch } from '../services/inventory.js';
import { RULES_VERSION } from '../domain/rules.js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const webIndex = join(root, 'web', 'dist', 'index.html');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

/**
 * OpenAPI documentation. Request schemas are generated from the SAME Zod schemas the handlers validate with,
 * so the docs cannot drift from the code. Fastify's own validation is disabled; Zod stays authoritative.
 */
type Doc = { tags: string[]; summary: string; body?: z.ZodType; query?: z.ZodType; multipart?: boolean };

const json = (s: z.ZodType) => {
  const out = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', target: 'draft-7' }) as Record<string, unknown>;
  delete out.$schema;
  return out;
};

const page = z.object({ limit: z.number().int().optional(), offset: z.number().int().optional() });
const ref = z.object({ catalogPartId: z.string().uuid().optional(), inventoryItemId: z.string().uuid().optional() });
const specPart = z.object({ partType: z.string(), specs: z.record(z.string(), z.any()) });

const DOCS: Record<string, Doc> = {
  'GET /health': { tags: ['system'], summary: 'Liveness + DB check' },
  'GET /v1/registry': { tags: ['system'], summary: 'Part types, slots, required fields, measurements, standards, connections' },
  'POST /v1/compat/check': { tags: ['compatibility'], summary: 'Stateless check: a pair {a,b} or a whole {build} of raw specs', body: z.object({ a: specPart.extend({ slot: z.string() }).optional(), b: specPart.extend({ slot: z.string() }).optional(), build: z.record(z.string(), specPart).optional() }) },

  'GET /v1/catalog-parts': { tags: ['catalog'], summary: 'List / search catalog parts', query: page.extend({ partType: z.string().optional(), brand: z.string().optional(), search: z.string().optional(), specStatus: z.enum(['draft', 'needs_review', 'verified']).optional() }) },
  'POST /v1/catalog-parts': { tags: ['catalog'], summary: 'Create a catalog part (specs validated per part type)', body: catalogInput },
  'GET /v1/catalog-parts/:id': { tags: ['catalog'], summary: 'Get a catalog part (includes missingFields)' },
  'PATCH /v1/catalog-parts/:id': { tags: ['catalog'], summary: 'Update; spec changes reset verification and un-verify linked items', body: catalogInput.partial() },
  'POST /v1/catalog-parts/:id/verify': { tags: ['catalog'], summary: 'Human sign-off (422 while incomplete)', body: z.object({ reference: z.string().optional() }) },
  'GET /v1/catalog-parts/:id/neighbours': { tags: ['graph'], summary: 'Parts that pass every check with this one: one row per part and place on the bike, compatible or conditional', query: z.object({ connection: z.string().optional(), verdict: z.enum(['compatible', 'conditional']).optional() }) },

  'GET /v1/graph/interfaces': { tags: ['graph'], summary: 'Interface nodes with part counts', query: z.object({ port: z.string().optional() }) },
  'GET /v1/graph/interfaces/:port/:value': { tags: ['graph'], summary: 'Parts attached to one interface node' },
  'GET /v1/graph/export': { tags: ['graph'], summary: 'Nodes/edges JSON for Cytoscape / Gephi', query: z.object({ compat: z.boolean().optional() }) },
  'POST /v1/graph/rebuild': { tags: ['graph'], summary: 'Rebuild all compatibility edges' },

  'GET /v1/catalog-parts/:id/price': { tags: ['prices'], summary: 'Estimated market price (average of current online shop offers, new) with the offers behind it, or why there is none' },
  'POST /v1/catalog-parts/:id/price/refresh': { tags: ['prices'], summary: 'Check the price now. Uses one search from the monthly allowance; within an hour of the last check the stored result is returned' },
  'GET /v1/prices/status': { tags: ['prices'], summary: 'Is price estimation on, how many parts are priced, searches used this month, last error' },
  'GET /v1/bike-models': { tags: ['bikes'], summary: 'Retail bikes and donor archetypes', query: z.object({ search: z.string().optional(), kind: z.enum(['retail', 'archetype']).optional() }) },
  'POST /v1/bike-models': { tags: ['bikes'], summary: 'Create a bike model from catalog parts', body: bikeModelInput },
  'POST /v1/bike-models/import': {
    tags: ['bikes'],
    summary: 'Check (dryRun, the default) or import bikes from a JSON pack or CSV sheets; nothing is written unless every bike passes. See docs/ADDING_BIKES.md',
    body: z.object({ json: z.any().optional(), bikesCsv: z.string().optional(), partsCsv: z.string().optional(), dryRun: z.boolean().default(true) }),
  },
  'GET /v1/bike-models/import/templates/:name': { tags: ['bikes'], summary: 'Starter files for a bike pack: bike-pack.json, bikes.csv or parts.csv' },
  'GET /v1/bike-models/:id': { tags: ['bikes'], summary: 'Bike model with components and self-consistency report' },
  'GET /v1/bike-models/:id/fits': { tags: ['bikes'], summary: 'What fits this bike in a slot (stock or catalog)', query: candidateQuery },
  'POST /v1/bike-models/:id/builds': { tags: ['bikes'], summary: 'Start a build from a stock bike', body: z.object({ name: z.string().optional() }) },

  'GET /v1/donor-bikes': { tags: ['intake'], summary: 'List donor bikes' },
  'POST /v1/donor-bikes': { tags: ['intake'], summary: 'Register a donor bike', body: donorInput },
  'GET /v1/donor-bikes/:id': { tags: ['intake'], summary: 'Donor bike, its items and economics' },
  'POST /v1/donor-bikes/:id/strip': { tags: ['intake'], summary: 'Strip into inventory (from_model or manual + AI)', body: stripInput },

  'GET /v1/inventory': { tags: ['inventory'], summary: 'List physical stock', query: page.extend({ status: z.enum(ITEM_STATUSES).optional(), partType: z.string().optional(), donorBikeId: z.string().uuid().optional(), catalogPartId: z.string().uuid().optional(), search: z.string().optional() }) },
  'POST /v1/inventory': { tags: ['inventory'], summary: 'Create an item', body: itemInput },
  'GET /v1/inventory/:id': { tags: ['inventory'], summary: 'Get an item (with effective specs)' },
  'PATCH /v1/inventory/:id': { tags: ['inventory'], summary: 'Update grade, price, bin, notes', body: itemPatch },
  'POST /v1/inventory/:id/link': { tags: ['inventory'], summary: 'Link to a catalog part', body: z.object({ catalogPartId: z.string().uuid() }) },
  'POST /v1/inventory/:id/categorize': { tags: ['ai'], summary: 'AI-categorise (text and/or uploaded photos)', body: categorizeInput.partial() },
  'POST /v1/inventory/:id/measurements': { tags: ['inventory'], summary: 'Record measurements (keys per part type, see /v1/registry)', body: z.record(z.string(), z.number()) },
  'POST /v1/inventory/:id/transition': { tags: ['inventory'], summary: 'Lifecycle transition (zero-fault gates → 422 with blockers)', body: z.object({ to: z.enum(ITEM_STATUSES) }) },
  'GET /v1/inventory/:id/sellability': { tags: ['inventory'], summary: 'Every blocker + measurement checks' },
  'GET /v1/inventory/:id/compatible-bikes': { tags: ['inventory'], summary: 'Which known bikes this item fits' },
  'GET /v1/inventory/:id/listing': { tags: ['inventory'], summary: 'Marketplace listing: title, specs, measurements, fits-these-bikes (json | text | markdown)', query: z.object({ format: z.enum(['json', 'text', 'markdown']).optional() }) },
  'POST /v1/inventory/:id/photos': { tags: ['photos'], summary: 'Upload a photo (multipart field "file", JPEG/PNG/WebP)', multipart: true },
  'GET /v1/photos/:id': { tags: ['photos'], summary: 'Photo bytes' },
  'DELETE /v1/photos/:id': { tags: ['photos'], summary: 'Delete a photo (locked once verified)' },

  'POST /v1/fit/check': { tags: ['fit'], summary: 'Standover + seatpost reach for a rider', body: fitCheckInput.extend({ frame: ref, seatpost: ref.optional() }) },
  'POST /v1/fit/frames': { tags: ['fit'], summary: 'Frames that suit a rider', body: fitSearchInput },

  'GET /v1/settings/tire-rim-table': { tags: ['settings'], summary: 'Current and default tyre/rim table' },
  'PUT /v1/settings/tire-rim-table': { tags: ['settings'], summary: 'Replace with your verified ETRTO chart (rebuilds graph)', body: z.object({ rows: z.array(z.tuple([z.number(), z.number(), z.number()])) }) },

  'POST /v1/categorize': { tags: ['ai'], summary: 'Preview an AI suggestion (nothing stored)', body: categorizeInput },
  'GET /v1/categorizations': { tags: ['ai'], summary: 'Review queue', query: z.object({ status: z.enum(['pending_review', 'accepted', 'rejected', 'auto_accepted']).optional(), limit: z.number().int().optional() }) },
  'POST /v1/categorizations/:id/accept': { tags: ['ai'], summary: 'Accept: link existing or create from suggestion + overrides', body: acceptInput },
  'POST /v1/categorizations/:id/reject': { tags: ['ai'], summary: 'Reject', body: z.object({ reason: z.string().optional() }) },

  'GET /v1/builds': { tags: ['builds'], summary: 'List builds' },
  'GET /v1/stats': { tags: ['system'], summary: 'Dashboard counts and recent activity' },
  'POST /v1/builds': { tags: ['builds'], summary: 'Create a Frankenstein build', body: z.object({ name: z.string(), notes: z.string().nullish() }) },
  'GET /v1/builds/:id': { tags: ['builds'], summary: 'Full build report' },
  'DELETE /v1/builds/:id': { tags: ['builds'], summary: 'Delete a build; its stock parts stay in the inventory, free to use again' },
  'PUT /v1/builds/:id/slots/:slot': { tags: ['builds'], summary: 'Put a part (stock item or catalog part) in a slot', body: z.object({ inventoryItemId: z.string().uuid().optional(), catalogPartId: z.string().uuid().optional() }) },
  'DELETE /v1/builds/:id/slots/:slot': { tags: ['builds'], summary: 'Clear a slot' },
  'GET /v1/builds/:id/candidates': { tags: ['builds'], summary: 'Stock (or catalog) parts that complete a slot', query: candidateQuery },
};

export const registerDocs = async (app: FastifyInstance) => {
  // Zod in the handlers is the single source of truth; schemas below are documentation only.
  app.setValidatorCompiler(() => () => true);

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: { title: 'Bike[0] Core API', version, description: `Inventory & compatibility graph. Rules version ${RULES_VERSION}. Send \`x-actor\` for the audit trail.` },
      components: { securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key' } } },
      security: [{ apiKey: [] }],
    },
  });

  app.addHook('onRoute', (route: RouteOptions) => {
    const method = Array.isArray(route.method) ? route.method[0] : route.method;
    const d = DOCS[`${method} ${route.url}`];
    if (!d) return;
    const params = [...route.url.matchAll(/:(\w+)/g)].map((m) => m[1]!);
    route.schema = {
      ...route.schema,
      tags: d.tags,
      summary: d.summary,
      ...(params.length ? { params: { type: 'object', properties: Object.fromEntries(params.map((p) => [p, { type: 'string' }])), required: params } } : {}),
      ...(d.query ? { querystring: json(d.query) } : {}),
      ...(d.body ? { body: json(d.body) } : {}),
      ...(d.multipart ? { consumes: ['multipart/form-data'], body: { type: 'object', properties: { file: { type: 'string', format: 'binary' } }, required: ['file'] } } : {}),
    };
  });

  await app.register(swaggerUi, { routePrefix: '/docs', uiConfig: { docExpansion: 'list', deepLinking: true, tryItOutEnabled: true } });

  app.get('/', { schema: { hide: true } }, async (req, reply) => {
    if (String(req.headers.accept ?? '').includes('text/html')) return reply.redirect(existsSync(webIndex) ? '/app/' : '/docs');
    return { name: 'Bike[0] Core API', version, rulesVersion: RULES_VERSION, app: '/app/', docs: '/docs', openapi: '/docs/json', health: '/health' };
  });
  app.get('/favicon.ico', { schema: { hide: true } }, async (_req, reply) => reply.code(204).send());
};

export const undocumentedRoutes = (registered: string[]) => registered.filter((r) => !DOCS[r]);
