import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
afterAll(async () => { await app?.close(); await closePool(); });

describe('root & docs', () => {
  it('root: JSON for clients, redirect to /docs for browsers', async () => {
    const j = await app.inject({ method: 'GET', url: '/' });
    expect(j.json()).toMatchObject({ docs: '/docs', openapi: '/docs/json' });
    const h = await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    expect(h.statusCode).toBe(302);
    expect(['/docs', '/app/']).toContain(h.headers.location);
    expect((await app.inject({ method: 'GET', url: '/favicon.ico' })).statusCode).toBe(204);
  });

  it('serves Swagger UI and an OpenAPI document covering every route', async () => {
    expect((await app.inject({ method: 'GET', url: '/docs/' })).statusCode).toBe(200);
    const spec = (await app.inject({ method: 'GET', url: '/docs/json' })).json();
    expect(spec.openapi).toBe('3.0.3');
    const documented = Object.entries(spec.paths).flatMap(([path, ops]: [string, any]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`));
    expect(documented.filter((d) => !d.startsWith('HEAD')).length).toBeGreaterThanOrEqual(48);
    // a route missing from DOCS shows up without tags — this fails the moment someone adds an undocumented route
    const untagged = Object.entries(spec.paths).flatMap(([p, ops]: [string, any]) => Object.entries(ops).filter(([, op]: [string, any]) => !op.tags?.length).map(([m]) => `${m} ${p}`));
    expect(untagged).toEqual([]);
    // request bodies generated from the Zod schemas
    expect(spec.paths['/v1/catalog-parts'].post.requestBody.content['application/json'].schema.properties.partType.enum).toContain('frame');
    expect(spec.paths['/v1/inventory/{id}/photos'].post.requestBody.content['multipart/form-data']).toBeDefined();
  });
});
