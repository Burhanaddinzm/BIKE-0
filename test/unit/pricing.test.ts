import { describe, expect, it } from 'vitest';
import { estimate } from '../../src/pricing/average.js';
import { parsePrice, type Offer } from '../../src/pricing/providers.js';
import { priceQuery } from '../../src/pricing/query.js';
import { SEED_PARTS } from '../../src/seed/catalog.js';

const part = (key: string) => SEED_PARTS.find((p) => p.key === key || p.modelCode === key || p.model === key)!;
const query = (key: string) => priceQuery(part(key))!;
const offer = (shop: string, price: number, title = 'Shimano Altus RD-M310 Rear Derailleur', extra: Partial<Offer> = {}): Offer => ({ shop, price, title, currency: 'USD', url: null, ...extra });

describe('reading prices', () => {
  it.each([
    ['$24.99', 'USD', 2499, 'USD'], ['$1,299.00', 'USD', 129900, 'USD'], ['1 299,00 zł', 'PLN', 129900, 'PLN'], ['1\u00a0299,00\u00a0zł', 'PLN', 129900, 'PLN'],
    ['€ 12,99', 'EUR', 1299, 'EUR'], ['1.299 €', 'EUR', 129900, 'EUR'], ['£7.5', 'GBP', 750, 'GBP'], ['$20', 'CAD', 2000, 'CAD'], ['CA$20.00', 'USD', 2000, 'CAD'],
    ['$24.99 now', 'USD', 2499, 'USD'], ['199 kr', 'SEK', 19900, 'SEK'],
  ])('%s in a %s shop', (text, local, price, currency) => { expect(parsePrice(text, local)).toEqual({ price, currency }); });
  it.each(['Free', '24.99', '$5.00/mo', ''])('does not guess from "%s"', (text) => { expect(parsePrice(text, 'USD')).toBeNull(); });
});

describe('is this result the part?', () => {
  const yes: [string, string][] = [
    ['RD-M310', 'Shimano Altus RD-M310 7/8 Speed Rear Derailleur'], ['RD-M310', 'Shimano Altus M310 rear derailleur, black'],
    ['RD-M3000-SGS', 'Shimano Acera RD-M3000 9-speed rear derailleur'], ['X9', 'KMC X9 Bicycle Chain 9 Speed 116 Links for Shimano SRAM'],
    ['BB-UN300 68x122.5', 'Shimano BB-UN300 Square Taper Bottom Bracket 68 x 122.5mm'], ['CS-HG31-8 11-32', 'Shimano CS-HG31 8-Speed Cassette 11-32T'],
    ['BR-MT200', 'Shimano BR-MT200 Hydraulic Disc Brake Caliper'], ['Tyre 38-622', 'Schwalbe Road Cruiser 700x38C Tire'], ['Tyre 57-622', 'Maxxis Ardent 29 x 2.25" MTB Tyre'],
    ['27.2mm alloy seatpost', 'Alloy Bike Seat Post 27.2mm x 350mm'], ['160mm 6-bolt rotor', 'Disc Brake Rotor 160mm 6-Bolt Stainless'],
  ];
  it.each(yes)('%s: counts "%s"', (key, title) => { expect(query(key).matches(title)).toBe(true); });

  const no: [string, string][] = [
    ['RD-M310', 'Shimano Altus RD-M2000 rear derailleur'], ['RD-M310', 'Derailleur hanger for RD-M310'], ['RD-M310', 'Shimano RD-M310 jockey pulley set'],
    ['RD-M310', 'Shimano Altus groupset RD-M310 SL-M315 FC-M311'], ['RD-M310', 'Shimano RD-M310 rear derailleur (used)'],
    ['BR-MT200', 'Brake pads for Shimano BR-MT200'], ['BR-MT200', 'Shimano BL-MT200 BR-MT200 disc brake'], ['BL-MT200', 'Shimano BR-MT200 caliper'],
    ['X9', 'SRAM X9 rear derailleur'], ['X9', 'KMC X9.93 chain'], ['X10', 'KMC X9 chain 9 speed'],
    ['Tyre 38-622', 'Schwalbe 700x35C Tire'], ['Tyre 57-622', 'Maxxis Ardent 27.5x2.25 tire'], ['Tyre 38-622', 'Inner tube 700x38c tire'],
    ['27.2mm alloy seatpost', 'Seatpost clamp 27.2mm'], ['27.2mm alloy seatpost', 'Bike seat post 31.6mm x 350mm'], ['160mm 6-bolt rotor', '180mm 6 bolt rotor'], ['160mm Center Lock rotor', '160mm 6 bolt rotor'],
  ];
  it.each(no)('%s: leaves out "%s"', (key, title) => { expect(query(key).matches(title)).toBe(false); });

  it('front and rear wheels and derailleurs are not mixed up', () => {
    const front = priceQuery(part('wh_275_disc_17_cl_f'))!, rear = priceQuery(part('wh_275_disc_17_cl_r'))!;
    expect(front.matches('27.5 inch front disc wheel QR')).toBe(true);
    expect(rear.matches('27.5 inch front disc wheel QR')).toBe(false);
    expect(front.matches('27.5 disc wheelset front rear')).toBe(false);
  });
  it('a part number inside the name is used; archetypes are never looked up', () => {
    expect(priceQuery(SEED_PARTS.find((p) => /CUES RD-U4000/.test(p.model))!)).toMatchObject({ basis: 'exact', q: 'Shimano RD-U4000' });
    expect(SEED_PARTS.filter((p) => p.brand === 'Archetype').every((p) => priceQuery(p) === null)).toBe(true);
  });
  it('every branded seed part accepts its own name', () => {
    const bad = SEED_PARTS.filter((p) => p.brand !== 'Generic' && p.modelCode).filter((p) => {
      const noun = p.partType === 'integrated_lever' ? 'shifter' : p.partType.replace('rear_derailleur', 'rear derailleur').replace('front_derailleur', 'front derailleur').replace(/_/g, ' ');
      return !priceQuery(p)!.matches(`${p.brand} ${p.modelCode} ${noun}`);
    });
    expect(bad.map((p) => p.modelCode)).toEqual([]);
  });
});

