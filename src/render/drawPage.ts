/**
 * Scene drawing for one page, shared by the screen renderer, thumbnails and print export.
 *
 * Coordinates: the caller sets ctx's transform so PAGE coords map to device pixels (page origin =
 * trim top-left; bleed is negative). For export of trim+bleed at 300 DPI use
 * `ctx.setTransform(1, 0, 0, 1, bleedPx, bleedPx)` on a (trim + 2·bleed)-sized canvas and
 * `pxPerPageUnit: 1`.
 *
 * Layer order: background (trim+bleed; solid or image) → frames back-to-front [clip to bounds →
 * content transform → sketch → fill raster → ink → unclip → border] → bubbles (unclipped, page coords)
 * → guides (trim, bleed, safe area, spread gutter fold) if includeGuides.
 * Everything except guides is clipped to the bleed box (what you see is what prints).
 */
import { bleedRect, contentOrigin, gutterFoldX, safeRects, trimRect } from '../core/geometry'
import type { ComicFrame, ComicPage, ComicProject, PageConfig, PageLayoutType, Rect } from '../core/schema'
import { drawBubbles } from './drawBubble'
import { drawInkStrokes } from './drawInk'
import { drawSketch } from './drawSketch'
import type { FillRaster } from './fillCache'
import type { Ctx2D } from './types'

export type DrawableImage = CanvasImageSource & { width: number; height: number }

export interface DrawPageOptions {
  /** Reference sketches (screen only; never in export or thumbnails). */
  includeSketches: boolean
  /** Trim / bleed / safe-area / gutter-fold guides (editor only). */
  includeGuides: boolean
  /** Device px per page px (camera scale × DPR on screen; 1 for 300-DPI export). */
  pxPerPageUnit: number
  getAssetImage: (assetId: string) => DrawableImage | undefined
  /** Per-frame color raster (see fillCache). Omit to skip fills. */
  getFillRaster?: (frame: ComicFrame) => FillRaster | undefined
}

/** Editor-only guide styling (not part of saved output, so not in core/constants). */
export const GUIDE_STYLE = {
  trim: 'rgba(40, 40, 60, 0.55)',
  bleed: 'rgba(255, 90, 95, 0.85)',
  safe: 'rgba(58, 180, 255, 0.9)',
  fold: 'rgba(40, 40, 60, 0.6)',
  /** Line width in device px. */
  widthPx: 1.5,
  /** Dash length in device px. */
  dashPx: 8,
} as const

export function drawPage(ctx: Ctx2D, project: ComicProject, page: ComicPage, opts: DrawPageOptions): void {
  const cfg = project.pageConfig
  const bleed = bleedRect(cfg, page.layout)

  ctx.save()
  ctx.beginPath()
  ctx.rect(bleed.x, bleed.y, bleed.width, bleed.height)
  ctx.clip()

  drawBackground(ctx, page, bleed, opts)
  for (const frame of page.frames) drawFrame(ctx, frame, opts)
  drawBubbles(ctx, page)

  ctx.restore()

  if (opts.includeGuides) drawGuides(ctx, cfg, page.layout, opts.pxPerPageUnit)
}

function drawBackground(ctx: Ctx2D, page: ComicPage, bleed: Rect, opts: DrawPageOptions): void {
  ctx.fillStyle = page.background.color || '#FFFFFF'
  ctx.fillRect(bleed.x, bleed.y, bleed.width, bleed.height)
  if (page.background.type !== 'image' || !page.background.assetId) return
  const img = opts.getAssetImage(page.background.assetId)
  if (!img) return
  // cover-fit, centered
  const s = Math.max(bleed.width / img.width, bleed.height / img.height)
  const w = img.width * s
  const h = img.height * s
  ctx.drawImage(img, bleed.x + (bleed.width - w) / 2, bleed.y + (bleed.height - h) / 2, w, h)
}

/** One frame: clipped art (sketch → fill → ink), then the border. */
export function drawFrame(ctx: Ctx2D, frame: ComicFrame, opts: DrawPageOptions): void {
  const b = frame.bounds
  ctx.save()
  ctx.beginPath()
  ctx.rect(b.x, b.y, b.width, b.height)
  ctx.clip()

  const origin = contentOrigin(frame)
  const s = frame.content.scale

  if (opts.includeSketches && frame.sketch.visible && frame.sketch.assetId) {
    const img = opts.getAssetImage(frame.sketch.assetId)
    if (img) {
      ctx.save()
      ctx.translate(origin.x, origin.y)
      ctx.scale(s, s)
      drawSketch(ctx, frame, img)
      ctx.restore()
    }
  }

  const fill = opts.getFillRaster?.(frame)
  if (fill) {
    const r = fill.pageRect
    ctx.drawImage(fill.image, r.x, r.y, r.width, r.height)
  }

  if (frame.inkStrokes.length) {
    ctx.save()
    ctx.translate(origin.x, origin.y)
    ctx.scale(s, s)
    drawInkStrokes(ctx, frame.inkStrokes)
    ctx.restore()
  }

  ctx.restore()

  if (frame.border.visible && frame.border.widthPx > 0) {
    const w = frame.border.widthPx
    ctx.strokeStyle = frame.border.color
    ctx.lineWidth = w
    ctx.lineJoin = 'miter'
    ctx.setLineDash([])
    // drawn fully inside bounds so it is never clipped differently from the art
    ctx.strokeRect(b.x + w / 2, b.y + w / 2, b.width - w, b.height - w)
  }
}

export function drawGuides(ctx: Ctx2D, cfg: PageConfig, layout: PageLayoutType, pxPerPageUnit: number): void {
  const lw = GUIDE_STYLE.widthPx / pxPerPageUnit
  const dash = GUIDE_STYLE.dashPx / pxPerPageUnit
  ctx.save()
  ctx.lineWidth = lw

  const strokeRect = (r: Rect, color: string, dashed: boolean) => {
    ctx.strokeStyle = color
    ctx.setLineDash(dashed ? [dash, dash] : [])
    ctx.strokeRect(r.x, r.y, r.width, r.height)
  }

  strokeRect(bleedRect(cfg, layout), GUIDE_STYLE.bleed, true)
  strokeRect(trimRect(cfg, layout), GUIDE_STYLE.trim, false)
  for (const r of safeRects(cfg, layout)) strokeRect(r, GUIDE_STYLE.safe, true)

  const fold = gutterFoldX(cfg, layout)
  if (fold !== null) {
    ctx.strokeStyle = GUIDE_STYLE.fold
    ctx.setLineDash([dash * 2, dash])
    ctx.beginPath()
    ctx.moveTo(fold, -cfg.bleedPx)
    ctx.lineTo(fold, cfg.heightPx + cfg.bleedPx)
    ctx.stroke()
  }
  ctx.restore()
}
