import { useEffect, useRef, useState } from 'react';
import { applyMove, getAllowedMoves, GOAL, isGoal, manhattanDistance, type Difficulty, type Move, type State } from '../engine/puzzle';
import { TERMINAL, type BenchmarkView, type ConfigInfo, type Limits, type RunRecord, type SolverSelection, type ConnectionInfo } from '../shared/types';
import { ALGORITHMS, solverLabel } from '../shared/solvers';
import { api, downloadJson, percent, time } from './api';
import { Board } from './components/Board';
import { Metrics } from './components/Metrics';
import { MoveHistory } from './components/MoveHistory';
import { Replay } from './components/Replay';
import { Benchmark } from './components/Benchmark';
import { ReelDialog } from './components/ReelDialog';
import { SolverPicker } from './components/SolverPicker';
interface Puzzle { id: string; state: State; difficulty: Difficulty; scrambleDepth: number | null }
type Tab = 'Play' | 'Benchmark' | 'History';
function storedSolver(): SolverSelection | null {
  try { const value = JSON.parse(localStorage.getItem('8puzzle.solver') ?? 'null') as SolverSelection | null;
    if (value?.kind === 'search' && Object.hasOwn(ALGORITHMS, value.algorithm) || value?.kind === 'llm' && typeof value.provider === 'string' && typeof value.model === 'string') return value;
  } catch { /* invalid preference is ignored */ } return null;
}

