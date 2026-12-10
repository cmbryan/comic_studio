/**
 * Region-select geometry for sketch import (SPEC §5.6). All rects are in scan image px
 * (EXIF-oriented), `aspect` = width / height.
 */
import type { Point, Rect } from '../schema'

export interface Size {
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Largest rect of `aspect` that fits in the image, centered. Default selection. */
export function largestCenteredRect(image: Size, aspect: number): Rect {
  let width = image.width
  let height = width / aspect
  if (height > image.height) {
    height = image.height
    width = height * aspect
  }
  return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height }
}

/**
 * Rect of exactly `aspect` with one corner at `anchor`, extending towards `current`, just large
 * enough to contain `current`, then shrunk (anchor fixed) to stay inside the image.
 * Used both for drawing a new selection and for dragging a corner handle (anchor = opposite corner).
 */
export function aspectRectFromDrag(anchor: Point, current: Point, aspect: number, image: Size): Rect {
  const a = { x: clamp(anchor.x, 0, image.width), y: clamp(anchor.y, 0, image.height) }
  const dx = current.x - a.x
  const dy = current.y - a.y
  const sx = dx < 0 ? -1 : 1
  const sy = dy < 0 ? -1 : 1
  const availW = sx > 0 ? image.width - a.x : a.x
  const availH = sy > 0 ? image.height - a.y : a.y
  let width = Math.max(Math.abs(dx), Math.abs(dy) * aspect)
  width = Math.min(width, availW, availH * aspect)
  const height = width / aspect
  return { x: sx > 0 ? a.x : a.x - width, y: sy > 0 ? a.y : a.y - height, width, height }
}

/** Free rect spanned by `anchor` and `current`, clamped to the image. */
export function freeRectFromDrag(anchor: Point, current: Point, image: Size): Rect {
  const x0 = clamp(anchor.x, 0, image.width)
  const y0 = clamp(anchor.y, 0, image.height)
  const x1 = clamp(current.x, 0, image.width)
  const y1 = clamp(current.y, 0, image.height)
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) }
}

/** Translate a rect by (dx, dy), keeping it fully inside the image. */
export function moveRect(rect: Rect, dx: number, dy: number, image: Size): Rect {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, Math.max(0, image.width - rect.width)),
    y: clamp(rect.y + dy, 0, Math.max(0, image.height - rect.height)),
  }
}

/**
 * Same center and area as `rect`, reshaped to `aspect`, then shrunk/shifted to fit the image.
 * Used when switching the selection from free back to frame-locked.
 */
export function conformToAspect(rect: Rect, aspect: number, image: Size): Rect {
  const area = Math.max(1, rect.width * rect.height)
  let width = Math.sqrt(area * aspect)
  let height = width / aspect
  const fit = Math.min(1, image.width / width, image.height / height)
  width *= fit
  height *= fit
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  return moveRect({ x: cx - width / 2, y: cy - height / 2, width, height }, 0, 0, image)
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se'

/** The corner of `rect` opposite to `corner` (the fixed anchor while dragging `corner`). */
export function oppositeCorner(rect: Rect, corner: Corner): Point {
  return {
    x: corner === 'nw' || corner === 'sw' ? rect.x + rect.width : rect.x,
    y: corner === 'nw' || corner === 'ne' ? rect.y + rect.height : rect.y,
  }
}

export function cornerPoint(rect: Rect, corner: Corner): Point {
  return {
    x: corner === 'nw' || corner === 'sw' ? rect.x : rect.x + rect.width,
    y: corner === 'nw' || corner === 'ne' ? rect.y : rect.y + rect.height,
  }
}

/** Integer pixel rect inside the image covering `rect` (at least 1×1). */
export function toPixelRect(rect: Rect, image: Size): Rect {
  const x0 = clamp(Math.floor(rect.x), 0, image.width - 1)
  const y0 = clamp(Math.floor(rect.y), 0, image.height - 1)
  const x1 = clamp(Math.ceil(rect.x + rect.width), x0 + 1, image.width)
  const y1 = clamp(Math.ceil(rect.y + rect.height), y0 + 1, image.height)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Uniform scale so that `src` covers `dst` (both axes ≥ dst). */
export function coverScale(src: Size, dst: Size): number {
  return Math.max(dst.width / src.width, dst.height / src.height)
}

/** `src` scaled to cover `dst`, centered on it: the placed rect in dst coords (may overflow dst). */
export function coverFit(src: Size, dst: Rect): Rect {
  const s = coverScale(src, dst)
  const width = src.width * s
  const height = src.height * s
  return { x: dst.x + (dst.width - width) / 2, y: dst.y + (dst.height - height) / 2, width, height }
}

/**
 * Output size of the stored sketch for a crop of `crop` px placed into a frame of `frame` page px:
 * downscaled (never upscaled, aspect preserved) so that, when cover-fitted to the frame, it has at most
 * `maxFactor` image px per page px (SPEC §5.6: "covers at most 2× the frame size at 300 DPI").
 */
export function sketchOutputSize(crop: Size, frame: Size, maxFactor = 2): Size & { scale: number } {
  const scale = Math.min(1, maxFactor * coverScale(crop, frame))
  return {
    scale,
    width: Math.max(1, Math.round(crop.width * scale)),
    height: Math.max(1, Math.round(crop.height * scale)),
  }
}
