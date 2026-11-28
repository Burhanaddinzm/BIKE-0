import { describe, expect, it } from 'vitest';
import { checkPair, requiredSlots } from '../../src/domain/engine.js';
import { validateSpecs } from '../../src/domain/partTypes.js';

const v = (a: object, b: object) => checkPair('frame', a, 'rear_shock', b).map((r) => r.verdict);
const frame = { rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' } };
const shock = { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' };

describe('rear shock', () => {
  it('fits when eye-to-eye, stroke and mount match', () => {
    expect(v(frame, shock)).toEqual(['compatible']);
    expect(v(frame, { ...shock, hardware: '22.2x8' })).toEqual(['compatible']);
  });
  it('fits with kit for a shorter stroke', () => {
    expect(v(frame, { ...shock, strokeMm: 50 })).toEqual(['conditional']);
  });
  it('fits with kit for different mounting hardware', () => {
    const r = checkPair('frame', frame, 'rear_shock', { ...shock, hardware: '30x8' });
    expect(r.map((x) => x.verdict)).toEqual(['conditional']);
    expect(r[0]!.findings[0]!.requires).toEqual(['mounting hardware kit 22.2x8']);
  });
  it('does not fit a longer stroke', () => {
    expect(v(frame, { ...shock, strokeMm: 60 })).toEqual(['incompatible']);
  });
  it('does not fit a different eye-to-eye', () => {
    expect(v(frame, { ...shock, eyeToEyeMm: 230 })).toEqual(['incompatible']);
  });
  it('does not fit a different mount type', () => {
    expect(v(frame, { ...shock, mount: 'eyelet' })).toEqual(['incompatible']);
  });
  it('does not fit a hardtail frame (no shock mount)', () => {
    expect(v({}, shock)).toEqual(['incompatible']);
  });
  it('reports unknown when any shock spec is missing', () => {
    expect(v(frame, { eyeToEyeMm: 210 })).toEqual(['unknown']);
    expect(v(frame, { strokeMm: 55, mount: 'trunnion' })).toEqual(['unknown']);
    expect(v(frame, { eyeToEyeMm: 210, strokeMm: 55 })).toEqual(['unknown']);
  });
  it('is required on full-suspension frames only', () => {
    const f = validateSpecs('frame', frame);
    if (!f.ok) throw new Error('invalid');
    expect(requiredSlots({ frame: { ref: 'f', partType: 'frame', specs: f.specs, verified: true, physical: false } })).toContain('rear_shock');
    expect(requiredSlots({})).not.toContain('rear_shock');
  });
});
