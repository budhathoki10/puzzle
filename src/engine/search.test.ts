import { describe, expect, it } from 'vitest';
import { searchPuzzle } from './search';
import { applyMove, GOAL, type State } from './puzzle';
import { PuzzleRun } from '../../server/runner';
import { readConfig } from '../../server/config';
import { verifyReplay } from './replay';
import { frameAt, FPS, INTRO_FRAMES, MOVES_START_FRAME, OUTRO_FRAMES, totalFrames, reelFileName } from '../client/video/reel';
import { introduction, ending, recordedStatistics } from '../client/video/composition';
import { ALGORITHMS, solverLabel } from '../shared/solvers';
const initial = [1, 2, 3, 7, 4, 6, 5, 0, 8];
describe('explicit search comparisons', () => {
  it.each(['bfs', 'astar', 'greedy', 'dfs'] as const)('%s produces a legal path and real measurements', async algorithm => {
    const result = await searchPuzzle(initial, algorithm, new AbortController().signal, 40);
    expect(result.moves.reduce<State>((state, move) => applyMove(state, move), initial)).toEqual(GOAL);
    if (algorithm === 'bfs' || algorithm === 'astar') expect(result.moves).toHaveLength(5);
    expect(result.nodesExplored).toBeGreaterThan(0); expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.heuristic).toBe(['astar', 'greedy'].includes(algorithm) ? 'Manhattan distance' : null);
  });
  it('respects cancellation and rejects the unsolvable state', async () => {
    const controller = new AbortController(); controller.abort(new Error('Cancelled search'));
    await expect(searchPuzzle(initial, 'bfs', controller.signal)).rejects.toThrow('Cancelled');
    await expect(searchPuzzle([1,2,3,4,5,6,8,7,0], 'astar', new AbortController().signal)).rejects.toThrow('Unsolvable');
  });
  it.each(['bfs', 'astar'] as const)('records %s honestly and composes a complete educational reel', async algorithm => {
    const run = new PuzzleRun(initial, 'easy', null, { ...readConfig({}), provider: 'search', model: algorithm }, { generate: async () => { throw new Error('Search must never call an LLM'); } },
      { maxMoves: 50, maxTimeMs: 5000, delayMs: 0 }, { solver: { kind: 'search', algorithm } });
    await run.start(); const record = run.snapshot();
    expect(record.status).toBe('Solved'); expect(record.metrics.modelCalls).toBe(0); expect(record.moves).toHaveLength(5); expect(record.simulated).toBe(false);
    expect(verifyReplay(record)).toHaveLength(6); expect(solverLabel(record)).toBe(ALGORITHMS[algorithm]);
    expect(INTRO_FRAMES / FPS).toBe(9); expect(OUTRO_FRAMES / FPS).toBe(2);
    expect(frameAt(record, 'quick', INTRO_FRAMES - 1).phase).toBe('intro'); expect(frameAt(record, 'quick', INTRO_FRAMES).phase).toBe('ready');
    expect(frameAt(record, 'quick', MOVES_START_FRAME).phase).toBe('move');
    expect(frameAt(record, 'quick', totalFrames(record, 'quick') - 1).phase).toBe('outro');
    expect(introduction(record, 0)).toContain(ALGORITHMS[algorithm]); expect(introduction(record, 3)).toContain('intelligent'); expect(introduction(record, 6)).toContain('efficiently');
    expect(ending(record)[0]).toBe('Puzzle solved in 5 moves!'); expect(ending(record)[1]).toContain(`${record.search!.nodesExplored} states`);
    expect(recordedStatistics(record, frameAt(record, 'quick', 95))[0]).toContain(`${record.search!.nodesExplored} states`);
    expect(reelFileName(record)).toContain(algorithm === 'astar' ? 'A-star-5-moves' : 'BFS-5-moves');
  });
});
