/**
 * Bubble pointer gestures (#22): select (tap), edit (double-tap), move (body drag), wrap width
 * (width handle), aim tail (tail handle). Policy (which pointers are ours): ./bubblePolicy.ts.
 *
 * PointerRouter asks `claimBubblePointer` at pointerdown, before frame / tool routing, in both
 * modes. A claim receives the rest of that pointer's sequence. In Draw Mode a claim on an
 * unselected bubble may return 'release' from move(): the router then routes the original
 * pointerdown normally (so strokes that start on a bubble still draw).
 *
 * Each drag = exactly one undo step (projectStore gesture API: history paused during the drag).
 * On drop after a move the bubble is auto-anchored (topmost frame under its center, else none).
 */
import { widthFromHandleDrag, type BubbleHit } from '../core/bubbles/hitTest'
import type { BubbleLayout } from '../core/bubbles/layout'
import { resolveBubble } from '../core/bubbles/position'
import * as cmd from '../core/commands'
import { screenToPage } from '../core/geometry'
import type { ComicProject, Point } from '../core/schema'
import { bubbleLayout, finishBubbleEdit, isEditingBubble, selectBubble, startBubbleEdit } from '../ui/editor/bubbles/bubbleActions'
import { currentPage } from '../ui/store/actions'
import { useEditorStore } from '../ui/store/editorStore'
import { beginGesture, cancelGesture, endGesture, updateGesture, useProjectStore } from '../ui/store/projectStore'
import { BUBBLE_HANDLE_HIT_RADIUS, bubblePointerAction, isDoubleTap, pickBubble, type TapRecord } from './bubblePolicy'
import { tapSlop } from './pointerPolicy'

/** Smallest wrap width reachable with the width handle, × font px. */
export const MIN_DRAG_WIDTH_EM = 3

export interface BubblePointerClaim {
  /** 'release' = not ours after all: route the original pointerdown normally. */
  move(e: PointerEvent, screenPt: Point): 'release' | void
  up(e: PointerEvent, screenPt: Point): void
  cancel(): void
}

let lastTap: TapRecord | null = null

function pickAt(screenPt: Point) {
  const page = currentPage()
  if (!page) return null
  const { camera, selectedBubbleId } = useEditorStore.getState()
  const pagePt = screenToPage(camera, screenPt)
  const pick = pickBubble(page, bubbleLayout, pagePt, BUBBLE_HANDLE_HIT_RADIUS / camera.scale, selectedBubbleId)
  return pick ? { page, pagePt, pick } : null
}

/** CSS cursor for a mouse hovering a bubble (null = not over a bubble). */
export function bubbleHoverCursor(screenPt: Point): string | null {
  const hit = pickAt(screenPt)
  if (!hit) return null
  return hit.pick.part === 'width-handle' ? 'ew-resize' : hit.pick.part === 'tail-handle' ? 'crosshair' : 'move'
}

/**
 * Pointerdown hook. Returns a claim when the pointer is ours, else null (and, in Draw Mode, drops
 * the bubble selection: touching anything else deselects). Any open text edit is committed first.
 */
export function claimBubblePointer(e: PointerEvent, screenPt: Point): BubblePointerClaim | null {
  if (e.pointerType === 'mouse' && e.button !== 0) return null
  if (isEditingBubble()) finishBubbleEdit()
  const { mode, selectedBubbleId } = useEditorStore.getState()
  const hit = pickAt(screenPt)
  if (!hit) {
    if (mode === 'draw') selectBubble(null)
    return null
  }
  // Keep focus where it is and suppress compat mouse events (a touch tap would otherwise blur the
  // text editor we may open on the second tap).
  e.preventDefault()
  const { page, pagePt, pick } = hit
  const action = bubblePointerAction(mode, pick, selectedBubbleId)
  if (action === 'drag') selectBubble(pick.bubbleId)
  const bubble = page.bubbles.find((b) => b.id === pick.bubbleId)!
  return createClaim({
    action,
    part: pick.part,
    bubbleId: pick.bubbleId,
    pageId: page.id,
    startProject: useProjectStore.getState().project!,
    startPagePt: pagePt,
    startScreenPt: screenPt,
    startCenter: resolveBubble(page, bubble).center,
    startTip: resolveBubble(page, bubble).tailTip,
    layout: bubbleLayout(bubble),
    slop: tapSlop(e),
    t0: e.timeStamp,
  })
}

interface ClaimState {
  action: 'drag' | 'tap'
  part: BubbleHit
  bubbleId: string
  pageId: string
  startProject: ComicProject
  startPagePt: Point
  startScreenPt: Point
  startCenter: Point
  startTip: Point | null
  layout: BubbleLayout
  slop: number
  t0: number
}

function createClaim(s: ClaimState): BubblePointerClaim {
  let moved = false
  let started = false

  const project = (pagePt: Point): ComicProject => {
    const dx = pagePt.x - s.startPagePt.x
    const dy = pagePt.y - s.startPagePt.y
    switch (s.part) {
      case 'body':
        return cmd.moveBubble(s.startProject, s.pageId, s.bubbleId, { x: s.startCenter.x + dx, y: s.startCenter.y + dy })
      case 'width-handle': {
        const w = Math.max(s.layout.fontPx * MIN_DRAG_WIDTH_EM, widthFromHandleDrag(s.layout, dx))
        return cmd.setBubbleWidth(s.startProject, s.pageId, s.bubbleId, w)
      }
      case 'tail-handle':
        return s.startTip ? cmd.setBubbleTail(s.startProject, s.pageId, s.bubbleId, { x: s.startTip.x + dx, y: s.startTip.y + dy }) : s.startProject
    }
  }

  return {
    move(_e, screenPt) {
      if (!moved && Math.hypot(screenPt.x - s.startScreenPt.x, screenPt.y - s.startScreenPt.y) < s.slop) return
      if (s.action === 'tap') return 'release'
      moved = true
      if (!started) {
        started = true
        beginGesture()
      }
      updateGesture(project(screenToPage(useEditorStore.getState().camera, screenPt)))
    },
    up(e, screenPt) {
      if (started) {
        const p = useProjectStore.getState().project
        if (p && s.part === 'body') updateGesture(cmd.dropBubble(p, s.pageId, s.bubbleId))
        endGesture(s.pageId)
        lastTap = null
        return
      }
      if (moved || e.timeStamp - s.t0 > 600) return
      selectBubble(s.bubbleId)
      const tap: TapRecord = { bubbleId: s.bubbleId, time: e.timeStamp, pt: screenPt }
      if (isDoubleTap(lastTap, tap)) {
        lastTap = null
        startBubbleEdit(s.bubbleId)
      } else {
        lastTap = tap
      }
    },
    cancel() {
      if (started) cancelGesture()
      started = false
    },
  }
}
