import { applyMove, assertState, getAllowedMoves, GOAL, isGoal, isSolvable } from './puzzle';
import { TERMINAL, type RunRecord } from '../shared/types';
import { calculateMetrics } from '../shared/stats';
export function verifyReplay(run: RunRecord): readonly (readonly number[])[] {
  if (run.format !== '8-puzzle/run' || run.version !== 1 || !Array.isArray(run.moves) || run.moves.length > 2000) throw new Error('Unsupported run record');
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (typeof run.id !== 'string' || typeof run.provider !== 'string' || typeof run.model !== 'string' || typeof run.simulated !== 'boolean' ||
      typeof run.detail !== 'string' || typeof run.timestamp !== 'string' || !Number.isFinite(Date.parse(run.timestamp)) ||
      !['easy', 'medium', 'hard', 'extreme'].includes(run.difficulty) || !TERMINAL.includes(run.status) ||
      !run.metrics || !run.astar || !finite(run.astar.optimalMoves) || !finite(run.astar.durationMs) || !finite(run.astar.expanded) ||
      !run.limits || !finite(run.limits.maxMoves) || !finite(run.limits.maxTimeMs) || !finite(run.limits.delayMs) ||
      !Array.isArray(run.calls) || run.calls.length > 4000) throw new Error('Malformed run metadata');
  for (const [index, call] of run.calls.entries()) {
    if (call.number !== index + 1 || !finite(call.latencyMs) || !Number.isInteger(call.moveNumber) || call.moveNumber < 1 ||
        ![0, 1].includes(call.attempt) || !['valid', 'invalid', 'provider-error', 'cancelled'].includes(call.outcome) ||
        call.error !== undefined && typeof call.error !== 'string') throw new Error('Malformed call record');
  }
  assertState(run.initialState); assertState(run.state);
  if (run.solver) {
    if (run.solver.kind === 'search') {
      if (!['bfs', 'dfs', 'astar', 'greedy'].includes(run.solver.algorithm) || run.provider !== 'search' || run.model !== run.solver.algorithm || run.simulated || run.calls.length) throw new Error('Invalid search solver metadata');
    } else if (run.solver.kind !== 'llm' || run.solver.provider !== run.provider || run.solver.model !== run.model) throw new Error('Invalid LLM solver metadata');
  }
  if (run.search && (run.solver?.kind !== 'search' || run.search.algorithm !== run.solver.algorithm || !Number.isInteger(run.search.nodesExplored) || run.search.nodesExplored < 1 || !finite(run.search.durationMs))) throw new Error('Invalid search statistics');
  if (!isSolvable(run.initialState) || run.status === 'Solved' && !isGoal(run.state)) throw new Error('Invalid completed state');
  if (run.goalState?.join('') !== GOAL.join('')) throw new Error('Unexpected goal state');
  const states: (readonly number[])[] = [[...run.initialState]];
  for (const [index, step] of run.moves.entries()) {
    assertState(step.before); assertState(step.after);
    if (typeof step.reason !== 'string' || step.reason.length > 300 || !finite(step.latencyMs)) throw new Error('Malformed move record');
    const before = states.at(-1)!;
    if (step.number !== index + 1 || step.before?.join('') !== before.join('') ||
        !getAllowedMoves(before, run.moves[index - 1]?.move ?? null).includes(step.move)) throw new Error(`Invalid replay at move ${index + 1}`);
    const next = applyMove(before, step.move);
    if (next.join('') !== step.after?.join('')) throw new Error(`State mismatch at move ${index + 1}`);
    states.push(next);
  }
  if (states.at(-1)!.join('') !== run.state.join('')) throw new Error('Final state mismatch');
  if (!finite(run.metrics.durationMs)) throw new Error('Invalid run duration');
  const computed = calculateMetrics(run, run.metrics.durationMs);
  for (const key of Object.keys(computed) as (keyof typeof computed)[]) {
    if (run.metrics[key] !== computed[key]) throw new Error(`Invalid metric: ${key}`);
  }
  return states;
}
