import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../src/ai/corpus.js';
import { fieldsToSpecs, parseListing } from '../../src/ai/ruleParser.js';
import { validateSpecs } from '../../src/domain/partTypes.js';

// The corpus lives in src/ai/corpus.ts so `npm run ai:eval` can score a real model against the same cases.
describe('parser golden corpus', () => {
  it.each(CORPUS)('%s', (text, type, fields, opts = {}) => {
    const r = parseListing(text);
    expect(r.partType?.value ?? null).toBe(type);
    const specs = fieldsToSpecs(r.fields);
    expect(specs).toMatchObject(fields);
    if (opts.brand !== undefined) expect(r.brand?.value ?? null).toBe(opts.brand);
    for (const k of opts.absent ?? []) expect(specs, `${k} must not be extracted`).not.toHaveProperty(k);
    // whatever the parser extracts must be valid for its part type, or the sanitizer silently loses it
    if (type) expect(validateSpecs(type, specs)).toMatchObject({ ok: true });
  });

  it('reports its accuracy', () => {
    const ok = CORPUS.filter(([t, type]) => (parseListing(t).partType?.value ?? null) === type).length;
    expect(ok / CORPUS.length).toBe(1);
  });
});
