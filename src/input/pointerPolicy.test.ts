import { describe, expect, it } from 'vitest'
import {
  canPinch,
  classifyDrawPointer,
  inkPressure,
  isPalm,
  isPenEraser,
  onPointerDuringStroke,
  PALM_CONTACT_PX,
  STROKE_CANCEL_WINDOW_MS,
  TAP_GESTURE_MAX_MS,
  TAP_GESTURE_SLOP_PX,
  TapGestureTracker,
  type PointerSample,
} from './pointerPolicy'
import { resolvePenOnly } from '../ui/settings'

const sample = (o: Partial<PointerSample> = {}): PointerSample => ({
  pointerId: 1,
  pointerType: 'touch',
  button: 0,
  buttons: 1,
  width: 20,
  height: 20,
  pressure: 0.5,
  timeStamp: 1000,
  ...o,
})
const finger = (o: Partial<PointerSample> = {}) => sample({ pointerType: 'touch', ...o })
const pen = (o: Partial<PointerSample> = {}) => sample({ pointerType: 'pen', width: 1, height: 1, ...o })
const mouse = (o: Partial<PointerSample> = {}) => sample({ pointerType: 'mouse', width: 1, height: 1, ...o })

const FINGER_MODE = { penOnly: false, onActiveFrame: true, spaceHeld: false }
const PEN_ONLY = { penOnly: true, onActiveFrame: true, spaceHeld: false }

describe('resolvePenOnly (auto-detect)', () => {
  it('auto follows pen detection; on/off override it', () => {
    expect(resolvePenOnly('auto', false)).toBe(false)
    expect(resolvePenOnly('auto', true)).toBe(true)
    expect(resolvePenOnly('on', false)).toBe(true)
    expect(resolvePenOnly('off', true)).toBe(false)
  })
})

describe('palm guard', () => {
  it('ignores touches with a large contact in either axis', () => {
    expect(isPalm(finger({ width: PALM_CONTACT_PX + 1 }))).toBe(true)
    expect(isPalm(finger({ height: PALM_CONTACT_PX + 10 }))).toBe(true)
    expect(isPalm(finger({ width: 30, height: 30 }))).toBe(false)
    expect(isPalm(pen({ width: 100, height: 100 }))).toBe(false) // only touches
    expect(classifyDrawPointer(finger({ width: 80, height: 60 }), FINGER_MODE)).toBe('ignore')
    expect(canPinch(finger({ width: 80 }))).toBe(false)
    expect(canPinch(finger())).toBe(true)
    expect(canPinch(pen())).toBe(false)
  })
})

describe('classifyDrawPointer', () => {
  it('finger mode: a finger on the active frame draws, elsewhere navigates', () => {
    expect(classifyDrawPointer(finger(), FINGER_MODE)).toBe('tool')
    expect(classifyDrawPointer(finger(), { ...FINGER_MODE, onActiveFrame: false })).toBe('navigate')
  })
  it('pen only: fingers navigate, pen and mouse draw', () => {
    expect(classifyDrawPointer(finger(), PEN_ONLY)).toBe('navigate')
    expect(classifyDrawPointer(pen(), PEN_ONLY)).toBe('tool')
    expect(classifyDrawPointer(mouse(), PEN_ONLY)).toBe('tool')
    expect(classifyDrawPointer(pen(), { ...PEN_ONLY, onActiveFrame: false })).toBe('navigate')
  })
  it('mouse buttons and space', () => {
    expect(classifyDrawPointer(mouse({ button: 1 }), FINGER_MODE)).toBe('navigate')
    expect(classifyDrawPointer(mouse({ button: 2 }), FINGER_MODE)).toBe('ignore')
    expect(classifyDrawPointer(mouse(), { ...FINGER_MODE, spaceHeld: true })).toBe('navigate')
  })
})

describe('pen eraser end / barrel button', () => {
  it('detects eraser button 5 / buttons 32 and barrel button 2 on pens only', () => {
    expect(isPenEraser(pen({ button: 5, buttons: 32 }))).toBe(true)
    expect(isPenEraser(pen({ button: -1, buttons: 32 }))).toBe(true)
    expect(isPenEraser(pen({ button: 2, buttons: 2 }))).toBe(true)
    expect(isPenEraser(pen({ button: 0, buttons: 1 }))).toBe(false)
    expect(isPenEraser(mouse({ button: 2, buttons: 2 }))).toBe(false)
  })
})

