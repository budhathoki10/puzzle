import { randomUUID } from 'node:crypto';
import { applyMove, getAllowedMoves, GOAL, isGoal, manhattanDistance, type Difficulty, type State } from '../src/engine/puzzle';
import { solveWithAStar } from '../src/engine/astar';
import { searchPuzzle } from '../src/engine/search';
import { ALGORITHMS } from '../src/shared/solvers';
import { calculateMetrics } from '../src/shared/stats';
import { TERMINAL, type CallRecord, type Limits, type RunRecord, type Status, type SolverSelection, type SearchAlgorithm } from '../src/shared/types';
import { delay, withAbort } from './async';
import { buildPrompt, parseDecision, SYSTEM_PROMPT, type DecisionContext } from './protocol';
import type { ServerConfig } from './config';
import type { ProviderAdapter } from './providers/types';

interface RunOptions {
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  save?: (record: RunRecord) => Promise<void>;
  solver?: SolverSelection;
}
export class PuzzleRun {
  private record: RunRecord;
  private controller = new AbortController();
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private deadline?: ReturnType<typeof setTimeout>;
  private paused = false;
  private wake?: () => void;
  private stopStatus: Status = 'Stopped';
  private stopDetail = 'Stopped by the user';
  private readonly now: () => number;
  private readonly sleep: NonNullable<RunOptions['sleep']>;
  private task: Promise<void> | null = null;
  persistenceError: string | null = null;

