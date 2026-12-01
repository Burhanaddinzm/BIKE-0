import { z } from 'zod';
import { config } from '../config.js';
import { isPartType, missingFields, PART_TYPES, SPEC_SCHEMAS, validateSpecs, type PartType, type Specs } from '../domain/partTypes.js';
import { callWithImageFallback, classifyTool, extractTool, getProvider, normalizePartType, selectTool, SYSTEM_PROMPT, type ImageInput, type LlmProvider } from '../ai/llm.js';
import { groundIdentity, groundSpecs } from '../ai/grounding.js';
import { itemImages } from './photos.js';
import { fieldsToSpecs, normalizeListing, parseListing } from '../ai/ruleParser.js';
import { dbCatalog, rankCatalog, type Candidate, type CatalogSource } from './retrieval.js';
import { audit, getPool, tx, type Db } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { createCatalogPart, findCatalogByCode, toCatalogDto } from './catalog.js';
import { linkCatalogPart } from './inventory.js';

export const categorizeInput = z.object({
  text: z.string().max(2000).default(''),
  useImages: z.boolean().default(true),
  partTypeHint: z.enum(PART_TYPES as [PartType, ...PartType[]]).optional(),
  brandHint: z.string().max(80).optional(),
});

/** Drop invalid keys one by one until the remainder validates. Keeps good data, discards bad. */
export const sanitize = (type: PartType, specs: Specs): { specs: Specs; dropped: string[] } => {
  const cur = structuredClone(specs ?? {});
  const dropped: string[] = [];
  for (let i = 0; i < 40; i++) {
    const r = SPEC_SCHEMAS[type].safeParse(cur);
    if (r.success) {
      const v = validateSpecs(type, r.data);
      return { specs: v.ok ? v.specs : {}, dropped };
    }
    const issue = r.error.issues[0]!;
    if (issue.code === 'unrecognized_keys') {
      const parent = issue.path.reduce<any>((o, k) => o?.[k], cur);
      for (const k of issue.keys) { dropped.push(`${[...issue.path, k].join('.')}: unknown field`); delete parent?.[k]; }
      continue;
    }
    const key = issue.path[0];
    if (key === undefined || !(String(key) in cur)) return { specs: {}, dropped: [...dropped, `unrecoverable: ${issue.message}`] };
    dropped.push(`${issue.path.join('.')}: ${issue.message}`);
    delete cur[String(key)];
  }
  return { specs: {}, dropped: [...dropped, 'gave up'] };
};

export const flatten = (o: Specs, prefix = ''): Record<string, unknown> =>
  Object.entries(o).reduce<Record<string, unknown>>((acc, [k, v]) => {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(acc, flatten(v, p));
    else acc[p] = v;
    return acc;
  }, {});

export type Suggestion = {
  partType: PartType | null;
  brand: string | null;
  model: string | null;
  modelCode: string | null;
  specs: Specs;
  missingFields: string[];
  evidence: Record<string, string>;
  conflicts: { path: string; parser: unknown; llm: unknown }[];
  dropped: string[];
  catalogMatches: CatalogMatch[];
  /** The catalog part this listing most likely is, and who chose it. Never auto-accepted: a person links it. */
  catalogPick: { id: string; by: 'part_number' | 'retrieval' | 'model'; confidence: number } | null;
  recommendation: 'link_existing' | 'choose_variant' | 'create_new' | 'manual';
  llm: { used: boolean; images?: number; imagesIgnored?: string; provider?: string; model?: string; error?: string; notes?: string };
};

export type CatalogMatch = Pick<ReturnType<typeof toCatalogDto>, 'id' | 'partType' | 'brand' | 'model' | 'modelCode' | 'specs' | 'specStatus'> & {
  exactCodeMatch: boolean; score?: number; strong?: boolean; identified?: boolean; missing?: string[]; reasons?: string[];
};

const candidatePrompt = (cands: Candidate[]) => cands.map((c, i) => {
  const specs = Object.entries(flatten(c.specs)).slice(0, 8).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ');
  return `c${i + 1}: ${c.brand} ${c.model}${c.modelCode ? ` [${c.modelCode}]` : ''} (${c.partType.replace(/_/g, ' ')}) ${specs}`;
}).join('\n');

