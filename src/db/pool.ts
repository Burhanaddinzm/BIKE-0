import pg from 'pg';
import { config } from '../config.js';

// numeric → JS number (confidence etc.); bigint stays string
pg.types.setTypeParser(1700, (v) => Number(v));

export type Db = pg.Pool | pg.PoolClient;

let pool: pg.Pool | null = null;
export const getPool = (url = config.databaseUrl) => (pool ??= new pg.Pool({ connectionString: url, max: 10 }));
export const closePool = async () => {
  await pool?.end();
  pool = null;
};

export const tx = async <T>(fn: (c: pg.PoolClient) => Promise<T>, p: pg.Pool = getPool()): Promise<T> => {
  const c = await p.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
};

export const audit = (db: Db, entity: string, entityId: string, action: string, data?: unknown, actor?: string) =>
  db.query('insert into audit_log (entity, entity_id, action, actor, data) values ($1,$2,$3,$4,$5)', [entity, entityId, action, actor ?? null, data ?? null]);
