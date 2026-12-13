import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { checkPack, formatReport, makeResolver, parsePackCsv, parsePackJson, readPackDir, type Pack } from './packs.js';

/**
 * npm run bikes:check                       → every pack in catalog/bikes/
 * npm run bikes:check -- my.bikes.csv [my.parts.csv] | my.json
 *                                           → files anywhere, checked against the built-in catalog
 */
const main = async () => {
  let catalog: typeof import('./catalog.js');
  try { catalog = await import('./catalog.js'); }
  catch (e: any) { console.error(`✗ ${e.message}`); return 1; }
  const all = catalog.SEED_PARTS;

  const files = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const packs: { file: string; pack?: Pack; issues: { level: string; where: string; message: string }[] }[] = [];
  if (files.length) {
    const bikesCsv = files.find((f) => f.endsWith('.csv') && !f.endsWith('parts.csv'));
    const partsCsv = files.find((f) => f.endsWith('parts.csv'));
    for (const f of files.filter((f) => f.endsWith('.json'))) packs.push({ file: basename(f), ...parsePackJson(readFileSync(f, 'utf8')) });
    if (bikesCsv) packs.push({ file: basename(bikesCsv), ...parsePackCsv(readFileSync(bikesCsv, 'utf8'), partsCsv ? readFileSync(partsCsv, 'utf8') : '') });
  } else {
    for (const { file, pack } of readPackDir()) packs.push({ file, pack, issues: [] });
    if (!packs.length) console.log('No packs in catalog/bikes/ yet.');
  }

  let failed = 0;
  for (const p of packs) {
    if (!p.pack) { failed++; console.log(`✗ ${p.file}\n${p.issues.map((i) => `    error  ${i.where}: ${i.message}`).join('\n')}`); continue; }
    const own = new Set(p.pack.parts.map((x) => x.key));
    const base = all.filter((x) => !own.has(x.key));
    const baseKeys = new Set(base.map((x) => x.key));
    const r = checkPack(p.pack, makeResolver(base), { isKnownKey: (k) => baseKeys.has(k) });
    if (!r.ok) failed++;
    console.log(formatReport(p.file, r));
  }
  return failed ? 1 : 0;
};

main().then((code) => { process.exitCode = code; });