/**
 * The categorisation pipeline. Cheapest and safest evidence first:
 *   1. parser (typo-tolerant, offline)                 → type and specs
 *   2. catalog retrieval (offline)                       → existing parts it could be; contradicting ones never offered
 *   3. model picks among those candidates, or none       → one short closed-choice call; a pick skips steps 4-5
 *   4. model classifies (only if no part number / pick)  → second opinion on type      } AI_EXTRACT=on, or photos
 *   5. model extracts specs (only if no pick)            → grounded, parser wins        } for a vision model
 * A pick is a proposal to link: only an exact, verified part number is ever auto-accepted.
 */
export type PipelineOptions = { extract?: boolean };

export const runPipeline = async (
  rawInput: z.input<typeof categorizeInput>, db: Db, provider: LlmProvider | null = getProvider(), images: ImageInput[] = [],
  catalog: CatalogSource = dbCatalog(db), opts: PipelineOptions = {},
) => {
  // steps 4-5 (model reads the listing): when extraction is on, or when there are photos for a model that can see
  const modelReads = !!provider && ((opts.extract ?? config.ai.extract === 'on') || (images.length > 0 && provider.vision));
  const input = categorizeInput.parse(rawInput);
  if (input.text.trim().length < 3 && !(images.length && provider?.vision)) {
    throw badRequest(images.length && provider ? `Model ${provider.model} cannot read photos (set AI_VISION=on if it can): add a text description` : 'Need a text description (≥3 chars), or photos with a vision-capable AI provider configured');
  }
  const parsed = parseListing(input.text);
  const llm: Suggestion['llm'] = { used: false, images: 0 };
  const conflicts: Suggestion['conflicts'] = [];
  const call = async (prompt: string, tool: Parameters<typeof callWithImageFallback>[3]) => {
    const r = await callWithImageFallback(provider!, SYSTEM_PROMPT, prompt, tool, images);
    llm.used = true;
    llm.provider = provider!.name;
    llm.model = provider!.model;
    llm.images = Math.max(llm.images ?? 0, r.imagesSent);
    if (r.imageError) llm.imagesIgnored = `Photos rejected by the model, text used instead: ${r.imageError}`;
    else if (images.length && !provider!.vision) llm.imagesIgnored = `Model ${provider!.model} is text-only, photos not sent (AI_VISION=on to override)`;
    return r.out;
  };
  const desc = input.text.trim() ? `Part description: """${input.text}"""` : 'No text description — identify the part from the attached photos.';
  let typeConf = 0;
  let partType: PartType | null = null;

  // Part type. A printed part number (≥0.95) or the operator's hint is decisive. Otherwise the model is
  // asked as a second opinion: agreement raises confidence, disagreement is flagged for the reviewer (and
  // blocks auto-accept) but the deterministic reading stands. A confidently wrong model must not override it.
  if (input.partTypeHint) { partType = input.partTypeHint; typeConf = 1; }
  else if (parsed.partType && parsed.partType.confidence >= 0.95) { partType = parsed.partType.value; typeConf = parsed.partType.confidence; }

  // 2. catalog retrieval: under the known (or parser-read) type, else across the catalog
  const normText = normalizeListing(input.text).text;
  const lookupType = partType ?? parsed.partType?.value ?? null;
  const candidates = input.text.trim() ? rankCatalog({ text: normText, parsed, partType: lookupType }, await catalog({ text: normText, partType: lookupType })) : [];

  // 3. pick: retrieval alone when one candidate is decisively it (part number, or every distinguishing spec);
  //    otherwise the model chooses among the candidates (closed choice) or says none
  let pick: { cand: Candidate; by: 'retrieval' | 'model'; confidence: number } | null = null;
  const [c1, c2] = candidates;
  if (c1?.strong && (!c2 || !c2.strong || c1.score - c2.score >= 0.15)) pick = { cand: c1, by: 'retrieval', confidence: Math.min(0.85, c1.score) };
  else if (provider && candidates.some((c) => c.identified)) {
    // Only candidates the listing names completely are offered. A series name alone ("Deore") leaves the variant
    // open, and qwen2.5:7b picked RD-M591 for "shimano deore rear mech 9 speed" in the catalog eval.
    const offer = candidates.filter((c) => c.identified);
    try {
      const ids = offer.map((_, i) => `c${i + 1}`);
      const r: any = await call(`${desc}\n\nCatalog candidates:\n${candidatePrompt(offer)}`, selectTool(ids));
      const i = ids.indexOf(String(r?.choice));
      const conf = Math.min(Math.max(Number(r?.confidence) || 0.5, 0), 0.9);
      if (i >= 0 && conf >= 0.5) pick = { cand: offer[i]!, by: 'model', confidence: conf };
    } catch (e) { llm.error = (e as Error).message; }
  }
  if (pick && !partType) { partType = pick.cand.partType; typeConf = Math.min(pick.confidence, parsed.partType?.value === pick.cand.partType ? 0.85 : 0.7); }

  // 4. model second opinion on type (skipped when a part number, the operator or a pick decided)
  if (!partType && !pick && modelReads) {
    try {
      const r: any = await call(desc, classifyTool);
      const llmType = normalizePartType(r?.partType);
      if (!llmType) llm.error = `model returned no valid part type: ${JSON.stringify(r).slice(0, 200)}`;
      else {
        const conf = Math.min(Math.max(Number(r.confidence) || 0.5, 0), 0.9);
        const p = parsed.partType;
        if (!p || p.value === llmType) { partType = llmType; typeConf = p ? Math.max(p.confidence, conf) : conf; }
        else {
          conflicts.push({ path: 'partType', parser: p.value, llm: llmType });
          [partType, typeConf] = [p.value, Math.min(p.confidence, 0.5)];
        }
      }
    } catch (e) { llm.error = (e as Error).message; }
  }
  if (!partType && parsed.partType) { partType = parsed.partType.value; typeConf = parsed.partType.confidence; }

  const parserSpecs = fieldsToSpecs(parsed.fields);
  const evidence: Record<string, string> = Object.fromEntries(parsed.fields.map((f) => [f.path, `parser: ${f.evidence}`]));
  let llmOut: any = null;
  // 5. model extraction, skipped when a catalog part was picked: its specs come from the catalog, not the model
  if (partType && modelReads && !pick) {
    try {
      // Only hand the parser's specs over when they were read for this part type.
      const prior = parsed.partType?.value === partType ? { brand: parsed.brand?.value, modelCode: parsed.modelCode, specs: parserSpecs } : { brand: parsed.brand?.value, modelCode: parsed.modelCode };
      llmOut = await call(`${desc}\nPart type: ${partType}${input.brandHint ? `\nBrand hint: ${input.brandHint}` : ''}\nAlready extracted (verify, do not contradict without cause): ${JSON.stringify(prior)}`, extractTool(partType));
      llm.notes = typeof llmOut?.notes === 'string' ? llmOut.notes : undefined;
    } catch (e) { llm.error = [llm.error, (e as Error).message].filter(Boolean).join('; '); }
  }

  // Ground the model's identity against the input (photos allow transcribed brands and part numbers).
  const photos = (llm.images ?? 0) > 0;
  const id = groundIdentity(input.text, photos, llmOut?.brand, llmOut?.modelCode);
  const groundingDropped = [
    ...(id.droppedBrand ? [`llm brand=${JSON.stringify(id.droppedBrand)}: not in the text`] : []),
    ...(id.droppedCode ? [`llm modelCode=${JSON.stringify(id.droppedCode)}: not in the text`] : []),
  ];
  const pickBrand = pick && pick.cand.brand.toLowerCase() !== 'generic' ? pick.cand.brand : null;
  const brand = parsed.brand?.value ?? input.brandHint ?? id.brand ?? pickBrand;
  const modelCode = parsed.modelCode ?? id.modelCode;

  // Merge: parser wins on conflicts (deterministic, evidence-backed), conflicts are surfaced for review.
  // Parser fields are only used when the parser read the text as the same part type.
  let merged: Specs = {};
  let dropped: string[] = [];
  if (partType) {
    const raw = llmOut?.specs && typeof llmOut.specs === 'object' && !Array.isArray(llmOut.specs) ? llmOut.specs : {};
    const grounded = groundSpecs(raw, { text: input.text, photos, brand, modelCode });
    groundingDropped.push(...grounded.dropped.map((d) => `llm ${d}`));
    const llmSpecs = sanitize(partType, grounded.specs);
    const p = parsed.partType?.value === partType ? sanitize(partType, parserSpecs) : { specs: {}, dropped: [] };
    dropped = [...groundingDropped, ...llmSpecs.dropped.map((d) => `llm ${d}`), ...p.dropped.map((d) => `parser ${d}`)];
    const fl = flatten(llmSpecs.specs), fp = flatten(p.specs);
    for (const [k, v] of Object.entries(fp)) if (k in fl && JSON.stringify(fl[k]) !== JSON.stringify(v)) conflicts.push({ path: k, parser: v, llm: fl[k] });
    Object.keys(fl).forEach((k) => (evidence[k] ??= `llm (${provider?.model})`));
    merged = sanitize(partType, deepAssign(llmSpecs.specs, p.specs)).specs;
  }

  if (!partType) dropped = groundingDropped;
  const model = typeof llmOut?.model === 'string' ? llmOut.model : pick ? pick.cand.model : parsed.series ? `${parsed.series} ${partType?.replace(/_/g, ' ')}` : modelCode ?? (input.text.trim().slice(0, 120) || null);
  const exact: CatalogMatch[] = modelCode ? await findCatalogByCode(db, modelCode, partType ?? undefined) : [];
  // exact part numbers first, then the pick, then the other candidates
  const seen = new Set<string>();
  const asMatch = (c: Candidate): CatalogMatch => ({ id: c.id, partType: c.partType, brand: c.brand, model: c.model, modelCode: c.modelCode, specs: c.specs, specStatus: c.specStatus, exactCodeMatch: false, score: c.score, strong: c.strong, identified: c.identified, missing: c.missing, reasons: c.reasons });
  const catalogMatches = [...exact, ...(pick ? [asMatch(pick.cand)] : []), ...candidates.map(asMatch)]
    .filter((m) => (partType ? m.partType === partType : true) && !seen.has(m.id) && !!seen.add(m.id));
  const exactHit = catalogMatches.find((m) => m.exactCodeMatch);
  const catalogPick: Suggestion['catalogPick'] = exactHit ? { id: exactHit.id, by: 'part_number', confidence: 0.97 } : pick ? { id: pick.cand.id, by: pick.by, confidence: pick.confidence } : null;

  const fieldConfs = parsed.fields.map((f) => f.confidence);
  const llmConf = llmOut ? Math.max(0, Math.min(1, Number(llmOut.confidence) || 0.5)) : null;
  let confidence: number;
  if (catalogMatches[0]?.exactCodeMatch && catalogMatches[0].specStatus === 'verified' && parsed.modelCode) confidence = Math.min(0.99, typeConf);
  else if (pick && !llmOut) confidence = Math.min(typeConf, pick.confidence) * (1 - 0.1 * conflicts.length);
  else confidence = Math.min(typeConf, ...(fieldConfs.length ? [Math.min(...fieldConfs)] : []), ...(llmConf !== null ? [llmConf] : [])) * (1 - 0.1 * conflicts.length);
  if (!partType) confidence = 0;

  const suggestion: Suggestion = {
    partType, brand, model, modelCode, specs: merged,
    missingFields: partType ? missingFields(partType, merged) : [],
    evidence, conflicts, dropped, catalogMatches, catalogPick,
    recommendation: catalogPick ? 'link_existing' : catalogMatches.length ? 'choose_variant' : partType && brand ? 'create_new' : 'manual',
    llm,
  };
  return { suggestion, confidence: Math.round(Math.max(0, confidence) * 1000) / 1000 };
};

