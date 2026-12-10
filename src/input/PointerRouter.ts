/**
 * PointerRouter: the ONE place canvas input is routed (SPEC §5.4, §5.5). Attach it to the element
 * that hosts the scene + preview canvases. Decisions about pointer kinds live in pointerPolicy.ts
 * (pure, unit-tested); this file only does the plumbing.
 *
 * Routing of a pointerdown (first match wins):
 *  0. Palm guard: touches with a huge contact are ignored until they lift (never counted).
 *  1. A gesture is running:
 *     - tool stroke: pointerPolicy.onPointerDuringStroke → cancel a young finger stroke and pinch,
 *       else ignore the newcomer (palm guard: "ignore new touches while a stroke is in progress");
 *     - plug-in session: offered to session.onExtraPointerDown, else a pinch cancels it;
 *     - pan / frame drag: a second finger cancels it and starts a pinch;
 *     - pinch / consumed: extra fingers are tracked but do nothing.
 *  2. Space held / middle mouse → pan.
 *  2b. Bubbles (#22, bubbleGestures.claimBubblePointer, both modes): drawn on top, so first refusal.
 *     A claim may 'release' on move: the original pointerdown is then replayed with bubbles skipped
 *     (strokes starting on an unselected bubble still draw).
 *  3. Plug-in GESTURE HANDLERS (gestureHandlers.ts, priority order): the first to return a session
 *     owns the pointer (bubbles, sketch placement, ...). They see `drawRole` (what step 5 would do).
 *  4. Layout Mode: handle of the selected frame → resize; frame → select + move (tap = select,
 *     double-tap = Zoom to Frame); empty desk → pan (tap = deselect).
 *  5. Draw Mode: pointerPolicy.classifyDrawPointer (Pen Only vs finger mode) → 'tool' goes to the
 *     active DrawTool (pen eraser end / barrel → eraser); 'navigate' pans (tap on another frame =
 *     switch active frame).
 * Independently, every touch feeds a TapGestureTracker: 2-finger tap = undo, 3-finger tap = redo
 * (Settings → tap gestures); the camera is restored to where the tap started.
 * Sketch placement (#17, sketchPlacement.ts) runs BEFORE all of this as capture-phase listeners
 * and swallows the pointers it owns while the active frame's sketch is unlocked.
 * Mouse wheel zooms about the cursor. A `pen` pointer marks the device as pen-capable (Pen Only auto).
 *
 * Frame drags and pans write stores directly (no React); the renderer redraws on rAF.
 */
import { hitTestFrame, panCamera, pinchCamera, rectContains, screenToPage, zoomCameraAt, type Camera } from '../core/geometry'
import type { Point } from '../core/schema'
import { hitTestHandle } from '../render/overlay'
import type { SceneRenderer } from '../render/SceneRenderer'
import { getSettings, isPenOnlyActive, markPenSeen } from '../ui/settings'
import { currentPage, redoAction, selectFrame, undoAction, zoomToFrame } from '../ui/store/actions'
import { cancelCameraAnimation, setCamera } from '../ui/store/camera'
import { useEditorStore } from '../ui/store/editorStore'
import { useProjectStore } from '../ui/store/projectStore'
import './drawTools'
import { cancelFrameDrag, createFrameDrag, finishFrameDrag, updateFrameDrag, type FrameDrag } from './frameGestures'
import { gestureHandlers, type GestureContext, type GestureSession } from './gestureHandlers'
import { canPinch, classifyDrawPointer, isPalm, isPenEraser, onPointerDuringStroke, tapSlop, TapGestureTracker, type DrawPointerRole } from './pointerPolicy'
import { attachSketchPlacement } from './sketchPlacement'
import { createToolContext, getTool, type DrawTool, type ToolContextHost } from './tools'
import { bubbleHoverCursor, claimBubblePointer, type BubblePointerClaim } from './bubbleGestures' // #22 bubbles

