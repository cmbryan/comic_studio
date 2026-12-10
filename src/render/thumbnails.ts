/** Small page renders: page-strip thumbnails and the project cover (no guides, no sketches). */
import { bleedRect } from '../core/geometry'
import type { ComicPage, ComicProject } from '../core/schema'
import { getAssetImage, loadAssetImage } from './assetImages'
import { drawPage, type DrawPageOptions } from './drawPage'
import { peekFillRaster } from './fillCache'

/**
 * Fill rasters for thumbnails/cover: a non-invalidating peek of the screen cache's latest raster
 * (fillCache.getFillRaster would recompute at thumbnail density and thrash the screen cache).
 * Frames never shown on screen this session have no raster yet → no fill in their thumbnail.
 * PageStrip redraws thumbnails on onFillRasterUpdate.
 */
export let thumbnailFillSource: DrawPageOptions['getFillRaster'] = peekFillRaster
export function setThumbnailFillSource(fn: DrawPageOptions['getFillRaster']): void {
  thumbnailFillSource = fn
}

/** Size in device px of a thumbnail `cssHeight` tall (bleed box aspect). */
export function thumbnailSize(project: ComicProject, page: ComicPage, cssHeight: number): { width: number; height: number } {
  const b = bleedRect(project.pageConfig, page.layout)
  return { width: Math.round((cssHeight * b.width) / b.height), height: cssHeight }
}

/** Draw a page (trim + bleed) scaled to fill `canvas`. */
export function drawThumbnail(canvas: HTMLCanvasElement | OffscreenCanvas, project: ComicProject, page: ComicPage): void {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return
  const b = bleedRect(project.pageConfig, page.layout)
  const s = Math.min(canvas.width / b.width, canvas.height / b.height)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(s, 0, 0, s, -b.x * s, -b.y * s)
  drawPage(ctx, project, page, {
    includeSketches: false,
    includeGuides: false,
    pxPerPageUnit: s,
    getAssetImage,
    getFillRaster: thumbnailFillSource,
  })
}

/** Cover image for the home screen: first page, `width` px wide JPEG. */
export async function renderCoverBlob(project: ComicProject, width = 300): Promise<Blob | undefined> {
  const page = project.pages[0]
  if (!page) return undefined
  if (page.background.type === 'image' && page.background.assetId) await loadAssetImage(page.background.assetId)
  const b = bleedRect(project.pageConfig, page.layout)
  const height = Math.round((width * b.height) / b.width)
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(width, height)
    drawThumbnail(c, project, page)
    return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
  }
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  drawThumbnail(c, project, page)
  return new Promise((resolve) => c.toBlob((blob) => resolve(blob ?? undefined), 'image/jpeg', 0.8))
}
