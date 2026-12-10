/**
 * CONTRACT (owner: ink/fill agent). Main-thread per-frame fill raster cache (SPEC §5.8).
 * getFillRaster returns the latest raster (possibly stale while a worker recompute runs) and
 * schedules a recompute when the frame's ink/fills/content/bounds or density changed.
 * Draw `image` into `pageRect` in PAGE coords (under the frame clip, below ink).
 * Phase-0 stub: no fills.
 */
import type { ComicFrame, Rect } from '../core/schema'

export interface FillRaster {
  image: CanvasImageSource
  pageRect: Rect
}

export function getFillRaster(_frame: ComicFrame, _pxPerPageUnit: number): FillRaster | undefined {
  return undefined
}

/** Subscribe to "a raster became ready" (caller should redraw). Returns unsubscribe. */
export function onFillRasterUpdate(_cb: () => void): () => void {
  return () => {}
}
