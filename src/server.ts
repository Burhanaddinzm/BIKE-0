import { buildApp } from './app.js';
import { config } from './config.js';
import { closePool } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { ensureRulesVersion } from './services/graph.js';
import { startPriceRefresh } from './services/prices.js';

/** Docker kills a container ten seconds after asking it to stop. */
const STOP_LIMIT_MS = 8_000;

const main = async () => {
  await migrate();
  const rebuilt = await ensureRulesVersion();
  const app = await buildApp();
  if (rebuilt) app.log.info(rebuilt, 'Compatibility graph rebuilt for new rules version');
  await app.listen({ port: config.port, host: '0.0.0.0' });
  const stopPrices = startPriceRefresh(app.log);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(0), STOP_LIMIT_MS); // whatever still hangs (a slow shop search holds a connection)
    await stopPrices();
    await app.close();
    await closePool().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
};

main().catch((e) => { console.error(e); process.exit(1); });
