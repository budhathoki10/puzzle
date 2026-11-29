import type { Difficulty, Move, State } from '../engine/puzzle';
export type Status = 'Ready' | 'Thinking' | 'Moving' | 'Paused' | 'Solved' | 'Stopped' | 'Failed' | 'Timed out';
export const TERMINAL: Status[] = ['Solved', 'Stopped', 'Failed', 'Timed out'];
export interface Limits { maxMoves: number; maxTimeMs: number; delayMs: number }
export interface CallRecord {
  number: number; moveNumber: number; attempt: number; latencyMs: number;
  outcome: 'valid' | 'invalid' | 'provider-error' | 'cancelled'; error?: string;
}
export interface MoveRecord {
  number: number; move: Move; reason: string; before: State; after: State;
  latencyMs: number; manhattanBefore: number; manhattanAfter: number; repeated: boolean;
}
export interface Metrics {
  durationMs: number; modelLatencyMs: number; averageLatencyMs: number; modelCalls: number;
  aiMoves: number; invalidResponses: number; repeatedStates: number; uniqueStates: number;
  initialManhattan: number; finalManhattan: number; optimalMoves: number;
  extraMoves: number | null; efficiency: number | null; success: boolean;
}
export interface RunRecord {
  format: '8-puzzle/run'; version: 1; id: string; timestamp: string; finishedAt: string | null;
  provider: string; model: string; simulated: boolean; difficulty: Difficulty; scrambleDepth: number | null;
  initialState: State; goalState: State; state: State; status: Status; detail: string;
  limits: Limits; moves: MoveRecord[]; calls: CallRecord[]; metrics: Metrics;
  astar: { optimalMoves: number; durationMs: number; expanded: number };
  solver?: SolverSelection;
  search?: { algorithm: SearchAlgorithm; nodesExplored: number; durationMs: number; heuristic: string | null };
}
export type SearchAlgorithm = 'bfs' | 'dfs' | 'astar' | 'greedy';
export type SolverSelection = { kind: 'llm'; provider: string; model: string; effort?: string; timeoutMs?: number } | { kind: 'search'; algorithm: SearchAlgorithm };
export interface ModelOption { id: string; label: string }
export interface ConnectionInfo { id: string; label: string; ready: boolean; detail: string; models: ModelOption[]; defaultModel: string; api: boolean; hasKey: boolean; baseUrl?: string; outputFormat?: 'json_schema' | 'json_object' | 'none' }
export interface ProviderInfo { provider: string; model: string; simulated: boolean; ready: boolean; detail: string }
export interface ConfigInfo { provider: ProviderInfo; limits: Limits; timeoutMs: number; maxStateVisits: number }
export interface BenchmarkSummary {
  attempted: number; solved: number; successRate: number; averageTimeMs: number; medianTimeMs: number;
  averageCalls: number; averageMoves: number; averageOptimalMoves: number; averageEfficiency: number;
  fastestMs: number | null; slowestMs: number | null;
}
export interface BenchmarkView {
  id: string; status: 'Running' | 'Completed' | 'Stopped' | 'Failed'; total: number;
  difficulty: Difficulty; currentRunId: string | null; runs: RunRecord[]; summary: BenchmarkSummary; error?: string;
}
