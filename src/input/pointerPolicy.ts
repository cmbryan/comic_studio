/**
 * Pointer policy (SPEC §5.5, #12/#15): which pointers draw, which navigate, which are ignored, and
 * multi-finger tap detection. PURE: decisions take plain pointer data (`PointerSample`, which a DOM
 * PointerEvent satisfies structurally) plus explicit context, so they are unit-testable with
 * synthetic data. PointerRouter owns the event plumbing and consults only this file.
 *
 * Modes:
 * - Pen Only (auto-on once a pen has been seen, or forced in Settings): pen (and mouse) use the
 *   active tool; 1 finger pans, 2 fingers pan + pinch; finger tap selects.
 * - Finger / passive stylus: 1 finger draws; 2 fingers pinch. A stroke that started less than
 *   STROKE_CANCEL_WINDOW_MS before the second touch landed is cancelled (discarded, no undo step);
 *   later touches while a stroke runs are ignored (palm guard).
 * - Both: touches with a contact larger than PALM_CONTACT_PX are ignored. Pen eraser end / barrel
 *   button → eraser for that stroke.
 */

/** Pointer fields the policy looks at (a PointerEvent satisfies this). */
export interface PointerSample {
  pointerId: number
  pointerType: string
  button: number
  buttons: number
  /** Contact geometry, CSS px (1 for mouse / most pens). */
  width: number
  height: number
  pressure: number
  /** ms, same clock for all events (Event.timeStamp). */
  timeStamp: number
}

/** Touch contact width/height (CSS px) above which a touch is treated as a palm and ignored. */
export const PALM_CONTACT_PX = 46
/** A finger-mode stroke younger than this when a second touch lands is cancelled (pinch wins). */
export const STROKE_CANCEL_WINDOW_MS = 80
/** Multi-finger tap: first finger down → last finger up within this. */
export const TAP_GESTURE_MAX_MS = 250
/** Multi-finger tap: no finger may move further than this (CSS px). */
export const TAP_GESTURE_SLOP_PX = 14
/** Pressure used for pens that report 0 (some report 0 on the first event). */
export const DEFAULT_PEN_PRESSURE = 0.5

export type DrawPointerRole = 'tool' | 'navigate' | 'ignore'

export interface DrawPointerInfo {
  /** Pen Only mode in effect. */
  penOnly: boolean
  /** Pointer landed inside the active frame's bounds. */
  onActiveFrame: boolean
  /** Space is held (desktop pan). */
  spaceHeld: boolean
}

export function isPalm(p: Pick<PointerSample, 'pointerType' | 'width' | 'height'>): boolean {
  return p.pointerType === 'touch' && (p.width > PALM_CONTACT_PX || p.height > PALM_CONTACT_PX)
}

/**
 * Pen eraser end (button 5 / buttons bit 32) or barrel button (button 2 / buttons bit 2) → the
 * stroke uses the eraser regardless of the active tool.
 */
export function isPenEraser(p: Pick<PointerSample, 'pointerType' | 'button' | 'buttons'>): boolean {
  if (p.pointerType !== 'pen') return false
  return p.button === 5 || p.button === 2 || (p.buttons & 32) !== 0 || (p.buttons & 2) !== 0
}

/**
 * Role of a new single pointer in Draw Mode (no other gesture running). Palms are 'ignore'.
 * Pen Only: touches navigate (pan / tap to select). Finger mode: touches on the active frame draw.
 */
export function classifyDrawPointer(p: PointerSample, info: DrawPointerInfo): DrawPointerRole {
  if (p.pointerType === 'mouse' && p.button !== 0) return p.button === 1 ? 'navigate' : 'ignore'
  if (isPalm(p)) return 'ignore'
  if (info.spaceHeld) return 'navigate'
  if (p.pointerType === 'touch' && info.penOnly) return 'navigate'
  return info.onActiveFrame ? 'tool' : 'navigate'
}

/** What to do with a new pointer that lands while a tool stroke is in progress. */
export type SecondPointerDecision = 'cancel-and-pinch' | 'ignore'