  constructor(initialState: State, difficulty: Difficulty, scrambleDepth: number | null, private config: ServerConfig,
    private provider: ProviderAdapter, limits: Limits, private options: RunOptions = {}) {
    const baseline = solveWithAStar(initialState);
    this.now = options.now ?? (() => performance.now()); this.sleep = options.sleep ?? delay;
    const base = {
      format: '8-puzzle/run' as const, version: 1 as const, id: randomUUID(), timestamp: new Date().toISOString(), finishedAt: null,
      provider: config.provider, model: config.model, simulated: config.provider === 'mock', difficulty, scrambleDepth,
      initialState: [...initialState], goalState: [...GOAL], state: [...initialState], status: 'Ready' as Status, detail: 'Ready to solve',
      limits: { ...limits }, moves: [], calls: [], astar: { optimalMoves: baseline.moves.length, durationMs: baseline.durationMs, expanded: baseline.expanded },
      ...(options.solver ? { solver: options.solver } : {}),
    };
    this.record = { ...base, metrics: calculateMetrics(base, 0) };
  }
  get id() { return this.record.id; }
  get finished() { return TERMINAL.includes(this.record.status); }
  get done() { return this.task ?? Promise.resolve(); }
  snapshot(): RunRecord {
    const duration = this.startedAt === null ? 0 : (this.endedAt ?? this.now()) - this.startedAt;
    return { ...this.record, metrics: calculateMetrics(this.record, duration),
      ...(this.persistenceError ? { detail: `${this.record.detail}. ${this.persistenceError}` } : {}) };
  }
  start(): Promise<void> {
    if (!this.task) this.task = this.execute();
    return this.task;
  }
  pause() { if (!this.finished) { this.paused = true; this.record.status = 'Paused'; this.record.detail = 'Paused. An in-flight answer is held until Resume. Wall-clock time continues.'; } }
  resume() { this.paused = false; this.wake?.(); this.wake = undefined; }
  stop() { if (!this.finished) { this.stopStatus = 'Stopped'; this.stopDetail = 'Stopped by the user'; this.controller.abort(); this.resume(); } }
  private async pauseGate() {
    if (this.paused) await withAbort(new Promise<void>(resolve => { this.wake = resolve; }), this.controller.signal);
    this.controller.signal.throwIfAborted();
  }
  private end(status: Status, detail: string) {
    this.endedAt = this.startedAt === null ? null : this.now();
    this.record.status = status; this.record.detail = detail; this.record.finishedAt = new Date().toISOString();
    clearTimeout(this.deadline);
  }
  private safeText(text: string): string {
    return this.config.apiKey ? text.split(this.config.apiKey).join('[redacted]') : text;
  }
  private beginTimer() {
    if (this.startedAt !== null) return;
    this.startedAt = this.now(); this.record.timestamp = new Date().toISOString();
    this.deadline = setTimeout(() => { this.stopStatus = 'Timed out'; this.stopDetail = 'Maximum wall-clock time reached'; this.controller.abort(); this.resume(); }, this.record.limits.maxTimeMs);
  }
  private async executeSearch(algorithm: SearchAlgorithm) {
    this.beginTimer(); this.record.status = 'Thinking'; this.record.detail = `Computing ${ALGORITHMS[algorithm]}`;
    const result = await searchPuzzle(this.record.initialState, algorithm, this.controller.signal, Math.min(80, this.record.limits.maxMoves));
    this.record.search = { algorithm, nodesExplored: result.nodesExplored, durationMs: result.durationMs, heuristic: result.heuristic };
    for (const move of result.moves) {
      await this.pauseGate();
      const before = this.record.state, after = applyMove(before, move);
      this.record.moves.push({ number: this.record.moves.length + 1, move, reason: `${ALGORITHMS[algorithm]} recorded path. Manhattan distance ${manhattanDistance(before)} to ${manhattanDistance(after)}.`, before: [...before], after: [...after], latencyMs: 0, manhattanBefore: manhattanDistance(before), manhattanAfter: manhattanDistance(after), repeated: false });
      this.record.state = after; this.record.status = 'Moving'; this.record.detail = 'Playing the computed search path';
      if (isGoal(after)) break;
      await this.sleep(this.record.limits.delayMs, this.controller.signal);
    }
    this.end('Solved', `${ALGORITHMS[algorithm]} found a solution. ${result.nodesExplored} states explored in ${(result.durationMs / 1000).toFixed(3)} seconds.`);
  }
  private async execute() {
    const visits = new Map([[this.record.state.join(''), 1]]);
    try {
      if (this.options.solver?.kind === 'search') { await this.executeSearch(this.options.solver.algorithm); return; }
      if (isGoal(this.record.state)) { this.end('Solved', 'Already at the goal. No model request was needed.'); return; }
      while (true) {
        await this.pauseGate();
        if (this.record.moves.length >= this.record.limits.maxMoves) { this.end('Failed', 'Maximum move limit reached'); break; }
        const context: DecisionContext = {
          currentState: [...this.record.state], goalState: GOAL,
          previousMove: this.record.moves.at(-1)?.move ?? null, moveNumber: this.record.moves.length + 1,
          legalMoves: getAllowedMoves(this.record.state, this.record.moves.at(-1)?.move ?? null),
          recentStateHistory: [this.record.initialState, ...this.record.moves.map(move => move.after)].slice(-16),
        };
        let decision: ReturnType<typeof parseDecision> | null = null, correction: string | undefined, moveLatency = 0;
        for (let attempt = 0; attempt < 2; attempt++) {
          await this.pauseGate();
          this.record.status = 'Thinking'; this.record.detail = attempt ? 'Requesting one correction with the valid moves' : 'Waiting for the model to choose one move';
          const prompt = buildPrompt(context, correction);
          this.beginTimer();
          const timeout = AbortSignal.timeout(this.config.timeoutMs), signal = AbortSignal.any([this.controller.signal, timeout]);
          const callStart = this.now();
          const call: CallRecord = { number: this.record.calls.length + 1, moveNumber: context.moveNumber, attempt, latencyMs: 0, outcome: 'provider-error' };
          this.record.calls.push(call);
          let text: string;
          try {
            text = await withAbort(this.provider.generate({ system: SYSTEM_PROMPT, prompt, context, signal }), signal);
            signal.throwIfAborted();
          } catch (error) {
            call.outcome = this.controller.signal.aborted ? 'cancelled' : 'provider-error';
            if (timeout.aborted && !this.controller.signal.aborted) {
              this.stopStatus = 'Timed out'; this.stopDetail = 'Model request timeout reached'; this.controller.abort();
            }
            call.error = this.controller.signal.aborted ? this.stopDetail : this.safeText(error instanceof Error ? error.message : 'Provider error');
            throw error;
          } finally { call.latencyMs = Math.max(0, this.now() - callStart); moveLatency += call.latencyMs; }
          try { decision = parseDecision(text, context.legalMoves); call.outcome = 'valid'; }
          catch (error) { correction = (error as Error).message; call.outcome = 'invalid'; call.error = correction; }
          if (decision) break;
        }
        if (!decision) { this.end('Failed', 'Two consecutive invalid model responses. The correction also failed.'); break; }
        await this.pauseGate();
        const before = this.record.state, after = applyMove(before, decision.move), key = after.join(''), count = (visits.get(key) ?? 0) + 1;
        visits.set(key, count);
        this.record.moves.push({ number: this.record.moves.length + 1, move: decision.move, reason: this.safeText(decision.reason), before: [...before], after: [...after],
          latencyMs: moveLatency, manhattanBefore: manhattanDistance(before), manhattanAfter: manhattanDistance(after), repeated: count > 1 });
        this.record.state = after; this.record.status = 'Moving'; this.record.detail = `Blank moves ${decision.move.toLowerCase()}`;
        if (isGoal(after)) { this.end('Solved', 'Goal reached by the selected provider'); break; }
        if (count >= this.config.maxStateVisits) { this.end('Failed', `Loop detected: the same state was visited ${count} times`); break; }
        if (this.record.moves.length >= this.record.limits.maxMoves) { this.end('Failed', 'Maximum move limit reached'); break; }
        await this.sleep(this.record.limits.delayMs, this.controller.signal);
      }
    } catch (error) {
      this.end(this.controller.signal.aborted ? this.stopStatus : 'Failed', this.controller.signal.aborted ? this.stopDetail : this.safeText(error instanceof Error ? error.message : 'Provider error'));
    } finally {
      clearTimeout(this.deadline);
      this.record.metrics = this.snapshot().metrics;
      try { await this.options.save?.(this.snapshot()); }
      catch { this.persistenceError = 'Could not save this run to disk. Export the JSON now and check RUNS_DIR permissions.'; }
    }
  }
}
