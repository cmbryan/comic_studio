/**
 * Sketch placement (SPEC §5.6 step 4, #17). While the Draw Mode active frame has a visible, UNLOCKED
 * sketch, pointers that land on that frame move the sketch instead of reaching the drawing tools:
 * - one finger / pen / mouse drag: pan;
 * - two fingers: pinch to scale + twist to rotate (and pan with the midpoint).
 * The whole session (drag, then pinch, then drag… until every owned pointer lifts) is ONE undo step
 * (projectStore gesture API). A locked sketch ignores input: everything passes through to the
 * PointerRouter as usual.
 *
 * Implemented as capture-phase listeners on the canvas host, so it runs before PointerRouter's
 * (bubble-phase) listeners and simply stops propagation of the pointers it owns. Pointers that
 * started elsewhere (e.g. a camera pan from outside the frame) are never stolen.
 */
import * as cmd from '../core/commands'
import { pageToContent, rectContains, screenToPage, type Camera } from '../core/geometry'
import { defaultSketchTransform } from '../core/image/placement'
import type { ComicFrame, ComicPage, ComicProject, Point, SketchTransform } from '../core/schema'
import { useEditorStore } from '../ui/store/editorStore'
import { beginGesture, cancelGesture, endGesture, isGestureActive, updateGesture, useProjectStore } from '../ui/store/projectStore'

/** Scale limits relative to the default (cover-fit) placement. */
const MIN_SCALE_FACTOR = 0.1
const MAX_SCALE_FACTOR = 10

export interface PlacementTarget {
  page: ComicPage
  frame: ComicFrame & { sketch: { assetId: string } }
  image: { width: number; height: number }
}

/** The frame whose sketch is being placed right now (Draw Mode, active frame, sketch visible + unlocked). */
export function getPlacementTarget(project: ComicProject | null = useProjectStore.getState().project): PlacementTarget | null {
  const ed = useEditorStore.getState()
  if (!project || ed.mode !== 'draw' || !ed.activeFrameId) return null
  const page = project.pages.find((p) => p.id === ed.currentPageId)
  const frame = page?.frames.find((f) => f.id === ed.activeFrameId)
  const s = frame?.sketch
  if (!page || !frame || !s?.assetId || !s.visible || s.locked) return null
  const meta = project.assets[s.assetId]
  if (!meta) return null
  return { page, frame: frame as PlacementTarget['frame'], image: { width: meta.widthPx, height: meta.heightPx } }
}

interface Session {
  pageId: string
  frameId: string
  frame: ComicFrame
  image: { width: number; height: number }
  camera: Camera
  limits: { min: number; max: number }
  /** Project before the session (commands are applied to it, so each move replaces the last). */
  startProject: ComicProject | null
  /** Transform when the current pointer arrangement (1 or 2 pointers) started. */
  base: SketchTransform
  /** Pointer positions (screen) when the current arrangement started. */
  basePts: Map<number, Point>
  started: boolean
  slop: number
}

export interface SketchPlacementOptions {
  element: HTMLElement
}

