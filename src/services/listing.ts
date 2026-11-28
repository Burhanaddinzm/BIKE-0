import { config } from '../config.js';
import { evaluateCandidate, type BuildPart } from '../domain/engine.js';
import { allowedSlots, getPath, type PartType, type Specs } from '../domain/partTypes.js';
import type { Db } from '../db/pool.js';
import { WHEEL_BSD } from '../domain/standards.js';
import { loadBikeModel } from './builds.js';
import { getItem, measurementChecks, sellability } from './inventory.js';

/**
 * Marketplace listings (OLX, Allegro, eBay, Facebook Marketplace…). The differentiator: every listing
 * states which known bikes the part fits, from the same engine that guards the no-return promise.
 */

const SELLABLE = new Set(['verified', 'listed', 'reserved']);

export type CompatibleBike = { bikeModel: { id: string; brand: string; model: string; kind: string }; slot: string; verdict: string; guaranteedFit: boolean; requires: string[] };

/** Which known bike models this physical item fits, and in which slot. */
export const compatibleBikes = async (db: Db, item: Awaited<ReturnType<typeof getItem>>): Promise<CompatibleBike[]> => {
  const part: BuildPart = {
    ref: item.id, partType: item.partType as PartType, specs: item.effectiveSpecs,
    verified: SELLABLE.has(item.status) && item.catalogPart?.specStatus === 'verified', physical: true,
  };
  const models = (await db.query('select id from bike_models order by kind, brand, model')).rows;
  const out: CompatibleBike[] = [];
  for (const m of models) {
    const l = await loadBikeModel(db, m.id);
    for (const slot of allowedSlots(part.partType, part.specs)) {
      const base = { ...l.assignments };
      delete base[slot];
      const r = evaluateCandidate(base, slot, part);
      if (r.verdict === 'compatible' || r.verdict === 'conditional') {
        out.push({ bikeModel: { id: l.model.id, brand: l.model.brand, model: l.model.model, kind: l.model.kind }, slot, verdict: r.verdict, guaranteedFit: r.guaranteedFit, requires: r.requires });
      }
    }
  }
  return out.sort((a, b) => Number(b.guaranteedFit) - Number(a.guaranteedFit) || a.verdict.localeCompare(b.verdict));
};

/** The few specs a buyer searches by, per part type. Order = importance. */
/** "54-559" → 26" x 2.1 ; "38-622" → 700x38c ; "56-622" → 29" x 2.2 */
export const tyreTradeSize = (widthMm: number, bsd: number) => {
  const wheel = String((WHEEL_BSD as Record<number, string>)[bsd] ?? bsd);
  if (bsd === 622 && widthMm < 45) return `700x${widthMm}c`;
  // Inch widths are nominal trade sizes, not conversions: snap to the sizes printed on tyres.
  const NOMINAL = [1.25, 1.5, 1.75, 1.85, 1.95, 2.0, 2.1, 2.2, 2.25, 2.3, 2.35, 2.4, 2.5, 2.6, 2.8, 3.0, 4.0];
  const raw = widthMm / 25.4;
  const inch = String(NOMINAL.reduce((best, n) => (Math.abs(n - raw) < Math.abs(best - raw) ? n : best)));
  const name = bsd === 622 ? '29"' : bsd === 584 ? '27.5"' : wheel.split(/[ /]/)[0]!;
  return `${name} x ${inch}`;
};

