import { z } from 'zod';
import { config } from '../config.js';
import { isPartType, PART_TYPES, SPEC_SCHEMAS, type PartType } from '../domain/partTypes.js';

/**
 * LLM providers behind one tiny interface. Tool/function calling forces structured JSON that we then
 * re-validate with zod — the model is never trusted to produce valid specs on its own.
 */
export type ToolSpec = { name: string; description: string; schema: Record<string, unknown> };
export type ImageInput = { mediaType: string; base64: string };
export interface LlmProvider {
  name: string;
  model: string;
  /** Whether photos are sent to this model. Text-only models get the text alone. */
  vision: boolean;
  /** How structured answers are requested: tool calling or schema-constrained JSON. */
  output?: 'tools' | 'json';
  callTool(system: string, user: string, tool: ToolSpec, images?: ImageInput[]): Promise<unknown>;
}

/**
 * output (OpenAI-compatible only): 'tools' = function calling; 'json' = schema-constrained JSON
 * (response_format json_schema). Small local models misuse tools (qwen2.5:7b echoed the input as the
 * tool's argument on every call); constrained decoding makes them emit the schema instead.
 */
export type ProviderOptions = { model: string; baseUrl: string; apiKey: string; timeoutMs: number; vision: boolean; output?: 'tools' | 'json' };

export class LlmError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

const post = async (url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) => {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = e as Error;
    throw new LlmError(err.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : `unreachable: ${err.message}`);
  }
  if (!res.ok) throw new LlmError(`HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`, res.status);
  return res.json() as Promise<any>;
};

