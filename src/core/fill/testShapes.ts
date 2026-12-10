/** Test/dev helpers: synthetic strokes and frames for the fill algorithm (used by tests and dev/fill). */
import type { FillAction, InkPoint, InkSizePreset, InkStroke, Point, Rect } from '../schema'
import type { FillFrameInput } from './index'

let nextId = 0

/** Straight stroke a→b sampled every `step` content units, constant real pressure 0.5 (diameter = INK_WIDTHS). */
export function lineStroke(a: Point, b: Point, sizePreset: InkSizePreset = 'medium', step = 2): InkStroke {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  const n = Math.max(1, Math.ceil(len / step))
  const points: InkPoint[] = []
  for (let k = 0; k <= n; k++) points.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, pressure: 0.5 })
  return { id: `s${nextId++}`, color: '#000000', sizePreset, points, simulatedPressure: false }
}

/** Polyline stroke through the given points. */
export function polyStroke(pts: Point[], sizePreset: InkSizePreset = 'medium', step = 2): InkStroke {
  const points: InkPoint[] = []
  for (let k = 0; k + 1 < pts.length; k++) {
    const s = lineStroke(pts[k], pts[k + 1], sizePreset, step)
    points.push(...(k === 0 ? s.points : s.points.slice(1)))
  }
  return { id: `s${nextId++}`, color: '#000000', sizePreset, points, simulatedPressure: false }
}

/**
 * Axis-aligned box outline (center-line rect r) drawn as 4 strokes; the top edge has a gap whose
 * width between the two stroke cap tips is `gap` content units (0 = closed). Caps are round with
 * radius = half the ink width.
 */
export function boxWithGap(r: Rect, gap: number, sizePreset: InkSizePreset = 'medium'): InkStroke[] {
  const x0 = r.x
  const y0 = r.y
  const x1 = r.x + r.width
  const y1 = r.y + r.height
  const strokes = [
    lineStroke({ x: x1, y: y0 }, { x: x1, y: y1 }, sizePreset),
    lineStroke({ x: x1, y: y1 }, { x: x0, y: y1 }, sizePreset),
    lineStroke({ x: x0, y: y1 }, { x: x0, y: y0 }, sizePreset),
  ]
  if (gap <= 0) strokes.push(lineStroke({ x: x0, y: y0 }, { x: x1, y: y0 }, sizePreset))
  else {
    const half = { fine: 2, medium: 4, thick: 8 }[sizePreset]
    const mid = (x0 + x1) / 2
    strokes.push(lineStroke({ x: x0, y: y0 }, { x: mid - gap / 2 - half, y: y0 }, sizePreset))
    strokes.push(lineStroke({ x: mid + gap / 2 + half, y: y0 }, { x: x1, y: y0 }, sizePreset))
  }
  return strokes
}

export function fillAt(seed: Point, color: string): FillAction {
  return { id: `f${nextId++}`, seed, color }
}

export function frameInput(bounds: Rect, inkStrokes: InkStroke[], fills: FillAction[] = [], content = { offsetX: 0, offsetY: 0, scale: 1 }): FillFrameInput {
  return { bounds, content, inkStrokes, fills }
}
