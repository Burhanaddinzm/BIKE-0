import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  anthropicProvider, callWithImageFallback, classifyTool, extractTool, jsonFromText, modelSupportsVision, normalizePartType, openaiProvider,
  unwrapToolArgs,
  type ProviderOptions,
} from '../../src/ai/llm.js';
import { PART_TYPES } from '../../src/domain/partTypes.js';
import { runPipeline } from '../../src/services/categorize.js';
import type { Db } from '../../src/db/pool.js';

/**
 * Contract tests: the real provider code talks HTTP to a local fake of each API.
 * They pin the request shape each API requires and every way an answer can go wrong.
 */
type Seen = { path: string; headers: IncomingMessage['headers']; body: any };
let server: Server;
let base = '';
let seen: Seen[] = [];
let reply: (req: Seen) => { status?: number; body?: unknown; delayMs?: number } = () => ({ body: {} });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const s: Seen = { path: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : null };
    seen.push(s);
    const r = reply(s);
    if (r.delayMs) await new Promise((ok) => setTimeout(ok, r.delayMs));
    if (res.destroyed) return;
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(r.body ?? {}));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }));
beforeEach(() => { seen = []; });

const opts = (o: Partial<ProviderOptions> = {}): ProviderOptions => ({ model: 'm', baseUrl: base, apiKey: 'k', timeoutMs: 2000, vision: true, ...o });
const IMG = [{ mediaType: 'image/jpeg', base64: 'AAAA' }];
const tool = extractTool('rear_derailleur');
const toolUse = (input: unknown, extra: object = {}) => ({ body: { stop_reason: 'tool_use', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', name: 'record_part', input }], ...extra } });
const fnCall = (args: unknown, extra: object = {}) => ({ body: { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ function: { name: 'record_part', arguments: args } }] }, ...extra }] } });

