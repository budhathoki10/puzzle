import { describe, expect, it } from 'vitest';
import { readConfig, publicConfig } from './config';
import { createOpenAICompatibleProvider } from './providers/openaiCompatible';
import { createMockProvider } from './providers/mock';
import { buildPrompt, parseDecision, SYSTEM_PROMPT, type DecisionContext } from './protocol';
import { GOAL } from '../src/engine/puzzle';
const context: DecisionContext = { currentState: [1, 2, 3, 4, 5, 6, 7, 0, 8], goalState: GOAL, legalMoves: ['UP', 'LEFT', 'RIGHT'], previousMove: null, moveNumber: 1, recentStateHistory: [] };
const request = () => ({ context, system: SYSTEM_PROMPT, prompt: buildPrompt(context), signal: new AbortController().signal });
describe('configuration', () => {
  it('defaults to an explicitly simulated provider', () => expect(publicConfig(readConfig({})).provider).toMatchObject({ simulated: true, ready: true, provider: 'mock' }));
  it('does not expose keys or base URLs in the public configuration', () => {
    const config = readConfig({ AI_PROVIDER: 'openai', AI_MODEL: 'some-model', AI_API_KEY: 'top-secret', AI_BASE_URL: 'https://private.example/v1' });
    expect(JSON.stringify(publicConfig(config))).not.toMatch(/top-secret|private.example/);
  });
  it('requires real-provider configuration', () => expect(publicConfig(readConfig({ AI_PROVIDER: 'openai' })).provider.ready).toBe(false));
  it.each(['0', '-1', 'NaN', '1.5', '99999999'])('rejects invalid limits %s', value => expect(() => readConfig({ MAX_AI_MOVES: value })).toThrow());
  it('rejects invalid providers, output formats, and endpoint credentials', () => {
    expect(() => readConfig({ AI_PROVIDER: 'codex' })).toThrow('Unsupported');
    expect(() => readConfig({ AI_OUTPUT_FORMAT: 'xml' })).toThrow('FORMAT');
    expect(() => readConfig({ AI_BASE_URL: 'https://user:secret@example.com/v1' })).toThrow('credentials');
  });
});
describe('OpenAI-compatible adapter', () => {
  it('sends the configured model and strict schema with valid moves, with server-only auth', async () => {
    let url = '', init: RequestInit | undefined;
    const config = readConfig({ AI_PROVIDER: 'openai', AI_MODEL: 'test-model', AI_API_KEY: 'key' });
    const fakeFetch: typeof fetch = async (input, options) => { url = String(input); init = options; return Response.json({ choices: [{ message: { content: '{"move":"RIGHT","reason":"Place tile 8."}', reasoning: 'never store this' } }] }); };
    const output = await createOpenAICompatibleProvider(config, fakeFetch).generate(request());
    expect(url).toBe('https://api.openai.com/v1/chat/completions'); expect(init?.headers).toMatchObject({ Authorization: 'Bearer key' });
    const body = JSON.parse(init?.body as string);
    expect(body.model).toBe('test-model'); expect(body.response_format.json_schema).toMatchObject({ strict: true, schema: { additionalProperties: false, properties: { move: { enum: context.legalMoves } } } });
    expect(body.messages).toHaveLength(2); expect(body.messages[1].content).not.toMatch(/key|optimalMoves|scramble/);
    expect(output).not.toContain('never store this'); expect(parseDecision(output, context.legalMoves).move).toBe('RIGHT');
  });
  it.each(['json_object', 'none'] as const)('supports endpoints using %s', async format => {
    let sent: Record<string, unknown> = {};
    const fake: typeof fetch = async (_, options) => { sent = JSON.parse(options?.body as string); return Response.json({ choices: [{ message: { content: '{}' } }] }); };
    await createOpenAICompatibleProvider(readConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'local-model', AI_OUTPUT_FORMAT: format }), fake).generate(request());
    if (format === 'none') expect(sent).not.toHaveProperty('response_format'); else expect(sent.response_format).toEqual({ type: 'json_object' });
  });
  it('does not echo provider error bodies', async () => {
    const config = readConfig({ AI_PROVIDER: 'openai', AI_MODEL: 'm', AI_API_KEY: 'secret' });
    const fake: typeof fetch = async () => new Response('Authorization secret internal stack', { status: 401 });
    await expect(createOpenAICompatibleProvider(config, fake).generate(request())).rejects.toThrow('HTTP 401');
  });
  it('handles network failure, refusal, and malformed API responses', async () => {
    const config = readConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'm' });
    await expect(createOpenAICompatibleProvider(config, async () => { throw new Error('internal-secret'); }).generate(request())).rejects.toThrow('Cannot reach');
    await expect(createOpenAICompatibleProvider(config, async () => Response.json({ choices: [{ message: { refusal: 'private' } }] })).generate(request())).rejects.toThrow('refused');
    await expect(createOpenAICompatibleProvider(config, async () => new Response('bad')).generate(request())).rejects.toThrow('invalid API');
  });
  it('returns empty model content for strict validation rather than guessing a move', async () => {
    const adapter = createOpenAICompatibleProvider(readConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'm' }), async () => Response.json({ choices: [] }));
    expect(await adapter.generate(request())).toBe('');
  });
  it('mock is deterministic and labeled as simulated', async () => {
    const adapter = createMockProvider(0), a = await adapter.generate(request()), b = await adapter.generate(request());
    expect(a).toBe(b); expect(parseDecision(a, context.legalMoves)).toMatchObject({ move: 'RIGHT' }); expect(a).toContain('SIMULATED');
  });
});
