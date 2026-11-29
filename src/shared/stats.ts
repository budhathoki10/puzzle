import { manhattanDistance } from '../engine/puzzle';
import type { BenchmarkSummary, Metrics, RunRecord } from './types';
export function calculateMetrics(run: Pick<RunRecord, 'calls' | 'moves' | 'initialState' | 'state' | 'status' | 'astar'>, durationMs: number): Metrics {
  const aiMoves = run.moves.length, success = run.status === 'Solved';
  const modelLatencyMs = run.calls.reduce((sum, call) => sum + call.latencyMs, 0);
  const uniqueStates = new Set([run.initialState.join(''), ...run.moves.map(move => move.after.join(''))]).size;
  return {
    durationMs: Math.max(0, durationMs), modelLatencyMs, averageLatencyMs: run.calls.length ? modelLatencyMs / run.calls.length : 0,
    modelCalls: run.calls.length, aiMoves, invalidResponses: run.calls.filter(call => call.outcome === 'invalid').length,
    repeatedStates: aiMoves + 1 - uniqueStates, uniqueStates,
    initialManhattan: manhattanDistance(run.initialState), finalManhattan: manhattanDistance(run.state),
    optimalMoves: run.astar.optimalMoves, extraMoves: success ? aiMoves - run.astar.optimalMoves : null,
    efficiency: success ? (aiMoves === 0 ? 100 : run.astar.optimalMoves / aiMoves * 100) : null, success,
  };
}
export function summarize(runs: RunRecord[]): BenchmarkSummary {
  const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const times = runs.map(run => run.metrics.durationMs).sort((a, b) => a - b), middle = Math.floor(times.length / 2);
  return {
    attempted: runs.length, solved: runs.filter(run => run.metrics.success).length,
    successRate: mean(runs.map(run => Number(run.metrics.success))) * 100,
    averageTimeMs: mean(times), medianTimeMs: times.length ? (times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2) : 0,
    averageCalls: mean(runs.map(run => run.metrics.modelCalls)), averageMoves: mean(runs.map(run => run.metrics.aiMoves)),
    averageOptimalMoves: mean(runs.map(run => run.metrics.optimalMoves)),
    averageEfficiency: mean(runs.flatMap(run => run.metrics.efficiency === null ? [] : [run.metrics.efficiency])),
    fastestMs: times[0] ?? null, slowestMs: times.at(-1) ?? null,
  };
}
