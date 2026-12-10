/**
 * Stroke eraser (#14, SPEC §5.7): touching a stroke deletes it whole. During a drag, hit strokes
 * disappear immediately (live project update with history paused) and the whole drag is recorded
 * as ONE undo step at the end. Also used for the pen's eraser end / barrel button (PointerRouter).
 */
import * as cmd from '../../core/commands'
import { strokesHitBySegment } from '../../core/ink'
import type { ComicProject, Point } from '../../core/schema'
import { beginGesture, cancelGesture, endGesture, updateGesture } from '../../ui/store/projectStore'
import { registerTool, type DrawTool, type ToolContext } from '../tools'
import { coalesced } from './ink'

/** Eraser reach around the pointer, in screen CSS px (converted to content units per gesture). */
export const ERASER_TOLERANCE_SCREEN_PX = 12

let active: {
  pointerId: number
  start: ComicProject
  pageId: string
  frameId: string
  last: Point
  tol: number
  erased: Set<string>
  started: boolean
} | null = null

function eraseAlong(a: Point, b: Point): void {
  if (!active) return
  const frame = active.start.pages.find((p) => p.id === active!.pageId)?.frames.find((f) => f.id === active!.frameId)
  if (!frame) return
  const remaining = frame.inkStrokes.filter((s) => !active!.erased.has(s.id))
  const hit = strokesHitBySegment(remaining, a, b, active.tol)
  if (!hit.length) return
  for (const id of hit) active.erased.add(id)
  if (!active.started) {
    active.started = true
    beginGesture()
  }
  updateGesture(cmd.removeInkStrokes(active.start, active.pageId, active.frameId, active.erased))
}

/** Ring showing the eraser's reach. */
function drawCursor(ctx: ToolContext, screenPt: Point): void {
  const c = ctx.preview.ctx
  ctx.preview.clear()
  c.save()
  c.setTransform(ctx.preview.dpr, 0, 0, ctx.preview.dpr, 0, 0)
  c.beginPath()
  c.arc(screenPt.x, screenPt.y, ERASER_TOLERANCE_SCREEN_PX, 0, Math.PI * 2)
  c.lineWidth = 2
  c.strokeStyle = 'rgba(255, 90, 95, 0.9)'
  c.fillStyle = 'rgba(255, 255, 255, 0.25)'
  c.fill()
  c.stroke()
  c.restore()
}

export const eraserTool: DrawTool = {
  id: 'eraser',
  cursor: 'cell',
  onPointerDown(e, ctx) {
    const sp = ctx.screenPoint(e)
    const pt = ctx.screenToContent(sp)
    active = {
      pointerId: e.pointerId,
      start: ctx.project,
      pageId: ctx.page.id,
      frameId: ctx.frame.id,
      last: pt,
      tol: ERASER_TOLERANCE_SCREEN_PX / ctx.screenPxPerContentUnit,
      erased: new Set(),
      started: false,
    }
    eraseAlong(pt, pt)
    drawCursor(ctx, sp)
  },
  onPointerMove(e, ctx) {
    if (!active || e.pointerId !== active.pointerId) return
    for (const ce of coalesced(e)) {
      const pt = ctx.screenToContent(ctx.screenPoint(ce))
      eraseAlong(active.last, pt)
      active.last = pt
    }
    drawCursor(ctx, ctx.screenPoint(e))
  },
  onPointerUp(e, ctx) {
    if (!active || e.pointerId !== active.pointerId) return
    const { started, pageId } = active
    active = null
    if (started) endGesture(pageId)
    ctx.preview.clear()
  },
  onPointerCancel(_e, ctx) {
    if (active?.started) cancelGesture()
    active = null
    ctx.preview.clear()
  },
}

registerTool(eraserTool)
