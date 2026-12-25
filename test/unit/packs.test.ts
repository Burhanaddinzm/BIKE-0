import { describe, expect, it } from 'vitest';
import { SEED_PARTS } from '../../src/seed/catalog.js';
import { cellValue, checkPack, makeResolver, parseCsv, parsePackCsv, parsePackJson, readPackDir } from '../../src/seed/packs.js';

describe('CSV', () => {
  it('handles quotes, commas and newlines inside cells, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","he said ""hi""\nthen left"\r\n\r\n')).toEqual([['a', 'b'], ['x, y', 'he said "hi"\nthen left']]);
  });
  it('turns cells into values', () => {
    expect(cellValue('')).toBeUndefined();
    expect(cellValue(' 27.2 ')).toBe(27.2);
    expect(cellValue('true')).toBe(true);
    expect(cellValue('28; 38; 48')).toEqual([28, 38, 48]);
    expect(cellValue('122.5;')).toEqual([122.5]);
    expect(cellValue('{"family":"BSA","widthMm":68}')).toEqual({ family: 'BSA', widthMm: 68 });
    expect(cellValue('ZS44')).toBe('ZS44');
    expect(cellValue('27,2')).toBe(27.2); // decimal comma
    expect(cellValue('1,000')).toBe('1,000'); // one or a thousand? not a guess to make
    expect(cellValue('FALSE')).toBe(false); // how Excel writes it back
  });
  it('reads what Excel saves in countries with a decimal comma: semicolons between cells', () => {
    const parts = '\uFEFFkey;part_type;brand;model;trust;spec.diameterMm;spec.dropper;spec.railClamps\r\npost_x;seatpost;Generic;27.2 post;TRUE;27,2;FALSE;"ROUND_7;"\r\n';
    const bikes = 'brand;model;category;notes;sources;seatpost\r\nA;B;road;"one, two";https://a.example/x;post_x\r\n';
    const r = parsePackCsv(bikes, parts);
    expect(r.issues).toEqual([]);
    expect(r.pack!.parts[0]).toMatchObject({ trust: true, specs: { diameterMm: 27.2, dropper: false, railClamps: ['ROUND_7'] } });
    expect(r.pack!.bikes[0]).toMatchObject({ notes: 'one, two', components: { seatpost: 'post_x' } });
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('builds nested specs from spec.<path> columns and names unknown columns', () => {
    const parts = 'key,part_type,brand,model,spec.bsd,spec.widthMm,spec.tubeless\ntire_x,tire,Generic,Tyre X,622,45,false\n';
    const bikes = 'brand,model,category,sources,wheel,frame\n';
    const r = parsePackCsv(bikes, parts);
    expect(r.issues.map((i) => i.message).join()).toMatch(/Unknown column "wheel"/);
    const ok = parsePackCsv('brand,model,category,sources,tire_front\nA,B,road,https://a.example/x,tire_x\n', parts);
    expect(ok.issues).toEqual([]);
    expect(ok.pack!.parts[0]!.specs).toEqual({ bsd: 622, widthMm: 45, tubeless: false });
    expect(ok.pack!.bikes[0]).toMatchObject({ kind: 'retail', sources: ['https://a.example/x'], components: { tire_front: 'tire_x' } });
  });
});

describe('pack checks', () => {
  it('accepts a single bike object with its own parts', () => {
    const r = parsePackJson({ brand: 'A', model: 'B', category: 'road', sources: ['https://a.example'], components: {} });
    expect(r.pack!.bikes).toHaveLength(1);
  });
  it('rejects unknown fields instead of silently dropping them', () => {
    const r = parsePackJson({ bikes: [{ brand: 'A', model: 'B', category: 'road', components: {}, colour: 'red' }] });
    expect(r.issues[0]!.message).toMatch(/colour/);
  });
  it('an incomplete stock build is an error, never a fit', () => {
    const r = checkPack({ parts: [], bikes: [{ brand: 'A', model: 'B', category: 'road', kind: 'retail', notes: '', sources: ['https://a.example'], unverified: [], components: { frame: 'frame_rc120' } }] }, makeResolver(SEED_PARTS));
    expect(r.ok).toBe(false);
    expect(r.bikes[0]!.issues[0]!.message).toMatch(/missing: /);
  });
  it('"trust" is refused on branded parts', () => {
    const p = SEED_PARTS.find((x) => x.key === 'rd_m310')!;
    const r = checkPack({ parts: [{ ...p, key: 'rd_copy', modelCode: 'RD-COPY', trust: true }], bikes: [] }, makeResolver(SEED_PARTS));
    expect(r.issues.map((i) => i.message).join()).toMatch(/only for Generic/);
  });
  it('every pack in catalog/bikes passes the same checks as the import', () => {
    for (const { file, pack } of readPackDir()) {
      const own = new Set(pack.parts.map((p) => p.key));
      const base = SEED_PARTS.filter((p) => !own.has(p.key));
      const r = checkPack(pack, makeResolver(base), { isKnownKey: (k) => base.some((p) => p.key === k) });
      expect([file, r.ok, [...r.issues, ...r.bikes.flatMap((b) => b.issues)].filter((i) => i.level === 'error')]).toEqual([file, true, []]);
    }
  });
});