describe('Anthropic provider', () => {
  it('sends a forced tool call with images before the text', async () => {
    reply = () => toolUse({ brand: 'Shimano' });
    const out = await anthropicProvider(opts({ model: 'claude-haiku-5-5' })).callTool('sys', 'Deore RD', tool, IMG);
    expect(out).toEqual({ brand: 'Shimano' });
    const r = seen[0]!;
    expect(r.path).toBe('/v1/messages');
    expect(r.headers['x-api-key']).toBe('k');
    expect(r.headers['anthropic-version']).toBe('2023-06-01');
    expect(r.body.model).toBe('claude-haiku-5-5');
    expect(r.body.system).toBe('sys');
    expect(r.body.tool_choice).toEqual({ type: 'tool', name: 'record_part' });
    expect(r.body.tools[0].input_schema.type).toBe('object');
    expect(r.body.messages[0].content.map((c: any) => c.type)).toEqual(['image', 'text']);
    expect(r.body.messages[0].content[0].source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: 'AAAA' });
  });
  it('sends plain text when the provider is text-only', async () => {
    reply = () => toolUse({});
    await anthropicProvider(opts({ vision: false })).callTool('s', 'u', tool, IMG);
    expect(seen[0]!.body.messages[0].content).toBe('u');
  });
  it('refuses a truncated answer: partial specs look valid and are not', async () => {
    reply = () => toolUse({ brand: 'Shimano' }, { stop_reason: 'max_tokens' });
    await expect(anthropicProvider(opts()).callTool('s', 'u', tool)).rejects.toThrow(/truncated/);
  });
  it('fails clearly when the model does not call the tool', async () => {
    reply = () => ({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'I think it is a derailleur' }] } });
    await expect(anthropicProvider(opts()).callTool('s', 'u', tool)).rejects.toThrow(/no tool_use/);
  });
  it('surfaces HTTP errors with their status', async () => {
    reply = () => ({ status: 401, body: { error: { message: 'invalid x-api-key' } } });
    await expect(anthropicProvider(opts()).callTool('s', 'u', tool)).rejects.toMatchObject({ status: 401, message: expect.stringMatching(/HTTP 401.*invalid x-api-key/) });
  });
  it('times out instead of hanging', async () => {
    reply = () => ({ delayMs: 1500, ...toolUse({}) });
    const t = Date.now();
    await expect(anthropicProvider(opts({ timeoutMs: 150 })).callTool('s', 'u', tool)).rejects.toThrow(/timed out after 150ms/);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe('OpenAI-compatible provider (OpenAI, Ollama, LM Studio)', () => {
  it('sends a forced function call with images as data URLs', async () => {
    reply = () => fnCall(JSON.stringify({ brand: 'SRAM' }));
    const out = await openaiProvider(opts({ model: 'gpt-4o-mini', baseUrl: `${base}/v1/` })).callTool('sys', 'X5 RD', tool, IMG);
    expect(out).toEqual({ brand: 'SRAM' });
    const r = seen[0]!;
    expect(r.path).toBe('/v1/chat/completions');
    expect(r.headers.authorization).toBe('Bearer k');
    expect(r.body.temperature).toBe(0);
    expect(r.body.tool_choice).toEqual({ type: 'function', function: { name: 'record_part' } });
    expect(r.body.tools[0].function.parameters.type).toBe('object');
    expect(r.body.messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,AAAA');
  });
  it('omits temperature for reasoning models that reject it', async () => {
    reply = () => fnCall('{}');
    await openaiProvider(opts({ model: 'gpt-5-mini' })).callTool('s', 'u', tool);
    expect(seen[0]!.body).not.toHaveProperty('temperature');
  });
  it('accepts arguments already parsed as an object', async () => {
    reply = () => fnCall({ brand: 'SRAM' });
    expect(await openaiProvider(opts()).callTool('s', 'u', tool)).toEqual({ brand: 'SRAM' });
  });
  it('recovers JSON from a local model that ignored the tool and answered in prose', async () => {
    reply = () => ({ body: { choices: [{ finish_reason: 'stop', message: { content: 'Sure! Here is the part:\n```json\n{"brand": "Shimano", "specs": {"speeds": [9]}, "notes": "a } in a string"}\n```\nHope that helps.' } }] } });
    expect(await openaiProvider(opts()).callTool('s', 'u', tool)).toEqual({ brand: 'Shimano', specs: { speeds: [9] }, notes: 'a } in a string' });
  });
  it('refuses a truncated answer', async () => {
    reply = () => fnCall('{"brand": "Shi', { finish_reason: 'length' });
    await expect(openaiProvider(opts()).callTool('s', 'u', tool)).rejects.toThrow(/truncated/);
  });
  it('fails clearly on an empty answer', async () => {
    reply = () => ({ body: { choices: [{ finish_reason: 'stop', message: { content: '' } }] } });
    await expect(openaiProvider(opts()).callTool('s', 'u', tool)).rejects.toThrow(/no tool call/);
  });
  it('reports an unreachable endpoint (Ollama not running)', async () => {
    await expect(openaiProvider(opts({ baseUrl: 'http://127.0.0.1:9' })).callTool('s', 'u', tool)).rejects.toThrow(/unreachable/);
  });
});

// Shapes qwen2.5:7b-instruct returned through Ollama during npm run ai:eval (every classify call failed).
describe('local model answer shapes', () => {
  const env = { name: 'classify_part', arguments: { partType: 'rear_derailleur', confidence: 0.9 } };
  it('unwraps the tool envelope returned as the arguments', async () => {
    reply = () => fnCall(JSON.stringify(env));
    expect(await openaiProvider(opts()).callTool('s', 'u', classifyTool)).toEqual({ partType: 'rear_derailleur', confidence: 0.9 });
  });
  it('unwraps an envelope with stringified arguments, in plain text, in <tool_call> tags', async () => {
    reply = () => ({ body: { choices: [{ finish_reason: 'stop', message: { content: `<tool_call>\n${JSON.stringify({ name: 'classify_part', arguments: JSON.stringify(env.arguments) })}\n</tool_call>` } }] } });
    expect(await openaiProvider(opts()).callTool('s', 'u', classifyTool)).toEqual(env.arguments);
  });
  it('unwraps function/parameters variants but never real arguments', () => {
    expect(unwrapToolArgs({ function: { name: 'classify_part', arguments: '{"partType":"chain"}' } }, 'classify_part')).toEqual({ partType: 'chain' });
    expect(unwrapToolArgs({ name: 'classify_part', parameters: { partType: 'chain' } }, 'classify_part')).toEqual({ partType: 'chain' });
    expect(unwrapToolArgs({ partType: 'chain', confidence: 1 }, 'classify_part')).toEqual({ partType: 'chain', confidence: 1 });
    expect(unwrapToolArgs({ name: 'other_tool', arguments: {} }, 'classify_part')).toEqual({ name: 'other_tool', arguments: {} });
  });
  it('normalises part type spellings', () => {
    expect(normalizePartType('Rear Derailleur')).toBe('rear_derailleur');
    expect(normalizePartType('rear-derailleur')).toBe('rear_derailleur');
    expect(normalizePartType('Tyre')).toBe('tire');
    expect(normalizePartType('saddles')).toBe('saddle');
    expect(normalizePartType('Bottom Bracket')).toBe('bottom_bracket');
    expect(normalizePartType('spaceship')).toBeNull();
    expect(normalizePartType(undefined)).toBeNull();
  });
});

// qwen2.5:7b-instruct, second eval run: every classify call came back as {"description": "<the input>"}.
describe('constrained JSON output for local models', () => {
  const answer = (o: unknown) => ({ body: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(o) } }] } });
  it('sends response_format json_schema with the schema in the prompt, and no tools', async () => {
    reply = () => answer({ partType: 'chain', confidence: 0.9 });
    const out = await openaiProvider(opts({ output: 'json' })).callTool('sys', 'KMC X9 chain', classifyTool);
    expect(out).toEqual({ partType: 'chain', confidence: 0.9 });
    const b = seen[0]!.body;
    expect(b.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'classify_part', schema: classifyTool.schema, strict: false } });
    expect(b).not.toHaveProperty('tools');
    expect(b.messages[1].content).toContain('"enum"');
    expect(b.messages[1].content).toContain('KMC X9 chain');
  });
  it('an echoed input is an error, in either mode', async () => {
    reply = () => fnCall(JSON.stringify({ description: 'SRAM GX Eagle rear derailleur' }));
    await expect(openaiProvider(opts()).callTool('s', 'SRAM GX Eagle rear derailleur', classifyTool)).rejects.toThrow(/echoed the input/);
    reply = () => answer({ text: 'whatever' });
    await expect(openaiProvider(opts({ output: 'json' })).callTool('s', 'u', classifyTool)).rejects.toThrow(/echoed the input/);
  });
  it('a short real answer is not mistaken for an echo', async () => {
    reply = () => answer({ brand: 'Shimano' });
    expect(await openaiProvider(opts({ output: 'json' })).callTool('s', 'Shimano derailleur', tool)).toEqual({ brand: 'Shimano' });
  });
  it('falls back to tools when the endpoint rejects json_schema', async () => {
    reply = (r) => (r.body.response_format ? { status: 400, body: { error: 'response_format not supported' } } : fnCall('{"partType":"chain","confidence":0.8}'));
    expect(await openaiProvider(opts({ output: 'json' })).callTool('s', 'u', classifyTool)).toEqual({ partType: 'chain', confidence: 0.8 });
    expect(seen.map((r) => !!r.body.response_format)).toEqual([true, false]);
  });
  it('the pipeline works end to end in json mode', async () => {
    reply = (r) => r.body.response_format.json_schema.name === 'classify_part'
      ? answer({ partType: 'tire', confidence: 0.9 })
      : answer({ brand: 'Kenda', model: 'K-tyre', confidence: 0.8, specs: { bsd: 559, widthMm: 54 } });
    const { suggestion } = await runPipeline({ text: 'Kenda 26 x 2.10 tire' }, noDbForJson, openaiProvider(opts({ output: 'json' })), [], undefined, { extract: true });
    expect(suggestion).toMatchObject({ partType: 'tire', brand: 'Kenda', specs: { bsd: 559, widthMm: 54 }, conflicts: [] });
    expect(suggestion.llm.error).toBeUndefined();
  });
});
const noDbForJson = { query: async () => ({ rows: [] }) } as unknown as Db;

