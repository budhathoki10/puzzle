# Reference inspection

The repository-separation notes below describe the initial setup. The standalone puzzle project is now connected to `https://github.com/budhathoki10/puzzle.git`; the reference repository remains separate.

Inspected before writing application code, using the requested `gh repo clone budhathoki10/AI-vs-AI-grid-tactics` command.

Repository: https://github.com/budhathoki10/AI-vs-AI-grid-tactics
Commit: `f62a5d683413e676bc6a9aa9cfca353b7050e802`

| Required inspection | Evidence inspected |
| --- | --- |
| README and docs | Full README, including setup, provider tables, game rules, loop diagram, records, tests, limitations, and source layout. No separate documentation directory existed. |
| Dependencies and scripts | `package.json`, lockfile presence, dev/start/build/test/typecheck/series/smoke commands. There was no lint command. |
| Frontend/backend | `src/client/main.tsx`, `index.html`, CSS palette; component and three.js scene inventory; `server/index.ts` and `app.ts`. |
| Model/provider integration | Provider interface, registry, OpenAI-compatible adapter, CLI adapter and shell-free `runCli.ts`; decision/retry tests. |
| Environment examples | Full `.env.example`, optional env loading in server entry, and ignored env paths. No real `.env` existed in the clone and no provider keys were present in the process environment. |
| Tests | Vitest configuration in `vite.config.ts`, strict `tsconfig.json`, test inventory, and `server/decide.test.ts` retry/HTTP patterns. |
| Logging/game loop | Server request logging and `src/runner/MatchRunner.ts`, including epoch cancellation, presenter delay, pause-held decisions, and completion records. |
| Persistence | `src/engine/record.ts`, versioned records and replay verification; README's browser-local latest-40 history. |

The reference was a React/Vite/TypeScript app served by a dependency-free Node HTTP server, with pure game rules, text-returning adapters, a browser-side turn runner, three.js procedural visuals, Barlow fonts, graphite panels, and team-colored accents. It supported signed-in CLIs, multiple remote provider protocols, and mock opponents. Its tolerant parser could fall back to a deterministic game action after invalid responses.

Retained and adapted: one-process dev/production serving, strong typing, framework-independent orchestration, pure rules, provider separation, abortable sequential requests, held decisions on pause, structured run records, replay validation, Vitest and Playwright, Barlow typography, graphite surfaces, and compact instrumentation.

The standalone puzzle uses one model, a server-owned 8-puzzle, strict parsing with only one correction and no fallback, separate A* benchmarking, server-only credentials, atomic disk records, human state separation, and a CSS sliding board. Duel rules, maps, robots, two-player configuration and CLI/catalog code are not part of this application. The reel exporter was adapted separately for puzzle runs.

The reference clone was initially used as the application working directory. That organization was corrected: all puzzle files now live directly in the `8 puzzle` project root, with a fresh Git repository and no remote. The reference Git metadata is backed up outside this project, and the user's separate `grid-based Tactical Duel` checkout was left unchanged. No commit or push was made. See `project-separation.md`.
