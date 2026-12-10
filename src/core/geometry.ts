/**
 * Core geometry (SPEC §3). Three spaces:
 * - page:    px @ project DPI, origin = trim top-left (bleed is negative / beyond trim size)
 * - content: a frame's content space, page = contentOrigin + content.scale * contentPt
 * - screen:  CSS px relative to the canvas element's top-left
 *
 * Everything here is pure; functions return new objects and never mutate inputs.
 */
import type { BubbleElement, ComicFrame, PageConfig, PageLayoutType, Point, Rect } from './schema'

/** Smallest frame side (page px) a resize may produce. ~0.25in @300 DPI. */
export const MIN_FRAME_SIZE_PX = 75

// ---------------------------------------------------------------------------------------------
// Content ↔ page
// ---------------------------------------------------------------------------------------------

/** Content origin in page coords: (bounds.x + offsetX, bounds.y + offsetY). */
export function contentOrigin(frame: Pick<ComicFrame, 'bounds' | 'content'>): Point {
  return { x: frame.bounds.x + frame.content.offsetX, y: frame.bounds.y + frame.content.offsetY }
}

export function contentToPage(frame: Pick<ComicFrame, 'bounds' | 'content'>, contentPt: Point): Point {
  const o = contentOrigin(frame)
  const s = frame.content.scale
  return { x: o.x + s * contentPt.x, y: o.y + s * contentPt.y }
}

export function pageToContent(frame: Pick<ComicFrame, 'bounds' | 'content'>, pagePt: Point): Point {
  const o = contentOrigin(frame)
  const s = frame.content.scale
  return { x: (pagePt.x - o.x) / s, y: (pagePt.y - o.y) / s }
}

// ---------------------------------------------------------------------------------------------
// Frame manipulation
// ---------------------------------------------------------------------------------------------

export type Corner = 'nw' | 'ne' | 'sw' | 'se'
export type Edge = 'n' | 'e' | 's' | 'w'
export type Handle = Corner | Edge

export const CORNERS: readonly Corner[] = ['nw', 'ne', 'se', 'sw']
export const EDGES: readonly Edge[] = ['n', 'e', 's', 'w']
export const HANDLES: readonly Handle[] = [...CORNERS, ...EDGES]

export function isCorner(h: Handle): h is Corner {
  return h.length === 2
}

/** Move: bounds translate, content follows (offset unchanged). */
export function moveFrame<F extends Pick<ComicFrame, 'bounds'>>(frame: F, dx: number, dy: number): F {
  return { ...frame, bounds: { ...frame.bounds, x: frame.bounds.x + dx, y: frame.bounds.y + dy } }
}

/** Page position of a handle on a rect. */
export function handlePoint(rect: Rect, handle: Handle): Point {
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  const l = rect.x
  const r = rect.x + rect.width
  const t = rect.y
  const b = rect.y + rect.height
  switch (handle) {
    case 'nw': return { x: l, y: t }
    case 'ne': return { x: r, y: t }
    case 'se': return { x: r, y: b }
    case 'sw': return { x: l, y: b }
    case 'n': return { x: cx, y: t }
    case 's': return { x: cx, y: b }
    case 'e': return { x: r, y: cy }
    case 'w': return { x: l, y: cy }
  }
}

const OPPOSITE: Record<Corner, Corner> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' }

/** The fixed anchor for a corner drag: the diagonally opposite corner. */
export function cornerAnchor(rect: Rect, corner: Corner): Point {
  return handlePoint(rect, OPPOSITE[corner])
}

/**
 * Corner handle (uniform scale): bounds scale about `anchor` by k, content.scale *= k, offset *= k.
 * Every content point's page position scales by k about the anchor, i.e. artwork scales with the frame.
 */
export function scaleFrameAbout<F extends Pick<ComicFrame, 'bounds' | 'content'>>(frame: F, anchor: Point, k: number): F {
  const b = frame.bounds
  return {
    ...frame,
    bounds: {
      x: anchor.x + k * (b.x - anchor.x),
      y: anchor.y + k * (b.y - anchor.y),
      width: b.width * k,
      height: b.height * k,
    },
    content: {
      offsetX: frame.content.offsetX * k,
      offsetY: frame.content.offsetY * k,
      scale: frame.content.scale * k,
    },
  }
}

/** Corner scale about the opposite corner. */
export function scaleFrameFromCorner<F extends Pick<ComicFrame, 'bounds' | 'content'>>(frame: F, corner: Corner, k: number): F {
  return scaleFrameAbout(frame, cornerAnchor(frame.bounds, corner), k)
}

/**
 * Scale factor for dragging `corner` of `rect` to `pagePt`: projection of the pointer onto the
 * anchor→corner diagonal (aspect stays locked). Clamped so neither side gets below `minSize`.
 */
