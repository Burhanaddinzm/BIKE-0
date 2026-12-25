import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (env: Record<string, string>) => {
  vi.resetModules();
  Object.entries(env).forEach(([k, v]) => vi.stubEnv(k, v));
  return (await import('../../src/config.js')).config;
};
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('settings from the environment', () => {
  it('empty values mean the default', async () => {
    const c = await load({ PORT: '', DEFAULT_CURRENCY: '', PRICE_MONTHLY_SEARCHES: ' ' });
    expect([c.port, c.defaultCurrency, c.pricing.monthlySearches]).toEqual([3000, 'USD', 250]);
  });
  it('a typo stops the server and names the setting', async () => {
    await expect(load({ MIN_PHOTOS_FOR_LISTING: 'two' })).rejects.toThrow('MIN_PHOTOS_FOR_LISTING must be a number, got "two"');
    await expect(load({ MIN_PHOTOS_FOR_LISTING: '2', DEFAULT_CURRENCY: 'zł' })).rejects.toThrow(/DEFAULT_CURRENCY must be a three-letter code/);
    expect((await load({ DEFAULT_CURRENCY: 'pln' })).defaultCurrency).toBe('PLN');
  });
});
