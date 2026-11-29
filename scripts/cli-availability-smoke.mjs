import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Exercises real process startup and HTTP boundaries with an explicitly synthetic
// CLI. It never calls an installed model or writes fixture runs to normal history.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'artifacts', 'cli-availability-smoke');
await mkdir(directory, { recursive: true });
const fixture = path.join(directory, 'claude-fixture.mjs');
const stateFile = path.join(directory, 'state.json');
const logFile = path.join(directory, 'calls.jsonl');
const runsDirectory = path.join(directory, `runs-${Date.now()}`);
await writeFile(logFile, '');
await writeFile(stateFile, JSON.stringify({ signedIn: true }));
await writeFile(fixture, `
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const status = args.join(' ') === 'auth status';
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ type: status ? 'status' : 'inference' }) + '\\n');
if (status) console.log(JSON.stringify({ loggedIn: JSON.parse(readFileSync(${JSON.stringify(stateFile)}, 'utf8')).signedIn }));
else { console.log(JSON.stringify({ is_error: true, result: 'Synthetic model unavailable' })); process.exitCode = 1; }
`);

const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const base = `http://127.0.0.1:${port}`;
let child;
const starts = [];
async function start() {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), AI_PROVIDER: 'mock', AI_MODEL: 'simulated-greedy', CODEX_BIN: path.join(directory, 'missing-codex'), CLAUDE_BIN: fixture, RUNS_DIR: runsDirectory },
  });
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Fixture server startup timed out: ${output}`)), 20000);
    const finish = callback => { clearTimeout(timer); child.removeListener('exit', failed); callback(); };
    const failed = code => finish(() => reject(new Error(`Fixture server exited ${code}: ${output}`)));
    child.once('exit', failed);
    child.once('error', error => finish(() => reject(error)));
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.stdout.on('data', chunk => {
      output += chunk.toString();
      if (output.includes('AI Solves the 8-Puzzle:')) finish(resolve);
    });
  });
  starts.push(output.split('\n').find(line => line.startsWith('CLI check:')));
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit'); child.kill(); await exited;
}
const post = (route, body) => fetch(base + '/api' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const solver = { kind: 'llm', provider: 'claude-cli', model: 'sonnet' };
const input = { initialState: [1, 2, 3, 4, 5, 6, 7, 0, 8], difficulty: 'easy', solver };
const calls = async () => (await readFile(logFile, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
try {
  await start();
  assert.match(starts[0], /Claude Code: signed in/);
  const providers = await (await fetch(base + '/api/providers')).json();
  assert.equal(providers.find(provider => provider.id === 'claude-cli').ready, true);
  assert.equal((await calls()).length, 1, 'Startup discovers the CLI without inference');

  // Discovery remains cached as ready, but this solve must use fresh sign-in.
  await writeFile(stateFile, JSON.stringify({ signedIn: false }));
  const signedOut = await post('/runs', input);
  assert.equal(signedOut.status, 400); assert.match((await signedOut.json()).error, /login/);
  assert.equal((await (await fetch(base + '/api/activity')).json()).run, null);
  assert.equal((await calls()).filter(call => call.type === 'inference').length, 0);

  // Claude model access is checked by the real move request, counted exactly once.
  await writeFile(stateFile, JSON.stringify({ signedIn: true }));
  const response = await post('/runs', input); assert.equal(response.status, 201);
  let run = await response.json();
  for (let attempt = 0; attempt < 100 && !['Failed', 'Solved', 'Stopped', 'Timed out'].includes(run.status); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 30));
    run = await (await fetch(base + `/api/runs/${run.id}`)).json();
  }
  assert.equal(run.status, 'Failed'); assert.equal(run.metrics.modelCalls, 1); assert.equal(run.metrics.aiMoves, 0);
  assert.equal(run.calls[0].outcome, 'provider-error'); assert.match(run.detail, /model access/);
  assert.equal((await calls()).filter(call => call.type === 'inference').length, 1);

  // Removal after successful sign-in must prevent another model invocation.
  await rm(fixture);
  const missing = await post('/runs', input);
  assert.equal(missing.status, 400); assert.match((await missing.json()).error, /unavailable/);
  assert.equal((await calls()).filter(call => call.type === 'inference').length, 1);
  await stop();
  await start(); // Same remembered CLI path, now absent on the next server start.
  assert.match(starts[1], /Claude Code: unavailable/);
  const restarted = await post('/runs', input); assert.equal(restarted.status, 400);
  const report = { syntheticFixture: true, realModelRequests: 0, startupChecks: starts, rejectedSignedOut: true, rejectedRemovedCli: true, rejectedAfterRestart: true, failedModelCalls: run.metrics.modelCalls, movesOnModelFailure: run.metrics.aiMoves };
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await stop(); await rm(fixture, { force: true }); }
