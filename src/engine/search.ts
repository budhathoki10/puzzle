import { applyMove, getLegalMoves, isGoal, isSolvable, manhattanDistance, type Move, type State } from './puzzle';
import type { SearchAlgorithm } from '../shared/types';
interface Node { state: State; depth: number; parent: Node | null; move: Move | null; score: number }
export interface SearchResult { moves: Move[]; nodesExplored: number; durationMs: number; heuristic: string | null }
class Heap {
  data: Node[] = [];
  push(node: Node) { let i = this.data.length; this.data.push(node); while (i > 0) { const p = (i - 1) >> 1; if (this.data[p].score <= node.score) break; this.data[i] = this.data[p]; i = p; } this.data[i] = node; }
  pop() { const first = this.data[0], last = this.data.pop()!; if (this.data.length) { let i = 0; while (i * 2 + 1 < this.data.length) { let c = i * 2 + 1; if (c + 1 < this.data.length && this.data[c + 1].score < this.data[c].score) c++; if (last.score <= this.data[c].score) break; this.data[i] = this.data[c]; i = c; } this.data[i] = last; } return first; }
}
/** Explicit search benchmark only. This function is never called by an LLM provider. */
export async function searchPuzzle(initial: State, algorithm: SearchAlgorithm, signal: AbortSignal, maxDepth = 80): Promise<SearchResult> {
  if (!isSolvable(initial)) throw new Error('Unsolvable puzzle');
  const start = performance.now(), root: Node = { state: [...initial], depth: 0, parent: null, move: null, score: 0 };
  const queue = [root], heap = new Heap(), best = new Map([[initial.join(''), 0]]);
  const priority = algorithm === 'astar' || algorithm === 'greedy'; if (priority) heap.push(root);
  let cursor = 0, nodesExplored = 0;
  while (priority ? heap.data.length : algorithm === 'bfs' ? cursor < queue.length : queue.length) {
    signal.throwIfAborted();
    const node = priority ? heap.pop() : algorithm === 'bfs' ? queue[cursor++] : queue.pop()!;
    if (node.depth !== best.get(node.state.join(''))) continue;
    nodesExplored++;
    if (isGoal(node.state)) {
      const moves: Move[] = []; for (let step: Node | null = node; step?.parent; step = step.parent) moves.push(step.move!);
      return { moves: moves.reverse(), nodesExplored, durationMs: performance.now() - start, heuristic: priority ? 'Manhattan distance' : null };
    }
    if (nodesExplored >= 500000) throw new Error('Search exploration limit reached');
    if (nodesExplored % 512 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    if (node.depth >= maxDepth) continue;
    for (const move of getLegalMoves(node.state)) {
      const state = applyMove(node.state, move), key = state.join(''), depth = node.depth + 1;
      if (depth >= (best.get(key) ?? Infinity)) continue;
      best.set(key, depth);
      const next: Node = { state, depth, move, parent: node, score: manhattanDistance(state) + (algorithm === 'astar' ? depth : 0) };
      if (priority) heap.push(next); else queue.push(next);
    }
  }
  throw new Error('No solution found within the search depth limit');
}
