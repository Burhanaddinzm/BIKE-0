import 'dotenv/config';

/** A typo in .env ("PORT=3OOO") should stop the server with its name, not turn into NaN somewhere later. */
const num = (name: string, d: number) => {
  const v = process.env[name]?.trim();
  if (!v) return d;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${v}"`);
  return n;
};
const currency = (v: string) => {
  if (!/^[A-Z]{3}$/.test(v)) throw new Error(`DEFAULT_CURRENCY must be a three-letter code such as USD, EUR or PLN, got "${v}"`);
  return v;
};

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://bike0:bike0@localhost:5432/bike0',
  port: num('PORT', 3000),
  apiKeys: (process.env.API_KEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  ai: {
    provider: (process.env.AI_PROVIDER ?? 'none') as 'none' | 'anthropic' | 'openai',
    model: process.env.AI_MODEL ?? '',
    anthropicKey: process.env.ANTHROPIC_API_KEY ?? '',
    anthropicBaseUrl: process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com',
    openaiBaseUrl: process.env.OPENAI_BASE_URL ?? 'http://localhost:11434/v1',
    openaiKey: process.env.OPENAI_API_KEY ?? '',
    /** Per request. A hung model must not hold an intake open forever. */
    timeoutMs: num('AI_TIMEOUT_MS', 45_000),
    /** Send photos to the model: auto (by provider/model name), on, off. */
    vision: (process.env.AI_VISION ?? 'auto') as 'auto' | 'on' | 'off',
    /** OpenAI-compatible output: auto (json on local servers, tools on api.openai.com), json, tools. */
    output: (process.env.AI_OUTPUT ?? 'auto') as 'auto' | 'json' | 'tools',
    /**
     * Let the model classify and extract specs from text: off (default) or on. Off, the model only picks among
     * catalog candidates the listing fully names. Measured on qwen2.5:7b, text extraction got about a third of
     * listings wrong on its own and added nothing the parser had not found. Photos are always read when the model
     * can see: transcribing a printed part number is what vision is for.
     */
    extract: (process.env.AI_EXTRACT ?? 'off') as 'on' | 'off',
    autoAcceptConfidence: num('AI_AUTO_ACCEPT_CONFIDENCE', 0.95),
  },
  /** Public base URL (e.g. https://shop.example.com) used to make photo links in listings absolute. */
  publicUrl: process.env.PUBLIC_URL ?? '',
  /** ISO 4217 code used when a request doesn't name one. Existing rows keep their own currency. */
  defaultCurrency: currency((process.env.DEFAULT_CURRENCY || 'USD').trim().toUpperCase()),
  /** Estimated market prices from online shop searches (src/pricing). Off without a key. */
  pricing: {
    provider: (process.env.PRICE_PROVIDER || 'none').toLowerCase(),
    apiKey: process.env.PRICE_API_KEY ?? '',
    baseUrl: process.env.PRICE_BASE_URL ?? '',
    /** Two-letter market to search. Empty = from DEFAULT_CURRENCY (USD → us, PLN → pl). */
    country: (process.env.PRICE_COUNTRY ?? '').toLowerCase(),
    /** Searches allowed per calendar month. One part costs one search. */
    monthlySearches: num('PRICE_MONTHLY_SEARCHES', 250),
    /** Refresh parts that are in stock or in a build after this many days, */
    stockAgeDays: num('PRICE_STOCK_AGE_DAYS', 7),
    /** and everything else after this many. Older than this is shown as out of date. */
    maxAgeDays: num('PRICE_MAX_AGE_DAYS', 30),
    pollMinutes: num('PRICE_POLL_MINUTES', 10),
    timeoutMs: num('PRICE_TIMEOUT_MS', 20_000),
  },
  minPhotosForListing: num('MIN_PHOTOS_FOR_LISTING', 2),
  /** "What fits this slot" looks at up to this many parts, and says so when it stops there. */
  candidateMaxScan: num('CANDIDATE_MAX_SCAN', 50_000),
  storage: {
    kind: (process.env.STORAGE ?? 'local') as 'local' | 's3',
    uploadDir: process.env.UPLOAD_DIR ?? './data/uploads',
    s3: {
      bucket: process.env.S3_BUCKET ?? '',
      region: process.env.S3_REGION ?? 'auto',
      endpoint: process.env.S3_ENDPOINT || undefined,
      accessKeyId: process.env.S3_ACCESS_KEY ?? '',
      secretAccessKey: process.env.S3_SECRET_KEY ?? '',
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true') === 'true',
    },
    maxPhotoBytes: num('MAX_PHOTO_BYTES', 8_000_000),
  },
  aiMaxImages: num('AI_MAX_IMAGES', 4),
};