describe('second pointer during a stroke (80ms cancel window)', () => {
  const stroke = { pointerType: 'touch', startTime: 1000 }
  it('cancels a young finger stroke so the pinch wins', () => {
    expect(onPointerDuringStroke(stroke, finger({ timeStamp: 1000 + STROKE_CANCEL_WINDOW_MS - 1 }))).toBe('cancel-and-pinch')
  })
  it('ignores touches after the window (palm guard: ignore new touches mid-stroke)', () => {
    expect(onPointerDuringStroke(stroke, finger({ timeStamp: 1000 + STROKE_CANCEL_WINDOW_MS }))).toBe('ignore')
  })
  it('never interrupts pen or mouse strokes, and palms never cancel', () => {
    expect(onPointerDuringStroke({ pointerType: 'pen', startTime: 1000 }, finger({ timeStamp: 1010 }))).toBe('ignore')
    expect(onPointerDuringStroke({ pointerType: 'mouse', startTime: 1000 }, finger({ timeStamp: 1010 }))).toBe('ignore')
    expect(onPointerDuringStroke(stroke, finger({ timeStamp: 1010, width: 90 }))).toBe('ignore')
  })
})

describe('inkPressure', () => {
  it('uses real pressure for pens, simulated otherwise', () => {
    expect(inkPressure(pen({ pressure: 0.8 }))).toEqual({ pressure: 0.8, simulated: false })
    expect(inkPressure(pen({ pressure: 0 })).simulated).toBe(false)
    expect(inkPressure(pen({ pressure: 0 })).pressure).toBeGreaterThan(0)
    expect(inkPressure(finger({ pressure: 1 })).simulated).toBe(true)
    expect(inkPressure(mouse()).simulated).toBe(true)
  })
})

describe('TapGestureTracker', () => {
  function tap(n: number, opts: { duration?: number; move?: number; type?: string } = {}) {
    const t = new TapGestureTracker()
    const d = opts.duration ?? 120
    for (let i = 0; i < n; i++) t.down(i, 100 + i * 50, 100, 1000 + i * 10, opts.type ?? 'touch')
    for (let i = 0; i < n; i++) t.move(i, 100 + i * 50 + (opts.move ?? 2), 100)
    let r = null
    for (let i = 0; i < n; i++) r = t.up(i, 100 + i * 50 + (opts.move ?? 2), 100, 1000 + d + i * 5) ?? r
    return r
  }

  it('2 fingers = undo, 3 fingers = redo', () => {
    expect(tap(2)).toBe('undo')
    expect(tap(3)).toBe('redo')
  })
  it('1 or 4 fingers do nothing', () => {
    expect(tap(1)).toBeNull()
    expect(tap(4)).toBeNull()
  })
  it('a pinch that moves is not a tap', () => {
    expect(tap(2, { move: TAP_GESTURE_SLOP_PX + 1 })).toBeNull()
  })
  it('a slow press is not a tap', () => {
    expect(tap(2, { duration: TAP_GESTURE_MAX_MS })).toBeNull()
  })
  it('non-touch pointers spoil the session', () => {
    expect(tap(2, { type: 'pen' })).toBeNull()
  })
  it('a committed stroke in the session spoils it', () => {
    const t = new TapGestureTracker()
    t.down(1, 0, 0, 0, 'touch')
    t.down(2, 50, 0, 100, 'touch')
    t.invalidate()
    t.up(1, 0, 0, 150)
    expect(t.up(2, 50, 0, 160)).toBeNull()
  })
  it('cancelled pointers spoil the session; a new session starts fresh', () => {
    const t = new TapGestureTracker()
    t.down(1, 0, 0, 0, 'touch')
    t.down(2, 50, 0, 10, 'touch')
    t.cancel(1)
    expect(t.up(2, 50, 0, 50)).toBeNull()
    expect(t.active).toBe(false)
    t.down(3, 0, 0, 1000, 'touch')
    t.down(4, 50, 0, 1005, 'touch')
    t.up(3, 0, 0, 1100)
    expect(t.up(4, 50, 0, 1110)).toBe('undo')
  })
  it('fingers landing one after another still count as one session', () => {
    const t = new TapGestureTracker()
    t.down(1, 0, 0, 0, 'touch')
    t.down(2, 50, 0, 40, 'touch')
    t.up(1, 0, 0, 90)
    t.down(3, 90, 0, 100, 'touch')
    t.up(2, 50, 0, 150)
    expect(t.fingers).toBe(2)
    expect(t.up(3, 90, 0, 200)).toBe('undo')
  })
})
