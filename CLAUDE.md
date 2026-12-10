# Comic Studio

PWA comic editor for a young creator: scan sketch → ink → flat color → bubbles → print PDF. Spec: `SPEC.md`. Tickets: GitHub issues (`gh issue view N`).

## Commands
- `npm run dev` — dev server at http://localhost:5173/comic_studio/
- `npm run check` — lint + typecheck + unit tests (run before every commit)
- `npm run e2e` — Playwright smoke flows (builds + previews on :4173)
- Test sketches (generated scans): `e2e/fixtures/sketches/*.jpg`

## Layout & rules
- `src/core/` pure TS. No DOM/canvas/browser globals, no React/zustand/idb, no imports outside core. Enforced by ESLint and by `tsconfig.core.json` (no DOM lib). Unit-test everything here with Vitest (`*.test.ts` next to the file).
- `src/workers/` Web Workers; import algorithms from core. Main-thread clients for workers live in `render/` or `storage/`.
- `src/render/` canvas drawing. Draw functions take a `CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D` so print export (worker, OffscreenCanvas) reuses them.
- `src/input/` pointer handling and gestures.
- `src/ui/` React. Component CSS in a sibling `.css` file; use the tokens in `src/ui/theme.css` (no raw colors). Touch targets ≥ 48px.
- `src/storage/` IndexedDB (`comic-studio` DB), `.comic` zip, backup. `src/storage/index.ts` is the public API contract.

## Conventions
- Schema (`core/schema.ts`) is persisted JSON. Changing persisted fields needs a `schemaVersion` bump + migration + fixture test.
- Rendering constants (ink widths, fonts, palettes, bleed) live only in `core/constants.ts`.
- Coordinates: page px @ project DPI, frame content space, screen CSS px (SPEC §3). Name variables by space (`pagePt`, `contentPt`, `screenPt`).
- Project mutations are pure functions in `core/commands/` (project in → new project out); the Zustand store calls them. One undo step per user gesture.
- localStorage keys prefixed `comic-studio:`.
- No new npm dependencies without a strong reason.
