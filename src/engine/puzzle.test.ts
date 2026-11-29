import { describe, expect, it } from 'vitest';
import { applyMove, assertState, countInversions, DEPTHS, generateSolvablePuzzle, getAllowedMoves, getLegalMoves, GOAL, isGoal, isSolvable, manhattanDistance, misplacedTiles, REVERSE, type Difficulty, type State } from './puzzle';
import { solveWithAStar } from './astar';
const ONE = [1, 2, 3, 4, 5, 6, 7, 0, 8], UNSOLVABLE = [1, 2, 3, 4, 5, 6, 8, 7, 0];
describe('puzzle rules', () => {
  it.each([
    [0, ['DOWN', 'RIGHT']], [1, ['DOWN', 'LEFT', 'RIGHT']], [2, ['DOWN', 'LEFT']],
    [3, ['UP', 'DOWN', 'RIGHT']], [4, ['UP', 'DOWN', 'LEFT', 'RIGHT']], [5, ['UP', 'DOWN', 'LEFT']],
    [6, ['UP', 'RIGHT']], [7, ['UP', 'LEFT', 'RIGHT']], [8, ['UP', 'LEFT']],
  ])('enumerates legal moves for blank position %i', (index, expected) => {
    const state = [...GOAL]; [state[8], state[index as number]] = [state[index as number], state[8]];
    expect(getLegalMoves(state)).toEqual(expected);
  });
  it('moves the blank, preserves the input, and rejects illegal moves', () => {
    const input = Object.freeze([...ONE]); expect(applyMove(input, 'RIGHT')).toEqual(GOAL); expect(input).toEqual(ONE);
    expect(() => applyMove(GOAL, 'RIGHT')).toThrow('Illegal'); expect(() => applyMove(GOAL, 'DOWN')).toThrow('Illegal');
  });
  it('removes immediate reversals from the permitted move list', () => {
    expect(getAllowedMoves(ONE, 'LEFT')).toEqual(['UP', 'LEFT']); expect(getLegalMoves(ONE)).toContain('RIGHT');
  });
  it('detects the goal and exact inversion parity', () => {
    expect(isGoal(GOAL)).toBe(true); expect(isGoal(ONE)).toBe(false);
    expect(countInversions(GOAL)).toBe(0); expect(countInversions(UNSOLVABLE)).toBe(1);
    expect(isSolvable(GOAL)).toBe(true); expect(isSolvable(ONE)).toBe(true); expect(isSolvable(UNSOLVABLE)).toBe(false);
  });
  it.each([[], [0, 1, 2], [1, 2, 3, 4, 5, 6, 7, 8, 8], [1, 2, 3, 4, 5, 6, 7, 8, -1], [1, 2, 3, 4, 5, 6, 7, 8, '0']].map(state => [state]))('rejects malformed state %j', state => {
    expect(() => assertState(state)).toThrow();
  });
  it('excludes the blank from both heuristics', () => {
    expect(manhattanDistance(GOAL)).toBe(0); expect(manhattanDistance(ONE)).toBe(1); expect(misplacedTiles(ONE)).toBe(1);
    expect(manhattanDistance([8, 1, 3, 4, 0, 2, 7, 6, 5])).toBe(10);
    expect(misplacedTiles([8, 1, 3, 4, 0, 2, 7, 6, 5])).toBe(5);
  });
});
describe('solvable generation', () => {
  let seed = 123;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  it.each(['easy', 'medium', 'hard', 'extreme'] as Difficulty[])('generates 100 valid %s walks without reversals', level => {
    const [min, max] = DEPTHS[level];
    for (let i = 0; i < 100; i++) {
      const puzzle = generateSolvablePuzzle(level, random);
      expect(isSolvable(puzzle.state)).toBe(true); expect(isGoal(puzzle.state)).toBe(false);
      expect(puzzle.scrambleDepth).toBeGreaterThanOrEqual(min); expect(puzzle.scrambleDepth).toBeLessThanOrEqual(max);
      expect(puzzle.scrambleMoves).toHaveLength(puzzle.scrambleDepth);
      let reconstructed: State = GOAL;
      for (const [j, move] of puzzle.scrambleMoves.entries()) {
        if (j) expect(move).not.toBe(REVERSE[puzzle.scrambleMoves[j - 1]]);
        reconstructed = applyMove(reconstructed, move);
      }
      expect(reconstructed).toEqual(puzzle.state);
    }
  });
});
describe('independent A* optimal baseline', () => {
  it.each([[GOAL, 0], [ONE, 1], [[1, 2, 3, 4, 5, 6, 0, 7, 8], 2], [[1, 2, 3, 5, 0, 6, 4, 7, 8], 4], [[8, 6, 7, 2, 5, 4, 3, 0, 1], 31]] as [State, number][])('finds an optimal path of %j', (state, count) => {
    const result = solveWithAStar(state); expect(result.moves).toHaveLength(count); expect(result.states).toHaveLength(count + 1);
    expect(result.moves.reduce<State>((current, move) => applyMove(current, move), state)).toEqual(GOAL);
  });
  it('rejects the known unsolvable puzzle', () => expect(() => solveWithAStar(UNSOLVABLE)).toThrow('unsolvable'));
  it('agrees with exhaustive shortest distances for every position within 5 moves', () => {
    const queue: { state: State; depth: number }[] = [{ state: GOAL, depth: 0 }], seen = new Set([GOAL.join('')]);
    for (let i = 0; i < queue.length; i++) {
      const { state, depth } = queue[i]; expect(solveWithAStar(state).moves.length).toBe(depth);
      if (depth === 5) continue;
      for (const move of getLegalMoves(state)) {
        const next = applyMove(state, move), key = next.join('');
        if (!seen.has(key)) { seen.add(key); queue.push({ state: next, depth: depth + 1 }); }
      }
    }
  });
});
