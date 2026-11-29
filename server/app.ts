import type { IncomingMessage, ServerResponse } from 'node:http';
import { assertState, DEPTHS, isSolvable, type Difficulty } from '../src/engine/puzzle';
import type { Limits } from '../src/shared/types';
import { publicConfig } from './config';
import type { PuzzleService } from './service';
import { parseSolver } from './providers/manager';
class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length; if (size > 16384) throw new HttpError(413, 'JSON body must be under 16 KB');
    chunks.push(chunk);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON body'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Body must be an object');
  return value as Record<string, unknown>;
}
function difficulty(value: unknown): Difficulty {
  if (typeof value !== 'string' || !Object.hasOwn(DEPTHS, value)) throw new HttpError(400, 'Choose Easy, Hard, or Extremely hard');
  return value as Difficulty;
}
function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new HttpError(400, `${label} must be an integer between ${min} and ${max}`);
  return value;
}
function limits(value: unknown, service: PuzzleService): Limits {
  const defaults = publicConfig(service.config).limits;
  if (value === undefined) return defaults;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'limits must be an object');
  const input = value as Record<string, unknown>;
  return {
    maxMoves: integer(input.maxMoves ?? defaults.maxMoves, 1, defaults.maxMoves, 'maxMoves'),
    maxTimeMs: integer(input.maxTimeMs ?? defaults.maxTimeMs, 10, defaults.maxTimeMs, 'maxTimeMs'),
    delayMs: integer(input.delayMs ?? defaults.delayMs, 0, 3000, 'delayMs'),
  };
}
function guard(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Use application/json');
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Only same-origin requests are allowed');
  if (req.headers.origin) {
    let trusted = false;
    try { trusted = new URL(req.headers.origin).host === req.headers.host; } catch { /* rejected below */ }
    if (!trusted) throw new HttpError(403, 'Only same-origin requests are allowed');
  }
}
/** Same-origin JSON guards protect the local endpoint that spends model quota. */
export function createApi(service: PuzzleService, log: (line: string) => void = () => {}) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://local'), route = url.pathname;
    if (!route.startsWith('/api/')) { next(); return; }
    try {
      if (req.method === 'GET') {
        if (route === '/api/health') { json(res, 200, { ok: true }); return; }
        if (route === '/api/config') { json(res, 200, publicConfig(service.config)); return; }
        if (route === '/api/providers') { json(res, 200, await service.connections.list(url.searchParams.has('fresh'))); return; }
        const modelRoute = /^\/api\/providers\/([a-z-]+)\/models$/.exec(route);
        if (modelRoute) { json(res, 200, await service.connections.models(modelRoute[1])); return; }
        if (route === '/api/activity') { json(res, 200, { run: service.active && !service.active.finished ? service.active.snapshot() : null, benchmark: service.benchmark }); return; }
        if (route === '/api/runs') { json(res, 200, await service.store.list()); return; }
        const runRoute = /^\/api\/runs\/([^/]+)$/.exec(route);
        if (runRoute) {
          const run = service.active?.id === runRoute[1] ? service.active.snapshot() : await service.store.get(runRoute[1]);
          if (!run) throw new HttpError(404, 'Run not found');
          json(res, 200, run); return;
        }
        const benchmarkRoute = /^\/api\/benchmarks\/([^/]+)$/.exec(route);
        if (benchmarkRoute) {
          if (service.benchmark?.id !== benchmarkRoute[1]) throw new HttpError(404, 'Benchmark not found');
          json(res, 200, service.benchmark); return;
        }
      }
      if (req.method === 'POST') {
        guard(req); const input = await body(req);
        const setupRoute = /^\/api\/providers\/([a-z-]+)\/configure$/.exec(route);
        if (setupRoute) {
          if (service.busy) throw new HttpError(409, 'Stop the current run before changing connections');
          await service.connections.configure(setupRoute[1], input); json(res, 200, { ok: true }); return;
        }
        if (route === '/api/puzzles') { json(res, 201, service.puzzle(difficulty(input.difficulty))); return; }
        if (route === '/api/runs') {
          if (service.busy) throw new HttpError(409, 'A run or benchmark is already active');
          let state: number[], level: Difficulty, depth: number | null;
          if (typeof input.puzzleId === 'string') {
            const puzzle = service.puzzles.get(input.puzzleId);
            if (!puzzle) throw new HttpError(404, 'Puzzle expired. Start a new puzzle.');
            state = puzzle.state; level = puzzle.difficulty; depth = puzzle.scrambleDepth;
          } else {
            try { assertState(input.initialState); } catch (error) { throw new HttpError(400, (error as Error).message); }
            state = input.initialState; level = difficulty(input.difficulty); depth = null;
          }
          if (!isSolvable(state)) throw new HttpError(400, 'Puzzle is unsolvable');
          const run = await service.start(state, level, depth, limits(input.limits, service), parseSolver(input.solver));
          log(JSON.stringify({ event: 'run-start', id: run.id, provider: run.snapshot().provider, simulated: run.snapshot().simulated }));
          json(res, 201, run.snapshot()); return;
        }
        const control = /^\/api\/runs\/([^/]+)\/(pause|resume|stop)$/.exec(route);
        if (control) {
          if (service.active?.id !== control[1]) throw new HttpError(404, 'Active run not found');
          if (service.benchmark?.status === 'Running') throw new HttpError(409, 'Use the benchmark Stop control');
          if (control[2] === 'stop') { service.active.stop(); await service.active.done; }
          else if (control[2] === 'pause') service.active.pause();
          else service.active.resume();
          json(res, 200, service.active.snapshot()); return;
        }
        if (route === '/api/benchmarks') {
          if (service.busy) throw new HttpError(409, 'A run or benchmark is already active');
          const view = await service.startBenchmark(difficulty(input.difficulty), integer(input.count, 1, 20, 'count'), limits(input.limits, service), parseSolver(input.solver));
          json(res, 201, view); return;
        }
        const stopBenchmark = /^\/api\/benchmarks\/([^/]+)\/stop$/.exec(route);
        if (stopBenchmark) {
          if (service.benchmark?.id !== stopBenchmark[1]) throw new HttpError(404, 'Benchmark not found');
          await service.stopBenchmark(); json(res, 200, service.benchmark); return;
        }
      }
      throw new HttpError(404, 'API route not found');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 400;
      // Our boundary emits fixed setup/validation errors, never upstream response bodies or headers.
      if (!res.headersSent) json(res, status, { error: error instanceof Error ? error.message : 'Request failed' });
    }
  };
}
