/**
 * Bucket (#20, SPEC §5.8): a tap inside the active frame appends FillAction { seed, color } (one
 * undo step). Fill eraser (bucket sub-mode, tool id 'fill-eraser'): a tap removes every fill action
 * whose seed lies in the tapped region. Both act on pointerup and only for taps (a drag, or a
 * stroke cancelled by a pinch, does nothing). Rendering: render/fillCache via drawPage.
 */
import * as cmd from '../../core/commands'
import { createFillAction } from '../../core/factories'
import { fillActionIdsInRegion } from '../../core/fill'
import type { Point } from '../../core/schema'
import { noteFillColorUsed } from '../../ui/store/toolOptions'
import { tapSlop } from '../pointerPolicy'
import { registerTool, type DrawTool, type ToolContext } from '../tools'
import { createBatchTimer } from './perf'

/** Main-thread time of the fill eraser's region query. */
export const fillEraserTimer = createBatchTimer()

function tapTool(id: 'bucket' | 'fill-eraser', cursor: string, onTap: (contentPt: Point, ctx: ToolContext) => void): DrawTool {
  let down: { pointerId: number; pt: Point; slop: number; moved: boolean } | null = null
  return {
    id,
    cursor,
    onPointerDown(e, ctx) {
      down = { pointerId: e.pointerId, pt: ctx.screenPoint(e), slop: tapSlop(e), moved: false }
    },
    onPointerMove(e, ctx) {
      if (!down || e.pointerId !== down.pointerId) return
      const p = ctx.screenPoint(e)
      if (Math.hypot(p.x - down.pt.x, p.y - down.pt.y) > down.slop) down.moved = true
    },
    onPointerUp(e, ctx) {
      if (!down || e.pointerId !== down.pointerId) return
      const { moved, pt } = down
      down = null
      if (!moved) onTap(ctx.screenToContent(pt), ctx)
    },
    onPointerCancel() {
      down = null
    },
  }
}

export const bucketTool = tapTool('bucket', 'copy', (contentPt, ctx) => {
  const color = ctx.editorStore.getState().toolOptions.fillColor
  const fill = createFillAction({ x: Math.round(contentPt.x * 100) / 100, y: Math.round(contentPt.y * 100) / 100 }, color)
  const { page, frame } = ctx
  ctx.commit((p) => cmd.addFillAction(p, page.id, frame.id, fill))
  noteFillColorUsed(color)
})

export const fillEraserTool = tapTool('fill-eraser', 'not-allowed', (contentPt, ctx) => {
  const { page, frame } = ctx
  const t0 = performance.now()
  const ids = fillActionIdsInRegion(frame, contentPt, ctx.devicePxPerPageUnit)
  fillEraserTimer.record(performance.now() - t0, frame.inkStrokes.length)
  if (ids.length) ctx.commit((p) => cmd.removeFillActions(p, page.id, frame.id, ids))
})

registerTool(bucketTool)
registerTool(fillEraserTool)
