import type { ConfigInfo } from '../src/shared/types';
export interface ServerConfig {
  provider: string; model: string; apiKey: string; baseUrl: string;
  outputFormat: 'json_schema' | 'json_object' | 'none'; timeoutMs: number;
  maxMoves: number; maxTimeMs: number; delayMs: number; maxStateVisits: number; mockLatencyMs: number;
  effort?: string;
}
export function readConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name]);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
    return value;
  };
  const provider = env.AI_PROVIDER || 'mock';
  if (!['mock', 'openai', 'openrouter', 'ollama', 'openai-compatible'].includes(provider)) throw new Error('Unsupported AI_PROVIDER. See .env.example.');
  const outputFormat = env.AI_OUTPUT_FORMAT || 'json_schema';
  if (!['json_schema', 'json_object', 'none'].includes(outputFormat)) throw new Error('Invalid AI_OUTPUT_FORMAT');
  const baseUrl = env.AI_BASE_URL || (provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1');
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('AI_BASE_URL must be an HTTP(S) endpoint without credentials, query, or fragment');
  return {
    provider, model: env.AI_MODEL || (provider === 'mock' ? 'simulated-greedy' : ''),
    apiKey: env.AI_API_KEY || (provider === 'openrouter' ? env.OPENROUTER_API_KEY : env.OPENAI_API_KEY) || '',
    baseUrl: baseUrl.replace(/\/+$/, ''), outputFormat: outputFormat as ServerConfig['outputFormat'],
    timeoutMs: integer('AI_TIMEOUT_MS', 30000, 10, 300000), maxMoves: integer('MAX_AI_MOVES', 200, 1, 2000),
    maxTimeMs: integer('MAX_AI_TIME_MS', 180000, 10, 3600000), delayMs: integer('MOVE_DELAY_MS', 500, 0, 3000),
    maxStateVisits: integer('MAX_STATE_VISITS', 3, 2, 20), mockLatencyMs: integer('MOCK_LATENCY_MS', 100, 0, 10000),
  };
}
export function publicConfig(config: ServerConfig): ConfigInfo {
  const simulated = config.provider === 'mock';
  const ready = simulated || !!config.model && (!!config.apiKey || config.provider === 'ollama' || config.provider === 'openai-compatible');
  return {
    provider: {
      provider: config.provider, model: config.model, simulated, ready,
      detail: simulated ? 'Simulated heuristic. These results do not measure a language model.' : ready ? 'Configured on the server. Availability is checked on the first request.' : 'Choose your model and set up its connection in the UI.',
    },
    limits: { maxMoves: config.maxMoves, maxTimeMs: config.maxTimeMs, delayMs: config.delayMs },
    timeoutMs: config.timeoutMs, maxStateVisits: config.maxStateVisits,
  };
}