const DOUBLE_TAP_MS = 350
const DOUBLE_TAP_DIST = 30

type Gesture =
  | { kind: 'none' }
  | { kind: 'pinch'; ids: [number, number]; startCam: Camera; startMid: Point; startDist: number }
  | { kind: 'pan'; pointerId: number; last: Point; start: Point; moved: boolean; slop: number; t0: number; tapFrameId: string | null }
  | { kind: 'frame'; pointerId: number; drag: FrameDrag; start: Point; moved: boolean; slop: number; frameId: string; t0: number }
  | { kind: 'tool'; pointerId: number; pointerType: string; startTime: number; tool: DrawTool; host: ToolContextHost }
  | { kind: 'session'; session: GestureSession; owned: Set<number> }
  /** #22: pointer claimed by a bubble (src/input/bubbleGestures.ts); `down` replays on release. */
  | { kind: 'bubble'; pointerId: number; claim: BubblePointerClaim; down: PointerEvent }
  /** Remaining pointers of a finished multi-touch gesture: ignored until all lift. */
  | { kind: 'consumed' }

const cam = () => useEditorStore.getState().camera

export interface PointerRouterOptions {
  element: HTMLElement
  renderer: SceneRenderer
}

export function attachPointerRouter({ element, renderer }: PointerRouterOptions): () => void {
  /** Pointers taking part in routing (palms and ignored newcomers are not here). */
  const pointers = new Map<number, { pt: Point; e: PointerEvent }>()
  /** Pointers rejected at pointerdown: ignored until they lift. */
  const ignored = new Set<number>()
  const taps = new TapGestureTracker()
  let tapStartCamera: Camera | null = null
  let gesture: Gesture = { kind: 'none' }
  let spaceHeld = false
  let lastTap: { time: number; pt: Point; frameId: string } | null = null
  let rect = element.getBoundingClientRect()

  const toolHost: ToolContextHost = {
    elementRect: () => rect,
    previewCtx: renderer.previewCtx,
    previewCanvas: renderer.preview,
    dpr: () => renderer.devicePixelRatio,
    requestRender: () => renderer.invalidate(),
    clearPreviewAfterRender: () => renderer.clearPreviewAfterRender(),
  }

  const local = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  const setCursor = (c: string) => {
    if (element.style.cursor !== c) element.style.cursor = c
  }

  // --- gesture lifecycle --------------------------------------------------------------------------

  function cancelGestureInProgress(e: PointerEvent | null): void {
    const g = gesture
    gesture = { kind: 'none' }
    if (g.kind === 'frame') cancelFrameDrag(g.drag)
    if (g.kind === 'session') g.session.onCancel()
    if (g.kind === 'bubble') g.claim.cancel() // #22
    if (g.kind === 'tool') {
      const ctx = createToolContext(g.host)
      if (ctx && e) g.tool.onPointerCancel(e, ctx)
      else renderer.clearPreview()
    }
  }

  function pinchablePointers(): Array<[number, { pt: Point; e: PointerEvent }]> {
    return [...pointers.entries()].filter(([, p]) => canPinch(p.e))
  }

  function startPinch(): void {
    const touches = pinchablePointers().slice(0, 2)
    if (touches.length < 2) {
      gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
      return
    }
    const [[ida, a], [idb, b]] = touches
    cancelCameraAnimation()
    gesture = {
      kind: 'pinch',
      ids: [ida, idb],
      startCam: cam(),
      startMid: { x: (a.pt.x + b.pt.x) / 2, y: (a.pt.y + b.pt.y) / 2 },
      startDist: Math.hypot(a.pt.x - b.pt.x, a.pt.y - b.pt.y),
    }
  }

  function startPan(e: PointerEvent, pt: Point, tapFrameId: string | null): void {
    gesture = { kind: 'pan', pointerId: e.pointerId, last: pt, start: pt, moved: false, slop: tapSlop(e), t0: e.timeStamp, tapFrameId }
  }

  function ignore(e: PointerEvent): void {
    pointers.delete(e.pointerId)
    ignored.add(e.pointerId)
  }

  function gestureContext(pt: Point, drawRole: DrawPointerRole, penOnly: boolean): GestureContext | null {
    const project = useProjectStore.getState().project
    const page = currentPage()
    if (!project || !page) return null
    const camera = cam()
    return {
      screenPt: pt,
      pagePt: screenToPage(camera, pt),
      camera,
      mode: useEditorStore.getState().mode,
      project,
      page,
      penOnly,
      drawRole,
      toScreen: local,
      requestRender: () => renderer.invalidate(),
    }
  }

  // --- pointer events -------------------------------------------------------------------------------

  /** A pointer landed while `gesture` runs. */
  function onExtraPointerDown(e: PointerEvent, pt: Point): void {
    const g = gesture
    switch (g.kind) {
      case 'tool':
        if (onPointerDuringStroke({ pointerType: g.pointerType, startTime: g.startTime }, e) === 'cancel-and-pinch') {
          pointers.set(e.pointerId, { pt, e })
          cancelGestureInProgress(e)
          startPinch()
        } else ignore(e)
        return
      case 'session':
        if (g.session.onExtraPointerDown?.(e)) {
          pointers.set(e.pointerId, { pt, e })
          g.owned.add(e.pointerId)
          return
        }
        break
      case 'pinch':
      case 'consumed':
        pointers.set(e.pointerId, { pt, e })
        return
    }
    // pan / frame drag / unclaimed pointer during a session: a second finger turns it into a pinch
    if (canPinch(e) && pinchablePointers().length >= 1) {
      pointers.set(e.pointerId, { pt, e })
      cancelGestureInProgress(e)
      startPinch()
    } else ignore(e)
  }

  /** `skipBubbles`: replay of a pointerdown a bubble claim released (#22); already tracked. */
  function onPointerDown(e: PointerEvent, skipBubbles = false): void {
    rect = element.getBoundingClientRect()
    const pt = local(e)
    if (e.pointerType === 'pen') markPenSeen()

    // 0. palm guard
    if (isPalm(e)) {
      ignored.add(e.pointerId)
      return
    }
    if (skipBubbles) {
      // replay: tap tracker and pointer capture already set up
    } else if (e.pointerType === 'touch') {
      if (!taps.active) tapStartCamera = cam()
      taps.down(e.pointerId, pt.x, pt.y, e.timeStamp, e.pointerType)
    } else taps.invalidate()
    try {
      element.setPointerCapture(e.pointerId)
    } catch {
      // synthetic events in tests may not be capturable
    }

    // 1. running gesture
    if (gesture.kind !== 'none') {
      onExtraPointerDown(e, pt)
      return
    }
    if (e.pointerType === 'mouse' && e.button === 2) return

    const { mode, selectedFrameId, activeFrameId } = useEditorStore.getState()
    const page = currentPage()
    const project = useProjectStore.getState().project
    if (!page || !project) return
    pointers.set(e.pointerId, { pt, e })

    // 2. explicit pan
    if (spaceHeld || (e.pointerType === 'mouse' && e.button === 1)) {
      cancelCameraAnimation()
      startPan(e, pt, null)
      setCursor('grabbing')
      return
    }

    // 2b. #22 bubbles: drawn on top, so they get first refusal (both modes)
    const bubbleClaim = skipBubbles ? null : claimBubblePointer(e, pt)
    if (bubbleClaim) {
      gesture = { kind: 'bubble', pointerId: e.pointerId, claim: bubbleClaim, down: e }
      return
    }

    const camera = cam()
    const pagePt = screenToPage(camera, pt)
    const penOnly = isPenOnlyActive()
    const active = mode === 'draw' ? page.frames.find((f) => f.id === activeFrameId) : undefined
    const drawRole: DrawPointerRole =
      mode === 'draw' ? classifyDrawPointer(e, { penOnly, onActiveFrame: !!active && rectContains(active.bounds, pagePt), spaceHeld }) : 'navigate'
    if (drawRole === 'ignore') {
      ignore(e)
      return
    }

    // 3. plug-in gesture handlers
    const handlers = gestureHandlers()
    if (handlers.length) {
      const gctx = gestureContext(pt, drawRole, penOnly)
      for (const h of handlers) {
        const session = gctx && h.onPointerDown(e, gctx)
        if (session) {
          gesture = { kind: 'session', session, owned: new Set([e.pointerId]) }
          return
        }
      }
    }

    if (mode === 'layout') {
      // 4a. handles of the selected frame
      const selected = page.frames.find((f) => f.id === selectedFrameId)
      const handle = selected ? hitTestHandle(selected.bounds, camera, pt) : null
      if (selected && handle) {
        gesture = { kind: 'frame', pointerId: e.pointerId, drag: createFrameDrag(project, page.id, selected, handle, pagePt), start: pt, moved: false, slop: 0, frameId: selected.id, t0: e.timeStamp }
        return
      }
      // 4b. frame body
      const hit = hitTestFrame(page.frames, pagePt)
      if (hit) {
        selectFrame(hit.id)
        gesture = { kind: 'frame', pointerId: e.pointerId, drag: createFrameDrag(project, page.id, hit, null, pagePt), start: pt, moved: false, slop: tapSlop(e), frameId: hit.id, t0: e.timeStamp }
        return
      }
      // 4c. empty desk
      cancelCameraAnimation()
      startPan(e, pt, null)
      return
    }

    // 5. Draw Mode
    if (drawRole === 'tool') {
      const tool = isPenEraser(e) ? getTool('eraser') : getTool(useEditorStore.getState().tool)
      const ctx = createToolContext(toolHost)
      if (!ctx) return
      gesture = { kind: 'tool', pointerId: e.pointerId, pointerType: e.pointerType, startTime: e.timeStamp, tool, host: toolHost }
      tool.onPointerDown(e, ctx)
      return
    }
    const other = hitTestFrame(page.frames, pagePt)
    cancelCameraAnimation()
    startPan(e, pt, other && other.id !== activeFrameId ? other.id : null)
  }

  function onPointerMove(e: PointerEvent): void {
    if (e.pointerType === 'touch' && taps.active) {
      const lp = local(e)
      taps.move(e.pointerId, lp.x, lp.y)
    }
    if (ignored.has(e.pointerId)) return
    const p = pointers.get(e.pointerId)
    if (!p) {
      updateHoverCursor(e)
      return
    }
    const pt = local(e)
    p.pt = pt
    p.e = e
    const g = gesture
    switch (g.kind) {
      case 'pinch': {
        const a = pointers.get(g.ids[0])
        const b = pointers.get(g.ids[1])
        if (!a || !b) return
        const mid = { x: (a.pt.x + b.pt.x) / 2, y: (a.pt.y + b.pt.y) / 2 }
        setCamera(pinchCamera(g.startCam, g.startMid, g.startDist, mid, Math.hypot(a.pt.x - b.pt.x, a.pt.y - b.pt.y)))
        return
      }
      case 'pan': {
        if (e.pointerId !== g.pointerId) return
        if (!g.moved && Math.hypot(pt.x - g.start.x, pt.y - g.start.y) < g.slop) return
        g.moved = true
        setCamera(panCamera(cam(), pt.x - g.last.x, pt.y - g.last.y))
        g.last = pt
        return
      }
      case 'frame': {
        if (e.pointerId !== g.pointerId) return
        if (!g.moved && Math.hypot(pt.x - g.start.x, pt.y - g.start.y) < g.slop) return
        g.moved = true
        updateFrameDrag(g.drag, screenToPage(cam(), pt), { cameraScale: cam().scale, disableSnap: e.altKey })
        return
      }
      case 'tool': {
        if (e.pointerId !== g.pointerId) return
        if (isPalm(e)) {
          // contact grew into a palm mid-stroke: drop the stroke
          cancelGestureInProgress(e)
          ignore(e)
          return
        }
        const ctx = createToolContext(g.host)
        if (ctx) g.tool.onPointerMove(e, ctx)
        return
      }
      case 'session':
        if (g.owned.has(e.pointerId)) g.session.onPointerMove(e)
        return
      case 'bubble': {
        // #22: on 'release' route the original pointerdown normally, then this move
        if (e.pointerId !== g.pointerId) return
        if (g.claim.move(e, pt) !== 'release') return
        gesture = { kind: 'none' }
        onPointerDown(g.down, true)
        onPointerMove(e)
        return
      }
    }
  }

  function onPointerUp(e: PointerEvent): void {
    const pt = local(e)
    if (ignored.delete(e.pointerId) || !pointers.has(e.pointerId)) {
      finishTapSession(e, pt)
      return
    }
    pointers.delete(e.pointerId)
    const g = gesture
    switch (g.kind) {
      case 'pinch':
        if (g.ids.includes(e.pointerId)) gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
        break
      case 'consumed':
        if (pointers.size === 0) gesture = { kind: 'none' }
        break
      case 'pan':
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        if (!g.moved) onTap(pt, g.tapFrameId, e)
        else taps.invalidate()
        break
      case 'frame':
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        finishFrameDrag(g.drag)
        if (g.moved) taps.invalidate()
        if (!g.moved && !g.drag.handle && e.timeStamp - g.t0 < 600) onFrameTap(pt, g.frameId, e.timeStamp)
        break
      case 'tool': {
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        taps.invalidate() // a committed stroke/fill is never part of a 2-finger tap
        const ctx = createToolContext(g.host)
        if (ctx) g.tool.onPointerUp(e, ctx)
        else renderer.clearPreview()
        break
      }
      case 'session':
        if (!g.owned.has(e.pointerId)) break
        g.owned.delete(e.pointerId)
        g.session.onPointerUp(e)
        if (g.owned.size === 0) gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
        break
      case 'bubble': // #22
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        taps.invalidate()
        g.claim.up(e, pt)
        break
    }
    if (gesture.kind === 'none') updateHoverCursor(e)
    finishTapSession(e, pt)
  }

  /** Feed the tap tracker; run undo/redo when a 2/3-finger tap completes. */
  function finishTapSession(e: PointerEvent, pt: Point): void {
    if (e.pointerType !== 'touch') return
    const tap = taps.up(e.pointerId, pt.x, pt.y, e.timeStamp)
    if (!tap || !getSettings().tapGestures) return
    if (tapStartCamera) setCamera(tapStartCamera)
    tapStartCamera = null
    if (tap === 'undo') undoAction()
    else redoAction()
  }

  function onPointerCancel(e: PointerEvent): void {
    taps.cancel(e.pointerId)
    if (ignored.delete(e.pointerId)) return
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    const g = gesture
    if ((g.kind === 'pan' || g.kind === 'frame' || g.kind === 'tool' || g.kind === 'bubble') && g.pointerId === e.pointerId) cancelGestureInProgress(e)
    else if (g.kind === 'session' && g.owned.has(e.pointerId)) {
      cancelGestureInProgress(e)
      gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
    } else if (g.kind === 'pinch' && g.ids.includes(e.pointerId)) gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
    else if (g.kind === 'consumed' && pointers.size === 0) gesture = { kind: 'none' }
  }

  // --- taps -------------------------------------------------------------------------------------------

  function onTap(_pt: Point, tapFrameId: string | null, _e: PointerEvent): void {
    const { mode } = useEditorStore.getState()
    if (mode === 'layout') {
      selectFrame(null)
    } else if (tapFrameId) {
      void zoomToFrame(tapFrameId)
    }
  }

  function onFrameTap(pt: Point, frameId: string, time: number): void {
    if (lastTap && lastTap.frameId === frameId && time - lastTap.time < DOUBLE_TAP_MS && Math.hypot(pt.x - lastTap.pt.x, pt.y - lastTap.pt.y) < DOUBLE_TAP_DIST) {
      lastTap = null
      void zoomToFrame(frameId)
      return
    }
    lastTap = { time, pt, frameId }
  }

  // --- hover cursor ---------------------------------------------------------------------------------

  function updateHoverCursor(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return
    if (spaceHeld) return setCursor('grab')
    const page = currentPage()
    const { mode, selectedFrameId, activeFrameId, tool } = useEditorStore.getState()
    if (!page) return setCursor('default')
    const pt = local(e)
    const bubbleCursor = bubbleHoverCursor(pt) // #22
    if (bubbleCursor) return setCursor(bubbleCursor)
    const camera = cam()
    const pagePt = screenToPage(camera, pt)
    for (const h of gestureHandlers()) {
      if (!h.hoverCursor) continue
      const gctx = gestureContext(pt, 'navigate', isPenOnlyActive())
      const c = gctx && h.hoverCursor(gctx)
      if (c) return setCursor(c)
    }
    if (mode === 'layout') {
      const sel = page.frames.find((f) => f.id === selectedFrameId)
      const h = sel ? hitTestHandle(sel.bounds, camera, pt) : null
      if (h) return setCursor(HANDLE_CURSORS[h])
      return setCursor(hitTestFrame(page.frames, pagePt) ? 'move' : 'default')
    }
    const active = page.frames.find((f) => f.id === activeFrameId)
    if (active && rectContains(active.bounds, pagePt)) return setCursor(getTool(tool).cursor ?? 'crosshair')
    setCursor(hitTestFrame(page.frames, pagePt) ? 'pointer' : 'default')
  }

  // --- wheel & keys -------------------------------------------------------------------------------

  function onWheel(e: WheelEvent): void {
    e.preventDefault()
    rect = element.getBoundingClientRect()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
    const k = e.ctrlKey ? 0.01 : 0.0015
    const factor = Math.exp(-e.deltaY * unit * k)
    setCamera(zoomCameraAt(cam(), local(e), factor))
  }

  const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

  function onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Space' && !isTyping(e.target)) {
      e.preventDefault()
      if (!spaceHeld) {
        spaceHeld = true
        setCursor('grab')
      }
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space') {
      spaceHeld = false
      setCursor('default')
    }
  }

  function onBlur(): void {
    spaceHeld = false
  }

  const onResize = () => {
    rect = element.getBoundingClientRect()
  }

  // --- hook: sketch placement (#17). Capture-phase listeners; claims pointers on the active frame while
  // its sketch is unlocked, before this router sees them. ---
  const detachSketchPlacement = attachSketchPlacement({ element })

  element.addEventListener('pointerdown', onPointerDown)
  element.addEventListener('pointermove', onPointerMove)
  element.addEventListener('pointerup', onPointerUp)
  element.addEventListener('pointercancel', onPointerCancel)
  element.addEventListener('wheel', onWheel, { passive: false })
  element.addEventListener('contextmenu', preventDefault)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  window.addEventListener('resize', onResize)

  return () => {
    cancelGestureInProgress(null)
    detachSketchPlacement()
    element.removeEventListener('pointerdown', onPointerDown)
    element.removeEventListener('pointermove', onPointerMove)
    element.removeEventListener('pointerup', onPointerUp)
    element.removeEventListener('pointercancel', onPointerCancel)
    element.removeEventListener('wheel', onWheel)
    element.removeEventListener('contextmenu', preventDefault)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('resize', onResize)
  }
}

function preventDefault(e: Event): void {
  e.preventDefault()
}

const HANDLE_CURSORS = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
} as const
