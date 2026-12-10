/**
 * Draw Mode tool dispatch seam.
 *
 * In Draw Mode, PointerRouter (src/input/PointerRouter.ts) hands a single pointer that starts on the
 * active frame — and that pointerPolicy.ts classifies as 'tool' — to the active DrawTool
 * (`editor.tool`). The tool receives the whole down → move* → up|cancel sequence for that pointer
 * and nothing else (navigation gestures never reach it).
 *
 * Tools:
 * - draw in-progress feedback on the preview canvas (`ctx.preview`), never on the scene;
 * - record their result with `ctx.commitFrame(...)` / `ctx.commit(...)` exactly once per gesture
 *   (= one undo step), then `ctx.preview.clearAfterRender()` (keeps the preview until the scene has
 *   drawn the committed result in the same frame → no flicker);
 * - on cancel, discard everything and clear the preview.
 * For ink, use `e.getCoalescedEvents()` inside onPointerMove.
 *
 * The concrete tools live in src/input/drawTools/ (ink, eraser, bucket, fill-eraser) and register
 * themselves on import (drawTools/index.ts, imported by PointerRouter).
 */
import { contentToPage, pageToContent, pageToScreen, screenToPage, type Camera } from '../core/geometry'
import type { ComicFrame, ComicPage, ComicProject, Point } from '../core/schema'
import { useEditorStore, type EditorStore, type ToolId } from '../ui/store/editorStore'
import { commit, useProjectStore, type ProjectStore } from '../ui/store/projectStore'
import * as cmd from '../core/commands'

export interface PreviewSurface {
  /** Preview canvas context (device px backing store). */
  ctx: CanvasRenderingContext2D
  /** Device pixels per CSS px. */
  dpr: number
  /** Clear the whole preview canvas (resets transform). */
  clear(): void
  /** Set ctx transform so drawing happens in the active frame's CONTENT coords. */
  applyContentTransform(): void
  /** Set ctx transform so drawing happens in PAGE coords. */
  applyPageTransform(): void
  /** Clip to the active frame's bounds (call after save(), in any transform). */
  clipToFrame(): void
  /** Clear the preview right after the scene's next redraw (use after committing). */
  clearAfterRender(): void
}

export interface ToolContext {
  /** Snapshot at call time. */
  readonly project: ComicProject
  readonly page: ComicPage
  /** The active frame (Draw Mode target). */
  readonly frame: ComicFrame
  readonly camera: Camera
  /** CSS px per content unit (camera.scale × frame.content.scale). */
  readonly screenPxPerContentUnit: number
  /** Device px per page unit of the scene canvas (fill raster / fill eraser density input). */
  readonly devicePxPerPageUnit: number
  /** Canvas-relative CSS px of an event. */
  screenPoint(e: { clientX: number; clientY: number }): Point
  screenToPage(p: Point): Point
  pageToScreen(p: Point): Point
  screenToContent(p: Point): Point
  contentToScreen(p: Point): Point
  pageToContent(p: Point): Point
  contentToPage(p: Point): Point
  readonly preview: PreviewSurface
  readonly editorStore: EditorStore
  readonly projectStore: ProjectStore
  /** One undo step: replace the active frame with fn(frame). */
  commitFrame(fn: (frame: ComicFrame) => ComicFrame): void
  /** One undo step: arbitrary project command (focus page = current page). */
  commit(fn: (project: ComicProject) => ComicProject): void
  /** Ask the scene canvas to redraw. */
  requestRender(): void
}

export interface DrawTool {
  readonly id: ToolId
  /** CSS cursor while hovering the active frame. */
  readonly cursor?: string
  onPointerDown(e: PointerEvent, ctx: ToolContext): void
  onPointerMove(e: PointerEvent, ctx: ToolContext): void
  onPointerUp(e: PointerEvent, ctx: ToolContext): void
  onPointerCancel(e: PointerEvent, ctx: ToolContext): void
}

const registry = new Map<ToolId, DrawTool>()

export function registerTool(tool: DrawTool): void {
  registry.set(tool.id, tool)
}

/** Active tool, falling back to the placeholder when none is registered under the id. */
export function getTool(id: ToolId): DrawTool {
  return registry.get(id) ?? registry.get('placeholder')!
}

