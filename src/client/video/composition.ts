import { isGoal } from '../../engine/puzzle';
import { isSearchRun, solverLabel } from '../../shared/solvers';
import type { RunRecord } from '../../shared/types';
import { INTRO_SENTENCE_SECONDS, type ReelFrame } from './reel';
export function introduction(run: RunRecord, second: number): string {
  return [`Let's solve this 8-puzzle using ${solverLabel(run)}.`, "Let's see how intelligent this AI solver is.", 'Can it find the solution efficiently?'][Math.min(2, Math.max(0, Math.floor(second / INTRO_SENTENCE_SECONDS)))];
}
export function stageCaption(run: RunRecord, frame: ReelFrame): string {
  if (frame.phase === 'outro') return run.status === 'Solved' ? 'Solution found!' : 'This attempt has ended.';
  if (frame.phase === 'intro') return isSearchRun(run) ? 'Analysing possible states…' : 'One AI model will choose each move.';
  if (frame.phase === 'ready') return 'Ready to solve';
  if (isGoal(frame.state)) return 'Solution found!';
  if (frame.step && frame.step.manhattanAfter < frame.step.manhattanBefore) return 'Getting closer to the goal…';
  return isSearchRun(run) ? 'Following the computed search path…' : 'Choosing the next legal move…';
}
export function recordedStatistics(run: RunRecord, frame: ReelFrame): string[] {
  if (run.search) return [`Search total: ${run.search.nodesExplored} states · ${(run.search.durationMs / 1000).toFixed(3)} s`, ...(run.search.heuristic ? [`Heuristic: ${run.search.heuristic}`] : ['No heuristic used'])];
  if (isSearchRun(run)) return ['Search ended before complete measurements were recorded.', 'No search totals available.'];
  const calls = run.calls.filter(call => frame.phase === 'outro' || call.moveNumber <= frame.moveIndex);
  return [`${calls.length} model calls · ${(calls.reduce((sum, call) => sum + call.latencyMs, 0) / 1000).toFixed(2)} s response time`, 'Recorded replay · API waiting time removed'];
}
export function ending(run: RunRecord): string[] {
  const title = run.status === 'Solved' ? `Puzzle solved in ${run.moves.length} moves!` : `Attempt ${run.status.toLowerCase()} after ${run.moves.length} moves.`;
  const detail = run.search ? `${solverLabel(run)} explored ${run.search.nodesExplored} states in ${(run.search.durationMs / 1000).toFixed(3)} seconds.` : isSearchRun(run) ? `${solverLabel(run)} ended before a complete search result was recorded.` : `${solverLabel(run)} used ${run.metrics.modelCalls} calls in ${(run.metrics.durationMs / 1000).toFixed(2)} seconds of wall time.`;
  return [title, detail];
}
