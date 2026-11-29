import { GOAL, MOVES, type Move, type State } from '../src/engine/puzzle';
export interface DecisionContext {
  currentState: State; goalState: State; legalMoves: Move[]; previousMove: Move | null;
  moveNumber: number; recentStateHistory: State[];
}
export const SYSTEM_PROMPT = `You are solving an 8-puzzle. Reach the goal configuration in as few legal moves as possible.
A state is a row-major flat array of 9 integers. 0 is the blank. UP, DOWN, LEFT, RIGHT describe the direction the BLANK moves.
Only select a move in the supplied legalMoves list. Immediate reversals have been excluded.
Study tile positions, avoid repeated states, and use Manhattan-distance reasoning.
Choose exactly one move. Return only a JSON object with exactly two fields: "move" and "reason".
The reason is a short user-visible explanation, at most 300 characters. Do not include private deliberation or chain-of-thought.
Example: {"move":"UP","reason":"Move the blank up to place tile 6 closer to its goal."}`;
export function buildPrompt(context: DecisionContext, correction?: string): string {
  return JSON.stringify({ ...context, goalState: GOAL, instruction: 'Choose exactly one legal move. Return only the required JSON.',
    ...(correction ? { correction: `Your previous reply was rejected: ${correction}. Valid moves: ${context.legalMoves.join(', ')}. Reply with a corrected JSON object.` } : {}) });
}
export function decisionSchema(legalMoves: readonly Move[]) {
  return { type: 'object', properties: { move: { type: 'string', enum: legalMoves }, reason: { type: 'string', maxLength: 300 } }, required: ['move', 'reason'], additionalProperties: false };
}
export function parseDecision(text: string, legalMoves: readonly Move[]): { move: Move; reason: string } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Malformed JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
  const object = value as Record<string, unknown>;
  if (Object.keys(object).length !== 2 || !Object.hasOwn(object, 'move') || !Object.hasOwn(object, 'reason')) throw new Error('Expected exactly move and reason');
  if (typeof object.move !== 'string' || !MOVES.includes(object.move as Move)) throw new Error('move must be UP, DOWN, LEFT, or RIGHT');
  if (!legalMoves.includes(object.move as Move)) throw new Error('Selected move is illegal or immediately reverses the previous move');
  if (typeof object.reason !== 'string' || object.reason.length > 300 || !object.reason.trim()) throw new Error('reason must be a nonempty string of at most 300 characters');
  return { move: object.move as Move, reason: object.reason.trim() };
}
