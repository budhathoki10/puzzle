import { describe, expect, it } from 'vitest';
import { PuzzleRun } from '../../../server/runner';
import { readConfig } from '../../../server/config';
import { GOAL } from '../../engine/puzzle';
import type { RunRecord } from '../../shared/types';
import { exportReel, supportedFrameRate } from './exportReel';
import { introduction } from './composition';
import { ellipsize, FPS, frameAt, INTRO_FRAMES, MOVES_START_FRAME, OUTRO_FRAMES, PACES, READY_FRAMES, reelClock, reelFileName, reelSeconds, slideFrames, totalFrames, wrapText } from './reel';
async function fixture(): Promise<RunRecord> {
  const run = new PuzzleRun([1, 2, 3, 4, 5, 6, 0, 7, 8], 'easy', 2, readConfig({}), {
    generate: async () => JSON.stringify({ move: 'RIGHT', reason: 'Place the next tile.' }),
  }, { maxMoves: 5, maxTimeMs: 1000, delayMs: 0 });
  await run.start(); return run.snapshot();
}
describe('puzzle reel planning', () => {
  it('shows the exact initial state, every recorded move, and final state in order', async () => {
    const run = await fixture(), copy = structuredClone(run);
    expect(frameAt(run, 'normal', 0)).toMatchObject({ phase: 'intro', state: run.initialState, step: null });
    for (let index = 0; index < run.moves.length; index++) {
      const start = MOVES_START_FRAME + index * PACES.normal.frames;
      expect(frameAt(run, 'normal', start)).toMatchObject({ phase: 'move', state: run.moves[index].before, progress: 0, step: run.moves[index] });
      expect(frameAt(run, 'normal', start + slideFrames('normal') - 1)).toMatchObject({ state: run.moves[index].after, progress: 1, moveIndex: index + 1 });
      expect(frameAt(run, 'normal', start + 4).progress).toBeGreaterThan(0);
      expect(frameAt(run, 'normal', start + 4).progress).toBeLessThan(1);
    }
    expect(frameAt(run, 'normal', totalFrames(run, 'normal') - OUTRO_FRAMES)).toMatchObject({ phase: 'outro', state: GOAL, moveIndex: 2 });
    expect(run).toEqual(copy);
  });
  it('durations depend on edit pace, not model latency or viewing delays', async () => {
    const run = await fixture(); expect(reelSeconds(run, 'quick')).toBe(9 + 2 + 2 * .6 + 2);
    const seconds = reelSeconds(run, 'normal'); run.metrics.durationMs = 999999; run.moves[0].latencyMs = 999999;
    expect(reelSeconds(run, 'normal')).toBe(seconds); expect(reelSeconds(run, 'relaxed')).toBeGreaterThan(seconds);
  });
  it('includes intro and honest result for a zero-move stopped attempt', async () => {
    const run = new PuzzleRun([1, 2, 3, 4, 5, 6, 7, 0, 8], 'easy', null, readConfig({}), { generate: () => new Promise(() => {}) }, { maxMoves: 1, maxTimeMs: 1000, delayMs: 0 });
    const done = run.start(); run.stop(); await done;
    const record = run.snapshot(); expect(record.status).toBe('Stopped'); expect(record.moves).toHaveLength(0);
    expect(frameAt(record, 'quick', MOVES_START_FRAME)).toMatchObject({ phase: 'outro', state: record.initialState });
    expect(reelSeconds(record, 'quick')).toBe(13);
  });
  it('allows three seconds per intro sentence, then two seconds before any move', async () => {
    const run = await fixture();
    expect(introduction(run, 0)).toBe(introduction(run, 2.999));
    expect(introduction(run, 3)).toBe(introduction(run, 5.999));
    expect(introduction(run, 6)).toBe(introduction(run, 8.999));
    expect(new Set([0, 3, 6].map(second => introduction(run, second))).size).toBe(3);
    expect(INTRO_FRAMES / FPS).toBe(9); expect(READY_FRAMES / FPS).toBe(2);
    for (let frame = INTRO_FRAMES; frame < MOVES_START_FRAME; frame++) {
      expect(frameAt(run, 'normal', frame)).toMatchObject({ phase: 'ready', state: run.initialState, step: null, progress: 0, moveIndex: 0 });
    }
    expect(frameAt(run, 'normal', MOVES_START_FRAME)).toMatchObject({ phase: 'move', moveIndex: 1, progress: 0 });
  });
  it.each(['quick', 'normal', 'relaxed'] as const)('smoothly advances every tile slide at %s pace without skipping the final state', async pace => {
    const run = await fixture();
    const progress = Array.from({ length: slideFrames(pace) }, (_, index) => frameAt(run, pace, MOVES_START_FRAME + index).progress);
    expect(progress[0]).toBe(0); expect(progress.at(-1)).toBe(1);
    expect(progress.length).toBeGreaterThan(20);
    for (let i = 1; i < progress.length; i++) {
      expect(progress[i]).toBeGreaterThan(progress[i - 1]); expect(progress[i] - progress[i - 1]).toBeLessThan(.06);
    }
    const end = frameAt(run, pace, MOVES_START_FRAME + PACES[pace].frames - 1);
    const next = frameAt(run, pace, MOVES_START_FRAME + PACES[pace].frames);
    expect(next.state).toEqual(end.state); expect(next.progress).toBe(0);
  });
  it('prefers 60 fps, falls back to 30 fps, and rejects unsupported H.264 encoding', async () => {
    const checked: number[] = [];
    expect(await supportedFrameRate(async fps => { checked.push(fps); return true; })).toBe(60);
    expect(checked).toEqual([60]); checked.length = 0;
    expect(await supportedFrameRate(async fps => { checked.push(fps); return fps === 30; })).toBe(30);
    expect(checked).toEqual([60, 30]);
    await expect(supportedFrameRate(async () => false)).rejects.toThrow('Chrome or Edge');
  });
  it('uses safe unique filenames and labels mock exports as simulated', async () => {
    const run = await fixture(); run.model = '../../model: name/unsafe';
    expect(reelFileName(run)).toMatch(/^8-puzzle-simulated-mock-model-name-unsafe-2-moves-[\da-f]{8}\.mp4$/);
    run.simulated = false; expect(reelFileName(run)).not.toContain('simulated');
  });
  it('formats duration with minute rollover', () => { expect(reelClock(59.8)).toBe('1:00'); expect(reelClock(125)).toBe('2:05'); });
  it('rejects corrupt records before trying the browser encoder', async () => {
    const run = await fixture(); run.moves[0].after = GOAL;
    await expect(exportReel(run, { pace: 'quick', sound: false, signal: new AbortController().signal, onProgress: () => {} })).rejects.toThrow('mismatch');
  });
  it('honors cancellation before allocating encoder resources', async () => {
    const controller = new AbortController(); controller.abort(new Error('Cancelled'));
    await expect(exportReel(await fixture(), { pace: 'quick', sound: false, signal: controller.signal, onProgress: () => {} })).rejects.toThrow('Cancelled');
  });
  it('gives an actionable error when H.264 encoding is unavailable', async () => {
    await expect(exportReel(await fixture(), { pace: 'quick', sound: false, signal: new AbortController().signal, onProgress: () => {} })).rejects.toThrow('Chrome or Edge');
  });
});
describe('reel caption layout', () => {
  const measure = (value: string) => value.length;
  it('wraps within bounded lines with visible truncation', () => {
    const result = wrapText(measure, 'Move tile seven into the bottom row and avoid the last repeated state.', 15, 3);
    expect(result).toHaveLength(3); expect(result.every(line => line.length <= 15)).toBe(true); expect(result.at(-1)).toContain('…');
  });
  it('handles unbroken model IDs and empty explanations', () => {
    expect(ellipsize(measure, 'a'.repeat(100), 12)).toHaveLength(12);
    expect(wrapText(measure, 'a'.repeat(100) + ' next', 12, 3).every(line => line.length <= 12)).toBe(true);
    expect(wrapText(measure, '', 12, 3)).toEqual([]);
  });
});
