import { useEffect, useRef, useState } from 'react';
import type { ConnectionInfo, SolverSelection } from '../../shared/types';
import { ALGORITHMS } from '../../shared/solvers';
import { api } from '../api';

export function SolverPicker({ connections, selection, disabled, loading, change, refresh }: {
  connections: ConnectionInfo[]; selection: SolverSelection; disabled: boolean; loading: boolean;
  change: (value: SolverSelection) => void; refresh: () => Promise<void>;
}) {
  const [setup, setSetup] = useState<ConnectionInfo | null>(null), [modelError, setModelError] = useState(''), [loadingModels, setLoadingModels] = useState(false);
  const [catalogue, setCatalogue] = useState<Record<string, ConnectionInfo['models']>>({});
  const current = connections.find(connection => selection.kind === 'llm' && connection.id === selection.provider);
  const models = current ? catalogue[current.id] ?? current.models : [];
  const loadModels = async () => {
    if (!current) return; setModelError(''); setLoadingModels(true);
    try { const next = await api<ConnectionInfo['models']>(`/providers/${current.id}/models`); setCatalogue({ ...catalogue, [current.id]: next }); if (selection.kind === 'llm' && !selection.model && next.length) change({ ...selection, model: next[0].id }); }
    catch (error) { setModelError((error as Error).message); } finally { setLoadingModels(false); }
  };
  return <div className="solver-picker">
    <label>Solver type<select aria-label="Solver type" value={selection.kind} disabled={disabled} onChange={event => change(event.target.value === 'search' ? { kind: 'search', algorithm: 'astar' } : { kind: 'llm', provider: connections.find(c => c.ready && c.id !== 'mock')?.id ?? 'codex-cli', model: connections.find(c => c.ready && c.id !== 'mock')?.defaultModel ?? '' })}><option value="llm">AI language model</option><option value="search">Search benchmark</option></select></label>
    {selection.kind === 'search' ? <><label>Search algorithm<select aria-label="Search algorithm" disabled={disabled} value={selection.algorithm} onChange={event => change({ kind: 'search', algorithm: event.target.value as 'bfs' | 'dfs' | 'astar' | 'greedy' })}>{Object.entries(ALGORITHMS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><p className="connection-note">Deterministic search comparison. This measures a search algorithm, not an LLM.</p></> : <>
      <label>AI provider<select aria-label="AI provider" disabled={disabled || loading} value={selection.provider} onChange={event => { const next = connections.find(c => c.id === event.target.value); setModelError(''); change({ kind: 'llm', provider: event.target.value, model: next?.defaultModel ?? '' }); }}>{!connections.length && <option value={selection.provider}>Checking local AI…</option>}{connections.map(connection => <option key={connection.id} value={connection.id}>{connection.label}{connection.ready ? ' · ready' : ''}</option>)}</select></label>
      <label>Model<select aria-label="AI model" value={models.some(model => model.id === selection.model) ? selection.model : '__custom'} disabled={disabled || loading} onChange={event => change({ ...selection, model: event.target.value === '__custom' ? '' : event.target.value })}>{models.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}<option value="__custom">Enter a model ID…</option></select></label>
      {!models.some(model => model.id === selection.model) && <label className="custom-model">Model ID<input aria-label="Model ID" value={selection.model} disabled={disabled || loading} autoComplete="off" placeholder="Provider's model identifier" onChange={event => change({ ...selection, model: event.target.value })} /></label>}
      <p className={`connection-note ${current?.ready ? 'connected' : ''}`} aria-live="polite">{loading ? 'Checking CLI sign-in and local models…' : current?.detail || 'Choose an AI provider.'}</p>
      <div className="connection-actions"><button disabled={disabled || loading} onClick={() => { void refresh(); }}>{loading ? 'Checking…' : 'Check connections'}</button>{current?.api && <button disabled={disabled} onClick={() => setSetup(current)}>Set up connection</button>}{current?.api && <button disabled={disabled || loadingModels} onClick={() => { void loadModels(); }}>{loadingModels ? 'Loading…' : 'Load models'}</button>}</div>
      {modelError && <p className="error" role="alert">{modelError}</p>}
      {selection.provider.endsWith('-cli') && <label>Reasoning effort<select aria-label="Reasoning effort" disabled={disabled} value={selection.effort ?? 'default'} onChange={event => change({ ...selection, effort: event.target.value })}>{['default', 'low', 'medium', 'high'].map(effort => <option key={effort}>{effort}</option>)}</select></label>}
    </>}
    {setup && <ConnectionDialog connection={setup} close={() => setSetup(null)} saved={async () => { await refresh(); await loadModels(); }} />}
  </div>;
}
function ConnectionDialog({ connection, close, saved }: { connection: ConnectionInfo; close: () => void; saved: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null), [key, setKey] = useState(''), [baseUrl, setBaseUrl] = useState(connection.baseUrl ?? ''), [format, setFormat] = useState(connection.outputFormat ?? 'json_schema');
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  const submit = async (removeKey = false) => {
    setPending(true); setError('');
    try { await api(`/providers/${connection.id}/configure`, { apiKey: key, baseUrl, outputFormat: format, removeKey }); setKey(''); await saved(); close(); }
    catch (cause) { setError((cause as Error).message); } finally { setPending(false); }
  };
  return <dialog ref={dialog} className="reel-dialog connection-dialog" aria-labelledby="connection-title" onCancel={event => { event.preventDefault(); if (!pending) close(); }}><div className="section-heading"><h2 id="connection-title">Set up {connection.label}</h2><button disabled={pending} onClick={close}>Close</button></div>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}><label>API key<input aria-label="API key" type="password" autoComplete="off" value={key} placeholder={connection.hasKey ? 'Saved key kept if blank' : connection.id === 'ollama' || connection.id === 'openai-compatible' ? 'Optional for local endpoints' : 'Paste your API key'} onChange={event => setKey(event.target.value)} /></label><label>API base URL<input aria-label="API base URL" type="url" required value={baseUrl} onChange={event => setBaseUrl(event.target.value)} /></label>
      <details><summary>Response format</summary><label>Format<select aria-label="Response format" value={format} onChange={event => setFormat(event.target.value as typeof format)}><option value="json_schema">Strict JSON schema</option><option value="json_object">JSON object</option><option value="none">Text with server JSON validation</option></select></label></details>
      <p className="fine">Saved on this computer in the project's ignored local settings. Keys are never included in run history or reels.</p>{error && <p role="alert" className="error">{error}</p>}
      <div className="button-row">{connection.hasKey && <button type="button" disabled={pending} onClick={() => { void submit(true); }}>Remove key</button>}<button className="primary" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save connection'}</button></div></form></dialog>;
}
