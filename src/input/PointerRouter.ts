/**
 * PointerRouter: the ONE place canvas input is routed. Attach it to the element that hosts the
 * scene + preview canvases.
 *
 * Routing (first match wins, decided at pointerdown):
 *  1. A second pinch-capable pointer (pointerPolicy.canPinch) → two-finger pinch/pan. Any
 *     single-pointer gesture in progress is cancelled (frame drag reverted, tool onPointerCancel),
 *     except pen tool strokes (pointerPolicy.secondPointerCancelsTool).
 *  2. Space held / middle mouse → pan.
 *  3. Layout Mode: handle of the selected frame → resize; frame → select + move (tap = select,
 *     double-tap = Zoom to Frame); empty desk → pan (tap = deselect).
 *  4. Draw Mode: pointerPolicy.classifyDrawPointer → 'tool' goes to the active DrawTool
 *     (src/input/tools.ts); 'navigate' pans (tap on another frame = switch active frame).
 * Mouse wheel zooms about the cursor (with or without ctrl).
 *
 * Frame drags and pans write stores directly (no React); the renderer redraws on rAF.
 */
import { hitTestFrame, panCamera, pinchCamera, rectContains, screenToPage, zoomCameraAt, type Camera } from '../core/geometry'
import type { Point } from '../core/schema'
import { hitTestHandle } from '../render/overlay'
import type { SceneRenderer } from '../render/SceneRenderer'
import { currentPage, selectFrame, zoomToFrame } from '../ui/store/actions'
import { cancelCameraAnimation, setCamera } from '../ui/store/camera'
import { useEditorStore } from '../ui/store/editorStore'
import { useProjectStore } from '../ui/store/projectStore'
import { cancelFrameDrag, createFrameDrag, finishFrameDrag, updateFrameDrag, type FrameDrag } from './frameGestures'
import { canPinch, classifyDrawPointer, secondPointerCancelsTool, tapSlop } from './pointerPolicy'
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
  | { kind: 'tool'; pointerId: number; pointerType: string; tool: DrawTool; host: ToolContextHost }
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
  const pointers = new Map<number, { pt: Point; e: PointerEvent }>()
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
  }

  const local = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  const setCursor = (c: string) => {
    if (element.style.cursor !== c) element.style.cursor = c
  }

  // --- gesture lifecycle --------------------------------------------------------------------------

  function cancelGestureInProgress(e: PointerEvent): void {
    const g = gesture
    if (g.kind === 'frame') cancelFrameDrag(g.drag)
    if (g.kind === 'bubble') g.claim.cancel() // #22
    if (g.kind === 'tool') {
      const ctx = createToolContext(g.host)
      if (ctx) g.tool.onPointerCancel(e, ctx)
      else renderer.clearPreview()
    }
    gesture = { kind: 'none' }
  }

  function startPinch(): void {
    const touches = [...pointers.entries()].filter(([, p]) => canPinch(p.e)).slice(0, 2)
    if (touches.length < 2) return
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

  // --- pointer events -------------------------------------------------------------------------------

  function onPointerDown(e: PointerEvent, skipBubbles = false): void {
    rect = element.getBoundingClientRect()
    const pt = local(e)
    pointers.set(e.pointerId, { pt, e })
    try {
      element.setPointerCapture(e.pointerId)
    } catch {
      // synthetic events in tests may not be capturable
    }

    // 1. multi-touch → pinch
    if (pointers.size >= 2 && canPinch(e)) {
      if (gesture.kind === 'tool' && !secondPointerCancelsTool(gesture.pointerType, e)) return
      if (gesture.kind === 'pinch' || gesture.kind === 'consumed') return
      cancelGestureInProgress(e)
      startPinch()
      return
    }
    if (gesture.kind !== 'none') return
    if (e.pointerType === 'mouse' && e.button === 2) return

    const { mode, selectedFrameId, activeFrameId } = useEditorStore.getState()
    const page = currentPage()
    const project = useProjectStore.getState().project
    if (!page || !project) return

    // 2. explicit pan
    if (spaceHeld || (e.pointerType === 'mouse' && e.button === 1)) {
      cancelCameraAnimation()
      startPan(e, pt, null)
      setCursor('grabbing')
      return
    }

    // --- #22 bubbles: drawn on top, so they get first refusal (both modes) -----------------------
    const bubbleClaim = skipBubbles ? null : claimBubblePointer(e, pt)
    if (bubbleClaim) {
      gesture = { kind: 'bubble', pointerId: e.pointerId, claim: bubbleClaim, down: e }
      return
    }
    // --- end #22 ---------------------------------------------------------------------------------

    const camera = cam()
    const pagePt = screenToPage(camera, pt)

    if (mode === 'layout') {
      // 3a. handles of the selected frame
      const selected = page.frames.find((f) => f.id === selectedFrameId)
      const handle = selected ? hitTestHandle(selected.bounds, camera, pt) : null
      if (selected && handle) {
        gesture = { kind: 'frame', pointerId: e.pointerId, drag: createFrameDrag(project, page.id, selected, handle, pagePt), start: pt, moved: false, slop: 0, frameId: selected.id, t0: e.timeStamp }
        return
      }
      // 3b. frame body
      const hit = hitTestFrame(page.frames, pagePt)
      if (hit) {
        selectFrame(hit.id)
        gesture = { kind: 'frame', pointerId: e.pointerId, drag: createFrameDrag(project, page.id, hit, null, pagePt), start: pt, moved: false, slop: tapSlop(e), frameId: hit.id, t0: e.timeStamp }
        return
      }
      // 3c. empty desk
      cancelCameraAnimation()
      startPan(e, pt, null)
      return
    }

    // 4. Draw Mode
    const active = page.frames.find((f) => f.id === activeFrameId)
    const role = classifyDrawPointer(e, { onActiveFrame: !!active && rectContains(active.bounds, pagePt), spaceHeld })
    if (role === 'ignore') return
    if (role === 'tool') {
      const tool = getTool(useEditorStore.getState().tool)
      const ctx = createToolContext(toolHost)
      if (!ctx) return
      gesture = { kind: 'tool', pointerId: e.pointerId, pointerType: e.pointerType, tool, host: toolHost }
      tool.onPointerDown(e, ctx)
      return
    }
    const other = hitTestFrame(page.frames, pagePt)
    cancelCameraAnimation()
    startPan(e, pt, other && other.id !== activeFrameId ? other.id : null)
  }

  function onPointerMove(e: PointerEvent): void {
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
        const ctx = createToolContext(g.host)
        if (ctx) g.tool.onPointerMove(e, ctx)
        return
      }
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
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    const g = gesture
    const pt = local(e)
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
        break
      case 'frame':
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        finishFrameDrag(g.drag)
        if (!g.moved && !g.drag.handle && e.timeStamp - g.t0 < 600) onFrameTap(pt, g.frameId, e.timeStamp)
        break
      case 'tool': {
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        const ctx = createToolContext(g.host)
        if (ctx) g.tool.onPointerUp(e, ctx)
        else renderer.clearPreview()
        break
      }
      case 'bubble': // #22
        if (e.pointerId !== g.pointerId) break
        gesture = { kind: 'none' }
        g.claim.up(e, pt)
        break
    }
    if (gesture.kind === 'none') updateHoverCursor(e)
  }

  function onPointerCancel(e: PointerEvent): void {
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    const g = gesture
    if ((g.kind === 'pan' || g.kind === 'frame' || g.kind === 'tool' || g.kind === 'bubble') && g.pointerId === e.pointerId) cancelGestureInProgress(e)
    else if (g.kind === 'pinch' && g.ids.includes(e.pointerId)) gesture = pointers.size ? { kind: 'consumed' } : { kind: 'none' }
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
    if (gesture.kind === 'frame') cancelFrameDrag(gesture.drag)
    detachSketchPlacement()
    if (gesture.kind === 'bubble') gesture.claim.cancel() // #22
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
