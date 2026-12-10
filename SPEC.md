# Product & Technical Specification: Simplified Comic Studio

## 1. Product Overview & Design Philosophy

A distraction-free, opinionated comic creation tool designed for an 11-year-old creator transitioning from paper pencil sketches to finished, colored, lettered print pages.

**Core Workflow:** Import Paper Sketch → Trace Digital Ink → Flat Color Fill → Place Speech Bubbles → Arrange Frames → Export Print-Ready Pages.

**UX Principle:** Zero complex menus, blending modes, or layer trees. Every tool is concrete, forgiving (instant undo, gap-tolerant fill), and tailored for touch/stylus and mouse input.

## 2. Architecture: Cross-Platform Portability (Web-First, Android-Ready)

To allow a future native Android client (e.g., Kotlin + Jetpack Compose + Android Canvas) to share projects seamlessly without rewriting business logic or migration scripts:

- **Pure JSON Document Schema (Project):** All project state, page layouts, frame geometry, vector ink strokes, and speech bubbles live in a platform-agnostic JSON format (`.comic.json` or zipped `.comic` bundle containing `project.json` + binary PNG assets).
- **Normalized Frame-Local Coordinates:** All artwork inside a frame (sketch image transform, ink strokes, color fills) is stored in normalized frame coordinates (`[0.0 .. 1.0]` relative to the frame's canonical aspect ratio or virtual internal pixel space, e.g., 1000 x 1000 logical units).
  - *Why this matters:* Resizing a frame on a page scales its contents automatically without mutating stroke data, and both HTML5 Canvas and Android Canvas render identical output using a simple affine scale/translate matrix.
- **Decoupled Core Engine (`packages/core`):** Keep data models, coordinate math (page-to-screen, screen-to-frame, zoom-to-frame bounding boxes), undo/redo command history, and serialization in pure TypeScript modules with zero DOM or React imports.
- Keep rendering (`CanvasRenderer`), input handling (`PointerController`), and UI (React) in a separate presentation layer (`packages/web`).

## 3. Core Data Model (TypeScript Schema)

```typescript
export interface ComicProject {
  schemaVersion: 1;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Default single-page physical/pixel dimensions (e.g., A4 @ 300 DPI: 2480 x 3508) */
  pageConfig: {
    widthPx: number;
    heightPx: number;
    dpi: number;
    bleedPx: number;
  };
  pages: ComicPage[];
}

export type PageLayoutType = 'single' | 'spread';

export interface ComicPage {
  id: string;
  order: number;
  layout: PageLayoutType; // 'spread' renders at widthPx * 2, heightPx
  background: {
    type: 'solid' | 'image';
    color: string;        // Default '#FFFFFF'
    assetId?: string;     // Reference to bundled image asset
  };
  /** Ordered back-to-front */
  frames: ComicFrame[];
  /** Page-level elements (e.g., page numbers, floating SFX, bubbles detached from frames) */
  overlayElements: BubbleElement[];
}

export interface ComicFrame {
  id: string;
  zIndex: number;
  /** Geometry in Page Pixel Coordinates */
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  border: {
    visible: boolean;
    color: string;
    widthPx: number;
  };
  /** Logical internal resolution for raster color layer & normalized stroke mapping */
  internalResolution: {
    width: number;  // e.g., 1200
    height: number; // proportional to initial bounds aspect ratio
  };
  /** Layer 1 (Bottom): Locked, dimmed blue-tinted reference photo */
  sketchLayer: {
    visible: boolean;
    opacity: number; // Default 0.30
    assetId?: string;
    transform: { x: number; y: number; scale: number; rotationDeg: number };
  };
  /** Layer 2 (Middle): Flat colors, clipped strictly to frame bounds */
  colorLayer: {
    /** PNG data URL or asset reference stored at internalResolution */
    rasterAssetId?: string;
  };
  /** Layer 3 (Top): Vector ink strokes, clipped strictly to frame bounds */
  inkStrokes: InkStroke[];
  /** Layer 4 (Overflow): Elements anchored to frame that can spill OUTSIDE frame bounds */
  overflowElements: BubbleElement[];
}

export interface InkStroke {
  id: string;
  color: string; // Default '#000000'
  sizePreset: 'fine' | 'medium' | 'thick';
  /** Points in normalized frame coordinates [0..1] + pressure [0..1] */
  points: Array<{ x: number; y: number; pressure: number }>;
}

export interface BubbleElement {
  id: string;
  variant: 'speech' | 'thought' | 'shout' | 'caption';
  text: string;
  fontSize: number;
  /** Center/origin in Page Coordinates (or Frame-relative coordinates if inside overflowElements) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Tail tip position relative to bubble center; null for 'caption' */
  tailTip?: { dx: number; dy: number } | null;
}
```

## 4. Functional Requirements

### 4.1 Multi-Page & Spread Management

- **Configurable Project Page Size:** On project creation, choose presets (A4 Portrait, US Comic 6.625" x 10.25", Square Zine) or custom width/height + DPI (default 300 DPI).
- **Page Strip / Navigator:** Thumbnail bar at the bottom or side showing all pages in order.
- **Add Page:** Button to insert a new Single Page (1x width) or Double Spread (2x width, rendered with a subtle center gutter fold guide that hides on export).
- **Page Background:** Each page supports a solid background color picker or an imported background image (e.g., paper texture, sky, full-bleed backdrop).

### 4.2 Moveable, Resizable Frames with Overflow Control

- **Frame Creation:** "Add Frame" button drops a default rectangular panel onto the page (plus optional quick-grid templates like 2x2 or 3-row).
- **Move & Resize:** Selecting a frame in Layout Mode shows 8 resize handles. Dragging corners/edges resizes the frame on the page and proportionally scales its internal sketch, ink, and color layers.
- **Strict Clipping vs. Overflow Spillover:**
  - **Clipped (Below/Inside):** Background sketch, color fills, and ink strokes render inside a clipped region (`ctx.clip()`). Anything extending outside the frame boundary is hidden.
  - **Unclipped (Above):** `overflowElements` (speech bubbles, thought clouds, sound effects) render in a pass above the frame border with clipping disabled, allowing bubbles to overlap the frame border or bridge two adjacent frames.

### 4.3 Viewport Camera & Easy "Zoom to Frame"

- **Two Explicit Modes:**
  - **Page Layout Mode:** View the whole single page or double spread; drag/resize frames, edit page background, reorder pages.
  - **Frame Draw Mode:** Focus on drawing inside one active frame.
- **One-Tap Zoom to Frame:** Double-tapping a frame (or tapping a "Focus Frame" icon on a selected frame) smoothly animates the camera pan/zoom so the selected frame fills ~85% of the viewport, centered cleanly.
- Provide a persistent "Back to Full Page" button in the top corner while zoomed in.
- **Manual Pan & Pinch-Zoom:** Two-finger pinch/drag (touch) or Space+drag / scroll-wheel (desktop) works in both modes.

### 4.4 Simplified Drawing & Coloring Pipeline

- **Import Sketch into Frame:** Select a frame → "Add Sketch" → upload photo/scan → pan/pinch-scale the photo inside the frame → lock sketch. Automatically tints the sketch faint cyan/blue at 30% opacity.
- **Ink Tool:** Renders smooth, tapered strokes using `perfect-freehand` from raw pointer points.
  - **Stylus Support & Palm Guard:** Uses Pointer Events (`pointerType`, `pressure`). Includes a "Pen Only" toggle in the toolbar: when active, `pointerType === 'pen'` draws while single-finger `pointerType === 'touch'` pans/ignores stray palm rests.
  - 3 brush sizes (Fine, Medium, Thick) + Eraser (stroke eraser or pixel eraser) + prominent Undo / Redo buttons.
- **Smart Reference-Layer Paint Bucket:**
  - Tapping inside a closed ink region flood-fills onto the frame's Color Layer (underneath the ink).
  - **Reference Rasterization:** The flood-fill worker rasterizes the frame's vector `inkStrokes` onto an offscreen mask, performs morphological gap-closing (e.g., 2px radius so small gaps in hand-drawn lines don't leak), runs flood-fill, and expands the fill mask by 1–2px underneath the black ink lines to eliminate white anti-aliasing halos.
  - Runs inside a Web Worker so large frames never freeze the UI.
