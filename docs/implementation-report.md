# Implementation and validation report

This report records the initial implementation. The standalone repository is now `budhathoki10/puzzle`; the no-remote state and test totals below are historical. See README for current setup, provider behavior, reel timing and verification commands.

Initial implementation completed 2026-11-29. The folder layout was corrected afterward: the application now lives directly in `C:\Users\kushal budhathoki\OneDrive\Documents\stuffs\8 puzzle`, with its own new Git repository and no remote. The original reference Git metadata was archived outside this project. See `project-separation.md` for the current layout and verification.

## Delivered application

A React/Vite/TypeScript client and Node HTTP server with a pure 8-puzzle engine, independent optimal A*, a server-authoritative single-model decision loop, strict JSON and one correction, cancellation and limits, animated manual/AI play, sequential benchmarks, atomic JSON history, verified replay, and exports.

The application uses the SIMULATED provider by default. No API key was available, no real model run was claimed, and no paid model request was made. No commit, push, or deployment was performed. The reference history is preserved in an external backup; its remote is not configured on the standalone 8-puzzle repository.

## Verified commands and outcomes

The commands below document the initial implementation, before folder separation. Current setup commands run directly from the `8 puzzle` folder. Diagnostic reads used PowerShell Get-Content/Get-ChildItem and rg; the reference inspection is documented in reference-inspection.md.

| Command | Outcome |
| --- | --- |
| `gh repo clone budhathoki10/AI-vs-AI-grid-tactics` | Succeeded from the parent 8 puzzle directory |
| `rg --files` and `rg --files src server scripts` | Inspected frontend, backend, provider, test and configuration inventory |
| `git rev-parse HEAD` | Reference f62a5d683413e676bc6a9aa9cfca353b7050e802 |
| `node --version` / `npm --version` | v22.17.0 / 10.9.2 |
| `npm install` | Initial dependencies installed; audit findings prompted test-tool upgrades |
| `npm install -D vite@^8.4.0 @vitejs/plugin-react@^6.3.0 vitest@^5.1.2` | npm's existing dependency tree refused the major upgrade with ERESOLVE |
| `npm install --force` | Resolved the explicitly selected compatible Vite/plugin/Vitest versions; no invalid peers remain |
| `npm ls --depth=0` | Valid tree, Vite 8.4.0 / React plugin 6.3.0 / Vitest 5.1.2 |
| `npm audit --json`, followed by `npm audit` | Initial older tooling had 3 advisories; final tree has 0 vulnerabilities |
| `npm ci` | Final clean lockfile install succeeded, 158 packages, 0 vulnerabilities |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed standalone and within the final build |
| `npm test` | 4 test files, 92 tests passed in the final run |
| `npm run build` | Passed; 31 modules; client JS 247.14 kB, 76.75 kB gzip |
| `npm run dev` | Development server started successfully on port 8787 |
| `npm run smoke` | Passed against development and against the final production server |
| `$env:PORT='8788'; $env:RUNS_DIR='artifacts/production-runs'; npm start` | Separate production server started successfully |
| `$env:SMOKE_URL='http://127.0.0.1:8788'; npm run smoke` | Production smoke passed |
| `npm start` | Final production server running at 127.0.0.1:8787 |
| `git diff --check` | Passed; Git emitted only line-ending normalization notices |
| `git status --porcelain --untracked-files=all` | Used for the exact file manifest below |

The clean-install check first hit Windows EPERM on a locked esbuild executable. The npm wrapper had stopped while its server children were still running. Inspected exact repository process command lines with Get-CimInstance, stopped only those verified Node/esbuild processes using Stop-Process, and reran npm ci successfully. The final lint/test/build checks ran after that clean install. ESLint 9 emitted a support/deprecation notice during installation; npm audit reports no security advisories for the installed tree.

## Browser and runtime evidence

The smoke test uses Chromium through Playwright. The shared preview was also inspected on desktop and mobile and closed after inspection. The application server remains running.

- No horizontal overflow at widths 375, 390, 430, 768, 1280 and 1440.
- No browser JavaScript or console errors.
- Verified AI controls, conflicting-control disabling, pause-held answer and Resume, Stop, fresh puzzles and Reset, human tile play and separate counters, persisted history, replay autoplay/slider, JSON download, and sequential benchmark results.
- A known Easy state `[1,2,3,7,4,6,5,0,8]` solved in 5 simulated moves and 5 calls, matching the independent 5-move A* count.
- The final random Easy attempt stopped at 40 simulated moves. Its final status was Failed, efficiency was null, and the whole attempt was saved. Earlier development/production random Easy checks also included six-move successes.
- The final two-attempt benchmark deliberately used a four-move ceiling; both attempts ended at that ceiling and summary counts were correct. This is an application-flow test, not an LLM performance comparison.
- Unit/integration tests cover the zero-move goal, one-move goal, known unsolvable state, 31-move optimal baseline, generation across 300 random walks, strict JSON, illegal moves, one correction, longer loops, move/time limits, API errors, stale replies, pause/resume, timing math, failed storage, corrupt replay metadata, HTTP guards, and sequential requests.