const deepAssign = (a: Specs, b: Specs): Specs => {
  const out = structuredClone(a);
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? deepAssign(out[k], v) : v;
  return out;
};

const toRunDto = (r: any) => r && ({
  id: r.id, inventoryItemId: r.inventory_item_id, input: r.input, provider: r.provider, model: r.model,
  suggestion: r.output, confidence: r.confidence, status: r.status, catalogPartId: r.catalog_part_id,
  reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at, createdAt: r.created_at,
});

const checkCategorizable = async (db: Db, itemId: string, lock = false) => {
  const it = (await db.query(`select status from inventory_items where id = $1${lock ? ' for update' : ''}`, [itemId])).rows[0];
  if (!it) throw notFound('Inventory item', itemId);
  if (!['intake', 'categorized'].includes(it.status)) throw badRequest(`Item already past categorisation (${it.status})`);
};

/**
 * Categorise free text, optionally for an inventory item. Auto-accept ONLY links to an existing,
 * human-verified catalog part matched by exact part number. AI never creates verified data.
 *
 * The model call runs OUTSIDE a transaction: a slow or hung model must not hold a pooled connection
 * and row locks. The item's status is re-checked under lock before anything is written.
 */
export const categorize = async (input: z.input<typeof categorizeInput>, itemId?: string, actor?: string) => {
  const pool = getPool();
  if (itemId) await checkCategorizable(pool, itemId);
  const provider = getProvider();
  const images = itemId && provider && input.useImages !== false ? await itemImages(pool, itemId) : [];
  const { suggestion, confidence } = await runPipeline(input, pool, provider, images);
  return tx(async (db) => {
    if (itemId) await checkCategorizable(db, itemId, true);
    const match = suggestion.catalogMatches[0];
    const auto = !!itemId && !!match && match.exactCodeMatch && match.specStatus === 'verified' && confidence >= config.ai.autoAcceptConfidence && suggestion.conflicts.length === 0;
    const r = await db.query(
      `insert into categorization_runs (inventory_item_id, input, provider, model, output, confidence, status, catalog_part_id, reviewed_by, reviewed_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
      [itemId ?? null, input, suggestion.llm.provider ?? 'rules', suggestion.llm.model ?? null, suggestion, confidence,
        auto ? 'auto_accepted' : 'pending_review', auto ? match!.id : null, auto ? 'auto' : null, auto ? new Date() : null],
    );
    if (auto) await linkCatalogPart(db, itemId!, match!.id, 'auto-categorizer');
    await audit(db, 'categorization_run', r.rows[0].id, auto ? 'auto_accept' : 'create', { confidence }, actor);
    return toRunDto(r.rows[0]);
  });
};

export const listRuns = async (db: Db, status = 'pending_review', limit = 50) =>
  (await db.query('select * from categorization_runs where status = $1 order by created_at limit $2', [status, limit])).rows.map(toRunDto);

export const acceptInput = z.object({
  catalogPartId: z.string().uuid().optional(),
  overrides: z.object({
    partType: z.enum(PART_TYPES as [PartType, ...PartType[]]).optional(),
    brand: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
    modelCode: z.string().nullable().optional(),
    specs: z.record(z.string(), z.any()).optional(),
    origin: z.enum(['oem', 'aftermarket', 'china_generic']).optional(),
  }).optional(),
});

/** Human review: link to an existing catalog part, or create a new (unverified) one from the suggestion + corrections. */
export const acceptRun = (runId: string, body: z.infer<typeof acceptInput>, reviewer: string) => tx(async (db) => {
  const run = (await db.query('select * from categorization_runs where id = $1 for update', [runId])).rows[0];
  if (!run) throw notFound('Categorization run', runId);
  if (run.status !== 'pending_review') throw conflict(`Run already ${run.status}`);
  const s: Suggestion = run.output;
  let catalogPartId = body.catalogPartId;
  if (!catalogPartId) {
    const o = body.overrides ?? {};
    const partType = o.partType ?? s.partType;
    const brand = o.brand ?? s.brand;
    const model = o.model ?? s.model;
    if (!partType || !brand || !model) throw badRequest('partType, brand and model are required (suggestion incomplete — supply overrides)');
    const created = await createCatalogPart(db, {
      partType, brand, model, modelCode: o.modelCode !== undefined ? o.modelCode : s.modelCode,
      specs: o.specs ?? s.specs, source: 'ai', origin: o.origin ?? null,
      notes: `Created from categorization run ${runId}; reviewed by ${reviewer}`,
    }, reviewer);
    catalogPartId = created.id;
  }
  await db.query(`update categorization_runs set status='accepted', catalog_part_id=$2, reviewed_by=$3, reviewed_at=now() where id=$1`, [runId, catalogPartId, reviewer]);
  if (run.inventory_item_id) await linkCatalogPart(db, run.inventory_item_id, catalogPartId!, reviewer);
  await audit(db, 'categorization_run', runId, 'accept', { catalogPartId }, reviewer);
  return toRunDto((await db.query('select * from categorization_runs where id = $1', [runId])).rows[0]);
});

export const rejectRun = async (db: Db, runId: string, reviewer: string, reason?: string) => {
  const r = await db.query(`update categorization_runs set status='rejected', reviewed_by=$2, reviewed_at=now() where id=$1 and status='pending_review' returning *`, [runId, reviewer]);
  if (!r.rows[0]) throw conflict('Run not found or not pending');
  await audit(db, 'categorization_run', runId, 'reject', { reason }, reviewer);
  return toRunDto(r.rows[0]);
};
