import { allowedSlots, isPartType, missingFields, partTypesForSlot, type PartType, type Specs } from '../domain/partTypes.js';
import { CONNECTIONS, getTireRimTable, RULES_VERSION, setTireRimTable, worst, type TireRimRow } from '../domain/rules.js';
import { derivePorts } from '../domain/interfaces.js';
import { audit, getPool, type Db } from '../db/pool.js';

type Row = { id: string; part_type: PartType; specs: Specs };
type Edge = { a: string; b: string; connection: string; verdict: 'compatible' | 'conditional'; requires: string[] };

/** Connections where `type` can sit on side a or b, with the counterpart's possible types. */
const connectionSides = (type: PartType, specs: Specs) =>
  CONNECTIONS.flatMap((c) => {
    const slots = allowedSlots(type, specs);
    const out: { conn: typeof c; side: 'a' | 'b'; other: PartType[] }[] = [];
    if (slots.includes(c.a)) out.push({ conn: c, side: 'a', other: partTypesForSlot(c.b) });
    if (slots.includes(c.b)) out.push({ conn: c, side: 'b', other: partTypesForSlot(c.a) });
    return out;
  });

const evaluate = (conn: (typeof CONNECTIONS)[number], a: Row, b: Row): Edge | null => {
  if (!allowedSlots(a.part_type, a.specs).includes(conn.a) || !allowedSlots(b.part_type, b.specs).includes(conn.b)) return null;
  const findings = conn.rule(a.specs, b.specs);
  const v = worst(findings.map((f) => f.verdict));
  if (v !== 'compatible' && v !== 'conditional') return null;
  return { a: a.id, b: b.id, connection: conn.id, verdict: v, requires: [...new Set(findings.flatMap((f) => f.requires ?? []))] };
};

const insertEdges = async (db: Db, edges: Edge[]) => {
  for (let i = 0; i < edges.length; i += 2000) {
    const chunk = edges.slice(i, i + 2000);
    await db.query(
      `insert into compat_edges (part_a, part_b, connection, verdict, requires, rules_version)
       select a, b, c, v, coalesce((select array_agg(x) from jsonb_array_elements_text(r) x), '{}'), $6
       from unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::jsonb[]) as t(a, b, c, v, r)
       on conflict (part_a, part_b, connection) do update set verdict = excluded.verdict, requires = excluded.requires, rules_version = excluded.rules_version`,
      [chunk.map((e) => e.a), chunk.map((e) => e.b), chunk.map((e) => e.connection), chunk.map((e) => e.verdict), chunk.map((e) => JSON.stringify(e.requires)), RULES_VERSION],
    );
  }
};

/** Write interface edges (part → standard nodes). */
export const syncInterfaces = async (db: Db, partId: string, type: PartType, specs: Specs) => {
  const ports = derivePorts(type, specs);
  await db.query('delete from part_interfaces where catalog_part_id = $1', [partId]);
  if (!ports.length) return;
  await db.query(
    `insert into interfaces (port, value, label) select * from unnest($1::text[], $2::text[], $3::text[]) on conflict (port, value) do nothing`,
    [ports.map((p) => p.port), ports.map((p) => p.value), ports.map((p) => p.label)],
  );
  await db.query(
    `insert into part_interfaces (catalog_part_id, port, value) select $1, * from unnest($2::text[], $3::text[]) on conflict do nothing`,
    [partId, ports.map((p) => p.port), ports.map((p) => p.value)],
  );
};

/** Recompute every compatibility edge touching one catalog part. */
export const recomputePartEdges = async (db: Db, partId: string) => {
  const me = (await db.query<Row>('select id, part_type, specs from catalog_parts where id = $1', [partId])).rows[0];
  await db.query('delete from compat_edges where part_a = $1 or part_b = $1', [partId]);
  if (!me) return 0;
  const sides = connectionSides(me.part_type, me.specs);
  const types = [...new Set(sides.flatMap((s) => s.other))];
  const others = (await db.query<Row>('select id, part_type, specs from catalog_parts where part_type = any($1) and id <> $2', [types, partId])).rows;
  const edges: Edge[] = [];
  for (const { conn, side, other } of sides) {
    for (const o of others) {
      if (!other.includes(o.part_type)) continue;
      const e = side === 'a' ? evaluate(conn, me, o) : evaluate(conn, o, me);
      if (e) edges.push(e);
    }
  }
  await insertEdges(db, edges);
  return edges.length;
};

