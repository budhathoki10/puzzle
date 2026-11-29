import type { RunRecord } from '../../shared/types';
import { time } from '../api';
const arrows = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
export function MoveHistory({ run }: { run: RunRecord | null }) {
  return <section className="move-log"><div className="section-heading"><h2>Decision log</h2><span className="subtle">{run?.moves.length ?? 0} MOVES</span></div>
    <div className="log-scroll" tabIndex={0} aria-label="Scrollable move history">
      {!run?.moves.length && <div className="empty-log"><span className="empty-symbol">↳</span><p>Every move has a reason.</p><span className="fine">Start a solve to follow the model's decisions here.</span></div>}
      {run?.moves.slice().reverse().map(step => <article className="log-entry" key={step.number}>
        <span className="move-number">{String(step.number).padStart(2, '0')}</span><div><div className="log-title"><strong>{arrows[step.move]} {step.move}</strong><span>{time(step.latencyMs)}</span></div>
          <p>{step.reason}</p><code>Manhattan {step.manhattanBefore} → {step.manhattanAfter}{step.repeated ? ' · repeated state' : ''}</code>
        </div></article>)}
    </div>
    {!!run?.calls.some(call => call.outcome !== 'valid') && <details className="call-errors"><summary>Rejected responses and call errors</summary>{run.calls.filter(call => call.outcome !== 'valid').map(call => <p key={call.number}>Call {call.number} · {call.outcome} · {call.error} · {time(call.latencyMs)}</p>)}</details>}
  </section>;
}
