import type { RunRecord, SearchAlgorithm } from './types';
export const ALGORITHMS: Record<SearchAlgorithm, string> = { bfs: 'Breadth-First Search (BFS)', dfs: 'Depth-First Search (DFS)', astar: 'A* Search', greedy: 'Greedy Best-First Search' };
export const solverLabel = (run: RunRecord) => run.solver?.kind === 'search' ? ALGORITHMS[run.solver.algorithm] : `${run.provider === 'codex-cli' ? 'Codex' : run.provider === 'claude-cli' ? 'Claude' : run.provider} · ${run.model}`;
export const isSearchRun = (run: RunRecord) => run.solver?.kind === 'search';