- **Speech Bubbles:**
  - Button to add a Speech, Thought, Shout, or Caption box.
  - Double-tap to type text; bubble auto-sizes around text; draggable handle moves the tail tip toward the speaking character.

### 4.5 Export & Storage

- **Auto-Save:** Saves project state and PNG assets automatically to IndexedDB (via `idb-keyval` or `Dexie`) after every action.
- **Portable Project Backup:** Export/Import `.comic` (ZIP containing `project.json` + `/assets/*.png`) so projects can move between devices or into a future Android app.
- **Print Export:**
  - **Export Current Page (PNG):** Renders at full configured print resolution (e.g., 2480 x 3508 px), hiding sketch layers and UI guides.
  - **Export Full Comic (PDF):** Uses `pdf-lib` client-side to assemble all pages (handling both single pages and double-wide spreads accurately) into a single print-ready PDF.

## 5. Recommended Tech Stack (Web MVP)

- **Framework:** React + TypeScript + Vite
- **State & Undo/Redo:** Zustand + `zundo` (temporal middleware for clean command-stack undo/redo)
- **Rendering:** Dual-layer HTML5 `<canvas>` (main scene canvas + active stroke preview canvas for zero-lag drawing) + SVG overlay for interactive bubble handles/text editing
- **Ink Smoothing:** `perfect-freehand`
- **Flood Fill:** Custom scanline flood-fill + gap-closer inside a dedicated Web Worker
- **Storage & Export:** `jszip` (`.comic` archive), `idb` (local persistence), `pdf-lib` (multi-page PDF generation)

## 6. Suggested Build Milestones

1. **Milestone 1 (Core Scene & Frames):** Project setup (single/spread pages), moveable/resizable frames, camera pan/zoom, and one-tap Zoom to Frame.
2. **Milestone 2 (Sketch & Ink):** Sketch photo importer (auto-blue tint + lock), `perfect-freehand` ink drawing with Pen-Only mode, and Undo/Redo.
3. **Milestone 3 (Smart Color & Bubbles):** Offscreen Web Worker reference-layer paint bucket + draggable SVG speech bubbles with spillover above frame borders.
4. **Milestone 4 (Persistence & Print Export):** IndexedDB auto-save, `.comic` ZIP export/import, and high-res PNG / multi-page PDF export.