/** Local models sometimes ignore tool_choice and answer in plain text: take the first JSON object in it. */
export const jsonFromText = (text: string): unknown => {
  const t = text.replace(/```(?:json)?/g, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const start = t.indexOf('{');
  if (start < 0) throw new LlmError('model answered without a tool call or JSON');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(t.slice(start, i + 1));
  }
  throw new LlmError('model answered with incomplete JSON');
};

/**
 * Small local models (Qwen via Ollama) often return the tool-call envelope itself, in the arguments or as
 * text: {"name": "classify_part", "arguments": {...}}. Unwrap it so the real arguments are validated.
 */
export const unwrapToolArgs = (out: unknown, toolName: string): unknown => {
  const ENVELOPE_KEYS = ['name', 'arguments', 'parameters', 'type', 'id'];
  let v: any = out;
  for (let i = 0; i < 3; i++) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) break;
    const env = v.function && typeof v.function === 'object' ? v.function : v;
    const isEnvelope = ('arguments' in env || 'parameters' in env) && (env.name === undefined || env.name === toolName)
      && Object.keys(env).every((k) => ENVELOPE_KEYS.includes(k));
    if (!isEnvelope) break;
    const args = env.arguments ?? env.parameters;
    v = typeof args === 'string' ? jsonFromText(args) : args;
  }
  return v;
};

const PART_TYPE_ALIASES: Record<string, PartType> = {
  tyre: 'tire', tyres: 'tire', tires: 'tire', seat_post: 'seatpost', dropper_post: 'seatpost', derailleur: 'rear_derailleur',
  shock: 'rear_shock', rear_shock_absorber: 'rear_shock', handlebars: 'handlebar', bar: 'handlebar', wheelset: 'wheel',
  disc_rotor: 'rotor', brake_rotor: 'rotor', shifter_lever: 'shifter', motor: 'drive_unit', mid_drive: 'drive_unit',
};
/** "Rear Derailleur", "rear-derailleur", "tyre" → canonical part type, or null. */
export const normalizePartType = (v: unknown): PartType | null => {
  if (typeof v !== 'string') return null;
  const k = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (isPartType(k)) return k;
  if (PART_TYPE_ALIASES[k]) return PART_TYPE_ALIASES[k]!;
  const singular = k.replace(/s$/, '');
  return isPartType(singular) ? singular : null;
};

export const anthropicProvider = (o: ProviderOptions): LlmProvider => ({
  name: 'anthropic',
  model: o.model,
  vision: o.vision,
  async callTool(system, user, tool, images = []) {
    const imgs = o.vision ? images : [];
    const content = imgs.length
      ? [...imgs.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.base64 } })), { type: 'text', text: user }]
      : user;
    const body = await post(`${o.baseUrl.replace(/\/$/, '')}/v1/messages`, { 'x-api-key': o.apiKey, 'anthropic-version': '2023-06-01' }, {
      model: o.model,
      max_tokens: 4096,
      temperature: 0,
      system,
      tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }],
      tool_choice: { type: 'tool', name: tool.name },
      messages: [{ role: 'user', content }],
    }, o.timeoutMs);
    // A tool call cut off by max_tokens is partial JSON. Partial specs look valid and are not: refuse them.
    if (body.stop_reason === 'max_tokens') throw new LlmError('answer truncated (max_tokens)');
    const block = body.content?.find((c: any) => c.type === 'tool_use' && c.name === tool.name);
    if (!block) throw new LlmError('no tool_use block in the answer');
    return block.input;
  },
});

/** Any OpenAI-compatible endpoint: OpenAI, Ollama (/v1), LM Studio, vLLM, OpenRouter. */
/** A model that answers with the input it was given (or a single text field) did not do the task. */
const assertNotEcho = (out: unknown, user: string) => {
  if (out && typeof out === 'object' && !Array.isArray(out)) {
    const vals = Object.values(out as Record<string, unknown>);
    const keys = Object.keys(out as Record<string, unknown>);
    const echoed = vals.length === 1 && typeof vals[0] === 'string'
      && (/^(description|text|input|query|prompt)$/i.test(keys[0]!) || ((vals[0] as string).length >= 20 && user.includes(vals[0] as string)));
    if (echoed) throw new LlmError(`model echoed the input instead of answering: ${JSON.stringify(out).slice(0, 120)}`);
  }
  return out;
};

/** Any OpenAI-compatible endpoint: OpenAI, Ollama (/v1), LM Studio, vLLM, OpenRouter. */
export const openaiProvider = (o: ProviderOptions): LlmProvider => {
  const output = o.output ?? 'tools';
  const request = async (mode: 'tools' | 'json', system: string, user: string, tool: ToolSpec, imgs: ImageInput[]) => {
    const text = mode === 'json'
      ? `Task: ${tool.description}\nAnswer with a single JSON object matching this JSON Schema (no prose):\n${JSON.stringify(tool.schema)}\n\n${user}`
      : user;
    const content = imgs.length
      ? [{ type: 'text', text }, ...imgs.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.base64}` } }))]
      : text;
    const reasoning = /^(o\d|gpt-5)/i.test(o.model); // these reject a temperature setting
    const body = await post(`${o.baseUrl.replace(/\/$/, '')}/chat/completions`, { authorization: `Bearer ${o.apiKey}` }, {
      model: o.model,
      ...(reasoning ? {} : { temperature: 0 }),
      messages: [{ role: 'system', content: system }, { role: 'user', content }],
      ...(mode === 'json'
        ? { response_format: { type: 'json_schema', json_schema: { name: tool.name, schema: tool.schema, strict: false } } }
        : {
          tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } }],
          tool_choice: { type: 'function', function: { name: tool.name } },
        }),
    }, o.timeoutMs);
    const choice = body.choices?.[0];
    if (choice?.finish_reason === 'length') throw new LlmError('answer truncated (length)');
    const msg = choice?.message;
    const args = msg?.tool_calls?.[0]?.function?.arguments;
    if (args != null) {
      if (typeof args !== 'string') return unwrapToolArgs(args, tool.name);
      let parsed: unknown;
      try { parsed = JSON.parse(args); } catch { parsed = jsonFromText(args); }
      return unwrapToolArgs(parsed, tool.name);
    }
    if (typeof msg?.content === 'string' && msg.content.trim()) return unwrapToolArgs(jsonFromText(msg.content), tool.name);
    throw new LlmError(mode === 'json' ? 'empty answer' : 'no tool call in the answer');
  };
  return {
    name: 'openai',
    model: o.model,
    vision: o.vision,
    output,
    async callTool(system, user, tool, images = []) {
      const imgs = o.vision ? images : [];
      if (output === 'tools') return assertNotEcho(await request('tools', system, user, tool, imgs), user);
      try {
        return assertNotEcho(await request('json', system, user, tool, imgs), user);
      } catch (e) {
        // An endpoint without json_schema support (or a schema its grammar can't compile): fall back to tools.
        const err = e as LlmError;
        if (!err.status || err.status < 400 || err.status === 401 || err.status === 403 || err.status === 429) throw e;
        return assertNotEcho(await request('tools', system, user, tool, imgs), user);
      }
    },
  };
};

/** Model families known to accept images. Anything else is treated as text-only unless AI_VISION=on. */
const VISION_MODEL = /claude|gpt-4o|gpt-4\.1|gpt-5|vision|[-_.:]vl\b|qwen2\.5vl|qwen2\.5-vl|llava|bakllava|minicpm-v|gemma3|llama3\.2-vision|llama4|moondream|pixtral|mistral-small3\.[12]/i;
export const modelSupportsVision = (provider: string, model: string): boolean => provider === 'anthropic' || VISION_MODEL.test(model);

