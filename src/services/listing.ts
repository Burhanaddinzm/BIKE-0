import { config } from '../config.js';
import { evaluateCandidate, type BuildPart } from '../domain/engine.js';
import { allowedSlots, getPath, plainName, type PartType, type Slot, type Specs } from '../domain/partTypes.js';
import type { Db } from '../db/pool.js';
import { ALL_STANDARDS, WHEEL_BSD } from '../domain/standards.js';
import { loadAllBikes } from './builds.js';
import { getItem, measurementChecks, sellability } from './inventory.js';

/**
 * Marketplace listings (OLX, Allegro, eBay, Facebook Marketplace…). The differentiator: every listing
 * states which known bikes the part fits, from the same engine that guards the no-return promise.
 */

const SELLABLE = new Set(['verified', 'listed', 'reserved']);

export type CompatibleBike = {
  bikeModel: { id: string; brand: string; model: string; kind: string; yearFrom: number | null; yearTo: number | null };
  slot: Slot; verdict: string; guaranteedFit: boolean;
  /** Slots whose data nobody has verified: the item's own slot, the bike's parts next to it, or both. */
  unverified: Slot[]; requires: string[];
};

/** Which known bike models this physical item fits, and in which slot. */
export const compatibleBikes = async (db: Db, item: Awaited<ReturnType<typeof getItem>>): Promise<CompatibleBike[]> => {
  const part: BuildPart = {
    ref: item.id, partType: item.partType as PartType, specs: item.effectiveSpecs,
    verified: SELLABLE.has(item.status) && item.catalogPart?.specStatus === 'verified', physical: true,
  };
  const out: CompatibleBike[] = [];
  for (const { model: m, assignments } of await loadAllBikes(db)) {
    for (const slot of allowedSlots(part.partType, part.specs)) {
      const base = { ...assignments };
      delete base[slot];
      const r = evaluateCandidate(base, slot, part);
      if (r.verdict === 'compatible' || r.verdict === 'conditional') {
        if (!r.connections.some((c) => c.applies)) continue; // nothing on this bike to check it against
        out.push({
          bikeModel: { id: m.id, brand: m.brand, model: m.model, kind: m.kind, yearFrom: m.year_from, yearTo: m.year_to },
          // an archetype stands for many real bikes, so nothing about it can be guaranteed
          slot, verdict: r.verdict, guaranteedFit: r.guaranteedFit && m.kind !== 'archetype', unverified: r.unverified, requires: r.requires,
        });
      }
    }
  }
  return out.sort((a, b) => Number(b.guaranteedFit) - Number(a.guaranteedFit) || a.verdict.localeCompare(b.verdict) || a.unverified.length - b.unverified.length);
};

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

/** Standard codes in words a buyer knows: SQUARE_TAPER_JIS → "Square taper (JIS)". Numbers and free text stay as they are. */
const WORDS = new Map(Object.values(ALL_STANDARDS).flatMap((t) => Object.entries(t)).filter(([code]) => !/^\d/.test(code)));
const plain = (v: unknown) => WORDS.get(String(v)) ?? String(v).replace(/_/g, ' ');
const wheelSize = (v: unknown) => [v].flat().map((b) => `${(WHEEL_BSD as Record<string, string>)[String(b)] ?? 'BSD'} (${b}mm)`).join(' or ');

