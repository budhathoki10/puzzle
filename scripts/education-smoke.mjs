import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import assert from 'node:assert/strict';
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8787';
const settingsPath = '.local/provider-settings.json';
const originalSettings = await readFile(settingsPath).catch(() => null);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const errors = [], results = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
let fixture = [1, 2, 3, 7, 4, 6, 5, 0, 8], apiCalls = 0, authenticated = false;
const endpoint = createServer(async (req, res) => {
  authenticated ||= req.headers.authorization === 'Bearer smoke-only-key';
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/v1/models') { res.end(JSON.stringify({ data: [{ id: 'test-only-model', name: 'Test fixture model' }] })); return; }
  if (req.url === '/v1/chat/completions') { for await (const chunk of req) void chunk; apiCalls++; res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ move: 'RIGHT', reason: 'Local API test fixture, not a real LLM result.' }) } }] })); return; }
  res.statusCode = 404; res.end('{}');
});
await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
await mkdir('artifacts', { recursive: true });
try {
  // Fixtures are only browser test positions; the server still validates and executes every move.
  await page.route('**/api/puzzles', route => route.fulfill({ json: { id: '', state: fixture, difficulty: 'easy', scrambleDepth: null } }));
  await page.goto(base); await page.getByLabel('AI provider', { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('select[aria-label="AI provider"]').disabled);
  const connections = await (await page.request.get(base + '/api/providers')).json();
  const firstReady = connections.find(connection => connection.ready && connection.id !== 'mock');
  if (firstReady) assert.equal(await page.getByLabel('AI provider', { exact: true }).inputValue(), firstReady.id);
  assert.deepEqual(await page.getByLabel('Difficulty', { exact: true }).locator('option').allTextContents(), ['Easy', 'Hard', 'Extremely hard']);
  assert.equal(await page.locator('.advanced-settings').getAttribute('open'), null);
  await page.screenshot({ path: 'artifacts/clean-play-desktop.png', fullPage: true });
  await page.getByLabel('Solver type', { exact: true }).selectOption('search');
  for (const algorithm of ['bfs', 'astar']) {
    await page.getByLabel('Search algorithm', { exact: true }).selectOption(algorithm);
    const started = page.waitForResponse(response => response.url() === base + '/api/runs' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Run search', exact: true }).click();
    const initial = await (await started).json();
    await page.getByRole('status').filter({ hasText: /^Solved$/ }).waitFor({ timeout: 30000 });
    const record = await (await page.request.get(`${base}/api/runs/${initial.id}`)).json();
    assert.equal(record.solver.algorithm, algorithm); assert.equal(record.moves.length, 5); assert.equal(record.metrics.modelCalls, 0);
    assert.ok(record.search.nodesExplored > 0); assert.equal(record.search.heuristic, algorithm === 'astar' ? 'Manhattan distance' : null);
    await page.getByRole('button', { name: 'Download as reel', exact: true }).click();
    await page.getByRole('link', { name: 'Download MP4', exact: true }).waitFor({ timeout: 120000 });
    const metadata = await page.locator('video').evaluate(async video => {
      if (video.readyState < 2) await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = reject; });
      video.muted = true; await video.play(); await new Promise(resolve => { const tick = () => video.currentTime > .1 ? resolve() : requestAnimationFrame(tick); tick(); }); video.pause();
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
    });
    assert.equal(metadata.width, 1080); assert.equal(metadata.height, 1920); assert.ok(Math.abs(metadata.duration - 19) < .15);
    const downloadEvent = page.waitForEvent('download'); await page.getByRole('link', { name: 'Download MP4', exact: true }).click();
    const download = await downloadEvent; await download.saveAs(`artifacts/educational-${algorithm}.mp4`);
    assert.ok(download.suggestedFilename().includes(algorithm === 'astar' ? 'A-star-5-moves' : 'BFS-5-moves'));
    await writeFile(`artifacts/educational-${algorithm}-run.json`, JSON.stringify(record, null, 2));
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `artifacts/educational-${algorithm}-mobile.png` });
    await page.getByRole('button', { name: 'Close reel exporter', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 1000 });
    results.push({ algorithm, metadata, nodesExplored: record.search.nodesExplored, computationMs: record.search.durationMs, filename: download.suggestedFilename() });
  }
  // Exercise the actual UI save -> model catalogue -> per-run adapter flow against a local test endpoint.
  await page.getByLabel('Solver type', { exact: true }).selectOption('llm');
  await page.getByLabel('AI provider', { exact: true }).selectOption('openai-compatible');
  await page.getByRole('button', { name: 'Set up connection', exact: true }).click();
  await page.getByLabel('API key', { exact: true }).fill('smoke-only-key');
  await page.getByLabel('API base URL', { exact: true }).fill(`http://127.0.0.1:${endpoint.address().port}/v1`);
  await page.getByRole('button', { name: 'Save connection', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[aria-label="AI model"]').value === 'test-only-model');
  fixture = [1, 2, 3, 4, 5, 6, 7, 0, 8]; await page.getByRole('button', { name: 'Shuffle', exact: true }).click();
  await page.getByRole('button', { name: 'Let AI Solve', exact: true }).click();
  await page.getByRole('status').filter({ hasText: /^Solved$/ }).waitFor();
  assert.equal(apiCalls, 1); assert.equal(authenticated, true);
  assert.equal((await (await page.request.get(base + '/api/providers')).text()).includes('smoke-only-key'), false);
  for (const width of [375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (width === 390) await page.screenshot({ path: 'artifacts/clean-play-mobile.png', fullPage: true });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  const report = { result: 'passed', connections: connections.map(c => ({ id: c.id, ready: c.ready, models: c.models.length })), results, apiSetup: { calls: apiCalls, authenticated, providerKeyExposed: false }, browserErrors: errors };
  await writeFile('artifacts/education-smoke-report.json', JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close(); await new Promise(resolve => endpoint.close(resolve));
  if (originalSettings) await writeFile(settingsPath, originalSettings); else await unlink(settingsPath).catch(() => {});
}
