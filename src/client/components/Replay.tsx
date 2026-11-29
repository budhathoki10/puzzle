import { useEffect, useMemo, useState } from 'react';
import { verifyReplay } from '../../engine/replay';
import type { RunRecord } from '../../shared/types';
import { Board } from './Board';
import { Metrics } from './Metrics';
import { downloadJson } from '../api';
import { solverLabel } from '../../shared/solvers';
export function Replay({ run, close, exportReel }: { run: RunRecord; close: () => void; exportReel: () => void }) {
  const result = useMemo(() => { try { return { states: verifyReplay(run), error: '' }; } catch (error) { return { states: [], error: (error as Error).message }; } }, [run]);
  const [index, setIndex] = useState(0), [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setIndex(value => { if (value >= result.states.length - 1) { setPlaying(false); return value; } return value + 1; }), 650);
    return () => clearInterval(timer);
  }, [playing, result.states.length]);
  const step = run.moves[index - 1];
  return <section className="replay-view"><div className="section-heading"><div><span className="eyebrow">VERIFIED REPLAY</span><h2>{run.simulated ? 'Simulated run' : solverLabel(run)}</h2></div><button onClick={close}>Close replay</button></div>
    {result.error ? <p role="alert">Replay rejected: {result.error}</p> : <div className="replay-grid"><div className="replay-board"><Board state={result.states[index]} /><label className="range-label">Move {index} of {run.moves.length}<input aria-label="Replay move" type="range" min={0} max={run.moves.length} value={index} onChange={e => { setPlaying(false); setIndex(Number(e.target.value)); }} /></label>
      <div className="button-row"><button onClick={() => { setPlaying(false); setIndex(Math.max(0, index - 1)); }} disabled={!index}>Previous</button><button onClick={() => { if (index === run.moves.length) setIndex(0); setPlaying(!playing); }} disabled={!run.moves.length}>{playing ? 'Pause replay' : 'Play replay'}</button><button onClick={() => { setPlaying(false); setIndex(Math.min(run.moves.length, index + 1)); }} disabled={index === run.moves.length}>Next</button></div>
      <p className="replay-reason">{step ? `${step.move}: ${step.reason}` : 'Initial puzzle state'}</p><code className="state-code">[{result.states[index].join(', ')}]</code>
      <div className="button-row replay-downloads"><button onClick={exportReel}>Download as reel</button><button onClick={() => downloadJson(run, `${run.id}.json`)}>Export run JSON</button></div></div><Metrics run={run} /></div>}
  </section>;
}
