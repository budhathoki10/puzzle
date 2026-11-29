import { describe, expect, it } from 'vitest';
import { GOAL, type State } from '../src/engine/puzzle';
import { verifyReplay } from '../src/engine/replay';
import { calculateMetrics, summarize } from '../src/shared/stats';
import type { Limits } from '../src/shared/types';
import { readConfig } from './config';
import { parseDecision } from './protocol';
import type { GenerateRequest, ProviderAdapter } from './providers/types';
import { PuzzleRun } from './runner';
const ONE = [1, 2, 3, 4, 5, 6, 7, 0, 8], HARD = [8, 6, 7, 2, 5, 4, 3, 0, 1];
const config = readConfig({ MOCK_LATENCY_MS: '0' }), limits: Limits = { maxMoves: 200, maxTimeMs: 5000, delayMs: 0 };
const reply = (move: string, reason = 'Place tile 8 at the goal.') => JSON.stringify({ move, reason });
function makeRun(generate: ProviderAdapter['generate'], state: State = ONE, options: Partial<Limits> = {}) {
  return new PuzzleRun(state, 'easy', null, config, { generate }, { ...limits, ...options });
}
describe('strict model output', () => {
  it.each(['no JSON', '```json\n{"move":"RIGHT","reason":"ok"}\n```', 'null', '[]', '{"move":"RIGHT"}', '{"move":"RIGHT","reason":"ok","extra":1}', '{"move":"JUMP","reason":"ok"}', '{"move":"RIGHT","reason":5}', '{"move":"RIGHT","reason":""}', reply('RIGHT', 'x'.repeat(301))])('rejects %s', value => {
    expect(() => parseDecision(value, ['UP', 'RIGHT'])).toThrow();
  });
  it('rejects a valid direction outside the legal list', () => expect(() => parseDecision(reply('LEFT'), ['UP', 'RIGHT'])).toThrow('illegal'));
  it('accepts exactly one legal decision', () => expect(parseDecision(reply('RIGHT'), ['UP', 'RIGHT'])).toEqual({ move: 'RIGHT', reason: 'Place tile 8 at the goal.' }));
});
describe('server AI loop', () => {
  it('finishes a zero-move puzzle without a call, with 100% efficiency', async () => {
    const run = makeRun(async () => { throw new Error('must not call'); }, GOAL); await run.start();
    expect(run.snapshot()).toMatchObject({ status: 'Solved', metrics: { aiMoves: 0, modelCalls: 0, durationMs: 0, efficiency: 100, extraMoves: 0 } });
  });
  it('solves the one-move case and records only the short visible reason', async () => {
    const contexts: GenerateRequest[] = [], run = makeRun(async request => { contexts.push(request); return reply('RIGHT'); });
    await run.start(); const result = run.snapshot();
    expect(result).toMatchObject({ status: 'Solved', state: GOAL, metrics: { aiMoves: 1, modelCalls: 1, efficiency: 100, initialManhattan: 1, finalManhattan: 0 } });
    expect(result.moves[0]).toMatchObject({ before: ONE, after: GOAL, manhattanBefore: 1, manhattanAfter: 0 });
    expect(contexts[0].context).toMatchObject({ currentState: ONE, goalState: GOAL, previousMove: null, moveNumber: 1, recentStateHistory: [ONE] });
    expect(contexts[0].prompt).not.toMatch(/astar|optimalMoves|scramble/i);
    expect(verifyReplay(result)).toEqual([ONE, GOAL]);
  });
  it.each(['not json', reply('DOWN')])('corrects a rejected response exactly once: %s', async bad => {
    const prompts: string[] = [];
    const run = makeRun(async request => { prompts.push(request.prompt); return prompts.length === 1 ? bad : reply('RIGHT'); });
    await run.start(); expect(run.snapshot()).toMatchObject({ status: 'Solved', metrics: { invalidResponses: 1, modelCalls: 2, aiMoves: 1 } });
    expect(prompts[1]).toContain('previous reply was rejected'); expect(prompts[1]).toContain('Valid moves: UP, LEFT, RIGHT');
    expect(run.snapshot().calls.map(call => call.outcome)).toEqual(['invalid', 'valid']);
  });
  it('stops after the failed correction and never substitutes a move', async () => {
    const run = makeRun(async () => 'malformed'); await run.start();
    expect(run.snapshot()).toMatchObject({ status: 'Failed', state: ONE, metrics: { invalidResponses: 2, modelCalls: 2, aiMoves: 0, efficiency: null } });
  });
  it('terminates at the maximum number of moves', async () => {
    const run = makeRun(async request => reply(request.context.legalMoves[0]), HARD, { maxMoves: 1 }); await run.start();
    expect(run.snapshot()).toMatchObject({ status: 'Failed', detail: 'Maximum move limit reached', metrics: { aiMoves: 1, modelCalls: 1 } });
  });
  it('ends the timer at the move limit without an extra viewing delay', async () => {
    let clock = 0;
    const run = new PuzzleRun(ONE, 'easy', null, config, { generate: async () => { clock += 10; return reply('LEFT'); } },
      { ...limits, maxMoves: 1, delayMs: 1000 }, { now: () => clock, sleep: async () => { throw new Error('Must not delay after the run ends'); } });
    await run.start(); expect(run.snapshot()).toMatchObject({ detail: 'Maximum move limit reached', metrics: { durationMs: 10, aiMoves: 1 } });
  });
  it('detects repeated states and terminates a longer cycle', async () => {
    const cycle = ['UP', 'LEFT', 'DOWN', 'RIGHT']; let calls = 0;
    const run = makeRun(async () => reply(cycle[calls++ % 4]), HARD); await run.start();
    expect(run.snapshot().detail).toContain('Loop detected'); expect(run.snapshot().metrics.repeatedStates).toBeGreaterThan(0);
    expect(run.snapshot().metrics.uniqueStates).toBe(12); expect(run.snapshot().moves).toHaveLength(24);
  });
  it('blocks immediate reversals in subsequent prompts', async () => {
    const legal: string[][] = [];
    const run = makeRun(async request => { legal.push(request.context.legalMoves); return reply(legal.length === 1 ? 'LEFT' : 'RIGHT'); }, ONE);
    await run.start(); expect(legal[1]).not.toContain('RIGHT'); expect(run.snapshot().metrics.aiMoves).toBe(1);
    expect(run.snapshot().metrics.invalidResponses).toBe(2);
  });
  it('stops on a provider error without spending a correction call', async () => {
    const run = makeRun(async () => { throw new Error('Provider HTTP 401'); }); await run.start();
    expect(run.snapshot()).toMatchObject({ status: 'Failed', detail: 'Provider HTTP 401', metrics: { modelCalls: 1, invalidResponses: 0 } });
  });
  it('records request timeouts even if the provider ignores cancellation', async () => {
    const run = new PuzzleRun(ONE, 'easy', null, { ...config, timeoutMs: 15 }, { generate: () => new Promise(() => {}) }, limits);
    await run.start(); expect(run.snapshot()).toMatchObject({ status: 'Timed out', metrics: { modelCalls: 1, aiMoves: 0 } });
  });
  it('enforces the wall-clock deadline while waiting for a response', async () => {
    const run = makeRun(() => new Promise(() => {}), ONE, { maxTimeMs: 15 }); await run.start();
    expect(run.snapshot()).toMatchObject({ status: 'Timed out', detail: 'Maximum wall-clock time reached', metrics: { aiMoves: 0 } });
  });
  it('Stop cancels in-flight work and discards late replies', async () => {
    let resolve!: (text: string) => void;
    const run = makeRun(() => new Promise(r => { resolve = r; }));
    const done = run.start(); await new Promise(r => setTimeout(r, 1)); run.stop(); await done;
    resolve(reply('RIGHT')); await Promise.resolve();
    expect(run.snapshot()).toMatchObject({ status: 'Stopped', state: ONE, metrics: { aiMoves: 0, modelCalls: 1 } });
  });
  it('holds an in-flight decision until Resume', async () => {
    let resolve!: (text: string) => void;
    const run = makeRun(() => new Promise(r => { resolve = r; })); const done = run.start();
    await new Promise(r => setTimeout(r, 1)); run.pause(); resolve(reply('RIGHT'));
    await new Promise(r => setTimeout(r, 5)); expect(run.snapshot()).toMatchObject({ status: 'Paused', state: ONE });
    run.resume(); await done; expect(run.snapshot().status).toBe('Solved'); expect(run.snapshot().metrics.modelCalls).toBe(1);
  });
  it('deadline also applies while paused', async () => {
    let resolve!: (text: string) => void;
    const run = makeRun(() => new Promise(r => { resolve = r; }), ONE, { maxTimeMs: 20 }); const done = run.start();
    await new Promise(r => setTimeout(r, 1)); run.pause(); resolve(reply('RIGHT'));
    await done; expect(run.snapshot().status).toBe('Timed out');
  });
  it('counts latency per call and viewing delay in wall-clock time; freezes the final duration', async () => {
    let clock = 100, calls = 0;
    const run = new PuzzleRun([1, 2, 3, 4, 5, 6, 0, 7, 8], 'easy', null, config,
      { generate: async () => { clock += ++calls === 1 ? 10 : 30; return reply('RIGHT'); } }, { ...limits, delayMs: 50 },
      { now: () => clock, sleep: async ms => { clock += ms; } });
    await run.start(); clock += 999;
    expect(run.snapshot().metrics).toMatchObject({ durationMs: 90, modelLatencyMs: 40, averageLatencyMs: 20, modelCalls: 2, aiMoves: 2 });
  });
  it('includes invalid attempts in response latency and averages', async () => {
    let clock = 0, calls = 0;
    const run = new PuzzleRun(ONE, 'easy', null, config, { generate: async () => { clock += 12; return ++calls === 1 ? 'bad' : reply('RIGHT'); } }, limits, { now: () => clock });
    await run.start(); expect(run.snapshot().metrics).toMatchObject({ modelLatencyMs: 24, averageLatencyMs: 12, durationMs: 24, invalidResponses: 1 });
    expect(run.snapshot().moves[0].latencyMs).toBe(24);
  });
  it('redacts a configured key from visible reasons and stored error strings', async () => {
    const run = new PuzzleRun(ONE, 'easy', null, { ...config, apiKey: 'secret-key' }, { generate: async () => reply('RIGHT', 'secret-key') }, limits);
    await run.start(); expect(JSON.stringify(run.snapshot())).not.toContain('secret-key');
  });
  it('reports storage failure without losing the completed record', async () => {
    const run = new PuzzleRun(ONE, 'easy', null, config, { generate: async () => reply('RIGHT') }, limits, { save: async () => { throw new Error('disk full'); } });
    await run.start(); expect(run.snapshot().detail).toContain('Could not save'); expect(run.snapshot().moves).toHaveLength(1);
  });
  it('replays detect tampering', async () => {
    const run = makeRun(async () => reply('RIGHT')); await run.start(); const record = structuredClone(run.snapshot());
    record.moves[0].after = ONE; expect(() => verifyReplay(record)).toThrow('mismatch');
  });
});
describe('statistics', () => {
  it('handles an empty batch', () => expect(summarize([])).toMatchObject({ attempted: 0, successRate: 0, averageTimeMs: 0, fastestMs: null, slowestMs: null }));
  it('calculates success, even/odd medians, averages, and solved-only efficiency', async () => {
    const solved = makeRun(async () => reply('RIGHT')), failed = makeRun(async () => 'bad'); await solved.start(); await failed.start();
    const a = solved.snapshot(), b = failed.snapshot();
    a.metrics.durationMs = 10; b.metrics.durationMs = 30;
    expect(summarize([a, b])).toMatchObject({ attempted: 2, solved: 1, successRate: 50, averageTimeMs: 20, medianTimeMs: 20, averageCalls: 1.5, averageMoves: .5, averageOptimalMoves: 1, averageEfficiency: 100, fastestMs: 10, slowestMs: 30 });
    expect(summarize([a, b, b]).medianTimeMs).toBe(30);
    expect(calculateMetrics(a, -1).durationMs).toBe(0);
  });
});