export function cornerScaleFactor(rect: Rect, corner: Corner, pagePt: Point, minSize = MIN_FRAME_SIZE_PX): number {
  const a = cornerAnchor(rect, corner)
  const c = handlePoint(rect, corner)
  const dx = c.x - a.x
  const dy = c.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return 1
  const k = ((pagePt.x - a.x) * dx + (pagePt.y - a.y) * dy) / len2
  const kMin = minSize / Math.min(rect.width, rect.height)
  return Math.max(k, Math.min(1, kMin))
}

/**
 * Edge handle (crop/reveal): move one side of bounds to `value` (page coord of that side).
 * The offset is adjusted so the content origin stays fixed on the page: artwork neither moves nor
 * scales, it is just cropped or revealed. Clamped to `minSize`.
 */
export function cropFrameEdge<F extends Pick<ComicFrame, 'bounds' | 'content'>>(frame: F, edge: Edge, value: number, minSize = MIN_FRAME_SIZE_PX): F {
  const b = frame.bounds
  const right = b.x + b.width
  const bottom = b.y + b.height
  let { x, y, width, height } = b
  switch (edge) {
    case 'w': x = Math.min(value, right - minSize); width = right - x; break
    case 'e': width = Math.max(value - b.x, minSize); break
    case 'n': y = Math.min(value, bottom - minSize); height = bottom - y; break
    case 's': height = Math.max(value - b.y, minSize); break
  }
  // origin = bounds + offset must stay put → offset absorbs the bounds shift.
  return {
    ...frame,
    bounds: { x, y, width, height },
    content: {
      ...frame.content,
      offsetX: frame.content.offsetX + (b.x - x),
      offsetY: frame.content.offsetY + (b.y - y),
    },
  }
}

/** Page coordinate that an edge handle controls (x for e/w, y for n/s). */
export function edgeValue(rect: Rect, edge: Edge): number {
  switch (edge) {
    case 'w': return rect.x
    case 'e': return rect.x + rect.width
    case 'n': return rect.y
    case 's': return rect.y + rect.height
  }
}

export function edgeAxis(edge: Edge): 'x' | 'y' {
  return edge === 'w' || edge === 'e' ? 'x' : 'y'
}

/**
 * Resize `startFrame` by dragging `handle` so it follows `pagePt` (the pointer, already corrected for
 * where on the handle the drag began). Corners scale uniformly, edges crop.
 */
export function resizeFrameByHandle<F extends Pick<ComicFrame, 'bounds' | 'content'>>(startFrame: F, handle: Handle, pagePt: Point): F {
  if (isCorner(handle)) return scaleFrameFromCorner(startFrame, handle, cornerScaleFactor(startFrame.bounds, handle, pagePt))
  return cropFrameEdge(startFrame, handle, edgeAxis(handle) === 'x' ? pagePt.x : pagePt.y)
}

// ---------------------------------------------------------------------------------------------
// Rects & page boxes
// ---------------------------------------------------------------------------------------------

export function rectContains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
}

export function insetRect(r: Rect, d: number): Rect {
  return { x: r.x + d, y: r.y + d, width: r.width - 2 * d, height: r.height - 2 * d }
}

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

/** Trim box of a page (spreads are 2× wide). */
export function trimRect(config: PageConfig, layout: PageLayoutType): Rect {
  return { x: 0, y: 0, width: layout === 'spread' ? config.widthPx * 2 : config.widthPx, height: config.heightPx }
}

/** Trim + bleed: everything that gets printed. */
export function bleedRect(config: PageConfig, layout: PageLayoutType): Rect {
  return insetRect(trimRect(config, layout), -config.bleedPx)
}

/** Safe areas: one per physical page (two for a spread, split at the gutter fold). */
export function safeRects(config: PageConfig, layout: PageLayoutType): Rect[] {
  const m = config.safeMarginPx
  const half: Rect = { x: m, y: m, width: config.widthPx - 2 * m, height: config.heightPx - 2 * m }
  return layout === 'spread' ? [half, { ...half, x: half.x + config.widthPx }] : [half]
}

/** x of the spread gutter fold, or null for single pages. */
export function gutterFoldX(config: PageConfig, layout: PageLayoutType): number | null {
  return layout === 'spread' ? config.widthPx : null
}

/** Topmost frame (front-most = last in array) containing pagePt. */
export function hitTestFrame<F extends Pick<ComicFrame, 'bounds'>>(frames: readonly F[], pagePt: Point): F | undefined {
  for (let i = frames.length - 1; i >= 0; i--) if (rectContains(frames[i].bounds, pagePt)) return frames[i]
  return undefined
}

// ---------------------------------------------------------------------------------------------
// Bubbles anchored to frames (SPEC §4)
// ---------------------------------------------------------------------------------------------

/** Bubble center in page coords (anchored: offset from the anchor frame's content origin). */
export function bubbleCenterOnPage(bubble: BubbleElement, anchor: Pick<ComicFrame, 'bounds' | 'content'> | undefined): Point {
  if (!anchor || !bubble.anchorFrameId) return { x: bubble.x, y: bubble.y }
  const o = contentOrigin(anchor)
  return { x: o.x + bubble.x, y: o.y + bubble.y }
}