/**
 * A pointer arrived while a tool gesture runs. Only a finger-mode touch stroke younger than
 * STROKE_CANCEL_WINDOW_MS yields to a second (non-palm) touch; everything else is ignored, so pen
 * strokes are never interrupted by resting fingers and established finger strokes survive palms.
 */
export function onPointerDuringStroke(stroke: { pointerType: string; startTime: number }, next: PointerSample): SecondPointerDecision {
  if (stroke.pointerType !== 'touch' || next.pointerType !== 'touch' || isPalm(next)) return 'ignore'
  return next.timeStamp - stroke.startTime < STROKE_CANCEL_WINDOW_MS ? 'cancel-and-pinch' : 'ignore'
}

/** Pointers that can take part in a two-finger pinch/pan. */
export function canPinch(p: Pick<PointerSample, 'pointerType' | 'width' | 'height'>): boolean {
  return p.pointerType === 'touch' && !isPalm(p)
}

/** Movement (CSS px) below which a press counts as a tap rather than a drag. */
export function tapSlop(p: Pick<PointerSample, 'pointerType'>): number {
  return p.pointerType === 'mouse' ? 4 : 10
}

/** Ink pressure: real for pens, simulated from velocity (perfect-freehand) for touch / mouse. */
export function inkPressure(p: Pick<PointerSample, 'pointerType' | 'pressure'>): { pressure: number; simulated: boolean } {
  if (p.pointerType === 'pen') return { pressure: p.pressure > 0 ? p.pressure : DEFAULT_PEN_PRESSURE, simulated: false }
  return { pressure: DEFAULT_PEN_PRESSURE, simulated: true }
}

// --- multi-finger tap gestures (#15) ---------------------------------------------------------------

export type TapGesture = 'undo' | 'redo'

interface Contact {
  x0: number
  y0: number
}

/**
 * Tracks one multi-touch "session" (first touch down → all touches up) and recognises 2-finger
 * (undo) and 3-finger (redo) taps: every finger stays within TAP_GESTURE_SLOP_PX, the whole session
 * lasts < TAP_GESTURE_MAX_MS, no tool stroke was committed and no other pointer type took part.
 * A pinch that never moved beyond the slop therefore still counts as a tap; a real pinch never does.
 */
export class TapGestureTracker {
  private contacts = new Map<number, Contact>()
  private maxCount = 0
  private start = 0
  private invalid = false

  get active(): boolean {
    return this.contacts.size > 0
  }

  /** Number of fingers down at once so far in this session. */
  get fingers(): number {
    return this.maxCount
  }

  down(id: number, x: number, y: number, t: number, pointerType: string): void {
    if (this.contacts.size === 0) {
      this.maxCount = 0
      this.start = t
      this.invalid = false
    }
    if (pointerType !== 'touch') this.invalid = true
    this.contacts.set(id, { x0: x, y0: y })
    this.maxCount = Math.max(this.maxCount, this.contacts.size)
  }

  move(id: number, x: number, y: number): void {
    const c = this.contacts.get(id)
    if (c && Math.hypot(x - c.x0, y - c.y0) > TAP_GESTURE_SLOP_PX) this.invalid = true
  }

  /** Something other than a tap happened (a stroke was committed, a drag started...). */
  invalidate(): void {
    if (this.contacts.size) this.invalid = true
  }

  /** Pointer lifted (or cancelled). Returns the recognised gesture when the session ends. */
  up(id: number, x: number, y: number, t: number): TapGesture | null {
    if (!this.contacts.has(id)) return null
    this.move(id, x, y)
    this.contacts.delete(id)
    if (this.contacts.size > 0) return null
    if (this.invalid || t - this.start >= TAP_GESTURE_MAX_MS) return null
    return this.maxCount === 2 ? 'undo' : this.maxCount === 3 ? 'redo' : null
  }

  /** Pointer cancelled by the browser: the session can no longer be a tap. */
  cancel(id: number): void {
    if (!this.contacts.has(id)) return
    this.invalid = true
    this.contacts.delete(id)
  }
}
