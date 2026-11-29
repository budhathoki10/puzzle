import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderManager, parseSolver } from './providers/manager';
import { readConfig } from './config';
import { readCodexAccount } from './providers/codexAccount';
import { runCli } from './runCli';
vi.mock('./providers/codexAccount', () => ({ readCodexAccount: vi.fn(async () => ({ signedIn: true, plan: 'test', models: [{ id: 'available-model', label: 'Account model', isDefault: true }] })) }));
vi.mock('./runCli', () => ({ runCli: vi.fn(async () => ({ stdout: '{"loggedIn":true}', stderr: '', exitCode: 0 })) }));
let directory: string | null = null;
beforeEach(() => {
  vi.mocked(readCodexAccount).mockReset().mockResolvedValue({ signedIn: true, plan: 'test', models: [{ id: 'available-model', label: 'Account model', isDefault: true }] });
  vi.mocked(runCli).mockReset().mockResolvedValue({ stdout: '{"loggedIn":true}', stderr: '', exitCode: 0 });
  vi.stubGlobal('fetch', async () => Response.json({ data: [] }));
});
afterEach(async () => { vi.unstubAllGlobals(); vi.clearAllMocks(); if (directory && path.dirname(directory) === path.resolve(tmpdir()) && path.basename(directory).startsWith('puzzle-connection-test-')) await rm(directory, { recursive: true, force: true }); directory = null; });
async function manager() { directory = await mkdtemp(path.join(tmpdir(), 'puzzle-connection-test-')); return new ProviderManager(readConfig({}), path.join(directory, 'settings.json')); }
describe('UI provider connections', () => {
  it('detects signed-in CLI models without sending a model request', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: [] }));
    const instance = await manager(), connections = await instance.list();
    expect(connections.find(c => c.id === 'codex-cli')).toMatchObject({ ready: true, defaultModel: 'available-model', models: [{ id: 'available-model' }] });
    expect(connections.find(c => c.id === 'claude-cli')).toMatchObject({ ready: true, defaultModel: 'sonnet' });
    expect(vi.mocked(runCli).mock.calls.every(([request]) => request.args.join(' ') === 'auth status')).toBe(true);
    await instance.list(); expect(readCodexAccount).toHaveBeenCalledTimes(1);
    await instance.list(true); expect(readCodexAccount).toHaveBeenCalledTimes(2);
  });
  it('checks Codex again for every solve even when discovery is cached', async () => {
    const instance = await manager(), selection = { kind: 'llm' as const, provider: 'codex-cli', model: 'available-model' };
    await instance.list();
    await instance.selection(selection); await instance.selection(selection);
    expect(readCodexAccount).toHaveBeenCalledTimes(3);
    // Only the Claude discovery status command ran; no inference probe was sent.
    expect(vi.mocked(runCli).mock.calls.every(([request]) => request.args.join(' ') === 'auth status')).toBe(true);
  });
  it('rejects a previously available Codex account after sign-out', async () => {
    const instance = await manager(); await instance.list();
    vi.mocked(readCodexAccount).mockResolvedValueOnce({ signedIn: false, plan: null, models: [] });
    await expect(instance.selection({ kind: 'llm', provider: 'codex-cli', model: 'available-model' })).rejects.toThrow('Not signed in');
  });
  it('rejects a selected Codex model that disappeared from the current catalogue', async () => {
    const instance = await manager(); await instance.list();
    vi.mocked(readCodexAccount).mockResolvedValueOnce({ signedIn: true, plan: 'test', models: [{ id: 'different-model', label: 'Other', isDefault: true }] });
    await expect(instance.selection({ kind: 'llm', provider: 'codex-cli', model: 'available-model' })).rejects.toThrow('current model list');
  });
  it('does not fall back to cached Codex models when live verification fails', async () => {
    const instance = await manager(); await instance.list();
    vi.mocked(runCli).mockClear();
    vi.mocked(readCodexAccount).mockRejectedValueOnce(new Error('CLI missing or unsupported'));
    await expect(instance.selection({ kind: 'llm', provider: 'codex-cli', model: 'available-model' })).rejects.toThrow('could not verify');
    expect(runCli).not.toHaveBeenCalled();
  });
  it('checks again after a server-manager restart instead of trusting its predecessor', async () => {
    const instance = await manager(); await instance.selection({ kind: 'llm', provider: 'claude-cli', model: 'sonnet' });
    const restarted = new ProviderManager(readConfig({}), path.join(directory!, 'settings.json'));
    vi.mocked(runCli).mockRejectedValueOnce(new Error('Executable no longer exists'));
    await expect(restarted.selection({ kind: 'llm', provider: 'claude-cli', model: 'sonnet' })).rejects.toThrow('unavailable');
    expect(runCli).toHaveBeenCalledTimes(2);
  });
  it.each([
    { stdout: '{"loggedIn":false}', stderr: '', exitCode: 0 },
    { stdout: '{"loggedIn":true}', stderr: '', exitCode: 1 },
    { stdout: 'invalid status response', stderr: '', exitCode: 0 },
  ])('rejects stale Claude availability after a fresh status failure: %j', async response => {
    const instance = await manager(); await instance.list();
    vi.mocked(runCli).mockResolvedValueOnce(response);
    await expect(instance.selection({ kind: 'llm', provider: 'claude-cli', model: 'sonnet' })).rejects.toThrow(/login|unavailable/);
    expect(runCli).toHaveBeenCalledTimes(2);
  });
  it('accepts a newly signed-in Claude CLI despite an earlier unavailable discovery', async () => {
    const instance = await manager(); vi.mocked(runCli).mockRejectedValueOnce(new Error('Not installed'));
    expect((await instance.list()).find(connection => connection.id === 'claude-cli')?.ready).toBe(false);
    expect((await instance.selection({ kind: 'llm', provider: 'claude-cli', model: 'custom-model-id' })).config.model).toBe('custom-model-id');
    expect(runCli).toHaveBeenCalledTimes(2);
  });
  it('requires Ollama to remain reachable and still have the chosen model installed', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: [{ id: 'local-model' }] }));
    const instance = await manager(); await instance.list();
    vi.stubGlobal('fetch', async () => Response.json({ data: [{ id: 'other-model' }] }));
    await expect(instance.selection({ kind: 'llm', provider: 'ollama', model: 'local-model' })).rejects.toThrow('current model list');
    vi.stubGlobal('fetch', async () => { throw new Error('Offline'); });
    await expect(instance.selection({ kind: 'llm', provider: 'ollama', model: 'local-model' })).rejects.toThrow('not reachable');
  });
  it('saves UI keys locally but never exposes them in connection responses or solver metadata', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: [] })); const instance = await manager();
    await instance.configure('openrouter', { apiKey: 'synthetic-private-key', baseUrl: 'https://router.test/v1', outputFormat: 'json_object' });
    const infos = await instance.list(); expect(infos.find(c => c.id === 'openrouter')).toMatchObject({ ready: true, hasKey: true, outputFormat: 'json_object' });
    expect(JSON.stringify(infos)).not.toContain('synthetic-private-key');
    const selection = { kind: 'llm' as const, provider: 'openrouter', model: 'chosen/model' }, selected = await instance.selection(selection);
    expect(selected.config).toMatchObject({ apiKey: 'synthetic-private-key', model: 'chosen/model', baseUrl: 'https://router.test/v1', outputFormat: 'json_object' });
    expect(JSON.stringify(selection)).not.toContain('private-key'); expect(await readFile(path.join(directory!, 'settings.json'), 'utf8')).toContain('synthetic-private-key');
    const reloaded = new ProviderManager(readConfig({}), path.join(directory!, 'settings.json'));
    expect((await reloaded.selection(selection)).config.apiKey).toBe('synthetic-private-key');
    await reloaded.configure('openrouter', { removeKey: true }); expect((await reloaded.list(true)).find(c => c.id === 'openrouter')?.hasKey).toBe(false);
  });
  it('loads actual endpoint models and keeps auth server-side', async () => {
    const seen: RequestInit[] = []; vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { seen.push(init); return Response.json({ data: [{ id: 'vendor/model', name: 'Friendly model' }, { id: '--bad' }] }); });
    const instance = await manager(); await instance.configure('openrouter', { apiKey: 'unit-private' });
    expect(await instance.models('openrouter')).toEqual([{ id: 'vendor/model', label: 'Friendly model' }]);
    expect(seen[0].headers).toMatchObject({ Authorization: 'Bearer unit-private' });
  });
  it('does not echo upstream errors that could contain credentials', async () => {
    vi.stubGlobal('fetch', async () => new Response('sensitive-key', { status: 401 })); const instance = await manager();
    await expect(instance.models('openrouter')).rejects.toThrow('HTTP 401');
  });
  it('rejects invalid input before saving any settings', async () => {
    const instance = await manager();
    await expect(instance.configure('codex-cli', { apiKey: 'x' })).rejects.toThrow('CLI sign-in');
    await expect(instance.configure('openrouter', { apiKey: 'bad\nkey' })).rejects.toThrow('Invalid');
    await expect(instance.configure('openrouter', { baseUrl: 'https://user:secret@example.com' })).rejects.toThrow('credentials');
    await expect(instance.configure('openrouter', { outputFormat: 'xml' })).rejects.toThrow('format');
  });
  it('validates solver kinds, model IDs, effort and timeouts', () => {
    expect(parseSolver({ kind: 'search', algorithm: 'bfs' })).toEqual({ kind: 'search', algorithm: 'bfs' });
    expect(parseSolver({ kind: 'llm', provider: 'codex-cli', model: 'model-a', effort: 'low' })).toMatchObject({ model: 'model-a', effort: 'low' });
    for (const value of [{ kind: 'search', algorithm: 'unknown' }, { kind: 'llm', provider: 'unknown', model: 'x' }, { kind: 'llm', provider: 'codex-cli', model: '--flag' }, { kind: 'llm', provider: 'codex-cli', model: 'x', timeoutMs: -1 }, { kind: 'llm', provider: 'codex-cli', model: 'x', effort: 'shell' }]) expect(() => parseSolver(value)).toThrow();
  });
});
