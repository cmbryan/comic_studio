# Product & Technical Specification: Simplified Comic Studio

## 1. Product Overview & Design Philosophy

A distraction-free, opinionated comic creation tool for an 11-year-old creator moving from paper pencil sketches to finished, colored, lettered, print-shop-ready pages.

**Core Workflow:** Scan Paper Sketch → Import into Frame → Trace Digital Ink → Flat Color Fill → Place Speech Bubbles → Arrange Frames → Export Print-Ready Pages.

**UX Principles:**

- Zero complex menus, blending modes, or layer trees. Every tool is concrete and forgiving (instant undo, gap-tolerant fill).
- Built for touch + stylus first, mouse second.
- Never lose work: auto-save, persistent storage, backup reminders.

## 2. Platform & Architecture

### 2.1 Target

- **Platform:** Installable web app (PWA) only. No native client is planned.
- **Reference device:** Generic ~2-year-old A4-size Android tablet, Chrome. Assume 4–6 GB RAM, weak GPU, possibly passive (capacitive) stylus only. All performance targets (§8) are measured on this device.
- **Secondary:** Desktop Chrome (development, mouse use).

### 2.2 Hosting

- GitHub Pages at `cmbryan.github.io/comic_studio/`, deployed from CI on `main`.
- The origin is shared with the account's other Pages sites, so:
  - Vite `base` and service worker scope: `/comic_studio/`.
  - IndexedDB database name: `comic-studio`. localStorage keys prefixed `comic-studio:`.
- Offline-capable after install (precached app shell + fonts).

### 2.3 Code Structure

Single Vite + React + TypeScript app:

```
src/
  core/      # Pure TS: schema, migrations, geometry, commands, flood fill, image clean-up, serialization
  workers/   # Web Workers (fill, rasterization, export); import from core/
  render/    # CanvasRenderer, scene drawing
  input/     # PointerController, gesture recognition
  ui/        # React components
  storage/   # IndexedDB, .comic zip import/export
```

- `src/core/` must not import DOM, React, canvas, or anything outside `core/`. Enforced with ESLint `no-restricted-imports` / `no-restricted-globals`.
- `core/` is unit-tested with Vitest (geometry, fill, schema, migrations).

## 3. Coordinate Systems

| Space | Units | Origin | Used for |
|---|---|---|---|
| **Page** | Pixels at project DPI (300) | Top-left of **trim** box; bleed area has negative coords / coords > trim size | Frame bounds, bubbles, guides |
| **Frame content** | Page px at scale 1.0 | Frame's content origin | Ink strokes, fill actions, sketch transform, anchored tail tips |
| **Screen** | CSS px | Viewport top-left | Input, camera |

**Content → page mapping** for a frame:

```
page = (bounds.x + content.offsetX, bounds.y + content.offsetY) + content.scale * c
```

The *content origin* on the page is `(bounds.x + offsetX, bounds.y + offsetY)`.

**Frame resize behavior:**

- **Move frame:** `bounds.x/y` change; content moves with it (offset unchanged).
- **Corner handle (uniform scale):** Aspect ratio locked. Scales bounds about the opposite corner by factor `k`; `content.scale *= k`, `offset *= k`. Artwork scales with the frame.
- **Edge handle (crop/reveal):** Changes one side of bounds only. Offset is adjusted so the content origin stays fixed on the page; artwork does not move or scale, it is cropped or revealed.

## 4. Data Model (TypeScript Schema)

