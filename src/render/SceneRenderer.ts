/**
 * Screen renderer: a scene canvas (page + editor chrome) and a transparent preview canvas on top
 * (owned by Draw Mode tools for in-progress strokes). Redraws at most once per animation frame
 * after `invalidate()`; the owner calls invalidate on store changes. State is pulled via
 * `getState` so the renderer has no dependency on the UI stores.
 */
import { bleedRect, type Camera } from '../core/geometry'
import type { ComicPage, ComicProject } from '../core/schema'
import type { SnapGuides } from '../core/snapping'
import { getAssetImage, onAssetImageLoaded } from './assetImages'
import { drawPage } from './drawPage'
import { getFillRaster, onFillRasterUpdate } from './fillCache'
import { getBubbleLayout } from './drawBubble'
import { drawBubbleSelection, drawFocus, drawSelection, drawSnapGuides, type OverlayColors } from './overlay'

export interface SceneState {
  project: ComicProject | null
  page: ComicPage | undefined
  camera: Camera
  mode: 'layout' | 'draw'
  selectedFrameId: string | null
  activeFrameId: string | null
  snapGuides: SnapGuides
  /** #22: bubble whose selection handles are drawn (null while its text is being edited). */
  selectedBubbleId?: string | null
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

export class SceneRenderer {
  readonly scene: HTMLCanvasElement
  readonly preview: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  readonly previewCtx: CanvasRenderingContext2D
  private readonly getState: () => SceneState
  private frame: number | null = null
  private cssWidth = 1
  private cssHeight = 1
  private dpr = 1
  private readonly colors: OverlayColors
  private readonly unsubs: Array<() => void> = []
  private clearPreviewPending = false

  constructor(scene: HTMLCanvasElement, preview: HTMLCanvasElement, getState: () => SceneState) {
    this.scene = scene
    this.preview = preview
    this.ctx = scene.getContext('2d')!
    this.previewCtx = preview.getContext('2d')!
    this.getState = getState
    this.colors = {
      select: cssVar('--select', '#3ab4ff'),
      accent: cssVar('--accent', '#ffd23f'),
      desk: cssVar('--desk', '#1d1b2e'),
    }
    this.unsubs.push(onAssetImageLoaded(() => this.invalidate()))
    this.unsubs.push(onFillRasterUpdate(() => this.invalidate()))
  }

  get devicePixelRatio(): number {
    return this.dpr
  }

  get size(): { width: number; height: number } {
    return { width: this.cssWidth, height: this.cssHeight }
  }

  /** Match backing stores to the element size (CSS px) × DPR. */
  setSize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssWidth = Math.max(1, cssWidth)
    this.cssHeight = Math.max(1, cssHeight)
    this.dpr = dpr
    for (const c of [this.scene, this.preview]) {
      c.width = Math.round(this.cssWidth * dpr)
      c.height = Math.round(this.cssHeight * dpr)
    }
    this.renderNow()
  }

  invalidate(): void {
    if (this.frame !== null) return
    this.frame = requestAnimationFrame(() => {
      this.frame = null
      this.renderNow()
    })
  }

  renderNow(): void {
    const ctx = this.ctx
    const { project, page, camera, mode, selectedFrameId, activeFrameId, snapGuides, selectedBubbleId } = this.getState()
    const dpr = this.dpr
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.scene.width, this.scene.height)
    if (this.clearPreviewPending) {
      this.clearPreviewPending = false
      this.clearPreview()
    }
    if (!project || !page) return

    // page shadow (cheap offset rect instead of a blur)
    const bleed = bleedRect(project.pageConfig, page.layout)
    const pxPerPageUnit = camera.scale * dpr
    ctx.setTransform(pxPerPageUnit, 0, 0, pxPerPageUnit, camera.x * dpr, camera.y * dpr)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
    const off = 8 / camera.scale
    ctx.fillRect(bleed.x + off, bleed.y + off, bleed.width, bleed.height)

    drawPage(ctx, project, page, {
      includeSketches: true,
      includeGuides: true,
      pxPerPageUnit,
      getAssetImage,
      getFillRaster: (f) => getFillRaster(f, pxPerPageUnit),
    })

    // editor chrome in CSS px
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const vp = { width: this.cssWidth, height: this.cssHeight }
    if (mode === 'draw') {
      const f = page.frames.find((x) => x.id === activeFrameId)
      if (f) drawFocus(ctx, f.bounds, camera, vp, this.colors)
    } else {
      const f = page.frames.find((x) => x.id === selectedFrameId)
      if (f) drawSelection(ctx, f.bounds, camera, this.colors)
      drawSnapGuides(ctx, snapGuides, camera, vp, this.colors)
    }
    const bubble = selectedBubbleId ? page.bubbles.find((b) => b.id === selectedBubbleId) : undefined
    if (bubble) drawBubbleSelection(ctx, page, bubble, getBubbleLayout(ctx, bubble), camera, this.colors) // #22
  }

  /** Clear the preview canvas (tools call this when a stroke ends or is cancelled). */
  clearPreview(): void {
    this.previewCtx.setTransform(1, 0, 0, 1, 0, 0)
    this.previewCtx.clearRect(0, 0, this.preview.width, this.preview.height)
  }

  /**
   * Clear the preview in the same frame as the next scene redraw (tools call this after committing,
   * so the committed stroke replaces its preview without a blank frame).
   */
  clearPreviewAfterRender(): void {
    this.clearPreviewPending = true
    this.invalidate()
  }

  destroy(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.frame = null
    for (const u of this.unsubs) u()
  }
}
