# Standalone 8-puzzle project

This report records the initial folder separation. The standalone repository is now connected to `https://github.com/budhathoki10/puzzle.git`; statements below about having no remote describe the state at separation. Current setup and verification commands are in README.

The puzzle application now lives directly at:

```text
C:\Users\kushal budhathoki\OneDrive\Documents\stuffs\8 puzzle
  .git/               independent 8-puzzle repository, no remote
  src/                puzzle engine, React UI, reel exporter
  server/             model adapters, run loop and local persistence
  scripts/            application and reel smoke tests
  docs/
  runs/               preserved local attempt history, ignored by Git
  artifacts/          preserved test outputs and sample reels, ignored by Git
  package.json
  README.md
```

There is no `AI-vs-AI-grid-tactics` subfolder. The 8-puzzle is a separate application, not a working tree or branch of the grid-tactics repository. No Git remote is configured, so pushes cannot target the reference project.

The original reference Git metadata and pre-separation status were preserved for recovery at:

```text
C:\Users\kushal budhathoki\.codex\backups\8-puzzle-reference-git-20261129-135735
```

The source files, dependencies, build output, saved attempts, and sample reel exports were moved without replacing their contents. Only documentation was edited afterward to correct paths and describe the separation. No application feature was removed.

The user's original grid-tactics checkout remains separate at:

```text
C:\Users\kushal budhathoki\OneDrive\Documents\stuffs\grid-based Tactical Duel
```

That checkout was clean at commit `db25fcbea334e409ac8d322f2d9fe55996808e9a` before separation. It was read only during this correction. No commit or push was performed in either project.

Run the puzzle directly from its folder:

```powershell
cd 'C:\Users\kushal budhathoki\OneDrive\Documents\stuffs\8 puzzle'
npm run dev
```

Or build and serve production:

```powershell
npm run build
npm start
```

Verification from the corrected project root: lint passed, all 102 automated tests passed, and the production build including TypeScript checks passed. The application smoke test passed across six viewport widths with no browser errors. The original grid-tactics checkout was checked again afterward and remained clean at the same commit. The running puzzle server uses the root folder and serves http://127.0.0.1:8787.
