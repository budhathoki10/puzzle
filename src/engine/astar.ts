import { applyMove, getLegalMoves, isGoal, isSolvable, manhattanDistance, type Move, type State } from './puzzle';
interface Node { state: State; key: string; g: number; f: number; parent: Node | null; move: Move | null }
class MinHeap {
  private items: Node[] = [];
  get size() { return this.items.length; }
  push(node: Node) {
    this.items.push(node); let i = this.items.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.items[p].f <= node.f) break; this.items[i] = this.items[p]; i = p; }
    this.items[i] = node;
  }
  pop(): Node {
    const first = this.items[0], last = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (i * 2 + 1 < this.items.length) {
        let child = i * 2 + 1;
        if (child + 1 < this.items.length && this.items[child + 1].f < this.items[child].f) child++;
        if (last.f <= this.items[child].f) break;
        this.items[i] = this.items[child]; i = child;
      }
      this.items[i] = last;
    }
    return first;
  }
}
export interface AStarResult { moves: Move[]; states: State[]; expanded: number; durationMs: number }
/** Independent baseline. Never imported by a provider or included in a model prompt. */
export function solveWithAStar(state: State): AStarResult {
  if (!isSolvable(state)) throw new Error('Cannot solve an unsolvable puzzle');
  const start = performance.now(), key = state.join(''), heap = new MinHeap();
  heap.push({ state: [...state], key, g: 0, f: manhattanDistance(state), parent: null, move: null });
  const best = new Map([[key, 0]]); let expanded = 0;
  while (heap.size) {
    const node = heap.pop(); if (node.g !== best.get(node.key)) continue;
    if (isGoal(node.state)) {
      const moves: Move[] = [], states: State[] = [];
      for (let cursor: Node | null = node; cursor; cursor = cursor.parent) { states.push(cursor.state); if (cursor.move) moves.push(cursor.move); }
      return { moves: moves.reverse(), states: states.reverse(), expanded, durationMs: performance.now() - start };
    }
    expanded++;
    for (const move of getLegalMoves(node.state)) {
      const next = applyMove(node.state, move), nextKey = next.join(''), g = node.g + 1;
      if (g >= (best.get(nextKey) ?? Infinity)) continue;
      best.set(nextKey, g); heap.push({ state: next, key: nextKey, g, f: g + manhattanDistance(next), parent: node, move });
    }
  }
  throw new Error('Search exhausted');
}
