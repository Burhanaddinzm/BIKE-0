import { describe, expect, it } from 'vitest';
import { cleanBrand, groundIdentity, groundSpecs } from '../../src/ai/grounding.js';

const ctx = (text: string, o: { brand?: string; modelCode?: string; photos?: boolean } = {}) => ({ text, photos: !!o.photos, brand: o.brand ?? null, modelCode: o.modelCode ?? null });

// Every case here is something qwen2.5:7b actually returned during npm run ai:eval.
describe('grounding model answers', () => {
  it('placeholder brands are no brand', () => {
    for (const b of ['UNBRANDED', 'Generic', 'unknown', 'N/A', '', '  ', 'none', 'OEM']) expect(cleanBrand(b)).toBeNull();
    expect(cleanBrand(' Shimano ')).toBe('Shimano');
  });
  it('a brand or part number must be in the text, unless photos were read', () => {
    expect(groundIdentity('Rear derailleur 8 speed', false, 'Shimano', 'RD-M310')).toMatchObject({ brand: null, modelCode: null, droppedBrand: 'Shimano', droppedCode: 'RD-M310' });
    expect(groundIdentity('shimano rd m310 derailleur', false, 'Shimano', 'RD-M310')).toMatchObject({ brand: 'Shimano', modelCode: 'RD-M310' });
    expect(groundIdentity('photo only', true, 'Shimano', 'RD-M310')).toMatchObject({ brand: 'Shimano', modelCode: 'RD-M310' });
  });
  it('drops a guessed actuation on an unbranded derailleur', () => {
    const r = groundSpecs({ speeds: [9], actuation: 'SHIMANO_LEGACY' }, ctx('Red anodised rear derailleur 9 speed long cage'));
    expect(r.specs).toEqual({ speeds: [9] });
    expect(r.dropped.join()).toMatch(/actuation.*not supported/);
  });
  it('keeps an actuation the brand supports', () => {
    expect(groundSpecs({ actuation: 'SHIMANO_LEGACY' }, ctx('Altus derailleur', { brand: 'Shimano' })).specs).toEqual({ actuation: 'SHIMANO_LEGACY' });
  });
  it('keeps enum values whose words are in the text', () => {
    expect(groundSpecs({ brakeType: 'disc_mechanical', caliperMount: 'post' }, ctx('mechanical disc brake post mount')).specs).toEqual({ brakeType: 'disc_mechanical', caliperMount: 'post' });
  });
  it('numbers must be in the text; grip size is not a clamp size', () => {
    expect(groundSpecs({ clampMm: 22.2 }, ctx('Handlebar 22.2 grips included')).specs).toEqual({});
    expect(groundSpecs({ clampMm: 31.8 }, ctx('Handlebar 680mm')).specs).toEqual({});
    expect(groundSpecs({ clampMm: 31.8 }, ctx('Riser bar 31.8 680mm')).specs).toEqual({ clampMm: 31.8 });
    expect(groundSpecs({ diameterMm: 27.2 }, ctx('seatpost 27,2')).specs).toEqual({ diameterMm: 27.2 });
  });
  it('a grounded part number lets the model supply numbers it knows', () => {
    expect(groundSpecs({ maxCog: 34 }, ctx('RD-M591', { modelCode: 'RD-M591' })).specs).toEqual({ maxCog: 34 });
  });
  it('booleans need the field named in the text or a grounded identity', () => {
    expect(groundSpecs({ coasterBrake: false }, ctx('rear wheel 26')).specs).toEqual({}); // a guessed false could create a fit
    expect(groundSpecs({ coasterBrake: true }, ctx('rear wheel with coaster brake')).specs).toEqual({ coasterBrake: true });
  });
  it('arrays are all-or-nothing and nested objects keep their grounded leaves', () => {
    expect(groundSpecs({ chainrings: [22, 32, 44] }, ctx('42/32/22 crankset')).specs).toEqual({});
    expect(groundSpecs({ rearAxle: { kind: 'thru', olnMm: 142, diameterMm: 12 } }, ctx('thru axle 12x142')).specs).toEqual({ rearAxle: { kind: 'thru', olnMm: 142, diameterMm: 12 } });
  });
  it('Polish wording and implied terms can support a setting', () => {
    const r = groundSpecs({ position: 'rear', hubGearing: 'internal', coasterBrake: true }, ctx('Koło tylne 28" piasta Nexus 3 z torpedo'));
    expect(r.specs).toEqual({ position: 'rear', hubGearing: 'internal', coasterBrake: true });
    expect(groundSpecs({ pull: 'long' }, ctx('Klamki hamulcowe do v-brake, para')).specs).toEqual({ pull: 'long' });
    expect(groundSpecs({ position: 'front' }, ctx('Koło tylne 28"')).specs).toEqual({}); // and they do not support the opposite
  });
});
