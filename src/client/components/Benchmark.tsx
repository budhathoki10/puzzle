import { useState } from 'react';
import type { Difficulty } from '../../engine/puzzle';
import type { BenchmarkView, ConfigInfo, Limits, RunRecord } from '../../shared/types';
import { percent, time, downloadJson } from '../api';
export function Benchmark({ config, view, busy, pending, start, stop, replay }: {
  config: ConfigInfo; view: BenchmarkView | null; busy: boolean; pending: boolean;
  start: (difficulty: Difficulty, count: number, limits: Limits) => void; stop: () => void; replay: (run: RunRecord) => void;
}) {
  const [difficulty, setDifficulty] = useState<Difficulty>('easy'), [count, setCount] = useState(3);
  const [moves, setMoves] = useState(config.limits.maxMoves), [seconds, setSeconds] = useState(config.limits.maxTimeMs / 1000);
  const summary = view?.summary;
  return <section className="benchmark-view"><div className="page-intro"><span className="eyebrow">REPEATABLE MEASUREMENTS</span><h2>One puzzle at a time.</h2><p>Run a batch with one provider and fixed limits. Calls stay sequential. Each attempt is saved to run history.</p></div>
    <p className="fine">Selected solver: {config.provider.model}. Change your solver on the Play screen.</p><div className="benchmark-controls"><label>Difficulty<select value={difficulty} disabled={busy} onChange={e => setDifficulty(e.target.value as Difficulty)}><option value="easy">Easy</option><option value="hard">Hard</option><option value="extreme">Extremely hard</option></select></label>
      <label>Puzzles<input type="number" min={1} max={20} value={count} disabled={busy} onChange={e => setCount(Number(e.target.value))} /></label>
      <label>Max moves / puzzle<input type="number" min={1} max={config.limits.maxMoves} value={moves} disabled={busy} onChange={e => setMoves(Number(e.target.value))} /></label>
      <label>Max seconds / puzzle<input type="number" min={0.01} max={config.limits.maxTimeMs / 1000} value={seconds} disabled={busy} onChange={e => setSeconds(Number(e.target.value))} /></label>
      {view?.status === 'Running' ? <button className="danger" disabled={pending} onClick={stop}>Stop benchmark</button> : <button className="primary" disabled={busy || pending || !config.provider.ready || count < 1 || count > 20 || !Number.isInteger(count) || moves < 1 || seconds <= 0} onClick={() => start(difficulty, count, { maxMoves: moves, maxTimeMs: Math.round(seconds * 1000), delayMs: 0 })}>Run benchmark →</button>}
    </div>
    <p className="fine">{config.provider.simulated ? 'SIMULATED provider. These numbers are application-flow tests, not LLM performance.' : 'Each move spends a model request. A correction can double calls per move. Review your provider pricing before a large batch.'} Viewing delays are disabled in benchmarks.</p>
    {view && <><div className="section-heading"><h3>{view.status} · {summary?.attempted} / {view.total} attempted</h3><button onClick={() => downloadJson(view, `benchmark-${view.id}.json`)}>Export batch JSON</button></div>
      {view.error && <p className="error" role="alert">{view.error}</p>}
      <div className="summary-grid">{[
        ['Solved', `${summary?.solved} / ${summary?.attempted}`], ['Success rate', percent(summary?.successRate ?? 0)],
        ['Average time', time(summary?.averageTimeMs ?? 0)], ['Median time', time(summary?.medianTimeMs ?? 0)],
        ['Average calls', summary?.averageCalls.toFixed(1)], ['Average AI moves', summary?.averageMoves.toFixed(1)],
        ['Average A* moves', summary?.averageOptimalMoves.toFixed(1)], ['Efficiency, solved only', summary?.solved ? percent(summary.averageEfficiency) : '—'],
        ['Fastest attempt', summary?.fastestMs === null ? '—' : time(summary?.fastestMs ?? 0)], ['Slowest attempt', summary?.slowestMs === null ? '—' : time(summary?.slowestMs ?? 0)],
      ].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <p className="fine">Time, calls, moves, and A* averages include all completed attempts, including failures and stopped runs. Efficiency averages include solved attempts only.</p>
      <div className="table-scroll"><table><thead><tr><th>Attempt</th><th>Outcome</th><th>Time</th><th>AI moves</th><th>A*</th><th>Calls</th><th>Efficiency</th><th>Review</th></tr></thead><tbody>{view.runs.map((run, i) => <tr key={run.id}><td>{i + 1}</td><td>{run.status}</td><td>{time(run.metrics.durationMs)}</td><td>{run.metrics.aiMoves}</td><td>{run.metrics.optimalMoves}</td><td>{run.metrics.modelCalls}</td><td>{percent(run.metrics.efficiency)}</td><td><button onClick={() => replay(run)}>Replay</button></td></tr>)}</tbody></table></div>
    </>}
  </section>;
}
