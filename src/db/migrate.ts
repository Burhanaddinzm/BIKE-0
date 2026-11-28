import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { closePool, getPool } from './pool.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export const migrate = async (pool: pg.Pool = getPool()) => {
  await pool.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await pool.query('select name from schema_migrations')).rows.map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files.filter((x) => !done.has(x))) {
    const sql = await readFile(join(dir, f), 'utf8');
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(sql);
      await c.query('insert into schema_migrations (name) values ($1)', [f]);
      await c.query('commit');
      applied.push(f);
    } catch (e) {
      await c.query('rollback');
      throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
    } finally {
      c.release();
    }
  }
  return applied;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrate()
    .then((a) => console.log(a.length ? `Applied: ${a.join(', ')}` : 'Up to date'))
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(closePool);
}
