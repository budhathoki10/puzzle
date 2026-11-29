import { applyMove, getAllowedMoves, GOAL, type Move, type State } from '../../engine/puzzle';
export function Board({ state, onMove, previous = null, small = false }: { state: State; onMove?: (move: Move) => void; previous?: Move | null; small?: boolean }) {
  const allowed = onMove ? getAllowedMoves(state, previous) : [];
  const tileMoves = new Map(allowed.map(move => [state[applyMove(state, move).indexOf(0)], move]));
  return <div className={`board ${small ? 'small-board' : ''}`} aria-label={small ? 'Goal configuration' : 'Puzzle board'}>
    <div className="board-cells" aria-hidden="true">{GOAL.map((_, index) => <span key={index} />)}</div>
    {Array.from({ length: 8 }, (_, i) => i + 1).map(tile => {
      const position = state.indexOf(tile), move = tileMoves.get(tile), correct = GOAL[position] === tile;
      return <button key={tile} type="button" className={`tile ${correct ? 'correct' : ''} ${move ? 'clickable' : ''}`}
        style={{ left: `calc(${position % 3} * (100% / 3))`, top: `calc(${Math.floor(position / 3)} * (100% / 3))` }}
        disabled={!move} onClick={() => move && onMove?.(move)} aria-label={`Tile ${tile}${move ? `, move blank ${move.toLowerCase()}` : ''}`}>
        {tile}<span className="tile-mark" aria-hidden="true" />
      </button>;
    })}
    <span className="sr-only">Blank at row {Math.floor(state.indexOf(0) / 3) + 1}, column {state.indexOf(0) % 3 + 1}</span>
  </div>;
}
