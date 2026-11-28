import { buildApp } from './app.js';
import { config } from './config.js';
import { closePool } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { ensureRulesVersion } from './services/graph.js';

const main = async () => {
  await migrate();
  const rebuilt = await ensureRulesVersion();
  const app = await buildApp();
  if (rebuilt) app.log.info(rebuilt, 'Compatibility graph rebuilt for new rules version');
  await app.listen({ port: config.port, host: '0.0.0.0' });
  const stop = async () => { await app.close(); await closePool(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
};

main().catch((e) => { console.error(e); process.exit(1); });
