import { GOAL, difficultyLabel } from '../../engine/puzzle';
import type { RunRecord } from '../../shared/types';
import { solverLabel } from '../../shared/solvers';
import { ending, introduction, recordedStatistics, stageCaption } from './composition';
import { ellipsize, FPS, INTRO_SENTENCE_FRAMES, REEL_HEIGHT, REEL_WIDTH, wrapText, type ReelFrame } from './reel';

const DISPLAY = '"Barlow Condensed", sans-serif', BODY = '"Barlow", sans-serif';
const BOARD = { x: 135, y: 520, size: 810 }, LEFT = 95, CONTENT_WIDTH = 840;
export async function loadReelFonts() {
  await Promise.all([`600 76px ${DISPLAY}`, `500 36px ${BODY}`, `600 40px ${BODY}`].map(font => document.fonts.load(font)));
}
function text(ctx: CanvasRenderingContext2D, content: string, x: number, y: number, size: number, color = '#f8fafc', display = false, weight = 500) {
  ctx.font = `${display ? 600 : weight} ${size}px ${display ? DISPLAY : BODY}`; ctx.fillStyle = color;
  ctx.fillText(content, x, y);
}
function fit(ctx: CanvasRenderingContext2D, content: string, x: number, y: number, size: number, color = '#f8fafc', width = CONTENT_WIDTH) {
  ctx.font = `600 ${size}px ${BODY}`;
  text(ctx, ellipsize(value => ctx.measureText(value).width, content, width), x, y, size, color, false, 600);
}
function lines(ctx: CanvasRenderingContext2D, content: string, x: number, y: number, size: number, count: number, color: string) {
  ctx.font = `500 ${size}px ${BODY}`;
  const wrapped = wrapText(value => ctx.measureText(value).width, content, CONTENT_WIDTH, count);
  wrapped.forEach((line, i) => text(ctx, line, x, y + i * (size + 12), size, color));
}
function panel(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, color: string, radius = 16) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, width, height, radius); ctx.fill();
}
/** Social-safe typography and board. No captions in Instagram's right/bottom control areas. */
export function drawFrame(ctx: CanvasRenderingContext2D, run: RunRecord, frame: ReelFrame) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0e1013'; ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  text(ctx, 'AI SOLVES', LEFT, 190, 36, '#d4dce5', false, 600);
  text(ctx, 'THE 8-PUZZLE', LEFT, 277, 88, '#ffffff', true);
  if (run.simulated) {
    panel(ctx, LEFT, 313, CONTENT_WIDTH, 60, '#34261c', 9);
    text(ctx, 'SIMULATED DEMO · NOT LLM PERFORMANCE', LEFT + 18, 353, 30, '#ffd1a3', false, 600);
  } else text(ctx, run.solver?.kind === 'search' ? 'SEARCH BENCHMARK · NOT AN LLM RUN' : 'ONE MODEL · EVERY MOVE RECORDED', LEFT, 351, 30, '#bfe4d2', false, 600);
  fit(ctx, `Solving with ${solverLabel(run)}`, LEFT, 422, 40, '#ffbd7a');
  text(ctx, `${difficultyLabel(run.difficulty).toUpperCase()} · ${frame.phase === 'outro' ? run.status.toUpperCase() : frame.phase === 'intro' || frame.phase === 'ready' ? 'STARTING POSITION' : `MOVE ${frame.moveIndex}`}`, LEFT, 471, 32, '#d4dce5', false, 600);

  // Give intro copy its own space. Keep the starting tiles bright and unobscured.
  const fraction = Math.min(1, frame.phaseFrame / (.4 * FPS)), eased = fraction * fraction * (3 - 2 * fraction);
  const scale = frame.phase === 'intro' ? 0 : frame.phase === 'ready' ? eased : 1;
  const board = { x: 270 + (BOARD.x - 270) * scale, y: 1030 + (BOARD.y - 1030) * scale, size: 540 + (BOARD.size - 540) * scale };
  panel(ctx, board.x - 15, board.y - 15, board.size + 30, board.size + 30, '#303c49', 24);
  const cell = board.size / 3, gap = 9;
  for (let i = 0; i < 9; i++) panel(ctx, board.x + i % 3 * cell + gap, board.y + Math.floor(i / 3) * cell + gap, cell - gap * 2, cell - gap * 2, '#14171c', 12);
  for (let tile = 1; tile <= 8; tile++) {
    const before = (frame.step?.before ?? frame.state).indexOf(tile), after = (frame.step?.after ?? frame.state).indexOf(tile);
    const col = before % 3 + (after % 3 - before % 3) * frame.progress;
    const row = Math.floor(before / 3) + (Math.floor(after / 3) - Math.floor(before / 3)) * frame.progress;
    const x = board.x + col * cell + gap, y = board.y + row * cell + gap, size = cell - gap * 2;
    const correct = GOAL[frame.state.indexOf(tile)] === tile;
    panel(ctx, x, y + 6, size, size, correct ? '#617e71' : '#8e7b68', 12);
    panel(ctx, x, y, size, size, correct ? '#a8c4b7' : '#dfc9b2', 12);
    ctx.textAlign = 'center'; text(ctx, String(tile), x + size / 2, y + size * .70, size * .55, '#18221e', true); ctx.textAlign = 'left';
  }
  if (frame.phase === 'intro') {
    panel(ctx, LEFT, 520, CONTENT_WIDTH, 464, '#1c2733', 18);
    panel(ctx, LEFT, 552, 6, 400, '#ffbd7a', 3);
    text(ctx, 'THE CHALLENGE', LEFT + 40, 586, 32, '#ffbd7a', false, 600);
    const size = 76, lineHeight = 88;
    ctx.font = `600 ${size}px ${DISPLAY}`;
    const copy = wrapText(value => ctx.measureText(value).width, introduction(run, frame.phaseFrame / FPS), CONTENT_WIDTH - 80, 4);
    const top = 810 - (copy.length - 1) * lineHeight / 2;
    // Slide gently, but never fade the words. Frame zero is also the video poster.
    ctx.save(); ctx.translate(0, 10 * (1 - Math.min(1, (frame.phaseFrame % INTRO_SENTENCE_FRAMES) / (.3 * FPS))));
    copy.forEach((line, index) => text(ctx, line, LEFT + 40, top + index * lineHeight, size, '#ffffff', true));
    ctx.restore();
  }
  if (frame.phase === 'outro' && run.status === 'Solved') {
    ctx.save(); ctx.shadowColor = '#a8dcb5'; ctx.shadowBlur = 14 + Math.sin(frame.phaseFrame / 6) * 7;
    ctx.strokeStyle = '#a8c4b7'; ctx.lineWidth = 4; ctx.strokeRect(BOARD.x - 21, BOARD.y - 21, BOARD.size + 42, BOARD.size + 42); ctx.restore();
    for (let i = 0; i < 18; i++) {
      const side = i % 2, x = side ? BOARD.x + BOARD.size + 24 : BOARD.x - 30;
      const y = BOARD.y + (i * 71 + frame.phaseFrame * 72 / FPS) % BOARD.size;
      ctx.fillStyle = ['#a8c4b7', '#eaa873', '#c2c9d3'][i % 3]; ctx.fillRect(x, y, 5, 8);
    }
  }
  if (frame.phase === 'ready') {
    if (scale === 1) {
      text(ctx, 'Ready to solve', LEFT, 1450, 58, '#ffbd7a', true);
      text(ctx, 'Starting position · Watch each move.', LEFT, 1510, 36, '#eef2f6');
    }
  } else if (frame.phase === 'move' && frame.step) {
    text(ctx, stageCaption(run, frame), LEFT, 1400, 50, '#ffbd7a', true);
    text(ctx, `Blank ${frame.step.move} · Manhattan ${frame.step.manhattanBefore} → ${frame.step.manhattanAfter}`, LEFT, 1452, 34, '#d4dce5');
    lines(ctx, frame.step.reason, LEFT, 1504, 34, 2, '#eef2f6');
  } else if (frame.phase === 'outro') {
    const [title, detail] = ending(run);
    text(ctx, title, LEFT, 1410, 58, run.status === 'Solved' ? '#bfe4d2' : '#ffbd7a', true);
    lines(ctx, detail, LEFT, 1476, 36, 3, '#eef2f6');
  }
  panel(ctx, LEFT, 1624, CONTENT_WIDTH, 126, '#25313f', 10);
  if (frame.phase === 'outro') {
    const m = run.metrics, efficiency = m.efficiency === null ? 'N/A' : `${m.efficiency.toFixed(1)}%`;
    fit(ctx, `${m.aiMoves} moves  ·  ${m.modelCalls} calls  ·  ${(m.durationMs / 1000).toFixed(2)} s wall time`, LEFT + 20, 1673, 34, '#ffffff', CONTENT_WIDTH - 40);
    fit(ctx, `A* optimal: ${m.optimalMoves}  ·  Efficiency: ${efficiency}`, LEFT + 20, 1719, 32, '#bfe4d2', CONTENT_WIDTH - 40);
  } else {
    const stats = recordedStatistics(run, frame);
    fit(ctx, stats[0], LEFT + 20, 1673, 34, '#ffffff', CONTENT_WIDTH - 40);
    fit(ctx, stats[1], LEFT + 20, 1719, 32, '#d4dce5', CONTENT_WIDTH - 40);
  }
  ctx.fillStyle = '#30363f'; ctx.fillRect(LEFT, 1786, CONTENT_WIDTH, 4);
  ctx.fillStyle = '#eaa873'; ctx.fillRect(LEFT, 1786, CONTENT_WIDTH * (frame.phase === 'outro' ? 1 : frame.moveIndex / Math.max(1, run.moves.length)), 4);
}