const KEY_SPECS: Partial<Record<PartType, [path: string, label: string, fmt?: (v: any, s: Specs) => string][]>> = {
  seatpost: [['diameterMm', 'Diameter', (v) => `${v}mm`], ['lengthMm', 'Length', (v) => `${v}mm`], ['dropper', 'Dropper', (v, s) => (v ? `yes, ${s.strokeMm ?? '?'}mm travel, ${s.dropperRouting ?? ''} ${s.dropperActuation ?? ''}`.trim() : 'no')]],
  tire: [['widthMm', 'Size', (v, s) => `${tyreTradeSize(v, s.bsd)} (ETRTO ${v}-${s.bsd})`], ['tubeless', 'Tubeless ready', (v) => (v ? 'yes' : 'no')]],
  wheel: [['bsd', 'Rim (BSD)', (v) => `${v}mm`], ['axle', 'Axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm} thru-axle` : `${v.olnMm}mm quick release`)], ['freehub', 'Freehub'], ['brakeSurface', 'Brake', (v, s) => (v === 'disc' || v === 'both' ? `disc (${s.discMount})` : v)], ['rimInnerWidthMm', 'Inner rim width', (v) => `${v}mm`]],
  chain: [['speeds', 'Speeds', (v, s) => (v === 1 ? `single speed ${s.widthIn}"` : `${v}-speed`)]],
  cassette: [['speeds', 'Speeds', (v) => `${v}-speed`], ['minCog', 'Range', (v, s) => `${v}-${s.maxCog}T`], ['mount', 'Fits']],
  crankset: [['chainrings', 'Chainrings', (v) => `${(v as number[]).join('/')}T`], ['spindleInterface', 'Spindle'], ['armLengthMm', 'Arm length', (v) => `${v}mm`]],
  bottom_bracket: [['shellFamily', 'Shell', (v, s) => `${v} ${(s.shellWidthsMm ?? []).join('/')}mm`], ['crankInterface', 'Crank interface'], ['spindleLengthMm', 'Spindle', (v) => `${v}mm`]],
  rear_derailleur: [['speeds', 'Speeds', (v) => `${(v as number[]).join('/')}-speed`], ['maxCog', 'Max cog', (v) => `${v}T`], ['capacityTeeth', 'Capacity', (v) => `${v}T`]],
  front_derailleur: [['ringCount', 'Rings', (v) => `${v}x`], ['mount', 'Mount', (v, s) => (v === 'clamp' ? `clamp ${(s.clampDiametersMm ?? []).join('/')}mm` : v)], ['pull', 'Cable pull']],
  shifter: [['speeds', 'Speeds', (v) => `${v}-speed`], ['positions', 'Positions'], ['mount', 'Mount']],
  integrated_lever: [['speeds', 'Speeds', (v) => `${v}-speed`], ['positions', 'Positions'], ['brakeActuation', 'Brake', (v, s) => (v === 'hydraulic' ? `hydraulic (${s.fluid})` : `${s.pull}-pull cable`)]],
  brake: [['brakeType', 'Type', (v) => String(v).replace(/_/g, ' ')], ['reachMinMm', 'Reach', (v, s) => `${v}-${s.reachMaxMm}mm`], ['caliperMount', 'Mount']],
  brake_lever: [['brakeActuation', 'Type', (v, s) => (v === 'hydraulic' ? `hydraulic (${s.fluid})` : `${s.pull}-pull cable`)], ['barClampMm', 'Bar', (v) => (v === 23.8 ? 'drop bar' : 'flat bar')]],
  rotor: [['diameterMm', 'Diameter', (v) => `${v}mm`], ['mount', 'Mount', (v) => (v === 'six_bolt' ? '6-bolt' : 'Center Lock')], ['currentThicknessMm', 'Thickness (measured)', (v) => `${v}mm`]],
  handlebar: [['clampMm', 'Clamp', (v) => `${v}mm`], ['style', 'Style'], ['widthMm', 'Width', (v) => `${v}mm`]],
  stem: [['steererClampMm', 'Steerer', (v) => `${v}mm`], ['quillDiameterMm', 'Quill', (v) => `${v}mm`], ['barClampMm', 'Bar clamp', (v) => `${v}mm`], ['lengthMm', 'Length', (v) => `${v}mm`]],
  headset: [['upperCup', 'Cups', (v, s) => `${v}/${s.lowerCup}`], ['upperSteererMm', 'Steerer', (v, s) => `${v}mm${s.threaded ? ' threaded' : ''}`]],
  fork: [['wheelBsds', 'Wheel', (v) => (v as number[]).join('/')], ['steerer', 'Steerer', (v) => `${v.upperMm}mm${v.threaded ? ' threaded' : ''}${v.lengthMm ? `, ${v.lengthMm}mm long` : ''}`], ['axle', 'Axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm}` : `${v.olnMm}mm QR`)], ['travelMm', 'Travel', (v) => `${v}mm`]],
  frame: [['sizeLabel', 'Size'], ['wheelBsds', 'Wheel', (v) => (v as number[]).join('/')], ['bbShell', 'BB', (v) => `${v.family} ${v.widthMm}mm`], ['seatTubeIdMm', 'Seatpost', (v) => `${v}mm`], ['rearAxle', 'Rear axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm}` : `${v.olnMm}mm QR`)]],
  saddle: [['railType', 'Rails', (v) => String(v).replace('_', ' ').toLowerCase()]],
  battery: [['voltage', 'Voltage', (v) => `${v}V`], ['capacityWh', 'Capacity', (v) => `${v}Wh`], ['mount', 'Mount']],
  drive_unit: [['voltage', 'Voltage', (v) => `${v}V`], ['powerW', 'Power', (v) => `${v}W`], ['mount', 'Mount']],
};

const CONDITION: Record<string, string> = {
  new: 'New',
  A: 'Used, like new (grade A)',
  B: 'Used, normal wear (grade B)',
  C: 'Used, works, cosmetic damage (grade C)',
};

export type Listing = {
  itemId: string;
  sku: string;
  publishable: boolean;
  warnings: string[];
  title: string;
  price: number | null;
  currency: string;
  condition: string;
  specs: { label: string; value: string }[];
  measured: { label: string; value: string }[];
  fits: { bike: string; slot: string; note: string }[];
  photos: string[];
  text: string;
  markdown: string;
};

const absolute = (url: string) => (/^https?:\/\//.test(url) || !config.publicUrl ? url : `${config.publicUrl.replace(/\/$/, '')}${url}`);
const money = (minor: number | null, currency: string) => (minor == null ? '' : `${(minor / 100).toFixed(2)} ${currency}`);

/** Build a marketplace listing. Never fails for unverified items: it returns publishable=false with the reasons. */
export const buildListing = async (db: Db, itemId: string, opts: { maxBikes?: number } = {}): Promise<Listing> => {
  const item = await getItem(db, itemId);
  const warnings: string[] = [];
  if (!item.catalogPart) {
    return {
      itemId, sku: item.sku, publishable: false, warnings: ['Item is not identified yet — link it to a catalog part first'], title: item.rawDescription ?? item.sku,
      price: item.price, currency: item.currency, condition: '', specs: [], measured: [], fits: [], photos: item.photos.map(absolute), text: '', markdown: '',
    };
  }
  if (!SELLABLE.has(item.status)) warnings.push(`Status is "${item.status}" — only verified or listed items may be published under the no-return promise`);
  if (item.price == null) warnings.push('No price set');
  const sell = await sellability(db, itemId);
  sell.blockers.filter((b) => b !== 'price not set').forEach((b) => warnings.push(b));

  const type = item.partType as PartType;
  const s = item.effectiveSpecs;
  const specs = (KEY_SPECS[type] ?? [])
    .map(([path, label, fmt]) => {
      const v = getPath(s, path);
      if (v === undefined || v === null || v === '') return null;
      return { label, value: fmt ? fmt(v, s) : String(v).replace(/_/g, ' ') };
    })
    .filter((x): x is { label: string; value: string } => !!x && !x.value.includes('undefined'));
  const measured = measurementChecks(type, s, item.measurements ?? {})
    .filter((c) => c.ok === true && item.measurements?.[c.key] !== undefined)
    .map((c) => ({ label: c.label, value: String(item.measurements[c.key]) }));

  // One line per bike; a tyre that fits front and rear is one line, not two.
  const grouped = new Map<string, CompatibleBike[]>();
  for (const b of await compatibleBikes(db, item)) grouped.set(b.bikeModel.id, [...(grouped.get(b.bikeModel.id) ?? []), b]);
  const bikes = [...grouped.values()];
  const fits = bikes.slice(0, opts.maxBikes ?? 12).map((g) => {
    const b = g[0]!;
    const requires = [...new Set(g.flatMap((x) => x.requires))];
    return {
      bike: `${b.bikeModel.brand === 'Archetype' ? 'Typical ' : `${b.bikeModel.brand} `}${b.bikeModel.model}`,
      slot: g.map((x) => x.slot.replace(/_/g, ' ')).join(' / '),
      note: g.every((x) => x.verdict === 'compatible') ? 'direct fit' : `needs: ${requires.join('; ')}`,
    };
  });

  const brandModel = `${item.catalogPart.brand === 'Generic' ? '' : `${item.catalogPart.brand} `}${item.catalogPart.model}`;
  const headline = type === 'tire' && s.widthMm && s.bsd ? ` (${tyreTradeSize(s.widthMm, s.bsd)})` : specs[0] && !brandModel.includes(specs[0].value) ? ` ${specs[0].value}` : '';
  const cond = CONDITION[item.conditionGrade ?? ''] ?? 'Used';
  const title = `${brandModel}${headline}${item.source === 'used' ? ' (used)' : ''}`.replace(/\s+/g, ' ').trim().slice(0, 70);
  const photos: string[] = item.photos.map(absolute);

  const lines = (pre: string, rows: string[]) => rows.map((r) => `${pre}${r}`);
  const specLines = specs.map((x) => `${x.label}: ${x.value}`);
  const measuredLines = measured.map((x) => `${x.label}: ${x.value}`);
  const fitLines = fits.map((f) => `${f.bike} (${f.slot}) — ${f.note}`);
  const assurance = 'Checked in our workshop: measured against the manufacturer spec and compatibility-checked before listing. No guesswork on fit.';

  const text = [
    title, '',
    `Condition: ${cond}`,
    ...(item.price != null ? [`Price: ${money(item.price, item.currency)}`] : []), '',
    'Specifications', ...lines('- ', specLines), '',
    ...(measuredLines.length ? ['Measured', ...lines('- ', measuredLines), ''] : []),
    ...(fitLines.length ? ['Fits these bikes', ...lines('- ', fitLines), ...(bikes.length > fits.length ? [`- …and ${bikes.length - fits.length} more`] : []), ''] : []),
    assurance, '',
    `Ref: ${item.sku}`,
  ].join('\n');

  const markdown = [
    `# ${title}`, '',
    `**Condition:** ${cond}${item.price != null ? `  \n**Price:** ${money(item.price, item.currency)}` : ''}`, '',
    '## Specifications', ...lines('- ', specLines), '',
    ...(measuredLines.length ? ['## Measured', ...lines('- ', measuredLines), ''] : []),
    ...(fitLines.length ? ['## Fits these bikes', ...lines('- ', fitLines), ''] : []),
    `_${assurance}_`, '',
    ...photos.map((p: string, i: number) => `![Photo ${i + 1}](${p})`), '',
    `Ref: ${item.sku}`,
  ].join('\n');

  return {
    itemId, sku: item.sku, publishable: warnings.length === 0, warnings, title,
    price: item.price, currency: item.currency, condition: cond, specs, measured, fits, photos, text, markdown,
  };
};
