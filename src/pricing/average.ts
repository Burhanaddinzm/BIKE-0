import type { Offer } from './providers.js';
import type { PriceQuery } from './query.js';

export const MIN_SHOPS = 3;
export type Estimate = { average: number; low: number; high: number; shops: number; confidence: 'high' | 'medium' | 'low'; offers: Offer[]; rejected: number };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * The average of what separate shops ask right now.
 *  1. Keep new offers, in the shop's currency, whose title is this part.
 *  2. One price per shop (its median), so a shop with ten listings doesn't outvote the rest.
 *  3. Drop prices under half or over double the median: wrong products that slipped through, and typos.
 *  4. Fewer than three shops left → no estimate. A wrong number is worse than none.
 */
export const estimate = (offers: Offer[], query: PriceQuery, currency: string): Estimate | { average: null; offers: Offer[]; rejected: number } => {
  const usable = offers.filter((o) => !o.used && o.currency === currency && o.price > 0 && query.matches(o.title));
  const perShop = (list: Offer[]) => {
    const by = new Map<string, Offer[]>();
    for (const o of list) { const k = o.shop.toLowerCase(); by.set(k, [...(by.get(k) ?? []), o]); }
    return [...by.values()].map((l) => [...l].sort((a, b) => a.price - b.price)[(l.length - 1) >> 1]!);
  };
  const trim = (list: Offer[]) => {
    if (!list.length) return list;
    const m = median(list.map((o) => o.price));
    return list.filter((o) => o.price >= m / 2 && o.price <= m * 2);
  };
  const precise = query.prefers ? trim(perShop(usable.filter((o) => query.prefers!(o.title)))) : [];
  const kept = (precise.length >= MIN_SHOPS ? precise : trim(perShop(usable))).sort((a, b) => a.price - b.price);
  const rejected = offers.length - kept.length;
  if (kept.length < MIN_SHOPS) return { average: null, offers: kept, rejected };
  const prices = kept.map((o) => o.price);
  const average = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
  const spread = (prices.at(-1)! - prices[0]!) / average;
  const sameVariant = !query.prefers || precise.length >= MIN_SHOPS;
  const confidence = query.basis === 'similar' ? 'low'
    : kept.length >= 6 && spread <= 0.8 && sameVariant ? 'high'
    : kept.length >= 4 && spread <= 1.2 ? 'medium' : 'low';
  return { average, low: prices[0]!, high: prices.at(-1)!, shops: kept.length, confidence, offers: kept, rejected };
};
