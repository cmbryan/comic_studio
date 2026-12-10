/**
 * CONTRACT (owner: ink/fill agent). Draw strokes in FRAME CONTENT coords: the caller has already
 * applied the content→page→device transform and the frame clip. Uses the perfect-freehand outline
 * from core/ink (filled, non-zero), the same polygon the fill mask rasterizer uses, so fills sit
 * exactly under ink. Works with OffscreenCanvasRenderingContext2D in workers (Path2D available).
 */
import { computeStrokeGeometry, strokeGeometry } from '../core/ink'
import type { InkStroke } from '../core/schema'
import type { Ctx2D } from './types'

/** Path2D per committed (immutable) stroke. */
const pathCache = new WeakMap<InkStroke, Path2D>()

export function strokePath(stroke: InkStroke): Path2D {
  let path = pathCache.get(stroke)
  if (!path) {
    path = new Path2D()
    const o = strokeGeometry(stroke).outline
    if (o.length >= 6) {
      path.moveTo(o[0], o[1])
      for (let i = 2; i < o.length; i += 2) path.lineTo(o[i], o[i + 1])
      path.closePath()
    }
    pathCache.set(stroke, path)
  }
  return path
}

export function drawInkStrokes(ctx: Ctx2D, strokes: readonly InkStroke[]): void {
  for (const s of strokes) {
    if (s.points.length === 0) continue
    ctx.fillStyle = s.color
    ctx.fill(strokePath(s), 'nonzero')
  }
}

/**
 * Draw an in-progress stroke (preview canvas). Not cached: the points array grows every move.
 * Pass the same InkStroke shape that will be committed so the preview matches the final ink.
 */
export function drawActiveInkStroke(ctx: Ctx2D, stroke: InkStroke): void {
  if (stroke.points.length === 0) return
  const o = computeStrokeGeometry(stroke).outline
  if (o.length < 6) return
  ctx.fillStyle = stroke.color
  ctx.beginPath()
  ctx.moveTo(o[0], o[1])
  for (let i = 2; i < o.length; i += 2) ctx.lineTo(o[i], o[i + 1])
  ctx.closePath()
  ctx.fill('nonzero')
}
