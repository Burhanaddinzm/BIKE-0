import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { audit, tx, type Db } from '../db/pool.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getStorage, sniffImage } from '../lib/storage.js';

const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
export const photoUrl = (id: string) => `/v1/photos/${id}`;

export const addPhoto = async (itemId: string, body: Buffer, actor?: string) => {
  if (body.length > config.storage.maxPhotoBytes) throw badRequest(`Photo exceeds ${config.storage.maxPhotoBytes} bytes`);
  const type = sniffImage(body);
  if (!type) throw badRequest('Only JPEG, PNG or WebP images are accepted');
  const storage = getStorage();
  const id = randomUUID();
  const key = `items/${itemId}/${id}.${ext[type]}`;
  return tx(async (db) => {
    const it = (await db.query('select status from inventory_items where id = $1 for update', [itemId])).rows[0];
    if (!it) throw notFound('Inventory item', itemId);
    if (['sold', 'scrapped'].includes(it.status)) throw badRequest(`Item is ${it.status}`);
    await storage.put(key, body, type);
    const sha = createHash('sha256').update(body).digest('hex');
    await db.query('insert into photos (id, inventory_item_id, storage, storage_key, content_type, bytes, sha256) values ($1,$2,$3,$4,$5,$6,$7)', [id, itemId, storage.kind, key, type, body.length, sha]);
    await db.query('update inventory_items set photos = array_append(photos, $2), updated_at = now() where id = $1', [itemId, photoUrl(id)]);
    await audit(db, 'inventory_item', itemId, 'photo_add', { photoId: id, bytes: body.length }, actor);
    return { id, url: photoUrl(id), contentType: type, bytes: body.length, sha256: sha };
  });
};

export const getPhoto = async (db: Db, id: string) => {
  const r = (await db.query('select * from photos where id = $1', [id])).rows[0];
  if (!r) throw notFound('Photo', id);
  return { contentType: r.content_type as string, body: await getStorage().get(r.storage_key) };
};

export const deletePhoto = (id: string, actor?: string) => tx(async (db) => {
  const r = (await db.query('select * from photos where id = $1', [id])).rows[0];
  if (!r) throw notFound('Photo', id);
  const it = (await db.query('select status from inventory_items where id = $1', [r.inventory_item_id])).rows[0];
  if (it && ['verified', 'listed', 'reserved', 'sold'].includes(it.status)) throw badRequest(`Photos are locked while item is ${it.status}`);
  await db.query('delete from photos where id = $1', [id]);
  await db.query('update inventory_items set photos = array_remove(photos, $2), updated_at = now() where id = $1', [r.inventory_item_id, photoUrl(id)]);
  await getStorage().del(r.storage_key);
  await audit(db, 'inventory_item', r.inventory_item_id, 'photo_delete', { photoId: id }, actor);
});

/** Up to N item photos as base64 for a vision model. */
export const itemImages = async (db: Db, itemId: string, max = config.aiMaxImages) => {
  const rows = (await db.query('select storage_key, content_type from photos where inventory_item_id = $1 order by created_at limit $2', [itemId, max])).rows;
  const storage = getStorage();
  return Promise.all(rows.map(async (r) => ({ mediaType: r.content_type as string, base64: (await storage.get(r.storage_key)).toString('base64') })));
};
