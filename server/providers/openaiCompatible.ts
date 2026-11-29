import type { ServerConfig } from '../config';
import { decisionSchema } from '../protocol';
import type { ProviderAdapter } from './types';
export function createOpenAICompatibleProvider(config: ServerConfig, fetcher: typeof fetch = fetch): ProviderAdapter {
  return { async generate({ system, prompt, context, signal }) {
    if (!config.model) throw new Error('AI_MODEL is missing. Configure .env and restart.');
    if (!config.apiKey && !['ollama', 'openai-compatible'].includes(config.provider)) throw new Error('AI_API_KEY is missing. Configure .env and restart.');
    const responseFormat = config.outputFormat === 'json_schema'
      ? { type: 'json_schema', json_schema: { name: 'puzzle_move', strict: true, schema: decisionSchema(context.legalMoves) } }
      : config.outputFormat === 'json_object' ? { type: 'json_object' } : undefined;
    let response: Response;
    try {
      response = await fetcher(`${config.baseUrl}/chat/completions`, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
        body: JSON.stringify({ model: config.model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          ...(responseFormat ? { response_format: responseFormat } : {}) }),
      });
    } catch {
      signal.throwIfAborted();
      throw new Error('Cannot reach the model endpoint. Check AI_BASE_URL and your network.');
    }
    if (!response.ok) {
      // Never echo arbitrary provider response bodies. They may contain credentials or internal details.
      await response.body?.cancel();
      throw new Error(`Provider HTTP ${response.status}. Check the model, credentials, quota, and AI_OUTPUT_FORMAT. No automatic API retry was sent.`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Provider returned no response body');
    let size = 0; const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 2_000_000) { await reader.cancel(); throw new Error('Provider response exceeded 2 MB'); }
      chunks.push(value);
    }
    let body: { choices?: { message?: { content?: unknown; refusal?: unknown } }[] };
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof body; }
    catch { throw new Error('Provider returned an invalid API response'); }
    const message = body?.choices?.[0]?.message;
    if (message?.refusal) throw new Error('The model refused the request');
    // Empty or non-text model content goes through the same strict validation and one correction.
    return typeof message?.content === 'string' ? message.content : '';
  } };
}
