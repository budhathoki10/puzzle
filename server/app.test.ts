import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from './app';
import { readConfig } from './config';
import { createMockProvider } from './providers/mock';
import type { ProviderAdapter } from './providers/types';
import { PuzzleService } from './service';
import { RunStore } from './store';
import type { BenchmarkView, RunRecord } from '../src/shared/types';
const ONE = [1, 2, 3, 4, 5, 6, 7, 0, 8];
let server: Server | undefined, service: PuzzleService | undefined, directory: string | undefined;
async function fixture(provider: ProviderAdapter = createMockProvider(0)) {
  directory = await mkdtemp(path.join(tmpdir(), '8-puzzle-test-'));
  const config = readConfig({ MOCK_LATENCY_MS: '0', MOVE_DELAY_MS: '0', MAX_AI_TIME_MS: '1000' });
  service = new PuzzleService(config, provider, new RunStore(directory));
  const handle = createApi(service);
  server = createServer((req, res) => { void handle(req, res, () => res.writeHead(404).end()); });
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (route: string, value: unknown, extra: Record<string, string> = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(value) });
  return { base, post, service, directory };
}
afterEach(async () => {
  await service?.shutdown(); if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
  if (directory) await rm(directory, { recursive: true, force: true });
  server = undefined; service = undefined; directory = undefined;
  vi.restoreAllMocks();
});
describe('HTTP application and local records', () => {
  it('generates a solvable puzzle and starts a server-authoritative run', async () => {
    const f = await fixture();
    const puzzleResponse = await f.post('/api/puzzles', { difficulty: 'easy' }); expect(puzzleResponse.status).toBe(201);
    const puzzle = await puzzleResponse.json(); expect(puzzle.scrambleDepth).toBeGreaterThanOrEqual(5); expect(puzzle).not.toHaveProperty('scrambleMoves');
    const response = await f.post('/api/runs', { puzzleId: puzzle.id, limits: { maxMoves: 1 } }); expect(response.status).toBe(201);
    const run = await response.json(); await f.service.active!.done;
    expect(f.service.active!.snapshot().initialState).toEqual(puzzle.state);
    expect((await fetch(`${f.base}/api/runs/${run.id}`)).status).toBe(200);
  });
  it('persists JSON, reloads records after a restart, and rejects tampered replays', async () => {
    const f = await fixture(), response = await f.post('/api/runs', { initialState: ONE, difficulty: 'easy' });
    const initial = await response.json() as RunRecord; await f.service.active!.done;
    const record = await new RunStore(f.directory).get(initial.id); expect(record).toMatchObject({ status: 'Solved', state: [1, 2, 3, 4, 5, 6, 7, 8, 0], simulated: true });
    expect(await readdir(f.directory)).toEqual([`${initial.id}.json`]);
    expect((await (await fetch(`${f.base}/api/runs`)).json()).length).toBe(1);
    record!.moves[0].after = ONE; await writeFile(path.join(f.directory, `${initial.id}.json`), JSON.stringify(record));
    expect(await f.service.store.get(initial.id)).toBeNull(); expect(await f.service.store.get('../.env')).toBeNull();
  });
  it('skips records with corrupt measurement metadata rather than crashing history', async () => {
    const f = await fixture();
    await f.post('/api/runs', { initialState: ONE, difficulty: 'easy' }); await f.service.active!.done;
    const run = structuredClone(f.service.active!.snapshot()); run.metrics.modelCalls = 99;
    await writeFile(path.join(f.directory, `${run.id}.json`), JSON.stringify(run));
    expect(await f.service.store.get(run.id)).toBeNull(); expect(await f.service.store.list()).toEqual([]);
  });
  it.each([
    ['/api/puzzles', { difficulty: '__proto__' }], ['/api/runs', { initialState: [1, 2], difficulty: 'easy' }],
    ['/api/runs', { initialState: [1, 2, 3, 4, 5, 6, 8, 7, 0], difficulty: 'easy' }],
    ['/api/runs', { initialState: ONE, difficulty: 'easy', limits: { maxMoves: 999999 } }],
    ['/api/benchmarks', { difficulty: 'easy', count: 0 }], ['/api/benchmarks', { difficulty: 'easy', count: 21 }],
  ])('rejects invalid API input at %s', async (route, input) => {
    const f = await fixture(); expect((await f.post(route as string, input)).status).toBe(400);
  });
  it('guards same-origin JSON requests that spend quota', async () => {
    const f = await fixture(); expect((await f.post('/api/runs', {}, { Origin: 'https://attacker.example' })).status).toBe(403);
    expect((await fetch(f.base + '/api/runs', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status).toBe(415);
  });
  it('prevents concurrent starts, supports pause/resume, and cancels through Stop', async () => {
    const f = await fixture({ generate: () => new Promise(() => {}) });
    const response = await f.post('/api/runs', { initialState: ONE, difficulty: 'easy' }); const run = await response.json() as RunRecord;
    expect((await f.post('/api/runs', { initialState: ONE, difficulty: 'easy' })).status).toBe(409);
    expect((await (await f.post(`/api/runs/${run.id}/pause`, {})).json()).status).toBe('Paused');
    expect((await f.post(`/api/runs/${run.id}/resume`, {})).status).toBe(200);
    expect((await (await f.post(`/api/runs/${run.id}/stop`, {})).json()).status).toBe('Stopped');
    const activity = await (await fetch(f.base + '/api/activity')).json(); expect(activity.run).toBeNull();
  });
  it('runs sequential benchmarks and computes the whole-batch summary', async () => {
    let inflight = 0, max = 0, calls = 0;
    const f = await fixture({ generate: async request => {
      inflight++; max = Math.max(max, inflight); calls++;
      await new Promise(resolve => setTimeout(resolve, 2)); inflight--;
      return JSON.stringify({ move: request.context.legalMoves[0], reason: 'Test provider' });
    } });
    const response = await f.post('/api/benchmarks', { difficulty: 'easy', count: 3, limits: { maxMoves: 1 } });
    const view = await response.json() as BenchmarkView;
    expect((await f.post('/api/benchmarks', { difficulty: 'easy', count: 1 })).status).toBe(409);
    while (f.service.benchmark?.status === 'Running') await new Promise(resolve => setTimeout(resolve, 3));
    const final = await (await fetch(f.base + `/api/benchmarks/${view.id}`)).json() as BenchmarkView;
    expect(final).toMatchObject({ status: 'Completed', summary: { attempted: 3, averageCalls: 1, averageMoves: 1 } });
    expect(max).toBe(1); expect(calls).toBe(3); expect(await f.service.store.list()).toHaveLength(3);
  });
  it('stops a benchmark without launching the remaining puzzles', async () => {
    const f = await fixture({ generate: () => new Promise(() => {}) });
    const initial = await (await f.post('/api/benchmarks', { difficulty: 'easy', count: 5 })).json() as BenchmarkView;
    const final = await (await f.post(`/api/benchmarks/${initial.id}/stop`, {})).json() as BenchmarkView;
    expect(final.status).toBe('Stopped'); expect(final.runs).toHaveLength(1); expect(final.runs[0].status).toBe('Stopped');
  });
  it('halts a batch on a provider error instead of repeating billable failures', async () => {
    const f = await fixture({ generate: async () => { throw new Error('Provider HTTP 429'); } });
    const initial = await (await f.post('/api/benchmarks', { difficulty: 'easy', count: 5 })).json() as BenchmarkView;
    while (f.service.benchmark?.status === 'Running') await new Promise(resolve => setTimeout(resolve, 2));
    const final = await (await fetch(f.base + `/api/benchmarks/${initial.id}`)).json() as BenchmarkView;
    expect(final.status).toBe('Failed'); expect(final.runs).toHaveLength(1);
  });
  it('returns an actionable availability error without starting a run or falling back', async () => {
    const generate = vi.fn(async () => '{"move":"RIGHT","reason":"Fixture"}');
    const f = await fixture({ generate });
    vi.spyOn(f.service.connections, 'selection').mockRejectedValue(new Error('Claude CLI is unavailable. Install/sign in to Claude, or use an API provider.'));
    const response = await f.post('/api/runs', { initialState: ONE, difficulty: 'easy', solver: { kind: 'llm', provider: 'claude-cli', model: 'sonnet' } });
    expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ error: expect.stringContaining('unavailable') });
    expect(f.service.active).toBeNull(); expect(f.service.busy).toBe(false);
    expect(generate).not.toHaveBeenCalled(); expect(await f.service.store.list()).toEqual([]);
  });
  it('rechecks availability for each benchmark puzzle and stops when a CLI disappears', async () => {
    const f = await fixture(), generate = vi.fn(async (request: Parameters<ProviderAdapter['generate']>[0]) => JSON.stringify({ move: request.context.legalMoves[0], reason: 'Test fixture' }));
    const check = vi.spyOn(f.service.connections, 'selection')
      .mockResolvedValueOnce({ config: { ...f.service.config, provider: 'claude-cli', model: 'sonnet' }, provider: { generate } })
      .mockRejectedValueOnce(new Error('Claude CLI is unavailable. Check connections.'));
    await f.post('/api/benchmarks', { difficulty: 'easy', count: 3, limits: { maxMoves: 1 }, solver: { kind: 'llm', provider: 'claude-cli', model: 'sonnet' } });
    await vi.waitFor(() => expect(f.service.benchmark?.status).toBe('Failed'));
    expect(check).toHaveBeenCalledTimes(2); expect(generate).toHaveBeenCalledTimes(1);
    expect(f.service.benchmark).toMatchObject({ error: 'Claude CLI is unavailable. Check connections.', currentRunId: null, summary: { attempted: 1 } });
    expect(await f.service.store.list()).toHaveLength(1);
  });
  it('does not launch another puzzle if Stop arrives during its availability check', async () => {
    const f = await fixture(), generate = vi.fn(async (request: Parameters<ProviderAdapter['generate']>[0]) => JSON.stringify({ move: request.context.legalMoves[0], reason: 'Test fixture' }));
    const selected = { config: { ...f.service.config, provider: 'claude-cli', model: 'sonnet' }, provider: { generate } };
    let release!: (value: typeof selected) => void;
    const check = vi.spyOn(f.service.connections, 'selection').mockResolvedValueOnce(selected).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await f.post('/api/benchmarks', { difficulty: 'easy', count: 3, limits: { maxMoves: 1 }, solver: { kind: 'llm', provider: 'claude-cli', model: 'sonnet' } });
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    const stopping = f.service.stopBenchmark(); release(selected); await stopping;
    expect(f.service.benchmark).toMatchObject({ status: 'Stopped', currentRunId: null });
    expect(generate).toHaveBeenCalledTimes(1); expect(f.service.benchmark!.runs).toHaveLength(1);
  });
});