/** Tail tip in page coords (anchored: frame content coords). */
export function bubbleTailOnPage(bubble: BubbleElement, anchor: Pick<ComicFrame, 'bounds' | 'content'> | undefined): Point | null {
  if (!bubble.tailTip) return null
  if (!anchor || !bubble.anchorFrameId) return { ...bubble.tailTip }
  return contentToPage(anchor, bubble.tailTip)
}

/** Convert an anchored bubble to an unanchored one with the same on-page position. */
export function unanchorBubble(bubble: BubbleElement, anchor: Pick<ComicFrame, 'bounds' | 'content'>): BubbleElement {
  const c = bubbleCenterOnPage(bubble, anchor)
  return { ...bubble, x: c.x, y: c.y, anchorFrameId: null, tailTip: bubbleTailOnPage(bubble, anchor) }
}

// ---------------------------------------------------------------------------------------------
// Camera (page ↔ screen)
// ---------------------------------------------------------------------------------------------

/** screen = page * scale + (x, y). `scale` = CSS px per page px. */
export interface Camera {
  scale: number
  x: number
  y: number
}

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface Viewport {
  width: number
  height: number
  /** Screen area covered by floating chrome; fits avoid it. */
  insets?: Insets
}

export const MIN_CAMERA_SCALE = 0.02
export const MAX_CAMERA_SCALE = 8
/** Zoom to Frame fills this fraction of the (inset) viewport. */
export const ZOOM_TO_FRAME_FILL = 0.85

export function pageToScreen(cam: Camera, p: Point): Point {
  return { x: p.x * cam.scale + cam.x, y: p.y * cam.scale + cam.y }
}

export function screenToPage(cam: Camera, s: Point): Point {
  return { x: (s.x - cam.x) / cam.scale, y: (s.y - cam.y) / cam.scale }
}

export function clampScale(scale: number): number {
  return Math.min(MAX_CAMERA_SCALE, Math.max(MIN_CAMERA_SCALE, scale))
}

/** Zoom by `factor` keeping the page point under `screenPt` fixed. */
export function zoomCameraAt(cam: Camera, screenPt: Point, factor: number): Camera {
  const scale = clampScale(cam.scale * factor)
  const p = screenToPage(cam, screenPt)
  return { scale, x: screenPt.x - p.x * scale, y: screenPt.y - p.y * scale }
}

export function panCamera(cam: Camera, dx: number, dy: number): Camera {
  return { ...cam, x: cam.x + dx, y: cam.y + dy }
}

/**
 * Camera for a pinch: the page point that was under `startMid` (at `startCam`) ends up under `mid`,
 * zoomed by dist/startDist.
 */
export function pinchCamera(startCam: Camera, startMid: Point, startDist: number, mid: Point, dist: number): Camera {
  const anchor = screenToPage(startCam, startMid)
  const scale = clampScale(startCam.scale * (startDist > 0 ? dist / startDist : 1))
  return { scale, x: mid.x - anchor.x * scale, y: mid.y - anchor.y * scale }
}

/** The usable screen rect of a viewport (minus chrome insets). */
export function viewportInnerRect(vp: Viewport): Rect {
  const i = vp.insets ?? { top: 0, right: 0, bottom: 0, left: 0 }
  return { x: i.left, y: i.top, width: Math.max(1, vp.width - i.left - i.right), height: Math.max(1, vp.height - i.top - i.bottom) }
}

/** Camera that centers `pageRect` in the viewport, filling `fill` of the limiting dimension. */
export function fitRectCamera(pageRect: Rect, vp: Viewport, fill = ZOOM_TO_FRAME_FILL): Camera {
  const inner = viewportInnerRect(vp)
  const scale = clampScale(Math.min((inner.width * fill) / pageRect.width, (inner.height * fill) / pageRect.height))
  const c = rectCenter(pageRect)
  return { scale, x: inner.x + inner.width / 2 - c.x * scale, y: inner.y + inner.height / 2 - c.y * scale }
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * Smooth camera interpolation: log-lerp the scale and lerp the page point shown at `screenPt`
 * (usually the viewport center), so zooming in/out feels uniform. t=0 → a, t=1 → b exactly.
 */
export function interpolateCamera(a: Camera, b: Camera, t: number, screenPt: Point): Camera {
  if (t <= 0) return a
  if (t >= 1) return b
  const pa = screenToPage(a, screenPt)
  const pb = screenToPage(b, screenPt)
  const scale = Math.exp(Math.log(a.scale) + (Math.log(b.scale) - Math.log(a.scale)) * t)
  const px = pa.x + (pb.x - pa.x) * t
  const py = pa.y + (pb.y - pa.y) * t
  return { scale, x: screenPt.x - px * scale, y: screenPt.y - py * scale }
}
