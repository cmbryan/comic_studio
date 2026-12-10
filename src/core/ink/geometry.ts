/**
 * Ink stroke geometry (SPEC §4.1, §5.7). Single source of truth for the outline shape used by
 * on-screen drawing (render/drawInk), the fill boundary mask (core/fill) and eraser hit tests.
 * All coordinates are FRAME CONTENT coords.
 */
import { getStrokeOutlinePoints, getStrokePoints } from 'perfect-freehand'
import { FREEHAND_OPTIONS, INK_WIDTHS } from '../constants'
import type { InkStroke, Point, Rect } from '../schema'

export interface StrokeGeometry {
  /** Closed outline polygon, flat [x0, y0, x1, y1, ...]. Fill with the non-zero rule. May self-intersect. */
  outline: Float64Array
  /** Smoothed centerline perfect-freehand builds the outline around, flat [x0, y0, ...]. Lies inside the outline. */
  spine: Float64Array
  /** Bounding box of the outline. Empty (width = height = 0) for a stroke without points. */
  bbox: Rect
}

const EMPTY: StrokeGeometry = { outline: new Float64Array(0), spine: new Float64Array(0), bbox: { x: 0, y: 0, width: 0, height: 0 } }

/** Strokes are immutable once committed, so geometry is memoized by object identity. */
const cache = new WeakMap<InkStroke, StrokeGeometry>()

export function strokeOptions(stroke: InkStroke) {
  return { ...FREEHAND_OPTIONS, size: INK_WIDTHS[stroke.sizePreset], simulatePressure: stroke.simulatedPressure }
}

/** Compute (memoized) outline + spine for a stroke. */
export function strokeGeometry(stroke: InkStroke): StrokeGeometry {
  const hit = cache.get(stroke)
  if (hit) return hit
  const geom = computeStrokeGeometry(stroke)
  cache.set(stroke, geom)
  return geom
}

/** Uncached geometry (for in-progress strokes whose points array is still growing). */
export function computeStrokeGeometry(stroke: InkStroke): StrokeGeometry {
  if (stroke.points.length === 0) return EMPTY
  const opts = strokeOptions(stroke)
  const sp = getStrokePoints(stroke.points, opts)
  const out = getStrokeOutlinePoints(sp, opts)
  if (out.length === 0) return EMPTY
  const outline = new Float64Array(out.length * 2)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < out.length; i++) {
    const x = out[i][0]
    const y = out[i][1]
    outline[2 * i] = x
    outline[2 * i + 1] = y
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const spine = new Float64Array(sp.length * 2)
  for (let i = 0; i < sp.length; i++) {
    spine[2 * i] = sp[i].point[0]
    spine[2 * i + 1] = sp[i].point[1]
  }
  return { outline, spine, bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } }
}

/** Outline polygon as points (convenience; prefer strokeGeometry().outline in hot paths). */
export function strokeOutline(stroke: InkStroke): Point[] {
  const o = strokeGeometry(stroke).outline
  const pts: Point[] = new Array(o.length / 2)
  for (let i = 0; i < pts.length; i++) pts[i] = { x: o[2 * i], y: o[2 * i + 1] }
  return pts
}

export function strokeBounds(stroke: InkStroke): Rect {
  return strokeGeometry(stroke).bbox
}

// ---------------------------------------------------------------------------------------------
// Hit testing (stroke eraser: touching a stroke deletes it whole)

/** Non-zero winding test of a point against a flat closed polygon. */
export function pointInPolygon(poly: Float64Array, px: number, py: number): boolean {
  const n = poly.length / 2
  if (n < 3) return false
  let winding = 0
  let x0 = poly[2 * n - 2]
  let y0 = poly[2 * n - 1]
  for (let i = 0; i < n; i++) {
    const x1 = poly[2 * i]
    const y1 = poly[2 * i + 1]
    if (y0 <= py) {
      if (y1 > py && (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0) > 0) winding++
    } else if (y1 <= py && (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0) < 0) winding--
    x0 = x1
    y0 = y1
  }
  return winding !== 0
}

function distSqPointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const ex = ax + t * dx - px
  const ey = ay + t * dy - py
  return ex * ex + ey * ey
}

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

function segmentsIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = cross(cx, cy, dx, dy, ax, ay)
  const d2 = cross(cx, cy, dx, dy, bx, by)
  const d3 = cross(ax, ay, bx, by, cx, cy)
  const d4 = cross(ax, ay, bx, by, dx, dy)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

function distSqSegmentSegment(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0
  return Math.min(
    distSqPointSegment(ax, ay, cx, cy, dx, dy),
    distSqPointSegment(bx, by, cx, cy, dx, dy),
    distSqPointSegment(cx, cy, ax, ay, bx, by),
    distSqPointSegment(dx, dy, ax, ay, bx, by),
  )
}

function bboxNear(b: Rect, minX: number, minY: number, maxX: number, maxY: number, tol: number): boolean {
  return !(maxX < b.x - tol || minX > b.x + b.width + tol || maxY < b.y - tol || minY > b.y + b.height + tol)
}

/**
 * Does the segment a→b come within `tol` (content units) of the stroke's visible outline
 * (or lie inside it)? A point hit is the degenerate case a = b.
 */
function hitGeometry(g: StrokeGeometry, a: Point, b: Point, tol: number): boolean {
  const o = g.outline
  const n = o.length / 2
  if (n === 0) return false
  if (!bboxNear(g.bbox, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), tol)) return false
  if (pointInPolygon(o, a.x, a.y) || pointInPolygon(o, b.x, b.y)) return true
  const tol2 = tol * tol
  let x0 = o[2 * n - 2]
  let y0 = o[2 * n - 1]
  for (let i = 0; i < n; i++) {
    const x1 = o[2 * i]
    const y1 = o[2 * i + 1]
    if (distSqSegmentSegment(a.x, a.y, b.x, b.y, x0, y0, x1, y1) <= tol2) return true
    x0 = x1
    y0 = y1
  }
  return false
}

/** True if `contentPt` is on the stroke's ink or within `tol` content units of it. */
export function hitTestStroke(stroke: InkStroke, contentPt: Point, tol: number): boolean {
  return hitGeometry(strokeGeometry(stroke), contentPt, contentPt, tol)
}

/**
 * Ids of strokes touched by an eraser drag segment a→b (content coords) with tolerance `tol`.
 * Call per pointermove with the previous and current point so fast drags don't skip strokes.
 */
export function strokesHitBySegment(strokes: readonly InkStroke[], a: Point, b: Point, tol: number): string[] {
  const ids: string[] = []
  for (const s of strokes) if (hitGeometry(strokeGeometry(s), a, b, tol)) ids.push(s.id)
  return ids
}
