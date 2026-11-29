import { useEffect, useRef, useState } from 'react';
import type { RunRecord } from '../../shared/types';
import { PACES, reelClock, reelFileName, reelSeconds, type Pace } from '../video/reel';

type Job = { kind: 'idle' } | { kind: 'working'; progress: number } | { kind: 'ready'; url: string; seconds: number; size: number; hasSound: boolean; frameRate: number } | { kind: 'error'; message: string };
export function ReelDialog({ run, close }: { run: RunRecord; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), controller = useRef<AbortController | null>(null), blobUrl = useRef<string | null>(null);
  const [pace, setPace] = useState<Pace>('normal'), [sound, setSound] = useState(true), [job, setJob] = useState<Job>({ kind: 'idle' });
  const working = job.kind === 'working';
  useEffect(() => {
    const element = dialog.current; element?.showModal();
    const timer = setTimeout(() => { void create(); }, 0);
    return () => { clearTimeout(timer); element?.close(); controller.current?.abort(); if (blobUrl.current) URL.revokeObjectURL(blobUrl.current); };
  }, []);
  const create = async () => {
    if (controller.current) return;
    const abort = new AbortController(); controller.current = abort; setJob({ kind: 'working', progress: 0 });
    try {
      const { exportReel } = await import('../video/exportReel');
      abort.signal.throwIfAborted();
      const result = await exportReel(run, { pace, sound, signal: abort.signal,
        onProgress: progress => { if (!abort.signal.aborted) setJob({ kind: 'working', progress }); } });
      if (abort.signal.aborted) return;
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      const url = URL.createObjectURL(result.blob); blobUrl.current = url;
      setJob({ kind: 'ready', url, seconds: result.seconds, size: result.blob.size / 1e6, hasSound: result.hasSound, frameRate: result.frameRate });
    } catch (error) {
      if (!abort.signal.aborted) setJob({ kind: 'error', message: error instanceof Error ? error.message : 'Could not export this reel' });
    } finally { if (controller.current === abort) controller.current = null; }
  };
  const cancel = () => { controller.current?.abort(); setJob({ kind: 'idle' }); };
  return <dialog ref={dialog} className="reel-dialog" aria-labelledby="reel-title" onCancel={event => { event.preventDefault(); close(); }}>
    <div className="section-heading"><div><span className="eyebrow">1080 × 1920 / MP4 / UP TO 60 FPS</span><h2 id="reel-title">Download as reel</h2></div><button onClick={close} aria-label="Close reel exporter">Close</button></div>
    {job.kind === 'ready' ? <>
      <video className="reel-preview" src={job.url} controls playsInline preload="metadata" aria-label="Reel preview" />
      <p className="fine" role="status">{reelClock(job.seconds)} · {job.frameRate} fps · {job.size.toFixed(1)} MB · {job.hasSound ? 'Sound effects included' : 'Silent video'}. Ready to post as a reel.{sound && !job.hasSound ? ' This browser could not encode audio.' : ''}</p>
      <div className="button-row"><button onClick={() => { if (blobUrl.current) URL.revokeObjectURL(blobUrl.current); blobUrl.current = null; setJob({ kind: 'idle' }); }}>Change options</button><a className="download-reel-link" href={job.url} download={reelFileName(run)}>Download MP4</a></div>
    </> : <>
      <p className="reel-description">A relaxed introduction with 3 seconds per sentence, a 2-second pause, then every recorded move and the actual result. Made locally in your browser.</p>
      {run.simulated && <p className="reel-simulation">SIMULATED DEMO is shown throughout this video.</p>}
      <label>Reel pace<select value={pace} disabled={working} onChange={event => setPace(event.target.value as Pace)}>{(Object.keys(PACES) as Pace[]).map(key => <option key={key} value={key}>{PACES[key].label}</option>)}</select></label>
      <p className="fine">{run.moves.length} moves · {reelClock(reelSeconds(run, pace))} long. Long explanations may be shortened on screen.</p>
      <label className="reel-sound"><input type="checkbox" checked={sound} disabled={working} onChange={event => setSound(event.target.checked)} /> Include sound effects</label>
      {working && <div className="reel-progress" role="status"><label>Creating reel… {Math.round(job.progress * 100)}%<progress aria-label="Reel export progress" value={job.progress} max={1} /></label><p className="fine">Keep this window open. Long runs can take a few minutes to encode.</p></div>}
      {job.kind === 'error' && <p className="error" role="alert">{job.message}</p>}
      <div className="button-row">{working ? <button onClick={cancel}>Cancel export</button> : <button className="primary" onClick={() => { void create(); }}>{job.kind === 'error' ? 'Try again' : 'Create reel'}</button>}</div>
    </>}
  </dialog>;
}
