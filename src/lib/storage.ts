import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from '../config.js';

/** Byte storage for photos. Local disk by default; any S3-compatible store (MinIO, R2, B2, AWS) when STORAGE=s3. */
export interface Storage {
  kind: 'local' | 's3';
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  del(key: string): Promise<void>;
}

const local = (root: string): Storage => {
  const path = (key: string) => {
    const p = normalize(join(root, key));
    if (!p.startsWith(normalize(root))) throw new Error('Invalid storage key');
    return p;
  };
  return {
    kind: 'local',
    async put(key, body) { await mkdir(dirname(path(key)), { recursive: true }); await writeFile(path(key), body); },
    get: (key) => readFile(path(key)),
    async del(key) { await rm(path(key), { force: true }); },
  };
};

const s3 = (): Storage => {
  const c = config.storage.s3;
  if (!c.bucket) throw new Error('STORAGE=s3 needs S3_BUCKET');
  const client = new S3Client({ region: c.region, endpoint: c.endpoint, forcePathStyle: c.forcePathStyle, credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } });
  return {
    kind: 's3',
    async put(key, body, contentType) { await client.send(new PutObjectCommand({ Bucket: c.bucket, Key: key, Body: body, ContentType: contentType })); },
    async get(key) {
      const r = await client.send(new GetObjectCommand({ Bucket: c.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },
    async del(key) { await client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key })); },
  };
};

let instance: Storage | null = null;
export const getStorage = (): Storage => (instance ??= config.storage.kind === 's3' ? s3() : local(config.storage.uploadDir));
export const setStorage = (s: Storage) => { instance = s; };

/** Sniff real content type from magic bytes — never trust the client's header. */
export const sniffImage = (b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null => {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
};