describe('the average', () => {
  const q = query('RD-M310');
  it('is the mean over shops', () => {
    expect(estimate([offer('A', 1800), offer('B', 2000), offer('C', 2500)], q, 'USD')).toMatchObject({ average: 2100, low: 1800, high: 2500, shops: 3, rejected: 0 });
  });
  it('counts each shop once, however many listings it has', () => {
    const e = estimate([offer('A', 1000), offer('a', 1000), offer('A', 1000), offer('B', 2000), offer('C', 1500)], q, 'USD');
    expect(e).toMatchObject({ average: 1500, shops: 3, rejected: 2 });
  });
  it('leaves out other parts, used ones, other currencies and wild prices', () => {
    const e = estimate([offer('A', 1800), offer('B', 2000), offer('C', 2200), offer('D', 19900), offer('E', 150), offer('F', 2000, 'Shimano RD-M2000'),
      offer('G', 900, undefined, { used: true }), offer('H', 8000, undefined, { currency: 'PLN' })], q, 'USD');
    expect(e).toMatchObject({ average: 2000, shops: 3, rejected: 5 });
  });
  it('gives no number with fewer than three shops', () => {
    expect(estimate([offer('A', 1800), offer('B', 2000)], q, 'USD').average).toBeNull();
    expect(estimate([], q, 'USD').average).toBeNull();
  });
  it('prefers the exact variant when enough shops name it', () => {
    const c = query('CS-HG31-8 11-32');
    const t = (r: string) => `Shimano CS-HG31 8-speed cassette ${r}`;
    expect(estimate([offer('A', 1500, t('11-32T')), offer('B', 1600, t('11-32T')), offer('C', 1700, t('11-32')), offer('D', 2400, t('11-34T'))], c, 'USD').average).toBe(1600);
    expect(estimate([offer('A', 1500, t('11-32T')), offer('B', 1600, t('')), offer('C', 1700, t('11-34'))], c, 'USD')).toMatchObject({ average: 1600, confidence: 'low' });
  });
  it('parts priced from similar ones are always marked rough', () => {
    const t = 'Alloy bike seatpost 27.2mm';
    expect(estimate('ABCDEFGH'.split('').map((s) => offer(s, 1500, t)), query('27.2mm alloy seatpost'), 'USD')).toMatchObject({ confidence: 'low', shops: 8 });
    expect(estimate('ABCDEFGH'.split('').map((s) => offer(s, 1500)), q, 'USD')).toMatchObject({ confidence: 'high' });
  });
});
