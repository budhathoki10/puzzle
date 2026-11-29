import type { RunRecord } from '../../shared/types';
import { percent, time } from '../api';
export function Metrics({ run }: { run: RunRecord | null }) {
  const m = run?.metrics;
  const items: [string, string | number][] = [
    ['Total model latency', time(m?.modelLatencyMs ?? 0)], ['Average / call', time(m?.averageLatencyMs ?? 0)],
    ['Model calls', m?.modelCalls ?? 0], ['Invalid responses', m?.invalidResponses ?? 0],
    ['Repeated states', m?.repeatedStates ?? 0], ['Unique states', m?.uniqueStates ?? 0],
    ['Initial Manhattan', m?.initialManhattan ?? '—'], ['Final Manhattan', m?.finalManhattan ?? '—'],
  ];
  return <section className="metrics-panel" aria-label="Run measurements">
    <div className="section-heading"><span className="eyebrow">03 / MEASURE</span><span className="subtle">{run?.simulated ? 'SIMULATED' : 'SERVER TIMER'}</span></div>
    <div className="big-metrics"><div><span>Wall-clock time</span><strong>{time(m?.durationMs ?? 0)}</strong></div><div><span>{run?.solver?.kind === 'search' ? 'Search moves' : 'AI moves'}</span><strong>{m?.aiMoves ?? 0}<small> / {run?.limits.maxMoves ?? '—'}</small></strong></div></div>
    {run?.search && <p className="fine">Search computation: {time(run.search.durationMs)} · {run.search.nodesExplored} states explored · {run.search.heuristic ?? 'No heuristic'}</p>}
    <p className="fine">Includes API and network latency, viewing delays, and pauses. Stops when the run ends.</p>
    <dl className="metric-list">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="baseline"><div className="section-heading"><strong>A* baseline</strong><span className="subtle">MANHATTAN</span></div>
      <div className="comparison"><div><span>Optimal</span><b>{m?.optimalMoves ?? '—'}</b></div><div><span>{run?.solver?.kind === 'search' ? 'Search' : 'AI'}</span><b>{m?.aiMoves ?? '—'}</b></div><div><span>Extra</span><b>{m?.extraMoves ?? '—'}</b></div></div>
      <div className="efficiency"><span>Path efficiency</span><strong>{percent(m?.efficiency ?? null)}</strong></div>
      <p className="fine">Optimal ÷ AI moves × 100. Shown for solved runs only. A* never supplies moves to the model.</p>
      {run && <p className="fine">A* search: {time(run.astar.durationMs)} · {run.astar.expanded.toLocaleString()} states expanded</p>}
    </div>
  </section>;
}
