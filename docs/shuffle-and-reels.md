# Shuffle and reel export update

This report records the earlier implementation. Current reel timing and frame-rate settings are described in README; its introduction, pause, labels and animation have since been updated.

The Shuffle control now appears once, above the board next to the current difficulty and scramble depth. It generates a fresh solvable puzzle before play and is disabled while an AI run or batch is active. Existing reset, difficulty, and manual-state behavior is preserved.

Download as reel is available on completed run results, saved History entries, and Replay. A native modal dialog offers three paces, optional synthesized sound, progress, cancellation, preview, and MP4 download. Escape/Close cancels work and releases resources. Focus stays inside the modal while open.

The exporter adapts the original repository's WebCodecs/mediabunny MP4 pipeline. It renders a separate 1080×1920 canvas on a 30 fps frame clock using the verified run record, including initial state, every move and user-visible reason, and the true final outcome. It never computes or substitutes a solution and never contacts a provider. The original wall-clock measurements are retained in the result card while waiting time is removed from the video edit. Simulated records remain explicitly labeled throughout the exported file.

Audio is synthesized locally and submitted in bounded five-second buffers rather than allocating an entire long soundtrack at once. The video encoder and muxer are dynamically imported only when requested. AAC support is checked separately; the UI reports silent output if audio encoding is unavailable. H.264 support failure produces a clear browser-support message.

## Files changed for this update

- `src/client/App.tsx`: prominent single Shuffle control; result/history reel entry points and shared dialog state.
- `src/client/components/Replay.tsx`: replay reel entry point.
- `src/client/components/ReelDialog.tsx`: export options, progress, cancel, preview, download, focus and resource lifecycle.
- `src/client/video/reel.ts`: frame timeline, pace, text layout and safe filenames.
- `src/client/video/drawFrame.ts`: vertical puzzle, captions, simulation badge and outcome drawing.
- `src/client/video/exportReel.ts`: cancellable H.264/AAC encoding, chunked sound, and MP4 output.
- `src/client/video/reel.test.ts`: timeline/state correctness, durations, zero-move results, corruption/cancellation/support checks and text fitting.
- `src/client/styles.css`: Shuffle, modal, preview, progress and responsive controls.
- `scripts/reel-smoke.mjs`: actual browser generation, cancellation/retry, playback, download, mobile checks and silent export.
- `scripts/smoke.mjs`: result-screen reel dialog check; wait for a new benchmark to run before accepting its completion.
- `package.json`, `package-lock.json`: mediabunny dependency and `smoke:reel` command.
- `vite.config.ts`: prebundle the lazy encoder in development to prevent an export-time reload.
- `README.md`, `docs/shuffle-and-reels.md`: user instructions, behavior and validation.

## Validation

- `npm install mediabunny@^1.65.2`: installed mediabunny 1.66.5; audit reported zero vulnerabilities.
- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm test`: 102 tests passed across five files, including 10 reel tests.
- `npm run build`: passed. The encoder is in a separate lazy-loaded bundle.
- `npm run smoke:reel`: passed in Chromium, including cancellation after progress begins and successful retry, real MP4 download/playback, optional silent export, and 375/390/430/768-pixel modal bounds.
- `npm run smoke`: verifies the existing solver/manual/history/benchmark flow and new completed-result entry point across six viewport widths.
- `ffprobe`: downloaded file contains H.264 at 1080×1920 and 30/1 fps, plus AAC mono at 48 kHz. Five-move Quick example is 7.5 seconds of video, about 0.55 MB.
- `ffmpeg`: extracted move/result frames for visual inspection, including solved state and visible simulation labels.

Sample exports and reports live under ignored `artifacts/`. The sample uses the simulated provider and is not a real-model performance claim. Existing uncommitted application work was preserved; no commit, push or posting was performed.