/** Inputs the router supplies to build a ToolContext. */
export interface ToolContextHost {
  elementRect(): DOMRect
  previewCtx: CanvasRenderingContext2D
  previewCanvas: HTMLCanvasElement
  dpr(): number
  requestRender(): void
  clearPreviewAfterRender(): void
}

/** Build a context for the current active frame, or null if Draw Mode has no valid frame. */
export function createToolContext(host: ToolContextHost): ToolContext | null {
  const project = useProjectStore.getState().project
  const ed = useEditorStore.getState()
  const page = project?.pages.find((p) => p.id === ed.currentPageId)
  const frame = page?.frames.find((f) => f.id === ed.activeFrameId)
  if (!project || !page || !frame) return null
  const camera = ed.camera
  const dpr = host.dpr()
  const pctx = host.previewCtx
  const pageId = page.id
  const frameId = frame.id

  const preview: PreviewSurface = {
    ctx: pctx,
    dpr,
    clear() {
      pctx.setTransform(1, 0, 0, 1, 0, 0)
      pctx.clearRect(0, 0, host.previewCanvas.width, host.previewCanvas.height)
    },
    applyPageTransform() {
      pctx.setTransform(camera.scale * dpr, 0, 0, camera.scale * dpr, camera.x * dpr, camera.y * dpr)
    },
    applyContentTransform() {
      const o = contentToPage(frame, { x: 0, y: 0 })
      const s = camera.scale * frame.content.scale * dpr
      pctx.setTransform(s, 0, 0, s, (o.x * camera.scale + camera.x) * dpr, (o.y * camera.scale + camera.y) * dpr)
    },
    clipToFrame() {
      const t = pctx.getTransform()
      preview.applyPageTransform()
      const b = frame.bounds
      pctx.beginPath()
      pctx.rect(b.x, b.y, b.width, b.height)
      pctx.clip()
      pctx.setTransform(t)
    },
    clearAfterRender: host.clearPreviewAfterRender,
  }

  return {
    project,
    page,
    frame,
    camera,
    screenPxPerContentUnit: camera.scale * frame.content.scale,
    devicePxPerPageUnit: camera.scale * dpr,
    screenPoint(e) {
      const r = host.elementRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    },
    screenToPage: (p) => screenToPage(camera, p),
    pageToScreen: (p) => pageToScreen(camera, p),
    screenToContent: (p) => pageToContent(frame, screenToPage(camera, p)),
    contentToScreen: (p) => pageToScreen(camera, contentToPage(frame, p)),
    pageToContent: (p) => pageToContent(frame, p),
    contentToPage: (p) => contentToPage(frame, p),
    preview,
    editorStore: useEditorStore,
    projectStore: useProjectStore,
    commitFrame(fn) {
      commit((p) => {
        const pg = p.pages.find((x) => x.id === pageId)
        const f = pg?.frames.find((x) => x.id === frameId)
        return f ? cmd.updateFrame(p, pageId, fn(f)) : p
      }, pageId)
    },
    commit(fn) {
      commit(fn, pageId)
    },
    requestRender: host.requestRender,
  }
}

// --- placeholder ---------------------------------------------------------------------------------

/**
 * Seam demo: draws a thin trail on the preview canvas while the pointer is down and commits
 * nothing. Replaced by the ink tool (#13) etc.
 */
export const placeholderTool: DrawTool = (() => {
  let last: Point | null = null
  return {
    id: 'placeholder',
    cursor: 'crosshair',
    onPointerDown(e, ctx) {
      last = ctx.screenToContent(ctx.screenPoint(e))
    },
    onPointerMove(e, ctx) {
      if (!last) return
      const p = ctx.screenToContent(ctx.screenPoint(e))
      const c = ctx.preview.ctx
      c.save()
      ctx.preview.clipToFrame()
      ctx.preview.applyContentTransform()
      c.strokeStyle = 'rgba(58, 180, 255, 0.8)'
      c.lineWidth = 2 / ctx.screenPxPerContentUnit
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(last.x, last.y)
      c.lineTo(p.x, p.y)
      c.stroke()
      c.restore()
      last = p
    },
    onPointerUp(_e, ctx) {
      last = null
      ctx.preview.clear()
    },
    onPointerCancel(_e, ctx) {
      last = null
      ctx.preview.clear()
    },
  }
})()

registerTool(placeholderTool)