```typescript
export interface ComicProject {
  schemaVersion: 1;
  id: string;
  title: string;
  createdAt: string;           // ISO 8601
  updatedAt: string;
  pageConfig: {
    /** TRIM size of a single page, in px at dpi */
    widthPx: number;
    heightPx: number;
    dpi: number;               // default 300
    bleedPx: number;           // default 0.125in = 38px @ 300dpi
    safeMarginPx: number;      // default 0.25in inside trim; guide only
  };
  /** Asset registry. Binary data stored separately (IndexedDB / zip /assets/) */
  assets: Record<string, AssetMeta>;
  /** Array order = page order */
  pages: ComicPage[];
}

export interface AssetMeta {
  id: string;                  // content hash (SHA-256 hex)
  mime: 'image/jpeg' | 'image/png';
  widthPx: number;
  heightPx: number;
}

export type PageLayoutType = 'single' | 'spread';

export interface ComicPage {
  id: string;
  /** 'spread' trim = (widthPx * 2) x heightPx; gutter fold at x = widthPx */
  layout: PageLayoutType;
  background: {
    type: 'solid' | 'image';
    color: string;             // default '#FFFFFF'
    assetId?: string;          // image covers trim + bleed
  };
  /** Array order = back-to-front */
  frames: ComicFrame[];
  /** All bubbles live at page level */
  bubbles: BubbleElement[];
}

export interface ComicFrame {
  id: string;
  /** Page coords. May extend into bleed for full-bleed panels. Rectangular only. */
  bounds: { x: number; y: number; width: number; height: number };
  border: { visible: boolean; color: string; widthPx: number };
  /** Maps frame content space to page space (see §3) */
  content: { offsetX: number; offsetY: number; scale: number };
  /** Layer 1 (bottom): reference sketch. Never exported. Never a fill boundary. */
  sketch: {
    visible: boolean;
    opacity: number;           // default 0.30
    locked: boolean;
    assetId?: string;          // cleaned, grayscale JPEG
    /** Content coords: image top-left position, uniform scale (content units per image px), rotation about image center */
    transform: { x: number; y: number; scale: number; rotationDeg: number };
  };
  /** Layer 2: flat color. Source of truth = ordered fill actions; rendered via cached raster. */
  fills: FillAction[];
  /** Layer 3 (top, clipped): vector ink */
  inkStrokes: InkStroke[];
}

export interface FillAction {
  id: string;
  /** Seed point in frame content coords */
  seed: { x: number; y: number };
  color: string;
}

export interface InkStroke {
  id: string;
  color: string;               // from ink palette; default '#000000'
  sizePreset: 'fine' | 'medium' | 'thick';
  /** Content coords + pressure [0..1]. simulatedPressure = true if input lacked real pressure. */
  points: Array<{ x: number; y: number; pressure: number }>;
  simulatedPressure: boolean;
}

export interface BubbleElement {
  id: string;
  variant: 'speech' | 'thought' | 'shout' | 'caption';
  text: string;
  sizePreset: 'small' | 'normal' | 'big';
  /** Wrap width in page px (user-resizable). Height derived from text at render time. */
  width: number;
  /**
   * Bubble center.
   * - Unanchored: page coords.
   * - Anchored: offset in page px from the anchor frame's content origin.
   */
  x: number;
  y: number;
  /** Frame this bubble follows when the frame moves. Bubble does not scale with frame. */
  anchorFrameId?: string | null;
  /**
   * Tail tip; null for 'caption'.
   * - Unanchored: page coords.
   * - Anchored: frame content coords (follows the art when the frame scales).
   */
  tailTip?: { x: number; y: number } | null;
}
```

**Schema rules:**

- `schemaVersion` bumps require a migration function in `core/migrations`, tested against fixture files.
- Deleting a frame converts its anchored bubbles to unanchored (page coords computed from current position).
- A bubble is anchored automatically when created or dropped with its center inside a frame; dropping outside all frames unanchors it.

### 4.1 Pinned rendering constants (in `core/`)

- Ink widths (page px @ 300 DPI, at content scale 1.0): fine 4, medium 8, thick 16. Scale with `content.scale`.
- `perfect-freehand` options pinned in one module (thinning, smoothing, streamline, taper). `simulatePressure` = `stroke.simulatedPressure`.
- Fonts: Comic Neue (speech/thought/caption), Bangers (shout). Bundled, OFL-licensed, preloaded before any measuring.
- Bubble font sizes (page px @ 300 DPI): small ≈ 9pt, normal ≈ 11pt, big ≈ 14pt.

## 5. Functional Requirements

### 5.1 Projects

- Home screen: project list with cover thumbnails; New, Open, Duplicate, Delete (confirm dialog).
- New project: page size presets (A4 Portrait, US Comic 6.625" × 10.25", Square Zine 8" × 8") or custom trim width/height. DPI 300 default. Bleed 0.125" default.

### 5.2 Pages & Spreads

- Page strip (thumbnails, lazy-generated) at bottom.
- Add Single Page / Add Spread; Delete; Duplicate; drag to reorder.
- Converting single ↔ spread is out of scope.
- Spread shows a center gutter fold guide (hidden on export).
- Guides (editor only): trim line, bleed edge, safe area.
- Background: solid color (fill palette) or imported image covering trim + bleed.

### 5.3 Frames

- Add Frame (default rectangle); templates: 1 panel, 2-row, 3-row, 2×2, 2+1, laid out inside the safe area with 0.125" gutters.
- Delete, Duplicate, Bring Forward, Send Back.
- 8 handles when selected in Layout Mode: corners scale uniformly, edges crop (see §3).
- Snapping (toggleable): to other frames' edges at gutter distance, to trim, bleed, and safe-area guides.
- Frames may extend into bleed (full-bleed panels).
- **Clipping:** sketch, fills, ink render clipped to `bounds`. Border drawn above. Bubbles drawn in a final unclipped pass above all frames.