export function App() {
  const [config, setConfig] = useState<ConfigInfo | null>(null), [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('easy'), [tab, setTab] = useState<Tab>('Play');
  const [mode, setMode] = useState<'ai' | 'manual'>('ai'), [run, setRun] = useState<RunRecord | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkView | null>(null), [history, setHistory] = useState<RunRecord[]>([]);
  const [replay, setReplay] = useState<RunRecord | null>(null), [pending, setPending] = useState(false), [error, setError] = useState('');
  const [reelRun, setReelRun] = useState<RunRecord | null>(null);
  const [initialSelection] = useState(storedSolver), [solver, setSolver] = useState<SolverSelection>(initialSelection ?? { kind: 'llm', provider: 'codex-cli', model: '' });
  const [connections, setConnections] = useState<ConnectionInfo[]>([]), [checking, setChecking] = useState(true);
  const restoredActiveSolver = useRef(false);
  const [limits, setLimits] = useState<Limits>({ maxMoves: 200, maxTimeMs: 180000, delayMs: 500 });
  const [manualState, setManualState] = useState<State>(GOAL), [manualMoves, setManualMoves] = useState<Move[]>([]);
  const [manualStart, setManualStart] = useState<number | null>(null), [manualEnd, setManualEnd] = useState<number | null>(null), [clock, setClock] = useState(0);
  const busy = !!run && !TERMINAL.includes(run.status) || benchmark?.status === 'Running';
  const selectedConnection = connections.find(connection => solver.kind === 'llm' && connection.id === solver.provider);
  const solverReady = solver.kind === 'search' || !!selectedConnection?.ready && !!solver.model;
  const simulated = solver.kind === 'llm' && solver.provider === 'mock';
  const selectedName = solver.kind === 'search' ? ALGORITHMS[solver.algorithm] : `${selectedConnection?.label ?? solver.provider}${solver.model ? ` · ${solver.model}` : ''}`;
  const changeSolver = (next: SolverSelection) => { setSolver(next); setRun(null); try { localStorage.setItem('8puzzle.solver', JSON.stringify(next)); } catch { /* optional preference */ } };
  const refreshConnections = async () => { setChecking(true); try { setConnections(await api<ConnectionInfo[]>('/providers?fresh=1')); } catch (cause) { setError((cause as Error).message); } finally { setChecking(false); } };
  useEffect(() => {
    let cancelled = false;
    void api<ConnectionInfo[]>('/providers').then(items => {
      if (cancelled) return; setConnections(items);
      if (!initialSelection && !restoredActiveSolver.current) { const preferred = items.find(item => item.ready && item.id !== 'mock'); if (preferred) setSolver({ kind: 'llm', provider: preferred.id, model: preferred.defaultModel }); }
    }).catch(cause => { if (!cancelled) setError((cause as Error).message); }).finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [initialSelection]);
  const refreshHistory = async () => setHistory(await api<RunRecord[]>('/runs'));
  const install = (next: Puzzle) => {
    setPuzzle(next); setDifficulty(next.difficulty); setRun(null); setManualState(next.state);
    setManualMoves([]); setManualStart(null); setManualEnd(null); setReplay(null);
  };
  useEffect(() => {
    let cancelled = false;
    void Promise.all([api<ConfigInfo>('/config'), api<Puzzle>('/puzzles', { difficulty: 'easy' }),
      api<{ run: RunRecord | null; benchmark: BenchmarkView | null }>('/activity')]).then(([info, next, activity]) => {
      if (cancelled) return;
      setConfig(info); setLimits({ ...info.limits, delayMs: Math.min(2000, Math.max(300, info.limits.delayMs)) });
      if (activity.run && activity.benchmark?.status !== 'Running') {
        install({ id: '', state: activity.run.initialState, difficulty: activity.run.difficulty, scrambleDepth: activity.run.scrambleDepth }); setRun(activity.run);
        if (activity.run.solver) { restoredActiveSolver.current = true; setSolver(activity.run.solver); }
      } else install(next);
      setBenchmark(activity.benchmark);
      if (activity.benchmark?.status === 'Running') setTab('Benchmark');
    }).catch(err => { if (!cancelled) setError((err as Error).message); });
    return () => { cancelled = true; };
  }, []);
  const runId = run?.id, running = !!run && !TERMINAL.includes(run.status);
  useEffect(() => {
    if (!runId || !running) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try { const next = await api<RunRecord>(`/runs/${runId}`); if (!cancelled) setRun(next); }
      catch (err) { if (!cancelled) setError(`Connection lost: ${(err as Error).message}. The server may still be solving. Stop is available after reconnecting.`); }
      if (!cancelled) timer = setTimeout(() => { void poll(); }, 100);
    };
    void poll(); return () => { cancelled = true; clearTimeout(timer); };
  }, [runId, running]);
  const benchmarkId = benchmark?.id, batchRunning = benchmark?.status === 'Running';
  useEffect(() => {
    if (!benchmarkId || !batchRunning) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try { const next = await api<BenchmarkView>(`/benchmarks/${benchmarkId}`); if (!cancelled) setBenchmark(next); }
      catch (err) { if (!cancelled) setError((err as Error).message); }
      if (!cancelled) timer = setTimeout(() => { void poll(); }, 300);
    };
    void poll(); return () => { cancelled = true; clearTimeout(timer); };
  }, [benchmarkId, batchRunning]);
  useEffect(() => {
    if (tab !== 'History') return;
    let cancelled = false;
    void api<RunRecord[]>('/runs').then(records => { if (!cancelled) setHistory(records); }).catch(err => { if (!cancelled) setError((err as Error).message); });
    return () => { cancelled = true; };
  }, [tab]);
  useEffect(() => {
    if (manualStart === null || manualEnd !== null) return;
    const timer = setInterval(() => setClock(performance.now()), 50); return () => clearInterval(timer);
  }, [manualStart, manualEnd]);
  const perform = (work: () => Promise<void>) => {
    if (pending) return;
    setPending(true); setError('');
    void work().catch(err => setError((err as Error).message)).finally(() => setPending(false));
  };
  const newPuzzle = (level: Difficulty = difficulty) => perform(async () => install(await api<Puzzle>('/puzzles', { difficulty: level })));
  const start = () => perform(async () => {
    if (!puzzle) return;
    setRun(await api<RunRecord>('/runs', { ...(puzzle.id ? { puzzleId: puzzle.id } : { initialState: puzzle.state, difficulty: puzzle.difficulty }), limits, solver }));
  });
  const control = (action: 'pause' | 'resume' | 'stop') => perform(async () => { if (run) setRun(await api<RunRecord>(`/runs/${run.id}/${action}`, {})); });
  const reset = () => { if (puzzle) install(puzzle); };
  const manualMove = (move: Move) => {
    if (busy || mode !== 'manual' || isGoal(manualState) || !getAllowedMoves(manualState, manualMoves.at(-1) ?? null).includes(move)) return;
    const now = performance.now(), next = applyMove(manualState, move);
    if (manualStart === null) setManualStart(now);
    setClock(now); setManualState(next); setManualMoves([...manualMoves, move]); if (isGoal(next)) setManualEnd(now);
  };
  const boardState = mode === 'manual' ? manualState : run?.state ?? puzzle?.state ?? GOAL;
  const status = mode === 'manual' ? manualMoves.length ? isGoal(manualState) ? 'Solved' : 'Playing' : 'Ready' : run?.status ?? 'Ready';
  const lastMove = run?.moves.at(-1), manualDuration = manualStart === null ? 0 : Math.max(0, (manualEnd ?? clock) - manualStart);
  const validLimits = limits.maxMoves >= 1 && Number.isInteger(limits.maxMoves) && limits.maxTimeMs >= 10 && Number.isInteger(limits.maxTimeMs) && !!config && limits.maxMoves <= config.limits.maxMoves && limits.maxTimeMs <= config.limits.maxTimeMs;

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('Play'); setReplay(null); }}><span className="brand-icon" aria-hidden="true">8<span /></span><span>PUZZLE<span className="brand-light"> / AI LAB</span></span></a>
      <nav aria-label="Main navigation">{(['Play', 'Benchmark', 'History'] as Tab[]).map(item => <button key={item} aria-current={tab === item && !replay ? 'page' : undefined} onClick={() => { setTab(item); setReplay(null); }}>{item}{item === 'Benchmark' && batchRunning && <span className="nav-dot" />}</button>)}</nav>
      <span className="provider-badge"><span className="dot" />{checking ? 'Checking AI connections' : selectedConnection?.ready || solver.kind === 'search' ? 'Connected' : 'Select an AI'}</span>
    </header>
    <main>
      <div className="page-heading"><div><h1>8 Puzzle</h1><p>Choose an AI. Watch it solve. Compare the result.</p></div></div>
      {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => config ? setError('') : window.location.reload()}>{config ? 'Dismiss' : 'Reload application'}</button></div>}
      {simulated && <div className="simulation-banner"><p><strong>Simulation selected.</strong> This tests the app, not a real AI model.</p></div>}
      {!config || !puzzle ? <div className="loading">Loading puzzle…</div> : replay ? <Replay key={replay.id} run={replay} close={() => setReplay(null)} exportReel={() => setReelRun(replay)} /> : tab === 'Benchmark' ? <Benchmark config={{ ...config, provider: { provider: solver.kind === 'search' ? 'search' : solver.provider, model: selectedName, ready: solverReady, simulated, detail: '' } }} view={benchmark} busy={busy} pending={pending}
        start={(level, count, settings) => perform(async () => { setBenchmark(await api<BenchmarkView>('/benchmarks', { difficulty: level, count, limits: settings, solver })); })}
        stop={() => perform(async () => { if (benchmark) setBenchmark(await api<BenchmarkView>(`/benchmarks/${benchmark.id}/stop`, {})); })} replay={setReplay} /> : tab === 'History' ? <section className="history-view">
          <div className="section-heading"><div><span className="eyebrow">SAVED LOCALLY ON THIS SERVER</span><h2>Run history</h2><p className="fine">The latest 40 attempts. Every completed attempt remains in the runs directory until you remove it.</p></div><button disabled={pending} onClick={() => perform(refreshHistory)}>Refresh history</button></div>
          {!history.length ? <div className="empty-history"><h3>No saved attempts yet.</h3><p>Complete or stop an AI solve to create a replayable JSON record.</p></div> : <div className="history-list">{history.map(record => <article key={record.id}>
            <div><span className={`status status-${record.status.toLowerCase().replaceAll(' ', '-')}`}>{record.status}</span><h3>{solverLabel(record)}{record.simulated && <span className="sim-label">SIMULATED</span>}</h3><p className="fine">{new Date(record.timestamp).toLocaleString()} · {record.difficulty} · {record.solver?.kind === 'search' ? 'Search benchmark' : 'Language model'}</p></div>
            <div className="history-stats"><span>{record.metrics.aiMoves} moves</span><span>{time(record.metrics.durationMs)}</span><span>{percent(record.metrics.efficiency)} efficiency</span></div>
            <div className="button-row"><button onClick={() => setReplay(record)}>Replay run</button><button onClick={() => setReelRun(record)}>Download as reel</button><button aria-label={`Export run ${record.id}`} onClick={() => downloadJson(record, `${record.id}.json`)}>JSON ↓</button></div>
          </article>)}</div>}
        </section> : <>
        <div className="workspace">
          <aside className="setup-panel"><h2>Your solver</h2>
            <div className="segmented mode-picker" aria-label="Play mode"><button disabled={busy || pending} aria-pressed={mode === 'ai'} onClick={() => setMode('ai')}>AI solver</button><button disabled={busy || pending} aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>Manual play</button></div>
            {mode === 'ai' && <SolverPicker connections={connections} selection={solver} disabled={busy || pending} loading={checking} change={changeSolver} refresh={refreshConnections} />}
            <details className="advanced-settings"><summary>Run settings</summary>
            <div className="input-pair"><label>Max AI moves<input aria-label="Maximum AI moves" type="number" min={1} max={config.limits.maxMoves} disabled={busy || pending} value={limits.maxMoves} onChange={e => setLimits({ ...limits, maxMoves: Number(e.target.value) })} /></label><label>Max seconds<input aria-label="Maximum seconds" type="number" min={0.01} max={config.limits.maxTimeMs / 1000} disabled={busy || pending} value={limits.maxTimeMs / 1000} onChange={e => setLimits({ ...limits, maxTimeMs: Math.round(Number(e.target.value) * 1000) })} /></label></div>
            <label className="range-label">Time between moves <span>{time(limits.delayMs)}</span><input aria-label="Time between moves" type="range" min={300} max={2000} step={100} disabled={busy || pending} value={Math.max(300, limits.delayMs)} onChange={e => setLimits({ ...limits, delayMs: Number(e.target.value) })} /></label>
            {solver.kind === 'llm' && <label>Request timeout, seconds<input aria-label="Request timeout seconds" type="number" min={1} max={300} value={(solver.timeoutMs ?? Math.max(solver.provider.endsWith('-cli') ? 60000 : 0, config.timeoutMs)) / 1000} disabled={busy || pending} onChange={event => changeSolver({ ...solver, timeoutMs: Number(event.target.value) * 1000 })} /></label>}
            </details>
            <p className="fine solver-note">{solver.kind === 'llm' ? 'The selected model chooses every move. A* is used only for comparison.' : 'Search mode computes a path, then plays it back. Model calls stay at zero.'}</p>
          </aside>
          <section className="puzzle-panel"><div className="puzzle-meta"><label className="difficulty-control"><span className="sr-only">Difficulty</span><select aria-label="Difficulty" value={difficulty} disabled={busy || pending} onChange={event => newPuzzle(event.target.value as Difficulty)}><option value="easy">Easy</option><option value="hard">Hard</option><option value="extreme">Extremely hard</option></select></label><span className={`status status-${status.toLowerCase().replaceAll(' ', '-')}`} role="status">{status}</span><button className="shuffle-button" disabled={busy || pending} onClick={() => newPuzzle()}>Shuffle</button></div>
            <div className="board-wrap"><Board state={boardState} onMove={mode === 'manual' && !busy && !isGoal(manualState) ? manualMove : undefined} previous={manualMoves.at(-1) ?? null} /></div>
            <div className="board-caption"><span><i /> In position</span><span>Manhattan distance <strong>{manhattanDistance(boardState)}</strong></span></div>
            {mode === 'ai' && <div className="live-metrics"><div><span>Wall time</span><strong data-testid="duration">{time(run?.metrics.durationMs ?? 0)}</strong></div><div><span>Moves</span><strong>{run?.metrics.aiMoves ?? 0}</strong></div><div><span>{run?.solver?.kind === 'search' ? 'States explored' : 'Model calls'}</span><strong>{run?.search?.nodesExplored ?? run?.metrics.modelCalls ?? 0}</strong></div></div>}
            {mode === 'manual' ? <><div className="manual-score"><span>Human moves <strong>{manualMoves.length}</strong></span><span>Human time <strong>{time(manualDuration)}</strong></span></div><p className="board-instruction">{isGoal(manualState) ? 'Puzzle solved. Start a new puzzle to play again.' : 'Click an adjacent tile to slide it into the blank.'}</p></> : <>
              <div className="button-row solve-controls">{running ? <><button className="primary" disabled={pending} onClick={() => control(run?.status === 'Paused' ? 'resume' : 'pause')}>{run?.status === 'Paused' ? 'Resume' : 'Pause'}</button><button className="danger" disabled={pending} onClick={() => control('stop')}>Stop</button></> : <button className="primary solve-button" disabled={busy || pending || !solverReady || !validLimits} onClick={start}>{pending ? 'Starting…' : solver.kind === 'search' ? 'Run search' : 'Let AI Solve'} <span aria-hidden="true">→</span></button>}</div>
              <div className="current-decision" aria-live="polite"><span className="subtle">{run ? solverLabel(run) : selectedName}</span><p>{lastMove ? `${lastMove.move} · ${lastMove.reason}` : solver.kind === 'search' ? 'Compute a search path and compare its performance.' : 'Your AI model will choose one legal move at a time.'}</p></div>
            </>}
            <div className="button-row puzzle-actions"><button disabled={busy || pending} onClick={() => newPuzzle()}>Start New Puzzle</button><button disabled={busy || pending} onClick={reset}>Reset</button></div>
            {run && mode === 'ai' && <div className={`run-detail ${run.status === 'Failed' || run.status === 'Timed out' ? 'error' : ''}`}><p>{run.detail}</p>{TERMINAL.includes(run.status) && <div className="button-row run-downloads"><button onClick={() => setReelRun(run)}>Download as reel</button><button onClick={() => downloadJson(run, `${run.id}.json`)}>Export run JSON ↓</button></div>}</div>}
          </section>
          <details className="measure-details"><summary>Detailed measurements</summary><Metrics run={run} /></details>
        </div>
        <details className="history-details"><summary>Move history · {run?.moves.length ?? 0} moves</summary><MoveHistory run={run} /></details>
        </>}
      <footer><span>8-PUZZLE / EXPERIMENT LAB</span><p>LLMs are not guaranteed to solve every puzzle efficiently. They may repeat states, choose invalid moves, or use more moves than an optimal search algorithm.</p></footer>
    </main>
    {reelRun && <ReelDialog key={reelRun.id} run={reelRun} close={() => setReelRun(null)} />}
  </div>;
}
