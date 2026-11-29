import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8787';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => localStorage.setItem('8puzzle.solver', JSON.stringify({ kind: 'llm', provider: 'mock', model: 'simulated-greedy' })));
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
await mkdir('artifacts', { recursive: true });
try {
  await page.goto(base); await page.getByRole('button', { name: 'Let AI Solve', exact: true }).waitFor();
  const config = await (await page.request.get(base + '/api/config')).json();
  assert.equal(config.provider.simulated, true, 'Run this smoke with the simulated provider');
  assert.equal(await page.getByRole('button', { name: 'Shuffle', exact: true }).count(), 1);
  const readBoard = () => page.locator('.puzzle-panel .board:not(.small-board)').evaluate(board => JSON.stringify(Array.from(board.querySelectorAll('.tile')).map(tile => [tile.textContent.trim(), tile.style.left, tile.style.top])));
  const original = await readBoard();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Shuffle', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.shuffle-button').disabled);
    if (await readBoard() !== original) break;
  }
  assert.notEqual(await readBoard(), original);
  assert.equal(await page.getByRole('status').innerText(), 'Ready');
  assert.equal(await page.locator('[data-testid=duration]').innerText(), '0.00 s');
  const shuffleBounds = await page.getByRole('button', { name: 'Shuffle', exact: true }).boundingBox();
  const boardBounds = await page.locator('.puzzle-panel .board:not(.small-board)').boundingBox();
  assert.ok(shuffleBounds.y < boardBounds.y, 'Shuffle is positioned before the board');
  await page.screenshot({ path: 'artifacts/shuffle-desktop.png', fullPage: true });
  const fixtureResponse = await page.request.post(base + '/api/runs', { data: { initialState: [1, 2, 3, 7, 4, 6, 5, 0, 8], difficulty: 'easy', limits: { maxMoves: 10, delayMs: 0 } } });
  assert.equal(fixtureResponse.status(), 201); let run = await fixtureResponse.json();
  for (let i = 0; i < 200 && run.status !== 'Solved'; i++) {
    await new Promise(resolve => setTimeout(resolve, 30)); run = await (await page.request.get(`${base}/api/runs/${run.id}`)).json();
  }
  assert.equal(run.status, 'Solved'); assert.equal(run.metrics.modelCalls, 5);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: 'Download as reel', exact: true }).first().waitFor();
  const row = page.locator('.history-list article').first();
  await row.getByRole('button', { name: 'Download as reel', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForFunction(() => { const progress = document.querySelector('progress'); return progress && progress.value > 0; });
  await page.getByRole('button', { name: 'Cancel export', exact: true }).click();
  await page.getByRole('button', { name: 'Create reel', exact: true }).waitFor();
  await page.waitForTimeout(150);
  await page.getByLabel('Reel pace').selectOption('quick');
  await page.getByRole('button', { name: 'Create reel', exact: true }).click();
  await page.getByRole('link', { name: 'Download MP4', exact: true }).waitFor({ timeout: 120000 });
  const metadata = await page.locator('video[aria-label="Reel preview"]').evaluate(async video => {
    if (video.readyState < 2) await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error('MP4 playback failed')); });
    video.muted = true; await video.play();
    await new Promise(resolve => { const tick = () => video.currentTime > .15 ? resolve() : requestAnimationFrame(tick); tick(); }); video.pause();
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration, error: video.error?.code ?? null };
  });
  assert.equal(metadata.width, 1080); assert.equal(metadata.height, 1920); assert.ok(Math.abs(metadata.duration - 16) < .2); assert.equal(metadata.error, null);
  const downloadEvent = page.waitForEvent('download'); await page.getByRole('link', { name: 'Download MP4', exact: true }).click();
  const download = await downloadEvent; await download.saveAs('artifacts/puzzle-reel.mp4');
  assert.match(download.suggestedFilename(), /^8-puzzle-simulated-.*\.mp4$/);
  const bytes = await readFile('artifacts/puzzle-reel.mp4'); assert.equal(bytes.subarray(4, 8).toString(), 'ftyp'); assert.ok(bytes.length > 10000);
  const after = await (await page.request.get(`${base}/api/runs/${run.id}`)).json(); assert.equal(after.metrics.modelCalls, 5); assert.deepEqual(after.moves, run.moves);
  await page.screenshot({ path: 'artifacts/reel-preview-desktop.png', fullPage: true });
  for (const width of [375, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 844 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const dialog = await page.getByRole('dialog').boundingBox(); assert.ok(dialog.width <= width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/reel-preview-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Change options', exact: true }).click();
  await page.getByLabel('Include sound effects', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Create reel', exact: true }).click();
  await page.getByRole('link', { name: 'Download MP4', exact: true }).waitFor({ timeout: 120000 });
  const silentDownloadEvent = page.waitForEvent('download'); await page.getByRole('link', { name: 'Download MP4', exact: true }).click();
  await (await silentDownloadEvent).saveAs('artifacts/puzzle-reel-silent.mp4');
  await page.getByRole('button', { name: 'Close reel exporter', exact: true }).click();
  await row.getByRole('button', { name: 'Replay run', exact: true }).click();
  await page.getByRole('button', { name: 'Download as reel', exact: true }).click();
  await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  const report = { result: 'passed', format: 'H.264 MP4', simulated: true, metadata, bytes: bytes.length, filename: download.suggestedFilename(), checks: ['shuffle before start', 'cancel and retry', 'MP4 download and playback', 'sound and silent exports', 'history and replay entry points', 'mobile dialog', 'no additional model calls'], browserErrors: errors };
  await writeFile('artifacts/reel-smoke-report.json', JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
