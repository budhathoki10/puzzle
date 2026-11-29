import { applyMove, manhattanDistance } from '../../src/engine/puzzle';
import { delay } from '../async';
import type { ProviderAdapter } from './types';
/** One-step greedy SIMULATION. No optimal search and no scramble solution. */
export function createMockProvider(latencyMs = 100): ProviderAdapter {
  return { async generate({ context, signal }) {
    await delay(latencyMs, signal);
    const score = (move: typeof context.legalMoves[number]) => {
      const next = applyMove(context.currentState, move);
      const visits = context.recentStateHistory.filter(state => state.join('') === next.join('')).length;
      return manhattanDistance(next) + visits * 6;
    };
    const move = [...context.legalMoves].sort((a, b) => score(a) - score(b))[0];
    return JSON.stringify({ move, reason: 'SIMULATED: choose a legal move by one-step Manhattan distance with a recent-state penalty.' });
  } };
}
