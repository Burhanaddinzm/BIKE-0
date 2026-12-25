import { describe, expect, it } from 'vitest';
import { checkBuild, checkPair, requiredSlots, type BuildPart } from '../../src/domain/engine.js';
import { missingFields, validateSpecs, type PartType, type Specs } from '../../src/domain/partTypes.js';

const v = (a: object, b: object) => checkPair('frame', a, 'rear_shock', b).map((r) => r.verdict);
const frame = { rearSuspension: 'full', rearShock: { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion', hardware: '22.2x8' } };
const shock = { eyeToEyeMm: 210, strokeMm: 55, mount: 'trunnion' };
const part = (partType: PartType, specs: Specs): BuildPart => ({ ref: partType, partType, specs, verified: true, physical: false });

describe('rear shock', () => {
  it('fits when eye-to-eye, stroke, mount and hardware match', () => {
    expect(v(frame, { ...shock, hardware: '22.2x8' })).toEqual(['compatible']);
  });
  it('fits with kit for a shorter stroke', () => {
    expect(v(frame, { ...shock, strokeMm: 50 })).toEqual(['conditional']);
  });
  it('fits with kit for different mounting hardware, or hardware nobody wrote down', () => {
    for (const s of [{ ...shock, hardware: '30x8' }, shock]) {
      const r = checkPair('frame', frame, 'rear_shock', s);
      expect(r.map((x) => x.verdict)).toEqual(['conditional']);
      expect(r[0]!.findings[0]!.requires).toEqual(['mounting hardware kit 22.2x8']);
    }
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
  it('reports unknown when any shock spec is missing', () => {
    expect(v(frame, { eyeToEyeMm: 210 })).toEqual(['unknown']);
    expect(v(frame, { strokeMm: 55, mount: 'trunnion' })).toEqual(['unknown']);
    expect(v(frame, { eyeToEyeMm: 210, strokeMm: 55 })).toEqual(['unknown']);
  });
});

describe('hardtail vs full suspension', () => {
  it('a declared hardtail never takes a shock', () => {
    expect(v({ rearSuspension: 'none' }, shock)).toEqual(['incompatible']);
  });
  it('unknown suspension type is unknown, never "hardtail"', () => {
    expect(v({}, shock)).toEqual(['unknown']);
    expect(v({ rearShock: frame.rearShock }, shock)).toEqual(['unknown']); // shock data alone does not replace the declaration
  });
  it('a full-suspension frame without shock data is unknown', () => {
    const r = checkPair('frame', { rearSuspension: 'full' }, 'rear_shock', shock);
    expect(r.map((x) => x.verdict)).toEqual(['unknown']);
    expect(r[0]!.findings[0]!.message).toContain('frame.rearShock.eyeToEyeMm');
  });
  it('rejects a hardtail that claims a shock mount', () => {
    expect(validateSpecs('frame', { rearSuspension: 'none', rearShock: frame.rearShock }).ok).toBe(false);
    expect(validateSpecs('frame', frame).ok).toBe(true);
    expect(validateSpecs('frame', { rearSuspension: 'hardtail' }).ok).toBe(false);
  });
  it('completeness gate: suspension type always, shock geometry when full', () => {
    expect(missingFields('frame', {})).toContain('rearSuspension');
    expect(missingFields('frame', { rearSuspension: 'none' })).not.toContain('rearShock.eyeToEyeMm');
    expect(missingFields('frame', { rearSuspension: 'full' })).toEqual(expect.arrayContaining(['rearShock.eyeToEyeMm', 'rearShock.strokeMm', 'rearShock.mount']));
    expect(missingFields('frame', frame)).not.toContain('rearShock.mount');
  });
  it('rear shock slot is required on full suspension only', () => {
    expect(requiredSlots({ frame: part('frame', frame) })).toContain('rear_shock');
    expect(requiredSlots({ frame: part('frame', { rearSuspension: 'full' }) })).toContain('rear_shock');
    expect(requiredSlots({ frame: part('frame', { rearSuspension: 'none' }) })).not.toContain('rear_shock');
    expect(requiredSlots({})).not.toContain('rear_shock');
  });
  it('a build on a frame of unknown suspension type is not a fit, even without a shock', () => {
    const r = checkBuild({ frame: part('frame', {}) });
    const rule = r.buildRules.find((b) => b.rule === 'rear-suspension');
    expect(rule?.verdict).toBe('unknown');
    expect(r.guaranteedFit).toBe(false);
    expect(checkBuild({ frame: part('frame', { rearSuspension: 'none' }) }).buildRules.some((b) => b.rule === 'rear-suspension')).toBe(false);
  });
  it('a full-suspension build without a shock is incomplete', () => {
    expect(checkBuild({ frame: part('frame', { rearSuspension: 'full' }) }).missingSlots).toContain('rear_shock');
  });
});