### 5.4 Modes & Camera

- **Layout Mode:** whole page/spread; select/move/resize frames; edit background; manage pages; add/move bubbles.
- **Draw Mode:** one active frame; drawing clipped to it. Tapping a different frame switches the active frame.
- **Zoom to Frame:** double-tap a frame in Layout Mode (or "Focus" button on selected frame) → 300ms animated pan/zoom so frame fills ~85% of viewport; enters Draw Mode.
- Persistent "Back to Full Page" button while in Draw Mode.
- Manual pan/zoom in both modes (see §5.5); scroll-wheel / Space+drag on desktop.

### 5.5 Input

**Pen Only mode** (default on when a `pointerType === 'pen'` has been seen on this device):

- Pen: draws / uses active tool.
- 1 finger: pan. 2 fingers: pan + pinch-zoom. Finger tap: select.
- Stylus eraser end / barrel button (if reported via `pointerType`/`buttons`): eraser.

**Finger / passive stylus mode** (default when no pen has been seen; auto-switches to Pen Only on first `pen` event):

- 1 finger/stylus: draws. 2 fingers: pan + pinch-zoom; a stroke started within ~80ms before a second touch lands is cancelled.
- Palm guard: ignore touches with contact `width`/`height` above a threshold; ignore new touches while a stroke is in progress.
- Pressure simulated from velocity (`simulatedPressure: true`).

**Gestures:**

- Double-tap frame (Layout Mode): zoom to frame. Double-tap bubble (any mode): edit text. Double-tap on canvas in Draw Mode: no action.
- 2-finger tap: undo. 3-finger tap: redo. Toggleable in Settings.
- Use `getCoalescedEvents()` for ink input.

**Settings** (app-level, localStorage, not in project): Pen Only override, tap gestures on/off, snapping on/off.

### 5.6 Sketch Import (scanner workflow)

1. Select frame → "Add Sketch" → choose scanned image file (`<input type="file" accept="image/*">`).
2. **Region select:** drag a rectangle over the scan to choose what goes in the frame. Aspect locked to frame aspect by default; toggle to free rectangle (free selection is fitted to cover the frame, centered).
3. **Auto clean-up (worker):** grayscale + auto-levels (paper → white, pencil → dark). Rendered with faint cyan/blue tint at 30% opacity.
4. **Place:** pan / pinch-scale / rotate inside the frame → "Lock".
5. Stored as JPEG (q 0.85), downscaled so it covers at most 2× the frame size at 300 DPI. Cropped region only.
6. One sketch per frame. Sketch hide/show toggle; unlock to re-place.

### 5.7 Ink

- Tool sizes: Fine, Medium, Thick (§4.1). `perfect-freehand` outlines.
- Ink palette: black (default) + ~8 fixed colors. No custom picker.
- Dual canvas: active stroke drawn on a preview canvas; committed to scene on pointerup.
- **Eraser:** stroke eraser only; touching a stroke deletes the whole stroke.

### 5.8 Color Fill

- **Bucket:** tap inside a region in Draw Mode → appends `FillAction { seed, color }` to the frame.
- **Boundaries:** ink strokes and frame bounds. Sketch layer is never a boundary.
- **Fill algorithm (worker, `core/fill`):**
  1. Rasterize frame `inkStrokes` to a mask at target resolution (screen-res for display, print-res for export), in content space, clipped to frame bounds.
  2. Morphological closing, ~2px radius at print resolution (scaled proportionally at other resolutions), so small gaps don't leak.
  3. Apply fill actions in order: scanline flood fill from each seed; later fills overwrite earlier ones in their region.
  4. Dilate each fill region 1–2px under ink lines to remove anti-aliasing halos.
- **Cache:** per-frame color raster at screen resolution, invalidated when ink, fills, content scale, or bounds change. Recompute in worker; show previous raster until ready.
- **Fill eraser:** bucket sub-mode; tap a region → removes all fill actions whose seed lies in that region.
- Fills follow ink edits (recomputed). An ink edit that opens a gap may cause a fill to leak; undo fixes it.
- **Fill palette:** ~24 curated colors + "recent colors" row + full custom picker behind "More".

### 5.9 Speech Bubbles

- Add Speech / Thought / Shout / Caption (Layout or Draw Mode).
- Double-tap to edit text (HTML textarea overlay positioned over bubble; Android soft keyboard).
- Text auto-wraps to `width`; height derived. Drag side handle to change width.
- Shapes drawn procedurally: speech = oval, thought = cloud + circle-trail tail, shout = spiky burst, caption = rectangle (no tail).
- Drag body to move; drag tail handle to aim tail.
- Anchoring per §4 schema rules.

