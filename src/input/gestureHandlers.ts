/**
 * Gesture handler plug-ins for PointerRouter (bubbles, sketch placement, ...).
 *
 * On every pointerdown that is not part of a running gesture, PointerRouter asks the registered
 * handlers IN PRIORITY ORDER (highest first) before its own Layout/Draw routing. The first handler
 * that returns a session owns that pointer until it lifts:
 *
 *   registerGestureHandler({
 *     id: 'bubble-drag',
 *     priority: 100,
 *     onPointerDown(e, ctx) {
 *       const hit = hitBubble(ctx.page, ctx.pagePt)
 *       if (!hit) return null              // not mine → next handler / default routing
 *       return { onPointerMove(e) {...}, onPointerUp(e) {...}, onCancel() {...} }
 *     },
 *     hoverCursor: (ctx) => (hitBubble(ctx.page, ctx.pagePt) ? 'move' : undefined),
 *   })
 *
 * Ordering relative to the router's own stages:
 *   palm guard / ignored pointers → running gesture (pinch, tool stroke, session extra pointers)
 *   → Space / middle-mouse pan → GESTURE HANDLERS → Layout Mode frames → Draw Mode tools / pan.
 * `ctx.drawRole` tells a handler what the router would do by default in Draw Mode (e.g. a sketch
 * placement handler may claim 'tool' pointers only; a bubble handler may claim any pointer).
 *
 * Multi-touch: a second pointer during a session is offered to `onExtraPointerDown`; return true to
 * own it too (it then receives move/up as well, e.g. pinch-scale a sketch). Otherwise a pinch-capable
 * touch cancels the session (`onCancel`) and starts a camera pinch, like frame drags.
 * Undo: use projectStore beginGesture/updateGesture/endGesture (one step per drag) or commit().
 */
import type { Camera } from '../core/geometry'
import type { ComicPage, ComicProject, Point } from '../core/schema'
import type { EditorMode } from '../ui/store/editorStore'
import type { DrawPointerRole } from './pointerPolicy'

export interface GestureContext {
  /** Canvas-relative CSS px. */
  screenPt: Point
  pagePt: Point
  camera: Camera
  mode: EditorMode
  project: ComicProject
  page: ComicPage
  /** Pen Only mode in effect. */
  penOnly: boolean
  /** What Draw Mode routing would do with this pointer ('navigate' in Layout Mode). */
  drawRole: DrawPointerRole
  /** Canvas-relative CSS px of any event (same mapping as screenPt). */
  toScreen(e: { clientX: number; clientY: number }): Point
  /** Ask the scene canvas to redraw (store changes already trigger it). */
  requestRender(): void
}

export interface GestureSession {
  /** Another pointer landed while this session runs. Return true to own it. */
  onExtraPointerDown?(e: PointerEvent): boolean
  onPointerMove(e: PointerEvent): void
  /** Called for every owned pointer; the session ends when all owned pointers are up. */
  onPointerUp(e: PointerEvent): void
  /** Gesture aborted (pointercancel, pinch took over, router detached): revert. */
  onCancel(): void
}

export interface GestureHandler {
  id: string
  /** Higher runs first. Default 0. */
  priority?: number
  onPointerDown(e: PointerEvent, ctx: GestureContext): GestureSession | null
  /** Mouse hover cursor when no gesture runs; undefined = no opinion. */
  hoverCursor?(ctx: GestureContext): string | undefined
}

let handlers: GestureHandler[] = []

/** Register (or replace, by id) a handler. Returns an unregister function. */
export function registerGestureHandler(h: GestureHandler): () => void {
  handlers = [...handlers.filter((x) => x.id !== h.id), h].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  return () => {
    handlers = handlers.filter((x) => x !== h)
  }
}

/** Handlers in consultation order. */
export function gestureHandlers(): readonly GestureHandler[] {
  return handlers
}
