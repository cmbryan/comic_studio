/**
 * Print render (SPEC §5.12): one export sheet (core/export) at print resolution onto a reusable
 * OffscreenCanvas. Used by workers/export.worker.ts; worker-safe (no DOM).
 *
 * - pxPerPageUnit = 1 (page px are print px at the project DPI); canvas px (0,0) = sheet.pageRect.x/y.
 * - No sketches, guides, gutter fold or selection UI.
 * - Fills are re-rasterized at print density (computeFillRaster(frame, 1)), independent of the
 *   screen fill cache, one frame at a time through a single scratch canvas (bounded memory).
 * - Opaque output: the canvas is created with alpha: false and pre-filled white.
 *
 * Bubble fonts must be loaded first (fonts.ts loadFontsInWorker).
 */
import { rectsOverlap, type ExportSheet } from '../core/export'
import { computeFillRaster } from '../core/fill'
import type { ComicFrame, ComicPage, ComicProject } from '../core/schema'
import { drawPage, type DrawableImage } from './drawPage'
import type { FillRaster } from './fillCache'

export interface PrintRenderer {
  /** The page canvas (resized per sheet; contents valid until the next renderSheet). */
  readonly canvas: OffscreenCanvas
  /** Render `sheet` of `page`. Background images come from `getAssetImage` (decoded by the caller). */
  renderSheet(project: ComicProject, page: ComicPage, sheet: ExportSheet, getAssetImage: (id: string) => DrawableImage | undefined): void
  /** Free the page and scratch canvas backing stores. The renderer can still be reused afterwards. */
  release(): void
}

export function createPrintRenderer(): PrintRenderer {
  const canvas = new OffscreenCanvas(1, 1)
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('2D canvas unavailable')
  // Scratch canvas for one frame's fill raster at a time (putImageData ignores transform/clip,
  // so the raster is staged here and drawn with drawImage under the frame clip).
  let scratch: OffscreenCanvas | undefined
  let scratchCtx: OffscreenCanvasRenderingContext2D | undefined

  function fillRaster(frame: ComicFrame, sheet: ExportSheet): FillRaster | undefined {
    if (frame.fills.length === 0 || !rectsOverlap(frame.bounds, sheet.pageRect)) return undefined
    const r = computeFillRaster(frame, 1)
    if (!scratch || !scratchCtx) {
      scratch = new OffscreenCanvas(r.width, r.height)
      scratchCtx = scratch.getContext('2d') ?? undefined
      if (!scratchCtx) throw new Error('2D canvas unavailable')
    } else if (scratch.width !== r.width || scratch.height !== r.height) {
      scratch.width = r.width
      scratch.height = r.height
    }
    // Fully overwrites the scratch (putImageData replaces pixels, including transparent ones).
    scratchCtx.putImageData(new ImageData(r.data, r.width, r.height), 0, 0)
    return { image: scratch, pageRect: r.pageRect }
  }

  return {
    canvas,
    renderSheet(project, page, sheet, getAssetImage) {
      const w = Math.ceil(sheet.pageRect.width)
      const h = Math.ceil(sheet.pageRect.height)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, w, h)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.setTransform(1, 0, 0, 1, -sheet.pageRect.x, -sheet.pageRect.y)
      drawPage(ctx, project, page, {
        includeSketches: false,
        includeGuides: false,
        pxPerPageUnit: 1,
        getAssetImage,
        getFillRaster: (frame) => fillRaster(frame, sheet),
      })
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      // Drop the (up to page-sized) fill staging buffer between sheets.
      if (scratch) scratch.width = scratch.height = 0
    },
    release() {
      canvas.width = canvas.height = 0
      if (scratch) scratch.width = scratch.height = 0
      scratch = undefined
      scratchCtx = undefined
    },
  }
}
