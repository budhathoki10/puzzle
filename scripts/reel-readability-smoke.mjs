import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PuzzleRun } from '../server/runner.ts';
import { readConfig } from '../server/config.ts';

const base = process.env.SMOKE_URL || 'http://127.0.0.1:8788';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.addInitScript(() => localStorage.setItem('8puzzle.solver', JSON.stringify({ kind: 'llm', provider: 'mock', model: 'simulated-greedy' })));
await mkdir('artifacts/reel-readability', { recursive: true });
const report = [];
try {
  await page.goto(base); await page.waitForLoadState('networkidle');
  for (const algorithm of ['bfs', 'astar']) {
    // Real search results generated in memory; no model requests or history writes.
    const fixture = new PuzzleRun([1, 2, 3, 7, 4, 6, 5, 0, 8], 'easy', null,
      { ...readConfig({}), provider: 'search', model: algorithm },
      { generate: async () => { throw new Error('A search fixture must never call a model'); } },
      { maxMoves: 40, maxTimeMs: 10000, delayMs: 0 }, { solver: { kind: 'search', algorithm } });
    await fixture.start(); const record = fixture.snapshot();
    assert.equal(record.status, 'Solved'); assert.equal(record.metrics.modelCalls, 0);
    const rendered = await page.evaluate(async run => {
      const { drawFrame, loadReelFonts } = await import('/video/drawFrame.ts');
      const { frameAt, totalFrames, INTRO_SENTENCE_FRAMES, INTRO_FRAMES, MOVES_START_FRAME } = await import('/video/reel.ts');
      await loadReelFonts();
      document.querySelector('#root').style.display = 'none';
      document.querySelector('#readability-canvas')?.remove();
      const canvas = document.createElement('canvas'); canvas.id = 'readability-canvas';
      canvas.width = 1080; canvas.height = 1920; canvas.style.cssText = 'display:block;width:100%;max-width:390px;height:auto';
      document.body.style.margin = '0'; document.body.append(canvas);
      const ctx = canvas.getContext('2d'), trace = [], nativeText = ctx.fillText.bind(ctx);
      ctx.fillText = (content, x, y) => {
        const bounds = ctx.measureText(content);
        trace.push({ content, alpha: ctx.globalAlpha, left: x - bounds.actualBoundingBoxLeft, right: x + bounds.actualBoundingBoxRight, top: y - bounds.actualBoundingBoxAscent, bottom: y + bounds.actualBoundingBoxDescent });
        nativeText(content, x, y);
      };
      const frames = [];
      for (const index of [0, INTRO_SENTENCE_FRAMES - 1, INTRO_SENTENCE_FRAMES, INTRO_SENTENCE_FRAMES * 2 - 1, INTRO_SENTENCE_FRAMES * 2, INTRO_FRAMES - 1, INTRO_FRAMES, INTRO_FRAMES + 30, MOVES_START_FRAME - 1, MOVES_START_FRAME, MOVES_START_FRAME + 14, totalFrames(run, 'quick') - 1]) {
        const frame = frameAt(run, 'quick', index);
        trace.length = 0; drawFrame(ctx, run, frame);
        const pixels = ctx.getImageData(135, 620, 760, 340).data;
        let brightPixels = 0;
        for (let offset = 0; offset < pixels.length; offset += 4) if (pixels[offset] > 230 && pixels[offset + 1] > 230 && pixels[offset + 2] > 230) brightPixels++;
        frames.push({ index, phase: frame.phase, brightPixels, trace: [...trace], png: canvas.toDataURL() });
      }
      drawFrame(ctx, run, frameAt(run, 'quick', 0));
      return frames;
    }, record);
    for (const frame of rendered) {
      assert.ok(frame.trace.every(text => text.alpha === 1), 'Text must remain opaque, including frame zero and sentence transitions');
      assert.ok(frame.trace.every(text => text.left >= 90 && text.right <= 980 && text.top >= 140 && text.bottom < 1760), `Text clipped outside reel safe margins at frame ${frame.index}`);
      if (frame.phase === 'intro') assert.ok(frame.brightPixels > 8000, `Intro text too faint at frame ${frame.index}`);
      if (frame.phase === 'move') {
        const label = frame.trace.find(text => / · MOVE \d/.test(text.content));
        assert.ok(label); assert.match(label.content, / · MOVE 1$/);
      }
      await writeFile(`artifacts/reel-readability/${algorithm}-frame-${frame.index}.png`, Buffer.from(frame.png.split(',')[1], 'base64'));
    }
    await page.locator('#readability-canvas').screenshot({ path: `artifacts/reel-readability/${algorithm}-phone.png` });
    const encoded = await page.evaluate(async run => {
      const { exportReel } = await import('/video/exportReel.ts');
      const result = await exportReel(run, { pace: 'quick', sound: false, signal: new AbortController().signal, onProgress: () => {} });
      const url = URL.createObjectURL(result.blob), video = document.createElement('video');
      video.muted = true; video.preload = 'auto';
      try {
        await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = reject; video.src = url; });
        const samples = [];
        const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1920;
        const ctx = canvas.getContext('2d');
        for (const time of [0, 2.96, 3, 5.96, 6, 8.96, 9.5, 10.9, 11.1]) {
          if (time !== 0) await new Promise(resolve => { video.onseeked = resolve; video.currentTime = time; });
          ctx.drawImage(video, 0, 0);
          const card = [...ctx.getImageData(110, 540, 1, 1).data];
          const pixels = ctx.getImageData(135, 620, 760, 340).data;
          let brightPixels = 0;
          for (let offset = 0; offset < pixels.length; offset += 4) if (pixels[offset] > 220 && pixels[offset + 1] > 220 && pixels[offset + 2] > 220) brightPixels++;
          samples.push({ time, card, brightPixels });
        }
        // Play the actual encoded solving section, rather than only seeking stills.
        video.style.cssText = 'position:fixed;top:0;left:0;width:390px;z-index:100'; document.body.append(video);
        await new Promise(resolve => { video.onseeked = resolve; video.currentTime = 10.8; });
        const before = video.getVideoPlaybackQuality();
        await video.play();
        await new Promise(resolve => { const tick = () => video.currentTime >= 13.2 ? resolve() : requestAnimationFrame(tick); tick(); });
        video.pause();
        const after = video.getVideoPlaybackQuality();
        const playback = { totalFrames: after.totalVideoFrames - before.totalVideoFrames, droppedFrames: after.droppedVideoFrames - before.droppedVideoFrames };
        return { width: video.videoWidth, height: video.videoHeight, frameRate: result.frameRate, seconds: video.duration, playback, samples, bytes: [...new Uint8Array(await result.blob.arrayBuffer())] };
      } finally { video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url); }
    }, record);
    assert.equal(encoded.width, 1080); assert.equal(encoded.height, 1920);
    for (const sample of encoded.samples.slice(0, 6)) {
      assert.ok(sample.brightPixels > 8000, `Encoded intro is faint at ${sample.time}s`);
      assert.ok(sample.card[2] > sample.card[0] + 10, 'Intro card must last nine seconds');
    }
    assert.ok(encoded.samples[7].card[2] < 30, 'The intro must be followed by a pause on the starting board');
    assert.ok(encoded.playback.totalFrames > 50); assert.ok(encoded.playback.droppedFrames / encoded.playback.totalFrames < .02, 'Encoded playback should not stutter');
    assert.equal(encoded.seconds, 16); assert.ok([30, 60].includes(encoded.frameRate));
    await writeFile(`artifacts/reel-readability/${algorithm}.mp4`, Buffer.from(encoded.bytes));
    const { bytes: ignoredBytes, ...metadata } = encoded; void ignoredBytes;
    report.push({ algorithm, ...metadata, inspectedFrames: rendered.map(({ index, brightPixels }) => ({ index, brightPixels })) });
  }
  await writeFile('artifacts/reel-readability/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: 'passed', algorithms: report.map(({ algorithm, frameRate, playback }) => ({ algorithm, frameRate, playback })), viewport: '390 × 844', resolution: '1080 × 1920', intro: '3 seconds per sentence, followed by a 2-second pause', modelRequests: 0 }, null, 2));
} finally { await browser.close(); }
