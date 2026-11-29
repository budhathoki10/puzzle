import type { MoveRecord, RunRecord } from '../../shared/types';
import type { State } from '../../engine/puzzle';
import { solverLabel } from '../../shared/solvers';

export const REEL_WIDTH = 1080, REEL_HEIGHT = 1920, FPS = 60;
export const INTRO_SENTENCE_SECONDS = 3, INTRO_SENTENCE_FRAMES = INTRO_SENTENCE_SECONDS * FPS;
export const INTRO_FRAMES = INTRO_SENTENCE_FRAMES * 3, READY_FRAMES = 2 * FPS;
export const MOVES_START_FRAME = INTRO_FRAMES + READY_FRAMES, OUTRO_FRAMES = 2 * FPS, SLIDE_FRAMES = Math.round(.7 * FPS);
export const PACES = { quick: { label: 'Quick', frames: .6 * FPS }, normal: { label: 'Normal', frames: 1.2 * FPS }, relaxed: { label: 'Relaxed', frames: 2 * FPS } } as const;
export type Pace = keyof typeof PACES;
export const slideFrames = (pace: Pace) => Math.min(SLIDE_FRAMES, PACES[pace].frames - Math.round(.15 * FPS));
export const totalFrames = (run: RunRecord, pace: Pace) => MOVES_START_FRAME + run.moves.length * PACES[pace].frames + OUTRO_FRAMES;
export const reelSeconds = (run: RunRecord, pace: Pace) => totalFrames(run, pace) / FPS;
export const reelClock = (seconds: number) => { const rounded = Math.round(seconds); return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`; };
export interface ReelFrame { phase: 'intro' | 'ready' | 'move' | 'outro'; state: State; step: MoveRecord | null; progress: number; moveIndex: number; phaseFrame: number }
/** Frames come only from the verified record, never a newly generated solution. */
export function frameAt(run: RunRecord, pace: Pace, frame: number): ReelFrame {
  if (frame < INTRO_FRAMES) return { phase: 'intro', state: run.initialState, step: null, progress: 0, moveIndex: 0, phaseFrame: frame };
  if (frame < MOVES_START_FRAME) return { phase: 'ready', state: run.initialState, step: null, progress: 0, moveIndex: 0, phaseFrame: frame - INTRO_FRAMES };
  const local = frame - MOVES_START_FRAME, index = Math.floor(local / PACES[pace].frames);
  if (index >= run.moves.length) return { phase: 'outro', state: run.state, step: null, progress: 1, moveIndex: run.moves.length, phaseFrame: local - run.moves.length * PACES[pace].frames };
  const step = run.moves[index], fraction = Math.min(1, (local % PACES[pace].frames) / (slideFrames(pace) - 1));
  return { phase: 'move', state: fraction === 1 ? step.after : step.before, step, progress: fraction * fraction * (3 - 2 * fraction), moveIndex: index + 1, phaseFrame: local % PACES[pace].frames };
}
export function reelFileName(run: RunRecord): string {
  const label = run.solver?.kind === 'search' ? { bfs: 'BFS', dfs: 'DFS', astar: 'A-star', greedy: 'Greedy-best-first' }[run.solver.algorithm] : solverLabel(run);
  const slug = label.replace(/\*/g, '-star').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'solver';
  return `8-puzzle-${run.simulated ? 'simulated-' : ''}${slug}-${run.moves.length}-moves-${run.id.slice(0, 8)}.mp4`;
}
export function ellipsize(measure: (value: string) => number, text: string, width: number): string {
  if (measure(text) <= width) return text;
  let cut = text;
  while (cut.length && measure(`${cut.trimEnd()}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
export function wrapText(measure: (value: string) => number, text: string, width: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean), lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (measure(candidate) <= width) { line = candidate; continue; }
    if (lines.length === maxLines - 1) return [...lines, ellipsize(measure, [line, ...words.slice(i)].filter(Boolean).join(' '), width)];
    if (line) { lines.push(line); line = words[i]; }
    else { lines.push(ellipsize(measure, words[i], width)); line = ''; }
  }
  if (line) lines.push(ellipsize(measure, line, width));
  return lines.slice(0, maxLines);
}
