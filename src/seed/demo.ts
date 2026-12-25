import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { buildApp } from '../app.js';
import { config } from '../config.js';
import { closePool, getPool } from '../db/pool.js';

/**
 * Demo data for clicking around the UI. Runs through the real API so every gate applies.
 *   npm run seed && npm run demo
 */

// Drawn stand-ins for photos (no image files, no dependencies), so demo items can pass the photo gate.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
type Rgb = [number, number, number];
const png = (size: number, pixel: (x: number, y: number) => Rgb) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) pixel((x + 0.5) / size, (y + 0.5) / size).forEach((v, i) => { raw[y * (size * 3 + 1) + 1 + x * 3 + i] = Math.max(0, Math.min(255, Math.round(v))); });
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};

/** A shape is a distance function on a 1 × 1 picture: negative inside. Later layers are drawn on top. */
type Shape = (x: number, y: number) => number;
const bar = (ax: number, ay: number, bx: number, by: number, ra: number, rb = ra): Shape => (x, y) => {
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - (ra + t * (rb - ra));
};
const ring = (cx: number, cy: number, r: number, w: number): Shape => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w;
const PICTURES: Record<string, [Shape, Rgb][]> = {
  seatpost: [[bar(0.3, 0.88, 0.6, 0.3, 0.05), [152, 158, 166]], [bar(0.5, 0.25, 0.74, 0.33, 0.045), [96, 102, 110]], [bar(0.52, 0.2, 0.76, 0.28, 0.02), [120, 126, 134]]],
  saddle: [[bar(0.24, 0.6, 0.7, 0.62, 0.012), [150, 156, 162]], [bar(0.26, 0.45, 0.82, 0.52, 0.13, 0.035), [38, 40, 46]], [bar(0.3, 0.4, 0.62, 0.47, 0.03, 0.012), [62, 65, 73]]],
  tire: [[ring(0.5, 0.5, 0.35, 0.062), [44, 45, 48]], [ring(0.5, 0.5, 0.35, 0.012), [70, 72, 76]], [ring(0.5, 0.5, 0.29, 0.006), [120, 98, 72]]],
  handlebar: [[bar(0.12, 0.58, 0.4, 0.46, 0.022), [138, 143, 150]], [bar(0.4, 0.46, 0.6, 0.46, 0.03), [160, 165, 172]], [bar(0.6, 0.46, 0.88, 0.58, 0.022), [138, 143, 150]], [bar(0.08, 0.6, 0.24, 0.53, 0.034), [40, 42, 47]], [bar(0.76, 0.53, 0.92, 0.6, 0.034), [40, 42, 47]]],
  chain: Array.from({ length: 13 }, (_, i): [Shape, Rgb] => {
    const at = (k: number) => [0.1 + k * 0.0617, 0.5 + 0.17 * Math.sin(k * 0.62)] as const;
    const [ax, ay] = at(i), [bx, by] = at(i + 1);
    return [bar(ax, ay, bx, by, i % 2 ? 0.021 : 0.029), i % 2 ? [128, 124, 116] : [94, 91, 86]];
  }),
};
const SIZE = 360;
/** The whole part, or a tilted close-up of it for the second photo. */
const drawing = (kind: string, closeUp: boolean) => png(SIZE, (px, py) => {
  const [a, z] = closeUp ? [0.45, 0.62] : [0, 1];
  const x = 0.5 + ((px - 0.5) * Math.cos(a) - (py - 0.5) * Math.sin(a)) * z, y = 0.5 + ((px - 0.5) * Math.sin(a) + (py - 0.5) * Math.cos(a)) * z;
  const layers = PICTURES[kind] ?? PICTURES.seatpost!;
  const shadow = Math.min(...layers.map(([s]) => s(x - 0.02, y - 0.03)));
  let c = [224, 221, 214].map((v) => v - 16 * py - 38 * Math.max(0, Math.min(1, 0.5 - shadow * 14))) as Rgb;
  for (const [shape, rgb] of layers) {
    const d = shape(x, y), cover = Math.max(0, Math.min(1, 0.5 - (d * SIZE) / z));
    const light = 1 + 0.35 * Math.max(-1, Math.min(1, (0.45 - y) * 1.6 - d * 6));
    c = c.map((v, i) => v + (rgb[i]! * light - v) * cover) as Rgb;
  }
  return c;
});

