/**
 * Ink tool (#13, SPEC §5.7): perfect-freehand strokes in frame CONTENT coords. The active stroke is
 * drawn on the preview canvas only (clipped to the frame); pointerup commits it as one undo step.
 * Pressure: real for pens, simulated from velocity otherwise (stroke.simulatedPressure).
 */
import * as cmd from '../../core/commands'
import { createInkStroke } from '../../core/factories'
import type { InkPoint, InkStroke } from '../../core/schema'
import { drawActiveInkStroke } from '../../render/drawInk'
import { inkPressure } from '../pointerPolicy'
import { registerTool, type DrawTool, type ToolContext } from '../tools'
import { createBatchTimer } from './perf'

/** JS time per pointer batch (pointermove incl. coalesced points → preview redrawn). */
export const inkBatchTimer = createBatchTimer()

let active: { stroke: InkStroke; points: InkPoint[]; pointerId: number } | null = null

const round = (v: number) => Math.round(v * 100) / 100

function pointOf(e: PointerEvent, ctx: ToolContext): InkPoint {
  const c = ctx.screenToContent(ctx.screenPoint(e))
  return { x: round(c.x), y: round(c.y), pressure: inkPressure(e).pressure }
}

function push(points: InkPoint[], p: InkPoint): void {
  const last = points[points.length - 1]
  if (last && last.x === p.x && last.y === p.y) {
    last.pressure = Math.max(last.pressure, p.pressure)
    return
  }
  points.push(p)
}

function drawPreview(ctx: ToolContext): void {
  if (!active) return
  const c = ctx.preview.ctx
  ctx.preview.clear()
  c.save()
  ctx.preview.clipToFrame()
  ctx.preview.applyContentTransform()
  drawActiveInkStroke(c, active.stroke)
  c.restore()
}

/** Coalesced samples of a move (all intermediate points), falling back to the event itself. */
export function coalesced(e: PointerEvent): PointerEvent[] {
  const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
  return list.length ? list : [e]
}

export const inkTool: DrawTool = {
  id: 'ink',
  cursor: 'crosshair',
  onPointerDown(e, ctx) {
    const { inkColor, inkSize } = ctx.editorStore.getState().toolOptions
    const points: InkPoint[] = [pointOf(e, ctx)]
    const stroke = createInkStroke(points, { color: inkColor, sizePreset: inkSize, simulatedPressure: inkPressure(e).simulated })
    active = { stroke, points, pointerId: e.pointerId }
    drawPreview(ctx)
  },
  onPointerMove(e, ctx) {
    if (!active || e.pointerId !== active.pointerId) return
    const t0 = performance.now()
    for (const ce of coalesced(e)) push(active.points, pointOf(ce, ctx))
    drawPreview(ctx)
    inkBatchTimer.record(performance.now() - t0, active.points.length)
  },
  onPointerUp(e, ctx) {
    if (!active || e.pointerId !== active.pointerId) return
    push(active.points, pointOf(e, ctx))
    const stroke: InkStroke = { ...active.stroke, points: active.points.slice() }
    active = null
    const { page, frame } = ctx
    ctx.commit((p) => cmd.addInkStroke(p, page.id, frame.id, stroke))
    ctx.preview.clearAfterRender()
  },
  onPointerCancel(_e, ctx) {
    active = null
    ctx.preview.clear()
  },
}

registerTool(inkTool)
