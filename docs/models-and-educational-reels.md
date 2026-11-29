# Model selection and educational reel update

This report records the earlier implementation. Current reel timing is three seconds per intro sentence, a two-second starting-board pause, and up to 60 fps with longer tile slides. See README for current behavior and commands; the original timings and verification below are historical.

All implementation work is inside the existing standalone 8-puzzle project. The already-present grid-tactics checkout was inspected read only for CLI discovery, shell-free execution and provider UI patterns. No new clone, nested repository, commit or push was created.

## Implementation

- Added server-side Codex account/model discovery and Claude sign-in detection, local Ollama model discovery, OpenRouter/OpenAI/custom API setup and model loading from the UI. API keys are stored only in ignored local server settings and are excluded from all public responses/records. Vite is configured to deny local settings paths.
- Each attempt receives a validated solver selection and keeps that provider/model/settings snapshot for its lifetime. API and CLI adapters feed the unchanged strict decision loop; LLMs still choose every applied move with one correction and no deterministic fallback.
- Added separate, explicitly labeled BFS/DFS/A*/Greedy comparison runs. Real search totals, computation duration and heuristic are saved; model calls are zero. Old run records still replay.
- Simplified Play into board plus solver selection. Primary counters remain visible; run settings, board details, measurements and logs are expandable. Difficulty labels are Easy, Hard and Extremely hard, without scramble counts.
- Reused the current browser MP4 encoder. Composition now contains exactly 90 intro frames at 30 fps, three dynamic sentences, all recorded moves, truthful statistics/captions and a 60-frame result hold with a solved glow/confetti effect. Download as reel starts the edit automatically; preview, cancel, retry, pace and optional sound remain available.

## Changed files

- `.gitignore`, `vite.config.ts`: ignored/private local settings and dev-server access denial.
- `server/config.ts`, `server/index.ts`: optional fallback defaults and UI-selection guidance.
- `server/runCli.ts`, `server/providers/codexAccount.ts`, `server/providers/cli.ts`: adapted CLI discovery and constrained invocation.
- `server/providers/manager.ts`, `server/providers/registry.ts`: validated connection setup, catalogue loading and per-run adapter creation.
- `server/app.ts`, `server/service.ts`, `server/runner.ts`: API selection, run snapshotting and separate search playback.
- `src/shared/types.ts`, `src/shared/solvers.ts`: backward-compatible solver/search metadata and labels.
- `src/engine/puzzle.ts`, `src/engine/search.ts`, `src/engine/replay.ts`: new difficulty, explicit bounded search and new-record validation.
- `src/client/App.tsx`, `src/client/styles.css`: simplified Play UI and selected-solver behavior.
- `src/client/components/SolverPicker.tsx`, `Metrics.tsx`, `Benchmark.tsx`, `Replay.tsx`, `ReelDialog.tsx`: model/API controls, truthful measurements and export entry points.
- `src/client/video/reel.ts`, `composition.ts`, `drawFrame.ts`: 3-second timeline, dynamic text/statistics, celebration and filenames. Encoding remains in the existing `exportReel.ts`.
- `server/connections.test.ts`, `src/engine/search.test.ts`, `src/engine/puzzle.test.ts`, `src/client/video/reel.test.ts`: provider isolation, extreme generation, search correctness, dynamic labels/timing/statistics, filenames and error coverage.
- `scripts/smoke.mjs`, `scripts/reel-smoke.mjs`, `scripts/education-smoke.mjs`, `package.json`: explicit simulation selection for safe regressions and new educational/UI tests.
- `README.md`, this report: current setup and behavior. No dependency was added.

## Verification evidence

The test commands are `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run smoke`, `npm run smoke:reel` and `npm run smoke:education`.

Final automated validation passed: 116 tests across seven files, lint, TypeScript checks and the production build. The application smoke, reel smoke and educational smoke passed in Chromium. The education/API/UI and BFS/A* exports were also checked against the production server. The dependency audit reported zero vulnerabilities, and the reference checkout remained clean at its original commit.

The educational smoke checks genuine UI selection of BFS and A*, five-move recorded solutions, zero inference calls for search, actual video decoding/download, 1080×1920 dimensions, full 3-second intro and 2-second ending, solver-aware filenames and a locally hosted API fixture configured entirely from the UI. It checks provider keys never appear in connection responses. It restores any pre-existing local settings afterward.

A genuine Codex attempt `f4f4e6e0-6c9d-4013-abb2-90999ca65151` used `gpt-6.1-terra`, low effort, and a one-move fixture. It returned RIGHT, solved the puzzle, made exactly one model call, and recorded 6075.8402 ms wall time. Its reason was the short user-visible sentence returned by the model. This establishes the CLI integration on that fixture, not broad model capability.

Local Codex and Claude sign-ins were detected. Codex listed eight account models. Ollama was not running. Real OpenRouter/API billing and Claude/Ollama inference were not exercised; API setup/inference wiring was tested against a local synthetic endpoint. Those fixture results are not real-model performance evidence.

Artifacts include `education-smoke-report.json`, `educational-bfs.mp4`, `educational-astar.mp4`, their full run JSON, clean desktop/mobile screenshots, and extracted intro/result frames under ignored `artifacts/`. Search node counts and durations in the videos come from their corresponding run JSON. Model timing includes CLI startup/network/API latency rather than claiming raw computation-only time.
