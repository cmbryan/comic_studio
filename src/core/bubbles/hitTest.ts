/** Bubble hit testing and handle positions (for interaction, #22). All PAGE coords. */
import type { BubbleElement, ComicPage, Point } from '../schema'
import type { BubbleLayout } from './layout'
import { resolveBubble } from './position'
import { bubbleShape, pointInParts } from './shape'
import { MIN_WRAP_WIDTH_EM } from './style'

export type BubbleHit = 'tail-handle' | 'width-handle' | 'body'

export interface BubbleHandles {
  /** Tail tip (page coords); null for captions / bubbles without a tail tip. */
  tail: Point | null
  /** Width handle: middle of the body's right edge. */
  width: Point
}

export function bubbleHandles(page: ComicPage, bubble: BubbleElement, layout: BubbleLayout): BubbleHandles {
  const { center, tailTip } = resolveBubble(page, bubble)
  return { tail: tailTip, width: { x: center.x + layout.bodyWidth / 2, y: center.y } }
}

/** Axis-aligned body box in page coords (e.g. to position a text-edit overlay). */
export function bubbleBodyRect(page: ComicPage, bubble: BubbleElement, layout: BubbleLayout) {
  const { center } = resolveBubble(page, bubble)
  return {
    x: center.x - layout.bodyWidth / 2,
    y: center.y - layout.bodyHeight / 2,
    width: layout.bodyWidth,
    height: layout.bodyHeight,
  }
}

/**
 * What part of a bubble is under `pagePt`. Handles win over the body (tail first).
 * `handleRadius` is in page px (convert the screen touch radius by the camera zoom).
 */
export function hitTestBubble(
  page: ComicPage,
  bubble: BubbleElement,
  layout: BubbleLayout,
  pagePt: Point,
  handleRadius: number,
): BubbleHit | null {
  const resolved = resolveBubble(page, bubble)
  const h = bubbleHandles(page, bubble, layout)
  const near = (p: Point) => Math.hypot(pagePt.x - p.x, pagePt.y - p.y) <= handleRadius
  if (h.tail && near(h.tail)) return 'tail-handle'
  if (near(h.width)) return 'width-handle'
  const shape = bubbleShape(bubble.id, layout, resolved.center, resolved.tailTip)
  return pointInParts(pagePt, shape.body) ? 'body' : null
}

/**
 * New wrap width while dragging the width handle by `dx` page px since drag start. Starts from the
 * current text block width (not bubble.width) so the handle tracks the finger even when the text is
 * shorter than the wrap width. Width grows symmetrically about the center, hence 2·dx.
 */
export function widthFromHandleDrag(layoutAtDragStart: BubbleLayout, dx: number): number {
  return Math.max(layoutAtDragStart.fontPx * MIN_WRAP_WIDTH_EM, Math.ceil(layoutAtDragStart.textWidth + 2 * dx))
}
