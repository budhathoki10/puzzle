import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { ConnectionInfo, ModelOption, SolverSelection } from '../../src/shared/types';
import type { ServerConfig } from '../config';
import { runCli } from '../runCli';
import { readCodexAccount } from './codexAccount';
import { createProvider } from './registry';
import type { ProviderAdapter } from './types';

const BASES: Record<string, string> = { openrouter: 'https://openrouter.ai/api/v1', openai: 'https://api.openai.com/v1', ollama: 'http://127.0.0.1:11434/v1', 'openai-compatible': 'http://127.0.0.1:1234/v1' };
const LABELS: Record<string, string> = { 'codex-cli': 'Codex CLI', 'claude-cli': 'Claude Code', ollama: 'Ollama', openrouter: 'OpenRouter', openai: 'OpenAI API', 'openai-compatible': 'Custom API', mock: 'Simulation (testing)' };
export const validModel = (model: unknown): model is string => typeof model === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./:@+-]{0,149}$/.test(model);
export function parseSolver(value: unknown): SolverSelection | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object') throw new Error('Choose a valid solver');
  const input = value as Record<string, unknown>;
  if (input.kind === 'search' && ['bfs', 'dfs', 'astar', 'greedy'].includes(String(input.algorithm))) return { kind: 'search', algorithm: input.algorithm as 'bfs' | 'dfs' | 'astar' | 'greedy' };
  if (input.kind !== 'llm' || typeof input.provider !== 'string' || !Object.hasOwn(LABELS, input.provider) || !validModel(input.model)) throw new Error('Choose a provider and valid model ID');
  if (input.effort !== undefined && !['default', 'low', 'medium', 'high'].includes(String(input.effort))) throw new Error('Invalid model effort');
  if (input.timeoutMs !== undefined && (typeof input.timeoutMs !== 'number' || !Number.isInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 300000)) throw new Error('Request timeout must be between 1 and 300 seconds');
  return { kind: 'llm', provider: input.provider, model: input.model, ...(input.effort ? { effort: input.effort as string } : {}), ...(input.timeoutMs ? { timeoutMs: input.timeoutMs as number } : {}) };
}
interface Settings { apiKey?: string; baseUrl?: string; outputFormat?: ServerConfig['outputFormat'] }
export class ProviderManager {
  private saved: Record<string, Settings> = {};
  private loaded: Promise<void>;
  private cache: { at: number; promise: Promise<ConnectionInfo[]> } | null = null;
  private saving = false;
  constructor(private config: ServerConfig, private file = path.resolve('.local/provider-settings.json')) {
    this.loaded = readFile(file, 'utf8').then(text => {
      const parsed = JSON.parse(text) as Record<string, Settings>;
      for (const [id, settings] of Object.entries(parsed)) if (Object.hasOwn(BASES, id) && settings && typeof settings === 'object') {
        this.saved[id] = { ...(typeof settings.apiKey === 'string' ? { apiKey: settings.apiKey } : {}), ...(typeof settings.baseUrl === 'string' ? { baseUrl: settings.baseUrl } : {}), ...(['json_schema', 'json_object', 'none'].includes(settings.outputFormat ?? '') ? { outputFormat: settings.outputFormat } : {}) };
      }
    }).catch(() => {});
  }
  private configured(id: string): ServerConfig {
    const settings = this.saved[id] ?? {}, same = id === this.config.provider;
    return { ...this.config, provider: id, apiKey: settings.apiKey ?? (same ? this.config.apiKey : ''), baseUrl: settings.baseUrl ?? (same ? this.config.baseUrl : BASES[id] ?? this.config.baseUrl), outputFormat: settings.outputFormat ?? this.config.outputFormat };
  }
  async configure(id: string, value: Record<string, unknown>) {
    await this.loaded;
    if (this.saving) throw new Error('Another connection save is in progress. Try again.');
    this.saving = true;
    try {
    if (!Object.hasOwn(BASES, id)) throw new Error('This connection uses CLI sign-in, not an API key');
    if (value.apiKey !== undefined && (typeof value.apiKey !== 'string' || value.apiKey.length > 1024 || [...value.apiKey].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))) throw new Error('Invalid API key');
    let baseUrl = this.configured(id).baseUrl;
    if (value.baseUrl !== undefined) {
      if (typeof value.baseUrl !== 'string' || value.baseUrl.length > 300) throw new Error('Invalid endpoint URL');
      let url: URL; try { url = new URL(value.baseUrl); } catch { throw new Error('Enter an HTTP(S) endpoint URL'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Endpoint must be HTTP(S), without embedded credentials or query parameters');
      baseUrl = value.baseUrl.replace(/\/+$/, '');
    }
    if (value.outputFormat !== undefined && !['json_schema', 'json_object', 'none'].includes(String(value.outputFormat))) throw new Error('Invalid response format');
    const next = { ...this.saved, [id]: { baseUrl, outputFormat: (value.outputFormat ?? this.configured(id).outputFormat) as ServerConfig['outputFormat'], apiKey: value.removeKey === true ? '' : typeof value.apiKey === 'string' && value.apiKey ? value.apiKey : this.configured(id).apiKey } };
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(next), { mode: 0o600 }); await rename(`${this.file}.tmp`, this.file);
    this.saved = next; this.cache = null;
    } finally { this.saving = false; }
  }
  async selection(selection: SolverSelection): Promise<{ config: ServerConfig; provider: ProviderAdapter }> {
    await this.loaded;
    if (selection.kind === 'search') return { config: { ...this.config, provider: 'search', model: selection.algorithm, apiKey: '' }, provider: createProvider({ ...this.config, provider: 'mock' }) };
    const config = { ...this.configured(selection.provider), model: selection.model, effort: selection.effort, timeoutMs: selection.timeoutMs ?? (selection.provider.endsWith('-cli') ? Math.max(60000, this.config.timeoutMs) : this.config.timeoutMs) };
    if (['codex-cli', 'claude-cli', 'ollama'].includes(config.provider)) {
      // A remembered UI choice or cached discovery result never authorizes a new run.
      // Probe the selected connection again, without billable inference or a cache fallback.
      const connection = await this.info(config.provider, true);
      this.cache = null;
      if (!connection.ready) throw new Error(connection.detail);
      if (config.provider !== 'claude-cli' && !connection.models.some(model => model.id === config.model)) {
        throw new Error(`The selected ${connection.label} model is not in its current model list. Check connections and choose an available model.`);
      }
      // Claude has no account-specific model-list command. Its selected alias or explicit
      // model ID is checked by the first real, measured move request, never a hidden probe.
    }
    if (['openrouter', 'openai'].includes(config.provider) && !config.apiKey) throw new Error('Add an API key using Set up connection first');
    return { config, provider: createProvider(config) };
  }
  async list(fresh = false): Promise<ConnectionInfo[]> {
    await this.loaded;
    if (fresh || !this.cache || Date.now() - this.cache.at > 30000) this.cache = { at: Date.now(), promise: Promise.all(Object.keys(LABELS).map(id => this.info(id))) };
    return this.cache.promise;
  }
  private async info(id: string, liveOnly = false): Promise<ConnectionInfo> {
    const config = this.configured(id);
    const base: ConnectionInfo = { id, label: LABELS[id], ready: false, detail: '', models: [], defaultModel: '', api: Object.hasOwn(BASES, id), hasKey: !!config.apiKey, ...(Object.hasOwn(BASES, id) ? { baseUrl: config.baseUrl, outputFormat: config.outputFormat } : {}) };
    if (id === 'mock') return { ...base, ready: true, detail: 'Simulated heuristic. Not a real LLM.', models: [{ id: 'simulated-greedy', label: 'Simulated greedy' }], defaultModel: 'simulated-greedy' };
    if (id === 'codex-cli') {
      try {
        const account = await readCodexAccount(process.env.CODEX_BIN || 'codex', 10000);
        return { ...base, ready: account.signedIn, models: account.models, defaultModel: account.models.find(model => model.isDefault)?.id ?? account.models[0]?.id ?? '', detail: account.signedIn ? 'Signed in locally. Uses your Codex account.' : 'Not signed in. Run codex login, or choose an API provider.' };
      } catch {
        if (liveOnly) return { ...base, detail: 'Codex CLI could not verify its current sign-in and model list. Install/update Codex and sign in, then Check connections, or use an API provider.' };
        try {
          const result = await runCli({ command: process.env.CODEX_BIN || 'codex', args: ['login', 'status'], timeoutMs: 5000 });
          const ready = result.exitCode === 0 && /logged in/i.test(result.stdout + result.stderr) && !/not logged in/i.test(result.stdout + result.stderr);
          const cached = JSON.parse(await readFile(path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'models_cache.json'), 'utf8')) as { models?: { slug?: string; display_name?: string; visibility?: string }[] };
          const models = (cached.models ?? []).filter(m => m.slug && m.visibility === 'list').map(m => ({ id: m.slug!, label: m.display_name ?? m.slug! }));
          return { ...base, ready, models, defaultModel: models[0]?.id ?? '', detail: ready ? 'Sign-in detected; cached models shown. Update Codex to verify models before solving.' : 'Run codex login, then Check connections, or use an API provider.' };
        } catch { return { ...base, detail: 'Codex CLI is unavailable. Install/sign in to Codex, or use an API provider.' }; }
      }
    }
    if (id === 'claude-cli') {
      const models = [{ id: 'sonnet', label: 'Claude Sonnet' }, { id: 'opus', label: 'Claude Opus' }, { id: 'haiku', label: 'Claude Haiku' }];
      try {
        const result = await runCli({ command: process.env.CLAUDE_BIN || 'claude', args: ['auth', 'status'], timeoutMs: 5000 });
        if (result.exitCode !== 0) return { ...base, models, defaultModel: 'sonnet', detail: 'Claude CLI is unavailable or not signed in. Install/sign in to Claude, then Check connections, or use an API provider.' };
        const signed = (JSON.parse(result.stdout) as { loggedIn?: boolean }).loggedIn === true;
        return { ...base, ready: signed, models, defaultModel: 'sonnet', detail: signed ? 'Signed in locally. Model access is checked on the first measured move.' : 'Run claude auth login, then Check connections, or select an API provider.' };
      } catch { return { ...base, models, defaultModel: 'sonnet', detail: 'Claude CLI is unavailable. Install/sign in to Claude, or use an API provider.' }; }
    }
    if (id === 'ollama') {
      try { const models = await this.models(id); return { ...base, ready: models.length > 0, models, defaultModel: models[0]?.id ?? '', detail: models.length ? 'Connected to local Ollama.' : 'Ollama is running but no models are installed.' }; }
      catch { return { ...base, detail: 'Ollama is not reachable. Start it, or change its endpoint in Set up connection.' }; }
    }
    return { ...base, ready: !!config.apiKey || id === 'openai-compatible', detail: config.apiKey ? 'API key saved on this computer.' : id === 'openai-compatible' ? 'Set your endpoint and load its models.' : 'Add your API key using Set up connection.', defaultModel: this.config.provider === id ? this.config.model : '' };
  }
  async models(id: string): Promise<ModelOption[]> {
    await this.loaded;
    if (!Object.hasOwn(LABELS, id)) throw new Error('Unknown AI provider');
    if (!Object.hasOwn(BASES, id)) return (await this.list()).find(info => info.id === id)?.models ?? [];
    const config = this.configured(id);
    let response: Response;
    try { response = await fetch(`${config.baseUrl}/models`, { headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}, signal: AbortSignal.timeout(id === 'ollama' ? 1800 : 10000) }); }
    catch { throw new Error('Could not reach the model catalogue. Check the connection URL and network.'); }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Model catalogue HTTP ${response.status}. Check the key and endpoint.`); }
    let body: { data?: { id?: string; name?: string }[] };
    try { body = await response.json() as typeof body; } catch { throw new Error('Model catalogue returned invalid JSON'); }
    if (!body || typeof body !== 'object') throw new Error('Model catalogue returned an invalid response');
    return (Array.isArray(body.data) ? body.data : []).filter(m => m && typeof m === 'object' && validModel(m.id)).slice(0, 3000).map(m => ({ id: m.id!, label: typeof m.name === 'string' ? m.name.slice(0, 200) : m.id! }));
  }
}