/** The few specs a buyer searches by, per part type. Order = importance. */
const KEY_SPECS: Partial<Record<PartType, [path: string, label: string, fmt?: (v: any, s: Specs) => string][]>> = {
  seatpost: [['diameterMm', 'Diameter', (v) => `${v}mm`], ['lengthMm', 'Length', (v) => `${v}mm`], ['dropper', 'Dropper', (v, s) => (v ? `yes, ${s.strokeMm ?? '?'}mm travel, ${s.dropperRouting ?? ''} ${s.dropperActuation ?? ''}`.trim() : 'no')]],
  tire: [['widthMm', 'Size', (v, s) => `${tyreTradeSize(v, s.bsd)} (ETRTO ${v}-${s.bsd})`], ['tubeless', 'Tubeless ready', (v) => (v ? 'yes' : 'no')]],
  wheel: [['bsd', 'Wheel size', wheelSize], ['axle', 'Axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm} thru-axle` : `${v.olnMm}mm quick release`)], ['freehub', 'Freehub'], ['brakeSurface', 'Brake', (v, s) => (v === 'disc' || v === 'both' ? `${v === 'both' ? 'rim or ' : ''}disc${s.discMount ? ` (${plain(s.discMount)})` : ''}` : v)], ['rimInnerWidthMm', 'Inner rim width', (v) => `${v}mm`]],
  chain: [['speeds', 'Speeds', (v, s) => (v === 1 ? `single speed ${s.widthIn}"` : `${v}-speed`)]],
  cassette: [['speeds', 'Speeds', (v) => `${v}-speed`], ['minCog', 'Range', (v, s) => `${v}-${s.maxCog}T`], ['mount', 'Freehub']],
  crankset: [['chainrings', 'Chainrings', (v) => `${(v as number[]).join('/')}T`], ['spindleInterface', 'Spindle'], ['armLengthMm', 'Arm length', (v) => `${v}mm`]],
  bottom_bracket: [['shellFamily', 'Shell', (v, s) => `${v} ${(s.shellWidthsMm ?? []).join('/')}mm`], ['crankInterface', 'Crank interface'], ['spindleLengthMm', 'Spindle', (v) => `${v}mm`]],
  rear_derailleur: [['speeds', 'Speeds', (v) => `${(v as number[]).join('/')}-speed`], ['maxCog', 'Max cog', (v) => `${v}T`], ['capacityTeeth', 'Capacity', (v) => `${v}T`]],
  front_derailleur: [['ringCount', 'Rings', (v) => `${v}x`], ['mount', 'Mount', (v, s) => (v === 'clamp' ? `clamp ${(s.clampDiametersMm ?? []).join('/')}mm` : plain(v))], ['pull', 'Cable pull']],
  shifter: [['speeds', 'Speeds', (v) => `${v}-speed`], ['positions', 'Positions'], ['mount', 'Mount']],
  integrated_lever: [['speeds', 'Speeds', (v) => `${v}-speed`], ['positions', 'Positions'], ['brakeActuation', 'Brake', (v, s) => (v === 'hydraulic' ? `hydraulic (${s.fluid})` : `${s.pull}-pull cable`)]],
  brake: [['brakeType', 'Type'], ['reachMinMm', 'Reach', (v, s) => `${v}-${s.reachMaxMm}mm`], ['caliperMount', 'Mount']],
  brake_lever: [['brakeActuation', 'Type', (v, s) => (v === 'hydraulic' ? `hydraulic (${s.fluid})` : `${s.pull}-pull cable`)], ['barClampMm', 'Bar', (v) => (v === 23.8 ? 'drop bar' : 'flat bar')]],
  rotor: [['diameterMm', 'Diameter', (v) => `${v}mm`], ['mount', 'Mount'], ['currentThicknessMm', 'Thickness (measured)', (v) => `${v}mm`]],
  handlebar: [['clampMm', 'Clamp', (v) => `${v}mm`], ['style', 'Style'], ['widthMm', 'Width', (v) => `${v}mm`]],
  stem: [['steererClampMm', 'Steerer', (v) => `${v}mm`], ['quillDiameterMm', 'Quill', (v) => `${v}mm`], ['barClampMm', 'Bar clamp', (v) => `${v}mm`], ['lengthMm', 'Length', (v) => `${v}mm`]],
  headset: [['upperCup', 'Cups', (v, s) => `${v}/${s.lowerCup}`], ['upperSteererMm', 'Steerer', (v, s) => `${v}mm${s.threaded ? ' threaded' : ''}`]],
  fork: [['wheelBsds', 'Wheel size', wheelSize], ['steerer', 'Steerer', (v) => `${v.upperMm}mm${v.threaded ? ' threaded' : ''}${v.lengthMm ? `, ${v.lengthMm}mm long` : ''}`], ['axle', 'Axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm}` : `${v.olnMm}mm QR`)], ['travelMm', 'Travel', (v) => `${v}mm`]],
  frame: [['sizeLabel', 'Size'], ['wheelBsds', 'Wheel size', wheelSize], ['bbShell', 'BB', (v) => `${v.family} ${v.widthMm}mm`], ['seatTubeIdMm', 'Seatpost', (v) => `${v}mm`], ['rearAxle', 'Rear axle', (v) => (v.kind === 'thru' ? `${v.olnMm}x${v.diameterMm}` : `${v.olnMm}mm QR`)]],
  saddle: [['railType', 'Rails']],
  dropper_remote: [['actuation', 'Type'], ['barClampMm', 'Clamp', (v) => `${v}mm`]],
  rear_shock: [['eyeToEyeMm', 'Size', (v, s) => `${v} x ${s.strokeMm ?? '?'}mm`], ['mount', 'Mount']],
  ebike_display: [['system', 'System']],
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
  /** confirmed: the data on both sides is verified. Anything else is offered to the buyer as "should fit, please check". */
  fits: { bike: string; slot: string; note: string; confirmed: boolean }[];
  photos: string[];
  text: string;
  markdown: string;
};

/** ", 2021–2022": a model name covers many years, and the parts change between them. */
const years = (from: number | null, to: number | null) => (from ? `, ${from}${to === from ? '' : to ? `–${to}` : ' on'}` : '');

const TITLE_MAX = 70;
/** What a buyer types into the search box: the name, its key size, what kind of part it is, and that it's used. */
const listingTitle = (type: PartType, name: string, s: Specs, key: string | undefined, used: boolean) => {
  const has = (x: string) => name.toLowerCase().includes(x.toLowerCase());
  const number = (key ?? '').match(/^([\d.]+)mm$/)?.[1];
  const size = type === 'tire' && s.widthMm && s.bsd ? `(${tyreTradeSize(s.widthMm, s.bsd)})`
    : SIZED.has(type) && key && !has(key) && !(number && new RegExp(`(?<![\\d.])${number.replace('.', '\\.')}(?![\\d.])`).test(name)) ? key : '';
  const kind = NOUN[type] ?? plainName(type);
  const base = [name, size, has(kind.split(' ').at(-1)!) || (type === 'cassette' && has('freewheel')) ? '' : kind].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const tail = used ? ' (used)' : '';
  if (base.length + tail.length <= TITLE_MAX) return base + tail;
  return `${base.slice(0, TITLE_MAX - tail.length).replace(/\s+\S*$/, '').replace(/[\s,(]+$/, '')}${tail}`;
};
/** Part types whose first key spec belongs in the title when the name leaves it out. */
const SIZED = new Set<PartType>(['seatpost', 'chain', 'cassette', 'rear_derailleur', 'shifter', 'integrated_lever', 'rotor']);
const NOUN: Partial<Record<PartType, string>> = { handlebar: 'bar', integrated_lever: 'brake/shift lever', drive_unit: 'motor kit', brake: 'brake', dropper_remote: 'dropper lever' };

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
  warnings.push(...sell.blockers.filter((b) => b !== 'price not set'), ...sell.warnings);

  const type = item.partType as PartType;
  const s = item.effectiveSpecs;
  const specs = (KEY_SPECS[type] ?? [])
    .map(([path, label, fmt]) => {
      const v = getPath(s, path);
      if (v === undefined || v === null || v === '') return null;
      return { label, value: fmt ? fmt(v, s) : plain(v) };
    })
    .filter((x): x is { label: string; value: string } => !!x && !/undefined|\?/.test(x.value));
  const measured = measurementChecks(type, s, item.measurements ?? {})
    .filter((c) => c.ok === true && item.measurements?.[c.key] !== undefined)
    .map((c) => ({ label: c.label, value: String(item.measurements[c.key]) }));

  // One line per bike; a tyre that fits front and rear is one line, not two.
  const grouped = new Map<string, CompatibleBike[]>();
  for (const b of await compatibleBikes(db, item)) grouped.set(b.bikeModel.id, [...(grouped.get(b.bikeModel.id) ?? []), b]);
  const bikes = [...grouped.values()].map((g) => {
    const m = g[0]!.bikeModel;
    const requires = [...new Set(g.flatMap((x) => x.requires))];
    return {
      bike: `${m.kind === 'archetype' ? 'Typical ' : `${m.brand} `}${m.model}${years(m.yearFrom, m.yearTo)}`,
      slot: g.map((x) => plainName(x.slot)).join(' / '),
      note: g.every((x) => x.verdict === 'compatible') ? 'direct fit' : `needs: ${requires.join('; ')}`,
      // "A typical 1990s MTB" is nobody's actual bike, however well its data is checked.
      confirmed: m.kind !== 'archetype' && g.every((x) => x.unverified.length === 0),
    };
  }).sort((a, b) => Number(b.confirmed) - Number(a.confirmed));
  const fits = bikes.slice(0, opts.maxBikes ?? 12);
  const more = bikes.length - fits.length;

  const name = `${['Generic', 'Archetype'].includes(item.catalogPart.brand) ? '' : `${item.catalogPart.brand} `}${item.catalogPart.model}`.replace(/\s*\(verify model\)/i, '');
  const cond = CONDITION[item.conditionGrade ?? ''] ?? 'Used';
  const title = listingTitle(type, name, s, specs[0]?.value, item.source === 'used');
  const photos: string[] = item.photos.map(absolute);

  const lines = (pre: string, rows: string[]) => rows.map((r) => `${pre}${r}`);
  const specLines = specs.map((x) => `${x.label}: ${x.value}`);
  const measuredLines = measured.map((x) => `${x.label}: ${x.value}`);
  const fitLines = (confirmed: boolean) => fits.filter((f) => f.confirmed === confirmed).map((f) => `${f.bike} (${f.slot}) — ${f.note}`);
  const sure = fitLines(true), likely = [...fitLines(false), ...(more ? [`…and ${more} more`] : [])];
  const LIKELY = 'Should fit these bikes (compare the sizes above with your bike first)';
  // Say only what happened: new parts from a maker are not measured, and unconfirmed bikes are the buyer's to check.
  const assurance = `Checked in our workshop ${measured.length ? 'and measured ' : ''}against its specification.${likely.length || !sure.length ? ' Not sure it fits? Send us the make, model and year of your bike before you buy.' : ''}`;

  const text = [
    title, '',
    `Condition: ${cond}`,
    ...(item.price != null ? [`Price: ${money(item.price, item.currency)}`] : []), '',
    'Specifications', ...lines('- ', specLines), '',
    ...(measuredLines.length ? ['Measured', ...lines('- ', measuredLines), ''] : []),
    ...(sure.length ? ['Fits these bikes', ...lines('- ', sure), ''] : []),
    ...(likely.length ? [LIKELY, ...lines('- ', likely), ''] : []),
    assurance, '',
    `Ref: ${item.sku}`,
  ].join('\n');

  const markdown = [
    `# ${title}`, '',
    `**Condition:** ${cond}${item.price != null ? `  \n**Price:** ${money(item.price, item.currency)}` : ''}`, '',
    '## Specifications', ...lines('- ', specLines), '',
    ...(measuredLines.length ? ['## Measured', ...lines('- ', measuredLines), ''] : []),
    ...(sure.length ? ['## Fits these bikes', ...lines('- ', sure), ''] : []),
    ...(likely.length ? [`## ${LIKELY}`, ...lines('- ', likely), ''] : []),
    `_${assurance}_`, '',
    ...photos.map((p: string, i: number) => `![Photo ${i + 1}](${p})`), '',
    `Ref: ${item.sku}`,
  ].join('\n');

  return {
    itemId, sku: item.sku, publishable: warnings.length === 0, warnings, title,
    price: item.price, currency: item.currency, condition: cond, specs, measured, fits, photos, text, markdown,
  };
};
