# AI Solves the 8-Puzzle

Choose a language model in the UI, watch it select each legal move, and compare the attempt with an independent A* baseline. The app also supports manual play, explicitly separate search benchmarks, saved runs, replay and automatically edited vertical reels.

This is the standalone [budhathoki10/puzzle](https://github.com/budhathoki10/puzzle) project. The grid-tactics repository was read as a reference; it is a separate project and is not nested here.

**LLMs are not guaranteed to solve every puzzle efficiently. They may repeat states, choose invalid moves, or use more moves than an optimal search algorithm.**

## Run the application

Requires Node.js 22.15+ and npm.

```powershell
git clone https://github.com/budhathoki10/puzzle.git
cd puzzle
npm ci
npm run dev
```

Open http://127.0.0.1:8787. Select an AI provider and model on the Play screen. No `.env` editing is required for normal provider setup.

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

Stop the development server before starting production on the same port. `build` checks TypeScript and creates the client bundle in `dist`; `start` serves that bundle and the API together. `HOST` and `PORT` override the default loopback address and port.

## Select your AI in the UI

The app checks local CLI sign-in and Ollama, then prefers an available real provider. Your selection is remembered in the browser. No model request is sent merely by opening the app, checking connections or listing models.

Every server start performs fresh CLI discovery. Before **every solve**, including each puzzle in a sequential benchmark, the server checks the selected CLI again. Previous sign-in status and the browser's remembered selection are never trusted as proof of availability. Codex must report its current account and model list; its disk-cache fallback is only for displaying models, never for authorizing a solve. Ollama must be reachable and still list the selected model. If a check fails, no model move is requested and there is no automatic fallback to another provider or simulation.

Claude Code's current executable and sign-in are checked before each attempt. It has no account-specific model catalogue here, so access to the selected alias or model ID is verified by that attempt's first real move request, included in the recorded call count and timing. A model/access/quota error ends the attempt. These read-only checks do not send additional inference requests; they are excluded from solving time, which still starts immediately before the first move request.

| Provider | How to use it |
| --- | --- |
| Codex CLI | An existing `codex login` is detected. The UI lists models reported by the account, with a cache fallback for older CLIs. |
| Claude Code | An existing `claude auth login` is detected. Select the CLI's Sonnet, Opus or Haiku alias, or enter a model ID. |
| Ollama | Installed models are loaded from the local server. Start Ollama first. Set up connection can change its endpoint. |
| OpenRouter | Click Set up connection, paste your API key, save, then choose a catalogue model. |
| OpenAI API | Configure the key and model from the UI. |
| Custom API | Configure an OpenAI-compatible base URL and optional key, then load models or enter an ID. |
| Simulation | Explicit test-only heuristic. Its UI, records and reels say simulated. It is never a real LLM performance claim. |

If a CLI is not signed in or installed, choose an API provider and configure it in the UI. The UI can recheck existing sign-in; it does not collect CLI login credentials or perform an interactive terminal login for you. CLI calls use the selected account's quota and can incur charges according to that account's plan.

For API setup, **Set up connection** supports the API key, base URL and response format. Strict JSON schema is the default. Endpoints that reject it can use JSON object or plain-text output with strict server validation. Save and model-catalogue failures appear in the dialog.

Keys stay on the server in `.local/provider-settings.json`, ignored by Git and blocked from Vite's development file serving. They are never returned to the browser, stored in browser preferences, logged, exported in a run or embedded in a reel. This local settings file contains credentials in plaintext; keep the project on a trusted computer. Saving uses atomic replacement and a restrictive file mode where the OS supports it. **Remove key** clears a saved key. The connection is copied into an attempt when it starts, so later settings changes cannot alter an in-progress run.

The reference's shell-free CLI approach is adapted in `server/runCli.ts`. Codex runs ephemerally in an empty temporary directory with a read-only sandbox, user configuration disabled and an output schema. Claude runs without tools, user/project settings, MCP servers or saved sessions. Both propagate cancellation and return only the short visible decision, not CLI event logs or hidden reasoning. Temporary directories are removed afterward.

## Play and difficulty

The difficulty menu contains **Easy**, **Hard** and **Extremely hard**, without move-count hints. The engine generates each state by a legal random walk from the goal, avoiding immediate reversals. Every generated puzzle is solvable. Difficulty is an approximate scramble category, not a guaranteed optimal path length. Older Medium records remain replayable.

Use **Shuffle** before starting to get another position, **Reset** to restore the starting position, or **Manual play** to click adjacent tiles. Human state, time and moves are separate from AI attempts. An AI always starts from the original puzzle rather than inheriting a human's partial solution.

The main view shows time, moves, model calls and the latest decision. Run settings, detailed measurements and move history are expandable. Conflicting controls are disabled during a solve. Pause holds an in-flight answer until Resume; Stop aborts it and discards a late reply.

## Rules and the AI loop

The flat row-major state uses integers 1–8 and blank `0`. The goal is `[1,2,3,4,5,6,7,8,0]`. UP/DOWN/LEFT/RIGHT describe the blank's direction. The pure engine validates state permutations, legal moves, inversion parity, misplaced tiles and Manhattan distance. `applyMove` returns a new array without mutating the input. An odd-width puzzle is solvable exactly when the inversion count excluding zero is even.

For each AI turn, the server supplies current/goal state, the allowed move list excluding immediate reversal, previous move, move number and the last 16 states. The model must return exactly:

```json
{"move":"RIGHT","reason":"Place tile 8 at its goal."}
```

The server validates JSON, the schema and legality, then applies the move through the engine. A malformed or illegal reply gets exactly one correction containing the valid moves. A second invalid reply fails the attempt. There is no deterministic fallback and no A* path in the prompt.

One call runs at a time. The attempt ends on the goal, move limit, wall-clock limit, per-request timeout, repeat threshold, API error or Stop. Its selected provider/model, every move, before/after state, short reason, call outcome/latency and final status are recorded. The UI displays Ready, Thinking, Moving, Paused, Solved, Failed, Stopped or Timed out.

## Search comparison mode

Select **Search benchmark** separately from **AI language model** to run BFS, DFS, A* Search or Greedy Best-First Search. These runs are visibly labeled as search comparisons and make zero model calls. They do not measure an LLM.

BFS uses a FIFO frontier, DFS uses a depth-limited stack, and A*/Greedy use a binary min-heap with Manhattan distance. A* scores path cost plus Manhattan distance; Greedy uses Manhattan distance alone. Search checks cancellation and yields to the event loop. It has a bounded exploration limit and depth cap; DFS or Greedy can fail or return longer paths.

Search first computes a path, recording explored states and computation duration, then plays the path through the same authoritative engine. Pause holds playback; Stop also cancels computation. Search totals shown during replay are explicitly **totals**, not invented per-move search counters.

The independent `solveWithAStar` remains the optimal baseline for every attempt. It is separate from all LLM providers. Tests include a 31-move position and agreement with exhaustive shortest distances near the goal.

## Measurements and saved runs

- Wall time uses server `performance.now()`, starting immediately before the first model request or selected search computation. It includes CLI startup, API/network latency, corrections, pauses and between-move viewing delays. Initial baseline A*, generation, final disk writing and the browser's final visual transition are excluded.
- Model latency is dispatch through response/error/cancellation. Its sum and average include invalid and failed calls. CLI sign-in and model-catalogue checks are not inference calls.
- Search computation time and explored states are stored separately from playback wall time. LLMs have no invented search-node count.
- Applied moves, invalid replies, repeated/unique visited states, initial/final Manhattan distance and per-move Manhattan changes are retained.
- For solved attempts, efficiency is `optimalMoves / appliedMoves × 100`; a zero-move goal is 100%. Extra moves are applied minus optimal. Incomplete attempts use null efficiency and extra moves.

These are end-to-end puzzle-task measurements, not raw hardware computing power or a general intelligence score. A one-puzzle result does not establish a model's performance across difficulties.

Completed attempts are atomically saved as versioned JSON files in `runs`. History shows the latest 40, while all files remain on disk. Records include the exact selected model or search algorithm, real/simulated distinction, limits and measurements. Replay re-applies moves and checks states and metrics; old records without the new optional solver metadata still work. Raw replies, authorization headers and private reasoning are discarded. A disk failure leaves an export recovery action on the active result.

Active attempts are in memory and cannot recover after a crash. Graceful shutdown stops and saves the active attempt. Closing the browser does not stop the server's bounded run; reopening reconnects to it.

## Sequential benchmarks

Select the provider/model or search algorithm on Play, then open Benchmark. Choose difficulty, 1–20 puzzles and limits. Attempts run sequentially, including saving between attempts. No concurrency is enabled.

Time, moves, calls and optimal-move averages include completed failures and stopped attempts; efficiency averages include solved attempts only. Even-sized medians average the middle pair. Fastest and slowest values cover all attempts. Batch summaries can be exported; individual records persist across restarts. Provider errors stop a batch to avoid repeated quota spending against a broken configuration.

## Automatically edited reels

**Download as reel** on a result, saved run or replay automatically starts creating a vertical **1080×1920 H.264 MP4 at 60 fps**, with a 30 fps fallback when the browser cannot encode 60 fps. It uses the existing WebCodecs/mediabunny encoder. No new model request is made and nothing is uploaded or posted.

The video includes:

1. A 9-second introduction with three seconds to read each sentence: the actual model or algorithm being used, the intelligence question, then the efficiency question. A 2-second pause follows, bringing the initial board into view before the first move.
2. Every recorded move with a smooth slide animation, a persistent solver label, a simple `MOVE 1` label without a total, stage-aware captions, short reason and real available statistics. Normal/relaxed slides take 0.7 seconds; quick slides take about 0.45 seconds. The encoder uses a fixed frame clock, quality mode that waits for frames, and one-second keyframe intervals. LLM reels show calls/response time; search reels show measured totals and heuristic where applicable. Search computation and API waiting are removed from the playback edit.
3. A 2-second hold of the final board. Solved runs say `Puzzle solved in X moves!`, with a subtle glow/confetti effect. The result reports measured search states/time or LLM calls/wall time. Failed/stopped/timed-out attempts preserve their actual outcome.

Simulation labels remain visible throughout test-provider reels. Text uses social-video margins and is visibly shortened if too long. Search reels explicitly say they are search benchmarks, not LLM runs. Missing statistics are omitted or marked unavailable.

The dialog provides progress, Cancel export, preview and Download MP4. Repeated creation is blocked while encoding. **Change options** allows Quick/Normal/Relaxed pace and optional synthesized click/solved sounds. AAC is included when supported; otherwise the UI reports silent output. Escape/Close aborts work and releases canvases, encoders, timers and blob URLs. Example filenames are `8-puzzle-A-star-5-moves-<id>.mp4` and `8-puzzle-BFS-5-moves-<id>.mp4`.

Use current Chrome or Edge on localhost or HTTPS with H.264 encoding support. The encoder is loaded lazily. Long attempts can take minutes and consume browser memory; leave the window open while encoding.

Reel introductions use bold white text on a separate dark panel, with the starting board visible underneath. Text stays fully opaque from the first frame through each sentence change. Solver labels use a warm orange accent, and captions and statistics use larger, higher-contrast type. These changes affect exported reels only.

## Tests and verification

`npm run smoke:cli` starts its own isolated production servers with a synthetic CLI fixture. It checks fresh server-start discovery, sign-out after cached discovery, executable removal, restart with a missing CLI, and a model-access failure counted as one failed call. It makes no real model requests and keeps fixture records out of normal run history.

To verify reel readability and playback, start a development server on port 8788 (`$env:PORT='8788'; npm run dev`), then run `npm run smoke:readability` in a second terminal. This check needs Vite's development modules; set `SMOKE_URL` if using another development port. It generates BFS/A* results in memory, inspects text bounds and brightness at sentence boundaries, encodes both reels, checks the decoded intro through 8.96 seconds and the following pause, measures actual playback drops, and captures a 390-pixel-wide phone preview. It makes no model calls and writes no run-history records. Evidence is saved to ignored `artifacts/reel-readability`.

With a mock-default server running, browser tests select Simulation explicitly to avoid unintended billable calls:

```powershell
npx playwright install chromium
npm run smoke
npm run smoke:reel
npm run smoke:education
```

Set `SMOKE_URL` to use another port. The tests cover the original gameplay, manual controls, persistence and benchmarks; reel cancellation/retry, audio/silent output and actual MP4 playback; and UI provider detection, API setup against a local test endpoint, BFS/A* selection and educational exports. Screenshots, movies and JSON reports are written to ignored `artifacts`.

The educational reel test uses five-move fixtures so that the selected algorithm, path, duration and displayed statistics can be checked. A bounded genuine Codex one-move call was also verified during implementation. Claude sign-in was detected, but Claude inference, Ollama inference and real OpenRouter billing were not exercised here. See `docs/models-and-educational-reels.md` for the changed files and validation evidence.

## Advanced environment defaults

`.env` remains optional for server defaults and deployments. Copy `.env.example` only when needed; do not overwrite existing credentials. UI-saved connection values override environment defaults for that provider. Environment keys remain server-side and `.env` variants are ignored by Git.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` | mock fallback, empty credentials | Legacy/default API configuration; normal users select and configure in the UI |
| `AI_OUTPUT_FORMAT` | `json_schema` | Default structured-output mode |
| `AI_TIMEOUT_MS` | 30000 | API request default; selected CLI defaults to at least 60 seconds |
| `MAX_AI_MOVES` | 200 | Server move ceiling, 1–2000 |
| `MAX_AI_TIME_MS` | 180000 | Wall-clock ceiling, up to one hour |
| `MAX_STATE_VISITS` | 3 | Repeat-visit stopping threshold |
| `MOVE_DELAY_MS` | 500 | Viewing delay; benchmarks set it to zero |
| `MOCK_LATENCY_MS` | 100 | Test-provider delay |
| `CODEX_BIN`, `CLAUDE_BIN` | CLI names on PATH | Optional alternative CLI binaries |
| `RUNS_DIR` | runs | Completed-record directory |
| `HOST`, `PORT` | 127.0.0.1, 8787 | Listening address |

The app is local and single-user, with same-origin JSON guards and one active solve/batch. Add access control before exposing its quota-spending endpoints publicly. API costs depend on the selected provider's pricing and tokens. A normal move costs one request and a correction can double it; at 200 moves, up to 400 calls are possible before other limits. Start with small limits and use your provider's spending controls. Stop cannot refund requests already accepted by a provider.

## Troubleshooting

| Problem | Action |
| --- | --- |
| CLI not ready | Sign in to that installed CLI, then Check connections, or choose an API provider |
| Model list unavailable | Load models, check the endpoint, or enter a valid model ID |
| API 401/403 | Update the key and model access in Set up connection |
| API 400 | Check model and response-format support in Set up connection |
| API 404 | Use a base `/v1` URL, without appending `/chat/completions` twice |
| API 429 | Check quota; the run stops instead of automatically retrying billable requests |
| Timed out | Increase request timeout in Run settings within the server ceiling |
| Invalid response / loop | Review Move history; the model gets one correction and no search fallback |
| No reel support | Use current Chrome/Edge on localhost/HTTPS with H.264 encoding |
| Saved run missing | Refresh History and check `runs` write permission; export from the active result if saving failed |
| Port busy | Stop the existing server or set another PORT |

## Layout

`src/engine` contains pure rules, search and replay validation. `src/shared` contains records, solver labels and statistics. `server/providers` contains CLI/API adapters and connection management. `server/runner.ts` owns authoritative attempts. `server/app.ts` validates the API. `src/client` contains the simplified UI, and `src/client/video` separates timeline, captions/composition, drawing and encoding.