describe('photos', () => {
  it('a text-only model that rejects images gets a text-only retry', async () => {
    reply = (r) => (Array.isArray(r.body.messages[1].content) ? { status: 500, body: { error: 'this model is missing data required for image input' } } : fnCall('{"brand":"Shimano"}'));
    const r = await callWithImageFallback(openaiProvider(opts()), 's', 'u', tool, IMG);
    expect(r).toMatchObject({ out: { brand: 'Shimano' }, imagesSent: 0, imageError: expect.stringMatching(/image input/) });
    expect(seen).toHaveLength(2);
  });
  it('does not retry auth or rate-limit errors', async () => {
    reply = () => ({ status: 429, body: {} });
    await expect(callWithImageFallback(openaiProvider(opts()), 's', 'u', tool, IMG)).rejects.toMatchObject({ status: 429 });
    expect(seen).toHaveLength(1);
  });
  it('knows which models can see', () => {
    expect(modelSupportsVision('anthropic', 'claude-haiku-5-5')).toBe(true);
    for (const m of ['gpt-4o-mini', 'qwen2.5vl:7b', 'llava:13b', 'gemma3:12b', 'llama3.2-vision', 'minicpm-v']) expect(modelSupportsVision('openai', m)).toBe(true);
    for (const m of ['qwen2.5:7b-instruct', 'llama3.1:8b', 'mistral:7b', 'phi3']) expect(modelSupportsVision('openai', m)).toBe(false);
  });
});