export const getProvider = (): LlmProvider | null => {
  const a = config.ai;
  const vision = (provider: string, model: string) => (a.vision === 'on' ? true : a.vision === 'off' ? false : modelSupportsVision(provider, model));
  if (a.provider === 'anthropic' && a.anthropicKey) {
    const model = a.model || 'claude-haiku-5-5';
    return anthropicProvider({ model, baseUrl: a.anthropicBaseUrl, apiKey: a.anthropicKey, timeoutMs: a.timeoutMs, vision: vision('anthropic', model) });
  }
  if (a.provider === 'openai') {
    const model = a.model || 'qwen2.5:7b-instruct';
    // OpenAI itself handles function calling well; local servers (Ollama, LM Studio, vLLM) get constrained JSON.
    const output = a.output === 'auto' ? (/api\.openai\.com/.test(a.openaiBaseUrl) ? 'tools' : 'json') : a.output;
    return openaiProvider({ model, baseUrl: a.openaiBaseUrl, apiKey: a.openaiKey, timeoutMs: a.timeoutMs, vision: vision('openai', model), output });
  }
  return null;
};

/**
 * Call with photos; if the endpoint rejects the request (typically a text-only model sent images),
 * retry once with text only so the description is still used. Returns which happened.
 */
export const callWithImageFallback = async (p: LlmProvider, system: string, user: string, tool: ToolSpec, images: ImageInput[]) => {
  const imgs = p.vision ? images : [];
  try {
    return { out: await p.callTool(system, user, tool, imgs), imagesSent: imgs.length, imageError: undefined as string | undefined };
  } catch (e) {
    const err = e as LlmError;
    if (!imgs.length || !err.status || err.status < 400 || err.status === 401 || err.status === 403 || err.status === 429) throw e;
    return { out: await p.callTool(system, user, tool, []), imagesSent: 0, imageError: err.message };
  }
};

// ───────────────────────────── prompts & tools ─────────────────────────────

export const SYSTEM_PROMPT = `You are a bicycle mechanic cataloguing parts for a store that sells under a NO-RETURN, ZERO-FAULT policy.
Rules:
- Only state a spec when the text (or your certain knowledge of that exact model number) supports it.
- If you are not sure, OMIT the field. Missing data is safe; wrong data causes a part that does not fit.
- Never guess dimensions from typical values. Never invent a model code.
- Use only the enumerated values in the schema. Units are millimetres and teeth.
- If photos are attached: transcribe part numbers printed on the part or its label (e.g. "RD-M591", "SM-RT10") exactly as printed into modelCode. Do NOT estimate dimensions from photos.
- confidence: your honest probability (0-1) that every field you returned is correct.`;

export const classifyTool: ToolSpec = {
  name: 'classify_part',
  description: 'Submit your answer: which kind of bicycle part the description refers to. Fill partType with one of the allowed values; do not repeat the description.',
  schema: {
    type: 'object',
    properties: {
      partType: { type: 'string', enum: PART_TYPES },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
    required: ['partType', 'confidence'],
  },
};

/** Closed choice among retrieved catalog candidates: the model can pick one or none, it cannot invent a part. */
export const selectTool = (ids: string[]): ToolSpec => ({
  name: 'select_catalog_part',
  description: 'Submit your answer: which catalog candidate, if any, is exactly the part described. Choose "none" unless one candidate is clearly the same part (same model, size and standard); a similar part is "none". Do not repeat the description.',
  schema: {
    type: 'object',
    properties: {
      choice: { type: 'string', enum: [...ids, 'none'] },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
    required: ['choice', 'confidence'],
  },
});

export const extractTool = (partType: PartType): ToolSpec => {
  const specSchema = z.toJSONSchema(SPEC_SCHEMAS[partType], { target: 'draft-7', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
  delete specSchema.$schema;
  return {
    name: 'record_part',
    description: `Submit your answer: the identity and specifications of the ${partType.replace(/_/g, ' ')} described. Omit any spec you are not certain about; do not repeat the description.`,
    schema: {
      type: 'object',
      properties: {
        brand: { type: 'string' },
        model: { type: 'string', description: 'Product name, e.g. "Deore 9-speed rear derailleur"' },
        modelCode: { type: 'string', description: 'Manufacturer part number if present, e.g. RD-M591' },
        specs: specSchema,
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        notes: { type: 'string', description: 'Anything a human reviewer should double-check' },
      },
      required: ['brand', 'model', 'specs', 'confidence'],
    },
  };
};
