import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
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
  await page.goto(base);
  await page.getByRole('button', { name: 'Let AI Solve', exact: true }).waitFor();
  const info = await (await page.request.get(base + '/api/config')).json();
  assert.equal(info.provider.simulated, true, 'Smoke requires AI_PROVIDER=mock to avoid billable requests');
  await page.screenshot({ path: 'artifacts/desktop-ready.png', fullPage: true });
  const layouts = [];
  for (const width of [375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const metrics = await page.evaluate(() => ({ width: innerWidth, contentWidth: document.documentElement.scrollWidth }));
    assert.ok(metrics.contentWidth <= width, `Horizontal overflow at ${width}px: ${metrics.contentWidth}`);
    layouts.push(metrics);
    await page.screenshot({ path: `artifacts/layout-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // UI starts an actual random Easy puzzle. The mock may succeed or hit a bounded limit.
  await page.locator('.advanced-settings > summary').click();
  await page.getByLabel('Maximum AI moves').fill('40');
  await page.getByLabel('Time between moves').fill('300');
  await page.getByRole('button', { name: 'Let AI Solve', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Shuffle', exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Manual play', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Export run JSON', exact: false }).waitFor({ timeout: 40000 });
  await page.getByRole('button', { name: 'Download as reel', exact: true }).click();
  await page.getByRole('dialog', { name: 'Download as reel', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close reel exporter', exact: true }).click();
  const firstHistory = await (await page.request.get(base + '/api/runs')).json();
  const easyRun = firstHistory.find(run => run.difficulty === 'easy' && run.limits.maxMoves === 40);
  assert.ok(easyRun, 'Easy attempt was saved'); assert.equal(easyRun.simulated, true);
  assert.ok(easyRun.moves.length > 0); assert.ok(easyRun.calls.length >= easyRun.moves.length);
  await page.screenshot({ path: 'artifacts/easy-result.png', fullPage: true });

  // Known five-move Easy fixture verifies a complete simulated success, never an A*-fed provider.
  const easyFixture = [1, 2, 3, 7, 4, 6, 5, 0, 8];
  const fixtureResponse = await page.request.post(base + '/api/runs', { data: { initialState: easyFixture, difficulty: 'easy', limits: { maxMoves: 20, delayMs: 0 } } });
  assert.equal(fixtureResponse.status(), 201);
  let fixture = await fixtureResponse.json();
  for (let i = 0; i < 200 && !['Solved', 'Failed', 'Stopped', 'Timed out'].includes(fixture.status); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    fixture = await (await page.request.get(`${base}/api/runs/${fixture.id}`)).json();
  }
  assert.equal(fixture.status, 'Solved'); assert.equal(fixture.metrics.aiMoves, 5);

  // Review/replay from disk, slider controls, autoplay, and export.
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: 'Replay run', exact: true }).first().waitFor();
  await page.getByRole('button', { name: 'Replay run', exact: true }).first().click();
  await page.getByRole('button', { name: 'Play replay', exact: true }).click();
  await page.getByLabel('Replay move').fill('1');
  await page.screenshot({ path: 'artifacts/replay.png', fullPage: true });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export run JSON', exact: true }).click();
  await (await download).saveAs('artifacts/exported-run.json');
  await page.getByRole('button', { name: 'Close replay', exact: true }).click();

  // Manual state and timer do not modify the stored AI run.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('button', { name: 'Manual play', exact: true }).click();
  const clickable = page.locator('.puzzle-panel .tile.clickable').first();
  await clickable.click();
  assert.match(await page.locator('.manual-score').innerText(), /Human moves\s+1/);
  assert.equal(await page.locator('.puzzle-panel .tile.clickable').count() > 0, true);
  await page.screenshot({ path: 'artifacts/manual.png', fullPage: true });

  // Sequential benchmark, summary, and persistence.
  await page.getByRole('button', { name: 'Benchmark', exact: true }).click();
  await page.getByLabel('Puzzles', { exact: true }).fill('2');
  await page.getByLabel('Max moves / puzzle', { exact: true }).fill('4');
  await page.getByRole('button', { name: 'Run benchmark', exact: false }).click();
  await page.getByRole('heading', { name: /Running ·/ }).waitFor();
  await page.getByRole('heading', { name: /Completed · 2 \/ 2 attempted/ }).waitFor({ timeout: 30000 });
  await page.screenshot({ path: 'artifacts/benchmark.png', fullPage: true });
  const activity = await (await page.request.get(base + '/api/activity')).json();
  assert.equal(activity.benchmark.summary.attempted, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: 'artifacts/mobile-benchmark.png', fullPage: true });

  // A separate run checks user Stop and the resulting saved terminal record.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'AI solver', exact: true }).click();
  await page.getByRole('button', { name: 'Start New Puzzle', exact: true }).click();
  await page.getByRole('button', { name: 'Let AI Solve', exact: true }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('status').filter({ hasText: /^Stopped$/ }).waitFor();
  assert.deepEqual(errors, [], 'Browser console must be clean');
  const report = { result: 'passed', provider: 'SIMULATED', layouts, randomEasy: { id: easyRun.id, status: easyRun.status, metrics: easyRun.metrics }, knownEasy: { id: fixture.id, status: fixture.status, metrics: fixture.metrics }, benchmark: activity.benchmark.summary, browserErrors: errors };
  await writeFile('artifacts/smoke-report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
