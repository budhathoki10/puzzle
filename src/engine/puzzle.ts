export const GOAL: readonly number[] = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 0]);
export const MOVES = ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const;
export type Move = typeof MOVES[number];
export type State = readonly number[];
export type Difficulty = 'easy' | 'medium' | 'hard' | 'extreme';
export const REVERSE: Record<Move, Move> = { UP: 'DOWN', DOWN: 'UP', LEFT: 'RIGHT', RIGHT: 'LEFT' };
export const DEPTHS: Record<Difficulty, readonly [number, number]> = { easy: [5, 10], medium: [15, 25], hard: [30, 50], extreme: [80, 120] };
export const difficultyLabel = (level: Difficulty) => ({ easy: 'Easy', medium: 'Medium', hard: 'Hard', extreme: 'Extremely hard' }[level]);
export function assertState(value: unknown): asserts value is number[] {
  if (!Array.isArray(value) || value.length !== 9 || new Set(value).size !== 9 ||
      !value.every(n => Number.isInteger(n) && n >= 0 && n <= 8)) throw new Error('State must contain each integer 0–8 exactly once.');
}
export function getLegalMoves(state: State): Move[] {
  assertState(state);
  const blank = state.indexOf(0), row = Math.floor(blank / 3), col = blank % 3;
  return MOVES.filter(move => move === 'UP' ? row > 0 : move === 'DOWN' ? row < 2 : move === 'LEFT' ? col > 0 : col < 2);
}
export function getAllowedMoves(state: State, previous: Move | null): Move[] {
  const legal = getLegalMoves(state), forward = legal.filter(move => !previous || move !== REVERSE[previous]);
  return forward.length ? forward : legal;
}
export function applyMove(state: State, move: Move): number[] {
  if (!getLegalMoves(state).includes(move)) throw new Error(`Illegal move: ${move}`);
  const next = [...state], blank = next.indexOf(0), target = blank + ({ UP: -3, DOWN: 3, LEFT: -1, RIGHT: 1 }[move]);
  [next[blank], next[target]] = [next[target], next[blank]];
  return next;
}
export function isGoal(state: State): boolean { assertState(state); return state.every((n, i) => n === GOAL[i]); }
export function countInversions(state: State): number {
  assertState(state); let count = 0;
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) if (state[i] && state[j] && state[i] > state[j]) count++;
  return count;
}
export function isSolvable(state: State): boolean { return countInversions(state) % 2 === 0; }
export function misplacedTiles(state: State): number { assertState(state); return state.filter((n, i) => n !== 0 && n !== GOAL[i]).length; }
export function manhattanDistance(state: State): number {
  assertState(state);
  return state.reduce((sum, n, i) => n === 0 ? sum : sum + Math.abs(Math.floor(i / 3) - Math.floor((n - 1) / 3)) + Math.abs(i % 3 - (n - 1) % 3), 0);
}
export interface GeneratedPuzzle { state: number[]; difficulty: Difficulty; scrambleDepth: number; scrambleMoves: Move[] }
export function generateSolvablePuzzle(difficulty: Difficulty, random: () => number = Math.random): GeneratedPuzzle {
  if (!Object.hasOwn(DEPTHS, difficulty)) throw new Error('Unknown difficulty');
  const [min, max] = DEPTHS[difficulty];
  const pick = <T>(items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(random() * items.length))];
  const depth = min + Math.min(max - min, Math.floor(random() * (max - min + 1)));
  let state = [...GOAL];
  const scrambleMoves: Move[] = [], seen = new Set([state.join('')]);
  for (let i = 0; i < depth; i++) {
    const legal = getAllowedMoves(state, scrambleMoves.at(-1) ?? null);
    const fresh = legal.filter(move => !seen.has(applyMove(state, move).join('')));
    const nonGoal = legal.filter(move => !isGoal(applyMove(state, move)));
    const move = pick(fresh.length ? fresh : nonGoal.length ? nonGoal : legal);
    state = applyMove(state, move); scrambleMoves.push(move); seen.add(state.join(''));
  }
  return { state, difficulty, scrambleDepth: depth, scrambleMoves };
}