describe('jsonFromText', () => {
  it('handles fences, prose and nested braces', () => {
    expect(jsonFromText('{"a":1}')).toEqual({ a: 1 });
    expect(jsonFromText('x {"a":{"b":"}"}} y {"c":2}')).toEqual({ a: { b: '}' } });
    expect(() => jsonFromText('no json here')).toThrow();
    expect(() => jsonFromText('{"a": ')).toThrow();
  });
});

describe('tool schemas', () => {
  it('every part type produces a valid JSON Schema with an object root', () => {
    const ajv = new Ajv({ strict: false });
    for (const t of PART_TYPES) {
      const s = extractTool(t).schema as any;
      expect(s.type).toBe('object');
      expect(() => ajv.compile(s), t).not.toThrow();
      expect(JSON.stringify(s).length, t).toBeLessThan(16_000);
    }
    expect(() => ajv.compile(classifyTool.schema)).not.toThrow();
  });
  it('the frame schema offers rearSuspension to the model', () => {
    expect((extractTool('frame').schema as any).properties.specs.properties.rearSuspension.enum).toEqual(['none', 'full']);
  });
});

describe('pipeline end to end over HTTP (AI_EXTRACT on)', () => {
  const noDb = { query: async () => ({ rows: [] }) } as unknown as Db;

  it('uses the model for type and specs, keeps the parser authoritative, and drops invalid model output', async () => {
    reply = (r) => r.body.tools[0].function.name === 'classify_part'
      ? fnCall(JSON.stringify({ partType: 'brake', confidence: 0.9 }))
      : fnCall(JSON.stringify({ brand: 'Tektro', model: 'MD-M280', modelCode: 'MD-M280', confidence: 0.8,
        specs: { brakeType: 'disc_mechanical', caliperMount: 'post', pull: 'long', rotorThicknessMm: 1.8, colour: 'black', fluid: 'blood' } }));
    const p = openaiProvider(opts());
    const { suggestion, confidence } = await runPipeline({ text: 'Tektro mechanical disc brake post mount 160mm rotor' }, noDb, p, [], undefined, { extract: true });
    expect(suggestion.partType).toBe('brake');
    expect(suggestion.specs).toMatchObject({ brakeType: 'disc_mechanical', caliperMount: 'post', pull: 'long' });
    for (const k of ['colour', 'fluid', 'rotorThicknessMm']) expect(suggestion.specs).not.toHaveProperty(k);
    // unknown key, invalid enum and wrong shape ({min,max} expected) are each dropped, the rest is kept
    expect(suggestion.dropped.join()).toMatch(/colour.*unknown field/);
    expect(suggestion.dropped.join()).toMatch(/fluid/);
    expect(suggestion.dropped.join()).toMatch(/rotorThicknessMm/);
    expect(suggestion.missingFields).toContain('rotorThicknessMm');
    expect(suggestion.llm).toMatchObject({ used: true, provider: 'openai', model: 'm' });
    expect(confidence).toBeGreaterThan(0);
    expect(confidence).toBeLessThan(0.95); // never auto-acceptable without a verified catalog match
  });

  it('a type disagreement is flagged; a confidently wrong model does not override the parser', async () => {
    reply = (r) => r.body.tools[0].function.name === 'classify_part'
      ? fnCall(JSON.stringify({ partType: 'rear_derailleur', confidence: 0.95 }))
      : fnCall(JSON.stringify({ brand: 'SRAM', model: 'X5', confidence: 0.9, specs: { speeds: 9 } }));
    const { suggestion, confidence } = await runPipeline({ text: 'Sram X5 9 speed trigger shifter right' }, noDb, openaiProvider(opts()), [], undefined, { extract: true });
    expect(suggestion.partType).toBe('shifter');
    expect(suggestion.conflicts).toContainEqual({ path: 'partType', parser: 'shifter', llm: 'rear_derailleur' });
    expect(confidence).toBeLessThanOrEqual(0.5);
  });
  it('model agreement on a keyword-only type raises confidence', async () => {
    reply = (r) => r.body.tools[0].function.name === 'classify_part'
      ? fnCall(JSON.stringify({ partType: 'shifter', confidence: 0.9 }))
      : fnCall(JSON.stringify({ brand: 'SRAM', model: 'X5 trigger', confidence: 0.9, specs: {} }));
    const { suggestion } = await runPipeline({ text: 'Sram X5 9 speed trigger shifter right' }, noDb, openaiProvider(opts()), [], undefined, { extract: true });
    expect(suggestion.partType).toBe('shifter');
    expect(suggestion.conflicts).toEqual([]);
  });

  it('replays the qwen run: no placeholder brand, no guessed actuation, no grip-size clamp', async () => {
    reply = (r) => r.body.tools[0].function.name === 'classify_part'
      ? fnCall(JSON.stringify({ name: 'classify_part', arguments: { partType: 'Rear Derailleur', confidence: 0.9 } }))
      : fnCall(JSON.stringify({ brand: 'UNBRANDED', model: 'RD', modelCode: 'RD-M360', confidence: 0.8, specs: { speeds: [9], actuation: 'SHIMANO_LEGACY' } }));
    const { suggestion } = await runPipeline({ text: 'Red anodised rear derailleur 9 speed long cage' }, noDb, openaiProvider(opts()), [], undefined, { extract: true });
    expect(suggestion).toMatchObject({ partType: 'rear_derailleur', brand: null, modelCode: null, specs: { speeds: [9] } });
    expect(suggestion.specs).not.toHaveProperty('actuation');
    expect(suggestion.dropped.join('\n')).toMatch(/actuation.*not supported[\s\S]*|modelCode.*not in the text/);
    expect(suggestion.llm.error).toBeUndefined();
  });
  it('an unusable classification is reported, not silently ignored', async () => {
    reply = (r) => r.body.tools[0].function.name === 'classify_part' ? fnCall(JSON.stringify({ partType: 'spaceship' })) : fnCall('{"brand":"X","model":"Y","confidence":0.5,"specs":{}}');
    const { suggestion } = await runPipeline({ text: 'Shimano Deore rear derailleur' }, noDb, openaiProvider(opts()), [], undefined, { extract: true });
    expect(suggestion.llm.error).toMatch(/no valid part type.*spaceship/);
    expect(suggestion.partType).toBe('rear_derailleur'); // the parser still answers
  });
  it('a model outage degrades to the parser alone and says why', async () => {
    reply = () => ({ status: 503, body: { error: 'overloaded' } });
    const { suggestion } = await runPipeline({ text: 'Shimano Deore RD-M591 9 speed rear derailleur' }, noDb, openaiProvider(opts()), [], undefined, { extract: true });
    expect(suggestion.partType).toBe('rear_derailleur');
    expect(suggestion.specs).toMatchObject({ speeds: [9], actuation: 'SHIMANO_LEGACY' });
    expect(suggestion.llm.error).toMatch(/503/);
  });

  it('photo-only intake needs a model that can see', async () => {
    await expect(runPipeline({ text: '' }, noDb, openaiProvider(opts({ vision: false })), IMG)).rejects.toThrow(/cannot read photos/);
  });
});