export const demo = async () => {
  const app = await buildApp({ logger: false });
  const headers = { 'x-actor': 'demo', ...(config.apiKeys[0] ? { 'x-api-key': config.apiKeys[0] } : {}) };
  const call = async (method: string, url: string, payload?: unknown) => {
    const r = await app.inject({ method: method as any, url, payload: payload as any, headers });
    const body = r.body ? JSON.parse(r.body) : null;
    if (r.statusCode >= 400) throw new Error(`${method} ${url} → ${r.statusCode}: ${r.body}`);
    return body;
  };
  const photo = async (itemId: string, kind: string, closeUp = false) => {
    const boundary = '----bike0demo';
    const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`), drawing(kind, closeUp), Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const r = await app.inject({ method: 'POST', url: `/v1/inventory/${itemId}/photos`, payload, headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` } });
    if (r.statusCode >= 400) throw new Error(r.body);
  };
  const bike = async (s: string) => (await call('GET', `/v1/bike-models?search=${encodeURIComponent(s)}`))[0];

  // 1. Donor from a known archetype → instant categorised items
  const ht = await bike('2000s alloy hardtail');
  const d1 = await call('POST', '/v1/donor-bikes', { bikeModelId: ht.id, description: 'Blue 26" hardtail, bent rear wheel', acquisitionCost: 15000, notes: 'Flea market find' });
  const s1 = await call('POST', `/v1/donor-bikes/${d1.id}/strip`, { mode: 'from_model', slots: ['frame', 'fork', 'seatpost', 'saddle', 'handlebar', 'stem', 'crankset', 'bottom_bracket', 'chain', 'cassette', 'rear_derailleur', 'tire_front', 'tire_rear', 'brake_front', 'brake_rear'], locationBin: 'A-01' });

  // 2. Take definitional (verified-catalog) parts all the way to listed
  const listable: Record<string, { m: Record<string, number>; price: number; grade: string }> = {
    seatpost: { m: { diameterMm: 30.9 }, price: 3500, grade: 'B' },
    chain: { m: { wearPercent: 0.3 }, price: 2500, grade: 'B' },
    tire: { m: { treadRemainingPercent: 70 }, price: 3000, grade: 'B' },
    saddle: { m: {}, price: 2000, grade: 'C' },
    handlebar: { m: { clampMm: 25.4 }, price: 3000, grade: 'A' },
  };
  for (const it of s1.items) {
    const cfg = listable[it.partType];
    if (!cfg) continue;
    if (Object.keys(cfg.m).length) await call('POST', `/v1/inventory/${it.id}/measurements`, cfg.m);
    await photo(it.id, it.partType); await photo(it.id, it.partType, true);
    await call('PATCH', `/v1/inventory/${it.id}`, { conditionGrade: cfg.grade, price: cfg.price });
    try {
      await call('POST', `/v1/inventory/${it.id}/transition`, { to: 'measured' });
      await call('POST', `/v1/inventory/${it.id}/transition`, { to: 'verified' });
      await call('POST', `/v1/inventory/${it.id}/transition`, { to: 'listed' });
    } catch (e) { console.warn(`  ${it.sku} (${it.partType}) stopped at a gate: ${(e as Error).message.slice(0, 140)}`); }
  }

  // 3. A deliberately mislabelled part: catalog says 30.9, calipers say 31.6 → blocked
  const post309 = (await call('GET', '/v1/catalog-parts?search=30.9mm%20alloy%20seatpost')).items[0];
  const bad = await call('POST', '/v1/inventory', { source: 'used', catalogPartId: post309.id, rawDescription: 'Seatpost marked 30.9 from a box of mixed posts', conditionGrade: 'B', measurements: { diameterMm: 31.6 }, locationBin: 'A-02' });
  await photo(bad.id, 'seatpost'); await photo(bad.id, 'seatpost', true);
  await call('POST', `/v1/inventory/${bad.id}/transition`, { to: 'measured' });

  // 4. Unknown donor → free-text strip → AI review queue
  const d2 = await call('POST', '/v1/donor-bikes', { description: 'Silver MTB, no stickers, rusty chain', acquisitionCost: 8000 });
  await call('POST', `/v1/donor-bikes/${d2.id}/strip`, { mode: 'manual', autoCategorize: true, locationBin: 'B-04', parts: [
    { description: 'Shimano Deore RD-M591 9 speed rear derailleur' }, { description: 'Shimano BB-UN300 68mm 122.5mm square taper bottom bracket BSA' },
    { description: 'Schwalbe Marathon 37-622 tyre' }, { description: 'SRAM PC-971 9 speed chain' }, { description: 'Tektro hydraulic disc brake post mount mineral' },
  ] });

  // 5. A Frankenstein build seeded with the donor frame
  const frame = s1.items.find((i: any) => i.partType === 'frame');
  const b = await call('POST', '/v1/builds', { name: 'Commuter from the blue hardtail frame' });
  await call('PUT', `/v1/builds/${b.id}/slots/frame`, { inventoryItemId: frame.id });
  const listedPost = (await call('GET', '/v1/inventory?status=listed&partType=seatpost')).items[0];
  if (listedPost) await call('PUT', `/v1/builds/${b.id}/slots/seatpost`, { inventoryItemId: listedPost.id });

  // 6. A conversion build to show e-bike checks
  const conv = await call('POST', '/v1/builds', { name: 'BBS02 e-bike conversion (catalog plan)' });
  const cat = async (q: string, t: string) => (await call('GET', `/v1/catalog-parts?search=${encodeURIComponent(q)}&partType=${t}`)).items[0].id;
  for (const [slot, q, t] of [['frame', '2000s alloy hardtail frame', 'frame'], ['drive_unit', 'BBS02B', 'drive_unit'], ['crankset', 'BBS crank arms', 'crankset'], ['battery', 'Hailong', 'battery'], ['ebike_display', 'DPC-18', 'ebike_display']] as const) {
    await call('PUT', `/v1/builds/${conv.id}/slots/${slot}`, { catalogPartId: await cat(q, t) });
  }

  const stats = await call('GET', '/v1/stats');
  await app.close();
  return stats;
};

const main = async () => {
  if (process.argv.includes('--if-empty')) {
    const n = (await getPool().query('select count(*)::int as n from inventory_items')).rows[0].n;
    if (n > 0) return `Inventory already has ${n} items, demo skipped`;
  }
  const s = await demo();
  return `Demo data loaded: ${JSON.stringify({ inventory: s.inventory, pendingReview: s.pendingReview, builds: s.builds })}`;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then((msg) => console.log(msg))
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(closePool);
}
