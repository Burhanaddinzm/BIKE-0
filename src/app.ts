import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { timingSafeEqual, createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { registerRoutes } from './routes/index.js';
import { registerDocs } from './routes/docs.js';

const digest = (s: string) => createHash('sha256').update(s).digest();
/** Compared in constant time, so response times say nothing about how much of a key was right. */
const validKey = (key: unknown) => typeof key === 'string' && config.apiKeys.map((k) => timingSafeEqual(digest(k), digest(key))).some(Boolean);

/**
 * Open without a key: the pages themselves, the health check and photos. A browser cannot send a key for an <img>, and
 * buyers have to see the photos a listing links to; a photo's address is a random id that is not listed anywhere public.
 */
const isPublic = (method: string, url: string) => {
  const path = url.split('?')[0]!;
  return ['/', '/health', '/favicon.ico', '/docs', '/app'].includes(path) || path.startsWith('/docs/') || path.startsWith('/app/')
    || ((method === 'GET' || method === 'HEAD') && /^\/v1\/photos\/[0-9a-f-]{36}$/i.test(path));
};

/** Postgres error codes that mean the request was wrong, in words, and the ones that mean the database is away. */
const BAD_VALUE: Record<string, string> = { '22003': 'A number is too large', '22001': 'A text is too long', '22P02': 'A value has the wrong format', '23514': 'A value is not allowed here' };
const DB_AWAY = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03', '08006', '08001', '53300']);

export const buildApp = async (opts: { logger?: boolean } = {}) => {
  const app = Fastify({ logger: opts.logger ?? true });
  await app.register(multipart, { limits: { fileSize: config.storage.maxPhotoBytes, files: 1 } });

  app.addHook('onRequest', async (req, reply) => {
    if (!config.apiKeys.length || isPublic(req.method, req.url) || validKey(req.headers['x-api-key'])) return;
    return reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Missing or invalid x-api-key' });
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE' || err.statusCode === 413) return reply.code(413).send({ error: 'TOO_LARGE', message: err.message });
    if (err.statusCode === 415) return reply.code(415).send({ error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send JSON with the header content-type: application/json (photos: multipart/form-data)' });
    if (err.validation || (err.statusCode >= 400 && err.statusCode < 500)) return reply.code(err.validation || err.statusCode === 406 ? 400 : err.statusCode).send({ error: 'BAD_REQUEST', message: err.message });
    if (err.code === '23505') return reply.code(409).send({ error: 'CONFLICT', message: err.detail ?? err.message });
    if (err.code === '23503') return reply.code(409).send({ error: 'REFERENCE', message: err.detail ?? err.message });
    if (BAD_VALUE[err.code]) return reply.code(400).send({ error: 'BAD_REQUEST', message: BAD_VALUE[err.code] });
    req.log.error(err);
    if (DB_AWAY.has(err.code) || /Connection terminated/.test(err.message)) return reply.code(503).send({ error: 'DATABASE_UNAVAILABLE', message: 'The database is not reachable right now. Try again in a moment' });
    return reply.code(500).send({ error: 'INTERNAL', message: 'Internal error' });
  });

  await registerDocs(app);
  await registerRoutes(app);

  // Admin UI (web/dist, built with `npm run web:build`) served at /app
  const webDist = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/app/', decorateReply: true });
    app.get('/app', { schema: { hide: true } }, async (_req, reply) => reply.redirect('/app/'));
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && req.url.startsWith('/app/') && !req.url.includes('.')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'NOT_FOUND', message: `Route ${req.method} ${req.url} not found` });
    });
  }
  return app;
};