export function attachSketchPlacement({ element }: SketchPlacementOptions): () => void {
  /** Every pointer currently down on the element (owned or not). */
  const alive = new Set<number>()
  /** Pointers we own → current screen position (element-local CSS px). */
  const owned = new Map<number, Point>()
  let session: Session | null = null
  let spaceHeld = false

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = element.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const toContent = (s: Session, pt: Point) => pageToContent(s.frame, screenToPage(s.camera, pt))

  function current(s: Session): SketchTransform {
    const p = useProjectStore.getState().project
    const f = p?.pages.find((x) => x.id === s.pageId)?.frames.find((x) => x.id === s.frameId)
    return f?.sketch.transform ?? s.base
  }

  /** Re-base after the set of owned pointers changed (keeps one undo step for the whole session). */
  function rebase(s: Session): void {
    s.base = current(s)
    s.basePts = new Map(owned)
  }

  function apply(s: Session): void {
    const pts = [...owned.entries()]
    let t: SketchTransform
    if (pts.length >= 2) {
      const [[ia, a], [ib, b]] = pts
      const a0 = s.basePts.get(ia)
      const b0 = s.basePts.get(ib)
      if (!a0 || !b0) return
      t = cmd.pinchSketch(s.base, s.image, toContent(s, a0), toContent(s, b0), toContent(s, a), toContent(s, b), s.limits)
    } else if (pts.length === 1) {
      const [[id, p]] = pts
      const p0 = s.basePts.get(id)
      if (!p0) return
      if (!s.started && Math.hypot(p.x - p0.x, p.y - p0.y) < s.slop) return
      const c0 = toContent(s, p0)
      const c1 = toContent(s, p)
      t = cmd.panSketch(s.base, c1.x - c0.x, c1.y - c0.y)
    } else return
    if (!s.started) {
      s.started = true
      beginGesture()
      s.startProject = useProjectStore.getState().project
    }
    if (!isGestureActive() || !s.startProject) return // e.g. undo pressed mid-drag
    updateGesture(cmd.updateSketchTransform(s.startProject, s.pageId, s.frameId, t))
  }

  function finish(revert: boolean): void {
    const s = session
    session = null
    owned.clear()
    if (!s?.started) return
    if (revert) cancelGesture()
    else endGesture(s.pageId)
  }

  // --- listeners (capture phase) ---------------------------------------------------------------

  function onPointerDown(e: PointerEvent): void {
    // A primary pointer means no other pointer of its kind is down: drop stale entries (lost ups).
    if (e.isPrimary && !session) alive.clear()
    const othersDown = [...alive].some((id) => !owned.has(id))
    alive.add(e.pointerId)
    if (session) {
      // An extra pointer while placing: the second one joins (pinch/twist), more are swallowed.
      e.stopPropagation()
      capture(e)
      if (owned.size >= 2) return
      owned.set(e.pointerId, local(e))
      rebase(session)
      return
    }
    if (othersDown || spaceHeld) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const target = getPlacementTarget()
    if (!target) return
    const camera = useEditorStore.getState().camera
    const pt = local(e)
    if (!rectContains(target.frame.bounds, screenToPage(camera, pt))) return

    e.stopPropagation()
    e.preventDefault()
    capture(e)
    owned.set(e.pointerId, pt)
    const fit = defaultSketchTransform(target.frame, target.image.width, target.image.height).scale
    session = {
      pageId: target.page.id,
      frameId: target.frame.id,
      frame: target.frame,
      image: target.image,
      camera,
      limits: { min: fit * MIN_SCALE_FACTOR, max: fit * MAX_SCALE_FACTOR },
      startProject: null,
      base: target.frame.sketch.transform,
      basePts: new Map(owned),
      started: false,
      slop: e.pointerType === 'mouse' ? 2 : 6,
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (owned.has(e.pointerId)) {
      e.stopPropagation()
      owned.set(e.pointerId, local(e))
      if (session) apply(session)
      return
    }
    // Hover feedback for mouse users while placing.
    if (e.pointerType === 'mouse' && !alive.size && !spaceHeld) {
      const target = getPlacementTarget()
      if (target && rectContains(target.frame.bounds, screenToPage(useEditorStore.getState().camera, local(e)))) {
        e.stopPropagation()
        if (element.style.cursor !== 'move') element.style.cursor = 'move'
      }
    }
  }

  function onPointerEnd(e: PointerEvent): void {
    alive.delete(e.pointerId)
    if (!owned.has(e.pointerId)) return
    e.stopPropagation()
    owned.delete(e.pointerId)
    if (!session) return
    if (e.type === 'pointercancel' && owned.size === 0) return finish(true)
    if (owned.size === 0) return finish(false)
    rebase(session)
  }

  function capture(e: PointerEvent): void {
    try {
      element.setPointerCapture(e.pointerId)
    } catch {
      // synthetic events in tests may not be capturable
    }
  }

  const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !isTyping(e.target)) spaceHeld = true
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') spaceHeld = false
  }
  const onBlur = () => {
    spaceHeld = false
  }

  const opts = { capture: true }
  element.addEventListener('pointerdown', onPointerDown, opts)
  element.addEventListener('pointermove', onPointerMove, opts)
  element.addEventListener('pointerup', onPointerEnd, opts)
  element.addEventListener('pointercancel', onPointerEnd, opts)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)

  return () => {
    if (session) finish(true)
    element.removeEventListener('pointerdown', onPointerDown, opts)
    element.removeEventListener('pointermove', onPointerMove, opts)
    element.removeEventListener('pointerup', onPointerEnd, opts)
    element.removeEventListener('pointercancel', onPointerEnd, opts)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
  }
}
