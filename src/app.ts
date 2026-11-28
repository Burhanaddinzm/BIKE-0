import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { registerRoutes } from './routes/index.js';
import { registerDocs } from './routes/docs.js';

export const buildApp = async (opts: { logger?: boolean } = {}) => {
  const app = Fastify({ logger: opts.logger ?? true });
  await app.register(multipart, { limits: { fileSize: config.storage.maxPhotoBytes, files: 1 } });

  app.addHook('onRequest', async (req, reply) => {
    if (!config.apiKeys.length || req.url === '/' || req.url === '/health' || req.url === '/favicon.ico' || req.url.startsWith('/docs') || req.url.startsWith('/app')) return;
    const key = req.headers['x-api-key'];
    if (typeof key !== 'string' || !config.apiKeys.includes(key)) {
      reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Missing or invalid x-api-key' });
    }
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: 'TOO_LARGE', message: err.message });
    if (err.validation || err.statusCode === 400 || err.statusCode === 406) return reply.code(400).send({ error: 'BAD_REQUEST', message: err.message });
    if (err.code === '23505') return reply.code(409).send({ error: 'CONFLICT', message: err.detail ?? err.message });
    if (err.code === '23503') return reply.code(409).send({ error: 'REFERENCE', message: err.detail ?? err.message });
    req.log.error(err);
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
