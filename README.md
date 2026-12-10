# Comic Studio

A distraction-free comic maker for a young creator: scan a pencil sketch → ink over it → flat color → speech bubbles → print-ready PDF. Installable web app (PWA), built for an Android tablet + stylus.

**Live app:** https://cmbryan.github.io/comic_studio/

Spec: [SPEC.md](SPEC.md). Work is tracked in GitHub issues.

## Using it on the tablet
1. Open the live app in Chrome.
2. Chrome menu (⋮) → **Add to Home screen** / **Install app**. It then opens full-screen and works offline.
3. Comics are stored on the device (IndexedDB). Use **Back up** regularly to save a `.comic` file somewhere safe (see #30: on Android this currently downloads the file rather than opening the share sheet).

Workflow: **New comic** → **Layouts** (pick a panel layout) → tap a panel → **Add Sketch** (photo/scan of the paper sketch, pick the part, clean up, place, **Lock**) → **Ink** over it → **Fill** to color → **Bubble** for speech → **Back to Full Page** → **Export** (PNG of a page, or PDF of the whole comic for a print shop).

## Development
```sh
npm ci
npm run dev        # http://localhost:5173/comic_studio/  (#/project/new-dev opens a demo project)
npm run check      # lint + typecheck + unit tests
npm run e2e        # Playwright flows against a production build
npm run e2e:dev    # Playwright flows against dev-only harness pages (dev/)
```
Dev harness pages: `/comic_studio/dev/{bubbles,fill,sketch}.html`.

## Deploying
Every push to `main` runs CI (lint, typecheck, unit + e2e tests, build) and, if green, deploys to GitHub Pages automatically (`.github/workflows/ci.yml`). Pull requests are tested but not deployed. To redeploy manually: Actions tab → **CI** → **Run workflow** on `main`.

The service worker auto-updates: an installed app picks up a new deploy the next time it is opened (sometimes one extra relaunch).
