import { config } from '../config.js';

/** One shop's current offer. price is in minor units. */
export type Offer = { title: string; shop: string; price: number; currency: string; url: string | null; used?: boolean };
export type Provider = { name: string; search: (q: string, country: string, currency: string) => Promise<Offer[]> };
/** fatal: retrying won't help until someone changes the configuration (bad key, plan used up). */
export class ProviderError extends Error { constructor(message: string, public fatal = false) { super(message); } }

/** Market searched for each currency. Offers in any other currency are dropped, never converted. */
const COUNTRY: Record<string, string> = {
  USD: 'us', EUR: 'de', GBP: 'gb', PLN: 'pl', CAD: 'ca', AUD: 'au', NZD: 'nz', CZK: 'cz', SEK: 'se', NOK: 'no', DKK: 'dk', CHF: 'ch', HUF: 'hu', RON: 'ro', TRY: 'tr', INR: 'in', BRL: 'br', JPY: 'jp',
};
export const priceCountry = () => config.pricing.country || COUNTRY[config.defaultCurrency] || '';

const SYMBOLS: [RegExp, string][] = [
  [/US\$|USD/i, 'USD'], [/CA\$|C\$|CAD/i, 'CAD'], [/AU\$|A\$|AUD/i, 'AUD'], [/NZ\$|NZD/i, 'NZD'], [/R\$|BRL/i, 'BRL'], [/€|EUR/i, 'EUR'], [/£|GBP/i, 'GBP'], [/zł|PLN/i, 'PLN'],
  [/Kč|CZK/i, 'CZK'], [/SEK/i, 'SEK'], [/NOK/i, 'NOK'], [/DKK/i, 'DKK'], [/CHF/i, 'CHF'], [/Ft|HUF/i, 'HUF'], [/lei|RON/i, 'RON'], [/₺|TRY|TL/, 'TRY'], [/₹|INR/i, 'INR'], [/¥|JPY/i, 'JPY'],
];
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'NZD']);
const KRONA = new Set(['SEK', 'NOK', 'DKK']);

/** "$1,299.00", "1 299,00 zł", "€ 12,99", "1.299 €" → minor units + currency. Null when either is unclear. */
export const parsePrice = (text: string, local: string): { price: number; currency: string } | null => {
  if (/\/\s*mo|month|mies/i.test(text)) return null; // instalments
  const currency = SYMBOLS.find(([re]) => re.test(text))?.[1]
    ?? (text.includes('$') ? (DOLLARS.has(local) ? local : 'USD') : /\bkr\b/i.test(text) && KRONA.has(local) ? local : null);
  const raw = text.match(/\d[\d.,\s\u00a0\u202f']*/)?.[0].replace(/[\s\u00a0\u202f']/g, '').replace(/[.,]+$/, '');
  if (!currency || !raw) return null;
  const dec = raw.match(/[.,](\d{1,2})$/);
  const whole = (dec ? raw.slice(0, dec.index) : raw).replace(/[.,]/g, '');
  const price = Number(whole) * 100 + (dec ? Number(dec[1]!.padEnd(2, '0')) : 0);
  return Number.isSafeInteger(price) && price > 0 ? { price, currency } : null;
};

const link = (u: unknown) => (typeof u === 'string' && /^https?:\/\//.test(u) ? u : null);
const toOffer = (r: any, local: string): Offer | null => {
  const p = typeof r?.price === 'string' ? parsePrice(r.price, local) : null;
  if (!p || typeof r.title !== 'string' || typeof r.source !== 'string') return null;
  return { title: r.title.slice(0, 200), shop: r.source.replace(/^from\s+/i, '').slice(0, 80), ...p, url: link(r.product_link) ?? link(r.link), ...(r.second_hand_condition ? { used: true } : {}) };
};

const call = async (url: string, init: RequestInit) => {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(config.pricing.timeoutMs) }); }
  catch (e: any) { throw new ProviderError(e?.name === 'TimeoutError' ? 'The price search timed out' : 'The price search could not be reached'); }
  const body: any = await res.json().catch(() => null);
  // Never pass the provider's own text on: it can quote the API key back.
  if (res.status === 401 || res.status === 403) throw new ProviderError('The price search refused the API key. Check PRICE_API_KEY', true);
  if (res.status === 402 || res.status === 429) throw new ProviderError('The price search quota or rate limit is used up', res.status === 402);
  if (!res.ok || !body) throw new ProviderError(`The price search failed (HTTP ${res.status})`);
  return body;
};

const PROVIDERS: Record<string, Provider> = {
  serpapi: {
    name: 'serpapi',
    search: async (q, country, currency) => {
      const p = new URLSearchParams({ engine: 'google_shopping', q, gl: country === 'gb' ? 'uk' : country, hl: 'en', api_key: config.pricing.apiKey });
      const body = await call(`${config.pricing.baseUrl || 'https://serpapi.com'}/search.json?${p}`, {});
      if (body.error && !/hasn.t returned any results/i.test(body.error)) throw new ProviderError('The price search returned an error');
      return (body.shopping_results ?? []).map((r: any) => toOffer(r, currency)).filter(Boolean);
    },
  },
  serper: {
    name: 'serper',
    search: async (q, country, currency) => {
      const body = await call(`${config.pricing.baseUrl || 'https://google.serper.dev'}/shopping`, {
        method: 'POST', headers: { 'x-api-key': config.pricing.apiKey, 'content-type': 'application/json' }, body: JSON.stringify({ q, gl: country, hl: 'en' }),
      });
      return (body.shopping ?? []).map((r: any) => toOffer(r, currency)).filter(Boolean);
    },
  },
};

/** Null when estimates are switched off or not fully configured; the reason is for the settings page. */
export const getProvider = (): { provider: Provider | null; reason?: string } => {
  const { provider, apiKey } = config.pricing;
  if (provider === 'none') return { provider: null, reason: 'Price estimates are off. Set PRICE_PROVIDER and PRICE_API_KEY on the server to turn them on.' };
  const p = PROVIDERS[provider];
  if (!p) return { provider: null, reason: `Unknown PRICE_PROVIDER "${provider}". Use serpapi, serper or none.` };
  if (!apiKey) return { provider: null, reason: 'PRICE_API_KEY is not set on the server.' };
  if (!priceCountry()) return { provider: null, reason: `No default market for ${config.defaultCurrency}. Set PRICE_COUNTRY (two letters, e.g. us).` };
  return { provider: p };
};
