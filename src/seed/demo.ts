import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { buildApp } from '../app.js';
import { closePool, getPool } from '../db/pool.js';

/**
 * Demo data for clicking around the UI. Runs through the real API so every gate applies.
 *   npm run seed && npm run demo
 */

// Solid-colour PNG generator (no deps) so items can pass the photo gate.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const png = (r: number, g: number, b: number, size = 64) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3]!)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};

export const demo = async () => {
  const app = await buildApp({ logger: false });
  const call = async (method: string, url: string, payload?: unknown) => {
    const r = await app.inject({ method: method as any, url, payload: payload as any, headers: { 'x-actor': 'demo' } });
    const body = r.body ? JSON.parse(r.body) : null;
    if (r.statusCode >= 400) throw new Error(`${method} ${url} → ${r.statusCode}: ${r.body}`);
    return body;
  };
  const photo = async (itemId: string, rgb: [number, number, number]) => {
    const boundary = '----bike0demo';
    const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`), png(...rgb), Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const r = await app.inject({ method: 'POST', url: `/v1/inventory/${itemId}/photos`, payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'x-actor': 'demo' } });
    if (r.statusCode >= 400) throw new Error(r.body);
  };
  const bike = async (s: string) => (await call('GET', `/v1/bike-models?search=${encodeURIComponent(s)}`))[0];

  // 1. Donor from a known archetype → instant categorised items
  const ht = await bike('2000s alloy hardtail');
  const d1 = await call('POST', '/v1/donor-bikes', { bikeModelId: ht.id, description: 'Blue 26" hardtail, bent rear wheel', acquisitionCost: 15000, notes: 'Flea market find' });
  const s1 = await call('POST', `/v1/donor-bikes/${d1.id}/strip`, { mode: 'from_model', slots: ['frame', 'fork', 'seatpost', 'saddle', 'handlebar', 'stem', 'crankset', 'bottom_bracket', 'chain', 'cassette', 'rear_derailleur', 'tire_front', 'tire_rear', 'brake_front', 'brake_rear'], locationBin: 'A-01' });

  // 2. Take definitional (verified-catalog) parts all the way to listed
  const listable: Record<string, { m: Record<string, number>; price: number; grade: string; rgb: [number, number, number] }> = {
    seatpost: { m: { diameterMm: 30.9 }, price: 3500, grade: 'B', rgb: [120, 130, 140] },
    chain: { m: { wearPercent: 0.3 }, price: 2500, grade: 'B', rgb: [60, 60, 60] },
    tire: { m: { treadRemainingPercent: 70 }, price: 3000, grade: 'B', rgb: [30, 30, 30] },
    saddle: { m: {}, price: 2000, grade: 'C', rgb: [20, 20, 25] },
    handlebar: { m: { clampMm: 25.4 }, price: 3000, grade: 'A', rgb: [150, 150, 155] },
  };
  for (const it of s1.items) {
    const cfg = listable[it.partType];
    if (!cfg) continue;
    if (Object.keys(cfg.m).length) await call('POST', `/v1/inventory/${it.id}/measurements`, cfg.m);
    await photo(it.id, cfg.rgb); await photo(it.id, cfg.rgb.map((x) => Math.min(255, x + 40)) as [number, number, number]);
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
  await photo(bad.id, [100, 110, 120]); await photo(bad.id, [140, 150, 160]);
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
