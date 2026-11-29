import { randomUUID } from 'node:crypto';
import { generateSolvablePuzzle, type Difficulty, type GeneratedPuzzle, type State } from '../src/engine/puzzle';
import { summarize } from '../src/shared/stats';
import type { BenchmarkView, Limits, SolverSelection } from '../src/shared/types';
import { publicConfig, type ServerConfig } from './config';
import type { ProviderAdapter } from './providers/types';
import { PuzzleRun } from './runner';
import { RunStore } from './store';
import { ProviderManager } from './providers/manager';
export class PuzzleService {
  active: PuzzleRun | null = null;
  benchmark: BenchmarkView | null = null;
  readonly puzzles = new Map<string, GeneratedPuzzle>();
  private batchTask: Promise<void> | null = null;
  readonly connections: ProviderManager;
  private starting = false;
  constructor(readonly config: ServerConfig, private provider: ProviderAdapter, readonly store: RunStore, private log: (line: string) => void = () => {}) { this.connections = new ProviderManager(config); }
  get busy() { return this.starting || this.benchmark?.status === 'Running' || !!this.active && !this.active.finished; }
  puzzle(difficulty: Difficulty) {
    const generated = generateSolvablePuzzle(difficulty), id = randomUUID();
    this.puzzles.set(id, generated);
    if (this.puzzles.size > 100) this.puzzles.delete(this.puzzles.keys().next().value!);
    return { id, state: generated.state, difficulty, scrambleDepth: generated.scrambleDepth };
  }
  async start(state: State, difficulty: Difficulty, depth: number | null, limits: Limits, solver?: SolverSelection) {
    if (this.busy) throw new Error('Another run or benchmark is active');
    this.starting = true;
    try { return this.launch(state, difficulty, depth, limits, solver, solver ? await this.connections.selection(solver) : undefined); }
    finally { this.starting = false; }
  }
  private launch(state: State, difficulty: Difficulty, depth: number | null, limits: Limits, solver?: SolverSelection, selected?: { config: ServerConfig; provider: ProviderAdapter }) {
    if (!selected && !publicConfig(this.config).provider.ready) throw new Error('Choose a provider and model in the UI');
    this.active = new PuzzleRun(state, difficulty, depth, selected?.config ?? this.config, selected?.provider ?? this.provider, limits, { solver, save: async run => {
      await this.store.save(run);
      this.log(JSON.stringify({ event: 'run-end', id: run.id, provider: run.provider, simulated: run.simulated, status: run.status,
        durationMs: run.metrics.durationMs, modelCalls: run.metrics.modelCalls, moves: run.metrics.aiMoves, invalidResponses: run.metrics.invalidResponses }));
    } });
    void this.active.start(); return this.active;
  }
  async startBenchmark(difficulty: Difficulty, total: number, limits: Limits, solver?: SolverSelection) {
    if (this.busy) throw new Error('Another run or benchmark is active');
    this.starting = true;
    let selected: { config: ServerConfig; provider: ProviderAdapter } | undefined;
    try { selected = solver ? await this.connections.selection(solver) : undefined; }
    finally { this.starting = false; }
    if (!selected && !publicConfig(this.config).provider.ready) throw new Error('Choose a provider and model in the UI');
    const view: BenchmarkView = { id: randomUUID(), status: 'Running', total, difficulty, currentRunId: null, runs: [], summary: summarize([]) };
    this.benchmark = view;
    this.batchTask = (async () => {
      try {
        for (let i = 0; i < total && view.status === 'Running'; i++) {
          // Each puzzle is a separate attempt: a CLI can disappear, sign out or lose
          // model access between attempts. Reuse only the first attempt's fresh check.
          if (i > 0 && solver) selected = await this.connections.selection(solver);
          if (view.status !== 'Running') break; // Stop may arrive during the check.
          const puzzle = generateSolvablePuzzle(difficulty), run = this.launch(puzzle.state, difficulty, puzzle.scrambleDepth, { ...limits, delayMs: 0 }, solver, selected);
          view.currentRunId = run.id;
          await run.done;
          view.currentRunId = null;
          view.runs.push(run.snapshot()); view.summary = summarize(view.runs);
          if (run.persistenceError) { view.status = 'Failed'; view.error = run.persistenceError; break; }
          if (run.snapshot().calls.some(call => call.outcome === 'provider-error')) { view.status = 'Failed'; view.error = 'Benchmark stopped after a provider error to avoid further API costs.'; break; }
        }
        if (view.status === 'Running') view.status = 'Completed';
      } catch (error) {
        if (view.status === 'Running') {
          view.status = 'Failed';
          view.error = error instanceof Error ? error.message : 'Benchmark could not start. Check the server configuration.';
        }
      }
      finally { view.currentRunId = null; }
    })();
    return view;
  }
  async stopBenchmark() {
    if (this.benchmark?.status === 'Running') { this.benchmark.status = 'Stopped'; this.active?.stop(); }
    await this.batchTask;
  }
  async shutdown() { await this.stopBenchmark(); this.active?.stop(); await this.active?.done; }
}