/** Full rebuild — run after a RULES_VERSION bump or bulk import. */
export const rebuildAllEdges = async (db: Db = getPool()) => {
  const parts = (await db.query<Row>('select id, part_type, specs from catalog_parts')).rows;
  await db.query('delete from compat_edges');
  const edges: Edge[] = [];
  for (const conn of CONNECTIONS) {
    const aTypes = partTypesForSlot(conn.a);
    const bTypes = partTypesForSlot(conn.b);
    const as = parts.filter((p) => aTypes.includes(p.part_type));
    const bs = parts.filter((p) => bTypes.includes(p.part_type));
    for (const a of as) for (const b of bs) {
      if (a.id === b.id) continue;
      const e = evaluate(conn, a, b);
      if (e) edges.push(e);
    }
  }
  await insertEdges(db, edges);
  await db.query(`insert into meta (key, value) values ('rules_version', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(RULES_VERSION)]);
  return { parts: parts.length, edges: edges.length };
};

/**
 * When the completeness gate grows (new required fields), previously verified parts may no longer
 * meet it. They drop to draft, and physical items built on them leave the shop floor (back to measured).
 */
export const reverifyAudit = async (db: Db = getPool()) => {
  const rows = (await db.query(`select id, part_type, specs from catalog_parts where spec_status = 'verified'`)).rows;
  const stale = rows.filter((r) => isPartType(r.part_type) && missingFields(r.part_type, r.specs).length);
  let items = 0;
  for (const r of stale) {
    await db.query(`update catalog_parts set spec_status = 'draft', verified_by = null, verified_at = null, updated_at = now() where id = $1`, [r.id]);
    const u = await db.query(`update inventory_items set status = 'measured', verified_by = null, verified_at = null, updated_at = now() where catalog_part_id = $1 and status in ('verified','listed') returning id`, [r.id]);
    items += u.rowCount ?? 0;
    await audit(db, 'catalog_part', r.id, 'reverify_downgrade', { missing: missingFields(r.part_type, r.specs), itemsUnlisted: u.rowCount }, 'system');
  }
  return { downgradedParts: stale.length, unlistedItems: items };
};

export const loadSettings = async (db: Db = getPool()) => {
  const r = await db.query(`select value from meta where key = 'tire_rim_table'`);
  if (r.rows[0]) setTireRimTable(r.rows[0].value);
};

export const saveTireRimTable = async (db: Db, rows: TireRimRow[]) => {
  setTireRimTable(rows);
  await db.query(`insert into meta (key, value) values ('tire_rim_table', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(getTireRimTable())]);
  return rebuildAllEdges(db);
};

export const ensureRulesVersion = async (db: Db = getPool()) => {
  await loadSettings(db);
  const r = await db.query(`select value from meta where key = 'rules_version'`);
  if (r.rows[0]?.value !== RULES_VERSION) return { ...(await rebuildAllEdges(db)), ...(await reverifyAudit(db)) };
  return null;
};

// ───────────────────────────── queries ─────────────────────────────

export const listInterfaces = async (db: Db, port?: string) =>
  (await db.query(
    `select i.port, i.value, i.label, count(pi.catalog_part_id)::int as part_count
     from interfaces i left join part_interfaces pi using (port, value)
     where ($1::text is null or i.port = $1)
     group by i.port, i.value, i.label order by i.port, i.value`, [port ?? null])).rows;

export const partsOnInterface = async (db: Db, port: string, value: string) =>
  (await db.query(
    `select c.id, c.part_type, c.brand, c.model, c.model_code, c.spec_status,
            (select count(*)::int from inventory_items ii where ii.catalog_part_id = c.id and ii.status in ('verified','listed')) as in_stock
     from part_interfaces pi join catalog_parts c on c.id = pi.catalog_part_id
     where pi.port = $1 and pi.value = $2 order by c.part_type, c.brand, c.model`, [port, value])).rows;

/** Neighbours of a catalog part in the compatibility graph. */
export const partNeighbours = async (db: Db, partId: string, opts: { connection?: string; verdict?: string } = {}) =>
  (await db.query(
    `select e.connection, e.verdict, e.requires,
            case when e.part_a = $1 then 'b' else 'a' end as neighbour_side,
            c.id, c.part_type, c.brand, c.model, c.model_code, c.spec_status,
            (select count(*)::int from inventory_items ii where ii.catalog_part_id = c.id and ii.status in ('verified','listed')) as in_stock
     from compat_edges e
     join catalog_parts c on c.id = case when e.part_a = $1 then e.part_b else e.part_a end
     where (e.part_a = $1 or e.part_b = $1)
       and ($2::text is null or e.connection = $2)
       and ($3::text is null or e.verdict = $3)
     order by e.connection, e.verdict, c.brand, c.model`, [partId, opts.connection ?? null, opts.verdict ?? null])).rows;

/** Whole graph as nodes/edges for visualisation tools (Cytoscape, Gephi, d3). */
export const exportGraph = async (db: Db, opts: { includeCompat: boolean }) => {
  const parts = (await db.query('select id, part_type, brand, model, spec_status from catalog_parts')).rows;
  const ifaces = (await db.query('select port, value, label from interfaces')).rows;
  const uses = (await db.query('select catalog_part_id, port, value from part_interfaces')).rows;
  const compat = opts.includeCompat ? (await db.query('select part_a, part_b, connection, verdict from compat_edges')).rows : [];
  return {
    nodes: [
      ...parts.map((p) => ({ id: p.id, kind: 'part', label: `${p.brand} ${p.model}`, partType: p.part_type, specStatus: p.spec_status })),
      ...ifaces.map((i) => ({ id: `${i.port}=${i.value}`, kind: 'interface', label: i.label, port: i.port })),
    ],
    edges: [
      ...uses.map((u) => ({ source: u.catalog_part_id, target: `${u.port}=${u.value}`, kind: 'uses' })),
      ...compat.map((c) => ({ source: c.part_a, target: c.part_b, kind: 'fits', connection: c.connection, verdict: c.verdict })),
    ],
  };
};
