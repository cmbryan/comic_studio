/**
 * CONTRACT (owner: ink/fill agent). Draw strokes in FRAME CONTENT coords: the caller has already
 * applied the content→page→device transform and the frame clip. Must use the same outline geometry
 * as the fill mask rasterizer so fills sit exactly under ink.
 * Phase-0 stub: plain polyline.
 */
import { INK_WIDTHS } from '../core/constants'
import type { InkStroke } from '../core/schema'
import type { Ctx2D } from './types'

export function drawInkStrokes(ctx: Ctx2D, strokes: readonly InkStroke[]): void {
  for (const s of strokes) {
    if (s.points.length === 0) continue
    ctx.strokeStyle = s.color
    ctx.lineWidth = INK_WIDTHS[s.sizePreset]
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(s.points[0].x, s.points[0].y)
    for (const p of s.points) ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
}