### 5.10 Undo / Redo

- Zustand + `zundo`. One global history per project, all pages.
- One step per gesture: stroke, fill tap, completed frame drag/resize, bubble move, committed text edit, page/frame add/delete/reorder. History paused during drags.
- Not undoable: camera, mode, selection, settings.
- Depth 200; in-memory only (cleared on reload).
- Undoing a change on another page navigates to that page.
- Prominent Undo / Redo buttons always visible.
- Deletes inside the history are not confirmed. Deletes that can't be undone (projects from the project list) require confirmation.

### 5.11 Storage & Backup

- **IndexedDB** (`idb`), database `comic-studio`:
  - `projects` store: project JSON. Saved debounced ~1s after last change, and immediately on `visibilitychange` (hidden) / `pagehide`.
  - `assets` store: blobs keyed by content hash (dedup). Unreferenced assets garbage-collected on project save (ignoring assets referenced by undo history in the current session).
- Call `navigator.storage.persist()` after install / first project creation.
- **`.comic` export/import:** ZIP (`jszip`) with `project.json` + `assets/<hash>.<ext>`. Import validates `schemaVersion` and runs migrations.
- **Backup:** "Back Up" button → builds `.comic` → `navigator.share({ files })` (Android share sheet → Drive etc.); falls back to download.
- **Reminder:** gentle prompt if ≥7 days since last backup of a project that changed since.

### 5.12 Print Export

- **Print-shop target.** Output RGB (no CMYK conversion).
- **PNG (current page):** trim + bleed at 300 DPI. Hides sketches, guides, gutter fold, selection UI.
- **PDF (full comic, `pdf-lib`):**
  - Each page = trim + bleed. PDF TrimBox and BleedBox set.
  - Spreads split into two PDF pages at the gutter; bleed on outer edges only.
  - Rendered one page at a time in a worker (OffscreenCanvas), fills re-rasterized at print resolution; progress bar; memory bounded.
- Export resolution independent of screen caches.

## 6. Tech Stack

- **App:** React + TypeScript + Vite, PWA (vite-plugin-pwa / Workbox).
- **State & Undo:** Zustand + `zundo`.
- **Rendering:** HTML5 Canvas (scene canvas + active-stroke preview canvas); HTML overlay for text editing and bubble handles.
- **Ink:** `perfect-freehand`.
- **Fill:** custom scanline flood fill + morphological closing in a Web Worker.
- **Storage/Export:** `idb`, `jszip`, `pdf-lib`.
- **Tests:** Vitest (core), Playwright (smoke flows on desktop Chrome).
- **Lint:** ESLint with `src/core` import restrictions.
- **CI/Deploy:** GitHub Actions → GitHub Pages.

## 7. Milestones

1. **M1 – Schema, Persistence & Frames:** schema + migrations scaffold, IndexedDB auto-save, project list, pages (single/spread, trim/bleed/safe guides, reorder), frames (move, corner-scale, edge-crop, snapping, templates, z-order), camera + Zoom to Frame, global undo/redo, PWA install on GitHub Pages.
2. **M2 – Sketch & Ink:** scanner import (region select, clean-up, place, lock), ink with Pen Only + finger/passive-stylus modes, palm guard, stroke eraser, ink palette, tap gestures + settings.
3. **M3 – Color & Bubbles:** fill actions + worker flood fill + raster cache, fill eraser, fill palette; bubbles (4 variants, anchoring, bundled fonts, wrap, tail).
4. **M4 – Export & Backup:** `.comic` export/import, share-sheet backup + reminders, PNG export, print-shop PDF (bleed, TrimBox/BleedBox, split spreads).
5. **M5 – Google Drive:** one-tap direct upload via Drive API (`drive.file` scope, Google Identity Services). Requires GCP project + OAuth client for the Pages origin; sign in with a parent account (Family Link accounts may block third-party OAuth).

## 8. Performance Targets (reference device)

| Action | Target |
|---|---|
| Ink stroke preview | No visible lag; ≤16ms JS per pointer batch |
| Fill tap → visible color | ≤300ms, full-page frame, screen resolution |
| Zoom to Frame animation | 300ms @ 60fps |
| Open 24-page project | ≤2s (thumbnails lazy) |
| Export 24-page PDF @ 300 DPI | ≤60s with progress bar, no OOM |

Display caches at screen resolution only; print resolution only during export.

## 9. Out of Scope (MVP)

Native Android client; cloud sync; CMYK output; non-rectangular or rotated frames; single ↔ spread conversion; pixel eraser; layers; gradients; free text outside bubbles; SFX lettering tools; custom ink colors; automatic perspective correction; multiple sketches per frame.
