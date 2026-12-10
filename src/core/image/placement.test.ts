import { describe, expect, it } from 'vitest'
import { defaultSketchTransform, visibleContentRect } from './placement'

describe('defaultSketchTransform', () => {
  it('covers the frame, centered, at content scale 1', () => {
    const frame = { bounds: { x: 300, y: 400, width: 1200, height: 600 }, content: { offsetX: 0, offsetY: 0, scale: 1 } }
    const t = defaultSketchTransform(frame, 400, 400)
    expect(t).toEqual({ x: 0, y: -300, scale: 3, rotationDeg: 0 })
  })
  it('accounts for content offset and scale (visible content area)', () => {
    const frame = { bounds: { x: 0, y: 0, width: 1000, height: 500 }, content: { offsetX: -200, offsetY: 100, scale: 2 } }
    expect(visibleContentRect(frame)).toEqual({ x: 100, y: -50, width: 500, height: 250 })
    const t = defaultSketchTransform(frame, 1000, 500)
    expect(t.scale).toBeCloseTo(0.5)
    expect(t.x).toBeCloseTo(100)
    expect(t.y).toBeCloseTo(-50)
  })
})
