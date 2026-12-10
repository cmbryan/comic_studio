/**
 * Bubble pointer policy (pure; #22). Decides what a pointer that lands on a bubble does.
 *
 * Rules (kid-friendly, SPEC §5.4/§5.9):
 * - Bubbles are drawn on top, so they win hit tests over frames (topmost bubble first).
 * - Only the SELECTED bubble exposes handles (tail tip, width). Handles are tested first because
 *   they can lie outside the body (the tail tip always does).
 * - Layout Mode: touching any bubble selects it; dragging moves it (or its handle) right away.
 * - Draw Mode: touching the selected bubble drags it / its handles. Touching an UNSELECTED bubble
 *   is a tap candidate: lifting without moving selects it (a second tap edits it), but as soon as
 *   it moves the pointer is released to normal Draw Mode routing, so a stroke that starts on a
 *   bubble still draws. Net effect: tap to select, then drag; drawing is never blocked.
 * - Double-tap on a bubble (any mode) edits its text. Double-tap elsewhere is not ours.
 */
import { bubbleHandles, hitTestBubble, type BubbleHit } from '../core/bubbles/hitTest'
import type { BubbleLayout } from '../core/bubbles/layout'
import { resolveBubble } from '../core/bubbles/position'
import type { BubbleElement, ComicPage, Point } from '../core/schema'

export interface BubblePick {
  bubbleId: string
  part: BubbleHit
}

/** Screen radius (CSS px) of bubble handle touch targets: 48px targets. */
export const BUBBLE_HANDLE_HIT_RADIUS = 24
export const BUBBLE_DOUBLE_TAP_MS = 350
export const BUBBLE_DOUBLE_TAP_DIST = 30

/**
 * Bubble under `pagePt`: the selected bubble's handles first, then bodies front-to-back
 * (later in page.bubbles = in front). Unselected bubbles only report 'body'.
 */
export function pickBubble(
  page: ComicPage,
  layoutOf: (b: BubbleElement) => BubbleLayout,
  pagePt: Point,
  handleRadius: number,
  selectedId: string | null,
): BubblePick | null {
  const selected = selectedId ? page.bubbles.find((b) => b.id === selectedId) : undefined
  if (selected) {
    const layout = layoutOf(selected)
    const part = hitTestBubble(page, selected, layout, pagePt, handleRadius)
    if (part === 'tail-handle' || part === 'width-handle') {
      // Touch targets are big (48px) and a bubble can be small on screen: inside the body a handle
      // only wins when the pointer is nearer to it than to the center, so the body stays draggable.
      const onBody = hitTestBubble(page, selected, layout, pagePt, -1) === 'body'
      const h = bubbleHandles(page, selected, layout)
      const hp = part === 'tail-handle' ? h.tail! : h.width
      const { center } = resolveBubble(page, selected)
      if (!onBody || dist(pagePt, hp) < dist(pagePt, center)) return { bubbleId: selected.id, part }
    }
  }
  for (let i = page.bubbles.length - 1; i >= 0; i--) {
    const b = page.bubbles[i]
    // radius −1: no handle can match, so this is a pure body test
    if (hitTestBubble(page, b, layoutOf(b), pagePt, -1) === 'body') return { bubbleId: b.id, part: 'body' }
  }
  return null
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** 'drag' = this pointer moves the bubble / handle; 'tap' = tap candidate, released on movement. */
export type BubblePointerAction = 'drag' | 'tap'

export function bubblePointerAction(mode: 'layout' | 'draw', pick: BubblePick, selectedId: string | null): BubblePointerAction {
  if (mode === 'layout') return 'drag'
  return pick.bubbleId === selectedId ? 'drag' : 'tap'
}

export interface TapRecord {
  bubbleId: string
  time: number
  pt: Point
}

export function isDoubleTap(prev: TapRecord | null, next: TapRecord): boolean {
  return (
    !!prev &&
    prev.bubbleId === next.bubbleId &&
    next.time - prev.time < BUBBLE_DOUBLE_TAP_MS &&
    Math.hypot(next.pt.x - prev.pt.x, next.pt.y - prev.pt.y) < BUBBLE_DOUBLE_TAP_DIST
  )
}
