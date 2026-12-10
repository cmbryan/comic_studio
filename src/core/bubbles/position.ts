/**
 * Bubble position resolution (SPEC §3, §4 schema rules).
 * Anchored: center = frame content origin + (x, y) (no scaling); tail tip in frame CONTENT coords.
 * Unanchored, or anchor frame missing: both in page coords.
 */
import type { BubbleElement, ComicFrame, ComicPage, Point } from '../schema'

export interface ResolvedBubble {
  /** Bubble center, page coords. */
  center: Point
  /** Tail tip, page coords; null for captions or when no tail is set. */
  tailTip: Point | null
  /** The frame the bubble is effectively anchored to, if any. */
  frame: ComicFrame | null
}

/** Frame content origin on the page: (bounds.x + offsetX, bounds.y + offsetY). */
export function contentOrigin(frame: ComicFrame): Point {
  return { x: frame.bounds.x + frame.content.offsetX, y: frame.bounds.y + frame.content.offsetY }
}

export function contentToPage(frame: ComicFrame, contentPt: Point): Point {
  const o = contentOrigin(frame)
  const s = frame.content.scale
  return { x: o.x + s * contentPt.x, y: o.y + s * contentPt.y }
}

export function pageToContent(frame: ComicFrame, pagePt: Point): Point {
  const o = contentOrigin(frame)
  const s = frame.content.scale
  return { x: (pagePt.x - o.x) / s, y: (pagePt.y - o.y) / s }
}

/** The frame a bubble is anchored to, or null when unanchored / the frame no longer exists. */
export function bubbleAnchorFrame(page: ComicPage, bubble: BubbleElement): ComicFrame | null {
  if (!bubble.anchorFrameId) return null
  return page.frames.find((f) => f.id === bubble.anchorFrameId) ?? null
}

export function resolveBubble(page: ComicPage, bubble: BubbleElement): ResolvedBubble {
  const frame = bubbleAnchorFrame(page, bubble)
  const tip = bubble.variant === 'caption' ? null : (bubble.tailTip ?? null)
  if (!frame) {
    return { center: { x: bubble.x, y: bubble.y }, tailTip: tip ? { x: tip.x, y: tip.y } : null, frame: null }
  }
  const o = contentOrigin(frame)
  return {
    center: { x: o.x + bubble.x, y: o.y + bubble.y },
    tailTip: tip ? contentToPage(frame, tip) : null,
    frame,
  }
}

/**
 * Set a bubble's position from PAGE coords, converting to its stored representation (respecting its
 * current anchor). Omitted fields keep their current page position. Pass `tailTip: null` to remove
 * the tail. Captions always end up with tailTip null.
 */
export function setBubblePagePosition(
  page: ComicPage,
  bubble: BubbleElement,
  pos: { center?: Point; tailTip?: Point | null },
): BubbleElement {
  const cur = resolveBubble(page, bubble)
  const center = pos.center ?? cur.center
  const tipPage = bubble.variant === 'caption' ? null : pos.tailTip === undefined ? cur.tailTip : pos.tailTip
  const frame = cur.frame
  if (!frame) {
    return {
      ...bubble,
      x: center.x,
      y: center.y,
      anchorFrameId: null,
      tailTip: tipPage ? { x: tipPage.x, y: tipPage.y } : null,
    }
  }
  const o = contentOrigin(frame)
  return {
    ...bubble,
    x: center.x - o.x,
    y: center.y - o.y,
    tailTip: tipPage ? pageToContent(frame, tipPage) : null,
  }
}

/**
 * Re-anchor a bubble to `frameId` (or unanchor with null) keeping its page position (center and
 * tail tip). Unknown frame ids unanchor. Returns the same object if nothing changes.
 */
export function anchorBubble(page: ComicPage, bubble: BubbleElement, frameId: string | null): BubbleElement {
  const cur = resolveBubble(page, bubble)
  const target = frameId ? (page.frames.find((f) => f.id === frameId) ?? null) : null
  if ((cur.frame?.id ?? null) === (target?.id ?? null) && (bubble.anchorFrameId ?? null) === (target?.id ?? null)) {
    return bubble
  }
  const unanchored: BubbleElement = {
    ...bubble,
    x: cur.center.x,
    y: cur.center.y,
    anchorFrameId: null,
    tailTip: cur.tailTip,
  }
  if (!target) return unanchored
  const o = contentOrigin(target)
  return {
    ...bubble,
    anchorFrameId: target.id,
    x: cur.center.x - o.x,
    y: cur.center.y - o.y,
    tailTip: cur.tailTip ? pageToContent(target, cur.tailTip) : null,
  }
}

/** Topmost frame (last in array order) whose bounds contain the page point; null if none. */
export function frameAtPoint(page: ComicPage, pagePt: Point): ComicFrame | null {
  for (let i = page.frames.length - 1; i >= 0; i--) {
    const b = page.frames[i].bounds
    if (pagePt.x >= b.x && pagePt.x <= b.x + b.width && pagePt.y >= b.y && pagePt.y <= b.y + b.height) {
      return page.frames[i]
    }
  }
  return null
}

/** Auto-anchor rule: anchor to the topmost frame containing the bubble's center, else unanchor. */
export function autoAnchorBubble(page: ComicPage, bubble: BubbleElement): BubbleElement {
  const { center } = resolveBubble(page, bubble)
  return anchorBubble(page, bubble, frameAtPoint(page, center)?.id ?? null)
}
