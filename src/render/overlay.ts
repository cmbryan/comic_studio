/**
 * Screen-space editor chrome drawn on the scene canvas above the page: selection outline + 8
 * handles (Layout Mode), active-frame focus dimming (Draw Mode), snap guides.
 * Handle geometry is shared with input hit-testing so visuals and touch targets agree.
 */
import { HANDLES, handlePoint, isCorner, pageToScreen, type Camera, type Handle } from '../core/geometry'
import { bubbleBodyRect, bubbleHandles } from '../core/bubbles/hitTest'
import type { BubbleLayout } from '../core/bubbles/layout'
import type { BubbleElement, ComicPage, Point, Rect } from '../core/schema'
import type { SnapGuides } from '../core/snapping'

/** Touch target radius for handles in CSS px (48px target, matches --tap). */
export const HANDLE_HIT_RADIUS = 24
const CORNER_RADIUS = 9
const EDGE_LONG = 26
const EDGE_SHORT = 9

export interface OverlayColors {
  select: string
  accent: string
  desk: string
}

export function handleScreenPoints(bounds: Rect, camera: Camera): Array<{ handle: Handle; pt: Point }> {
  return HANDLES.map((handle) => ({ handle, pt: pageToScreen(camera, handlePoint(bounds, handle)) }))
}

/**
 * Handle under a screen point, if any. Corners win ties; edge handles are skipped when the frame is
 * so small on screen that they would crowd the corners.
 */
export function hitTestHandle(bounds: Rect, camera: Camera, screenPt: Point, radius = HANDLE_HIT_RADIUS): Handle | null {
  const w = bounds.width * camera.scale
  const h = bounds.height * camera.scale
  let best: Handle | null = null
  let bestD = Infinity
  for (const { handle, pt } of handleScreenPoints(bounds, camera)) {
    if (!isCorner(handle)) {
      const along = handle === 'n' || handle === 's' ? w : h
      if (along < radius * 4) continue
    }
    const d = Math.hypot(pt.x - screenPt.x, pt.y - screenPt.y)
    const bias = isCorner(handle) ? -4 : 0
    if (d <= radius && d + bias < bestD) {
      bestD = d + bias
      best = handle
    }
  }
  return best
}

function screenRect(bounds: Rect, camera: Camera): Rect {
  const a = pageToScreen(camera, { x: bounds.x, y: bounds.y })
  return { x: a.x, y: a.y, width: bounds.width * camera.scale, height: bounds.height * camera.scale }
}

/** Selection outline and handles. ctx transform must be CSS px → device (scale by DPR only). */
export function drawSelection(ctx: CanvasRenderingContext2D, bounds: Rect, camera: Camera, colors: OverlayColors): void {
  const r = screenRect(bounds, camera)
  ctx.save()
  ctx.setLineDash([])
  ctx.lineWidth = 2.5
  ctx.strokeStyle = colors.select
  ctx.strokeRect(r.x, r.y, r.width, r.height)

  const w = r.width
  const h = r.height
  for (const { handle, pt } of handleScreenPoints(bounds, camera)) {
    ctx.beginPath()
    if (isCorner(handle)) {
      ctx.arc(pt.x, pt.y, CORNER_RADIUS, 0, Math.PI * 2)
    } else {
      const horizontal = handle === 'n' || handle === 's'
      if ((horizontal ? w : h) < HANDLE_HIT_RADIUS * 4) continue
      const hw = horizontal ? EDGE_LONG / 2 : EDGE_SHORT / 2
      const hh = horizontal ? EDGE_SHORT / 2 : EDGE_LONG / 2
      ctx.roundRect(pt.x - hw, pt.y - hh, hw * 2, hh * 2, EDGE_SHORT / 2)
    }
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = colors.select
    ctx.stroke()
  }
  ctx.restore()
}

/** Draw Mode: dim everything but the active frame and outline it. */
export function drawFocus(ctx: CanvasRenderingContext2D, bounds: Rect, camera: Camera, viewport: { width: number; height: number }, colors: OverlayColors): void {
  const r = screenRect(bounds, camera)
  ctx.save()
  ctx.beginPath()
  ctx.rect(-10, -10, viewport.width + 20, viewport.height + 20)
  ctx.rect(r.x, r.y, r.width, r.height)
  ctx.globalAlpha = 0.55
  ctx.fillStyle = colors.desk
  ctx.fill('evenodd')
  ctx.globalAlpha = 1
  ctx.lineWidth = 2
  ctx.setLineDash([])
  ctx.strokeStyle = colors.accent
  ctx.strokeRect(r.x - 1, r.y - 1, r.width + 2, r.height + 2)
  ctx.restore()
}

export function drawSnapGuides(ctx: CanvasRenderingContext2D, guides: SnapGuides, camera: Camera, viewport: { width: number; height: number }, colors: OverlayColors): void {
  if (!guides.xs.length && !guides.ys.length) return
  ctx.save()
  ctx.strokeStyle = colors.accent
  ctx.lineWidth = 1.5
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  for (const x of guides.xs) {
    const sx = pageToScreen(camera, { x, y: 0 }).x
    ctx.moveTo(sx, 0)
    ctx.lineTo(sx, viewport.height)
  }
  for (const y of guides.ys) {
    const sy = pageToScreen(camera, { x: 0, y }).y
    ctx.moveTo(0, sy)
    ctx.lineTo(viewport.width, sy)
  }
  ctx.stroke()
  ctx.restore()
}

// ---------------------------------------------------------------------------------------------
// Bubble selection (#22): dashed body outline, width handle (right edge), tail handle (tip).
// Handle positions come from core/bubbles bubbleHandles, the same source input hit-tests against.
// ---------------------------------------------------------------------------------------------

const BUBBLE_TAIL_HANDLE_R = 11
const BUBBLE_WIDTH_HANDLE = { w: 12, h: 30 }

/** Selected bubble chrome. ctx transform must be CSS px → device (scale by DPR only). */
export function drawBubbleSelection(
  ctx: CanvasRenderingContext2D,
  page: ComicPage,
  bubble: BubbleElement,
  layout: BubbleLayout,
  camera: Camera,
  colors: OverlayColors,
): void {
  const body = bubbleBodyRect(page, bubble, layout)
  const r = screenRect(body, camera)
  const h = bubbleHandles(page, bubble, layout)
  const pad = 6
  ctx.save()
  ctx.lineWidth = 2
  ctx.strokeStyle = colors.select
  ctx.setLineDash([7, 5])
  ctx.beginPath()
  ctx.roundRect(r.x - pad, r.y - pad, r.width + pad * 2, r.height + pad * 2, 10)
  ctx.stroke()
  ctx.setLineDash([])

  if (h.tail) {
    const t = pageToScreen(camera, h.tail)
    ctx.beginPath()
    ctx.arc(t.x, t.y, BUBBLE_TAIL_HANDLE_R, 0, Math.PI * 2)
    ctx.fillStyle = colors.accent
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = colors.select
    ctx.stroke()
  }

  const w = pageToScreen(camera, h.width)
  const { w: hw, h: hh } = BUBBLE_WIDTH_HANDLE
  ctx.beginPath()
  ctx.roundRect(w.x - hw / 2, w.y - hh / 2, hw, hh, hw / 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = colors.select
  ctx.stroke()
  ctx.restore()
}