Generated artifacts, excluded from Git:
- `artifacts/smoke-report.json`: final exact measured timings, calls, statuses and viewport checks.
- `artifacts/desktop-ready.png`, `layout-375.png`, `layout-390.png`, `layout-430.png`, `layout-768.png`, `layout-1280.png`, `layout-1440.png`.
- `artifacts/easy-result.png`, `replay.png`, `manual.png`, `benchmark.png`, `mobile-benchmark.png`.
- `artifacts/exported-run.json`, `artifacts/production-runs/*.json`, and `runs/*.json`.

## Limits

Live model performance remains unverified because no API key was available. This coding session's model is not exposed as an application-callable endpoint, and no CLI subprocess provider is enabled. Configure the included OpenAI-compatible adapter for a real run. The mock can fail even Easy positions and is visibly labeled throughout.

This is a single-user local application. Active attempts and batch summaries are in memory, while completed attempts persist on disk. Human attempts are session-only. The client polls snapshots, so suspended/slow browsers can skip live frames; replay contains every saved state. See README.md for API costs, configuration, statistics definitions, commands, and troubleshooting.

## Historical initial implementation manifest

This list describes the initial work relative to the reference clone, before the standalone repository was created. It is historical context, not a list of deletions in the separate grid-tactics project. The current 8-puzzle repository starts independently and contains only this application's files.

### Modified (18)

- `.env.example`
- `.gitignore`
- `README.md`
- `package-lock.json`
- `package.json`
- `scripts/smoke.mjs`
- `server/app.ts`
- `server/index.ts`
- `server/providers.test.ts`
- `server/providers/mock.ts`
- `server/providers/openaiCompatible.ts`
- `server/providers/registry.ts`
- `server/providers/types.ts`
- `src/client/App.tsx`
- `src/client/index.html`
- `src/client/main.tsx`
- `src/client/styles.css`
- `vite.config.ts`

### Added (23)

- `docs/implementation-report.md`
- `docs/reference-inspection.md`
- `eslint.config.js`
- `server/app.test.ts`
- `server/async.ts`
- `server/config.ts`
- `server/protocol.ts`
- `server/runner.test.ts`
- `server/runner.ts`
- `server/service.ts`
- `server/store.ts`
- `src/client/api.ts`
- `src/client/components/Benchmark.tsx`
- `src/client/components/Board.tsx`
- `src/client/components/Metrics.tsx`
- `src/client/components/MoveHistory.tsx`
- `src/client/components/Replay.tsx`
- `src/engine/astar.ts`
- `src/engine/puzzle.test.ts`
- `src/engine/puzzle.ts`
- `src/engine/replay.ts`
- `src/shared/stats.ts`
- `src/shared/types.ts`

### Removed (63)

- `scripts/balance.ts`
- `scripts/series.ts`
- `server/cli.test.ts`
- `server/decide.test.ts`
- `server/decide.ts`
- `server/openRouterCatalog.ts`
- `server/openrouter.test.ts`
- `server/providers/anthropic.ts`
- `server/providers/cli.ts`
- `server/providers/codexAccount.ts`
- `server/providers/gemini.ts`
- `server/providers/http.ts`
- `server/providers/openrouter.ts`
- `server/providers/openrouterDecisions.ts`
- `server/runCli.ts`
- `src/ai/mock.ts`
- `src/ai/protocol.ts`
- `src/client/components/ConfirmButton.tsx`
- `src/client/components/Dialog.tsx`
- `src/client/components/HistoryPanel.tsx`
- `src/client/components/Hud.tsx`
- `src/client/components/Icon.tsx`
- `src/client/components/MatchSettings.tsx`
- `src/client/components/MatchView.tsx`
- `src/client/components/MiniBoard.tsx`
- `src/client/components/ModelCombobox.tsx`
- `src/client/components/ReelPanel.tsx`
- `src/client/components/ReplayView.tsx`
- `src/client/components/ResultCard.tsx`
- `src/client/components/RobotConfig.tsx`
- `src/client/components/RulesPanel.tsx`
- `src/client/components/Segmented.tsx`
- `src/client/components/SettingsPanel.tsx`
- `src/client/components/TurnFeed.tsx`
- `src/client/components/TurnInspector.tsx`
- `src/client/lib/api.ts`
- `src/client/lib/format.ts`
- `src/client/lib/palette.ts`
- `src/client/lib/providers.test.ts`
- `src/client/lib/providers.ts`
- `src/client/lib/sound.ts`
- `src/client/lib/storage.ts`
- `src/client/scene/Battlefield.ts`
- `src/client/scene/materials.ts`
- `src/client/scene/robot.ts`
- `src/client/scene/tween.ts`
- `src/client/setup.ts`
- `src/client/video/drawFrame.ts`
- `src/client/video/exportReel.ts`
- `src/client/video/reel.test.ts`
- `src/client/video/reel.ts`
- `src/engine/engine.test.ts`
- `src/engine/engine.ts`
- `src/engine/geometry.ts`
- `src/engine/maps.ts`
- `src/engine/parse.test.ts`
- `src/engine/parse.ts`
- `src/engine/record.ts`
- `src/engine/rules.ts`
- `src/engine/snapshot.ts`
- `src/engine/types.ts`
- `src/runner/MatchRunner.ts`
- `src/runner/runner.test.ts`
