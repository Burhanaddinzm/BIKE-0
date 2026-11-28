import { z } from 'zod';
import { config } from '../config.js';
import { PART_TYPES, SPEC_SCHEMAS, type PartType } from '../domain/partTypes.js';

/**
 * LLM providers behind one tiny interface. Tool/function calling forces structured JSON that we then
 * re-validate with zod — the model is never trusted to produce valid specs on its own.
 */
export type ToolSpec = { name: string; description: string; schema: Record<string, unknown> };
export type ImageInput = { mediaType: string; base64: string };
export interface LlmProvider {
  name: string;
  model: string;
  callTool(system: string, user: string, tool: ToolSpec, images?: ImageInput[]): Promise<unknown>;
}

const anthropic = (): LlmProvider => {
  const model = config.ai.model || 'claude-haiku-5-5';
  return {
    name: 'anthropic',
    model,
    async callTool(system, user, tool, images = []) {
      const content = images.length
        ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.base64 } })), { type: 'text', text: user }]
        : user;
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': config.ai.anthropicKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          system,
          tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }],
          tool_choice: { type: 'tool', name: tool.name },
          messages: [{ role: 'user', content }],
        }),
      });
      if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 500)}`);
      const body: any = await res.json();
      const block = body.content?.find((c: any) => c.type === 'tool_use');
      if (!block) throw new Error('Anthropic returned no tool_use block');
      return block.input;
    },
  };
};

/** Any OpenAI-compatible endpoint: OpenAI, Ollama (/v1), LM Studio, vLLM, OpenRouter. */
const openaiCompatible = (): LlmProvider => {
  const model = config.ai.model || 'qwen2.5:7b-instruct';
  return {
    name: 'openai',
    model,
    async callTool(system, user, tool, images = []) {
      const content = images.length
        ? [{ type: 'text', text: user }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.base64}` } }))]
        : user;
      const res = await fetch(`${config.ai.openaiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.openaiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [{ role: 'system', content: system }, { role: 'user', content }],
          tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } }],
          tool_choice: { type: 'function', function: { name: tool.name } },
        }),
      });
      if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 500)}`);
      const body: any = await res.json();
      const msg = body.choices?.[0]?.message;
      const args = msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content;
      if (!args) throw new Error('LLM returned no tool call');
      return typeof args === 'string' ? JSON.parse(args.replace(/^```(json)?|```$/g, '').trim()) : args;
    },
  };
};

export const getProvider = (): LlmProvider | null => {
  if (config.ai.provider === 'anthropic' && config.ai.anthropicKey) return anthropic();
  if (config.ai.provider === 'openai') return openaiCompatible();
  return null;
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
  description: 'Identify which kind of bicycle part the description refers to.',
  schema: {
    type: 'object',
    properties: {
      partType: { type: 'string', enum: PART_TYPES },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
    required: ['partType', 'confidence'],
  },
};

export const extractTool = (partType: PartType): ToolSpec => {
  const specSchema = z.toJSONSchema(SPEC_SCHEMAS[partType], { target: 'draft-7', unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
  delete specSchema.$schema;
  return {
    name: 'record_part',
    description: `Record the identity and specifications of a ${partType.replace(/_/g, ' ')}. Omit any spec you are not certain about.`,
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
