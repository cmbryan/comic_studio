/**
 * Layout Mode frame manipulation: move (body drag), corner uniform scale, edge crop/reveal,
 * with optional snapping. History is paused for the whole drag and exactly one undo step is
 * recorded at the end (projectStore gesture API).
 */
import * as cmd from '../core/commands'
import {
  cornerScaleFactor,
  cropFrameEdge,
  edgeAxis,
  handlePoint,
  isCorner,
  MIN_FRAME_SIZE_PX,
  moveFrame,
  scaleFrameFromCorner,
  type Handle,
} from '../core/geometry'
import type { ComicFrame, ComicProject, Point } from '../core/schema'
import { buildSnapTargets, NO_GUIDES, SNAP_THRESHOLD_SCREEN_PX, snapCornerScale, snapEdge, snapRectMove, type SnapGuides, type SnapTargets } from '../core/snapping'
import { getSettings } from '../ui/settings'
import { useEditorStore } from '../ui/store/editorStore'
import { beginGesture, cancelGesture, endGesture, updateGesture } from '../ui/store/projectStore'

export interface FrameDrag {
  /** null = move the whole frame */
  handle: Handle | null
  pageId: string
  startProject: ComicProject
  startFrame: ComicFrame
  startPagePt: Point
  /** handle position − pointer at start, so the handle doesn't jump to the finger */
  grabOffset: Point
  targets: SnapTargets
  started: boolean
}

export function createFrameDrag(project: ComicProject, pageId: string, frame: ComicFrame, handle: Handle | null, startPagePt: Point): FrameDrag {
  const page = project.pages.find((p) => p.id === pageId)!
  const others = page.frames.filter((f) => f.id !== frame.id).map((f) => f.bounds)
  const hp = handle ? handlePoint(frame.bounds, handle) : startPagePt
  return {
    handle,
    pageId,
    startProject: project,
    startFrame: frame,
    startPagePt,
    grabOffset: { x: hp.x - startPagePt.x, y: hp.y - startPagePt.y },
    targets: buildSnapTargets(project.pageConfig, page.layout, others),
    started: false,
  }
}

/** Compute the frame for the current pointer position (pure apart from reading settings). */
export function dragFrameTo(drag: FrameDrag, pagePt: Point, cameraScale: number, snap: boolean): { frame: ComicFrame; guides: SnapGuides } {
  const threshold = SNAP_THRESHOLD_SCREEN_PX / cameraScale
  const start = drag.startFrame
  if (!drag.handle) {
    let f = moveFrame(start, pagePt.x - drag.startPagePt.x, pagePt.y - drag.startPagePt.y)
    if (!snap) return { frame: f, guides: NO_GUIDES }
    const s = snapRectMove(f.bounds, drag.targets, threshold)
    f = moveFrame(f, s.dx, s.dy)
    return { frame: f, guides: s.guides }
  }
  const target = { x: pagePt.x + drag.grabOffset.x, y: pagePt.y + drag.grabOffset.y }
  if (isCorner(drag.handle)) {
    let k = cornerScaleFactor(start.bounds, drag.handle, target)
    let guides = NO_GUIDES
    if (snap) {
      const minK = MIN_FRAME_SIZE_PX / Math.min(start.bounds.width, start.bounds.height)
      const s = snapCornerScale(start.bounds, drag.handle, k, drag.targets, threshold, minK)
      k = s.k
      guides = s.guides
    }
    return { frame: scaleFrameFromCorner(start, drag.handle, k), guides }
  }
  let value = edgeAxis(drag.handle) === 'x' ? target.x : target.y
  let guides = NO_GUIDES
  if (snap) {
    const s = snapEdge(drag.handle, value, drag.targets, threshold)
    value = s.value
    guides = s.guides
  }
  return { frame: cropFrameEdge(start, drag.handle, value), guides }
}

/** Pointer moved: start the gesture lazily (first real movement) and update live. */
export function updateFrameDrag(drag: FrameDrag, pagePt: Point, opts: { cameraScale: number; disableSnap?: boolean }): void {
  if (!drag.started) {
    drag.started = true
    beginGesture()
  }
  const snap = getSettings().snapping && !opts.disableSnap
  const { frame, guides } = dragFrameTo(drag, pagePt, opts.cameraScale, snap)
  updateGesture(cmd.updateFrame(drag.startProject, drag.pageId, frame))
  useEditorStore.setState({ snapGuides: guides })
}

export function finishFrameDrag(drag: FrameDrag): void {
  useEditorStore.setState({ snapGuides: NO_GUIDES })
  if (drag.started) endGesture(drag.pageId)
}

export function cancelFrameDrag(drag: FrameDrag): void {
  useEditorStore.setState({ snapGuides: NO_GUIDES })
  if (drag.started) cancelGesture()
}
