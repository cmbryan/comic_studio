import { describe, expect, it } from 'vitest'
import { lineStroke } from '../fill/testShapes'
import type { InkStroke } from '../schema'
import { hitTestStroke, pointInPolygon, strokeBounds, strokeGeometry, strokeOutline, strokesHitBySegment } from './geometry'

const horiz = (sizePreset: InkStroke['sizePreset'] = 'medium') => lineStroke({ x: 0, y: 0 }, { x: 100, y: 0 }, sizePreset)

describe('stroke geometry', () => {
  it('outline width follows INK_WIDTHS at pressure 0.5', () => {
    for (const [preset, w] of [['fine', 4], ['medium', 8], ['thick', 16]] as const) {
      const b = strokeBounds(horiz(preset))
      expect(b.height).toBeCloseTo(w, 0)
      expect(b.x).toBeCloseTo(-w / 2, 0) // round cap
      expect(b.x + b.width).toBeCloseTo(100 + w / 2, 0)
    }
  })

  it('is memoized per stroke object', () => {
    const s = horiz()
    expect(strokeGeometry(s)).toBe(strokeGeometry(s))
    expect(strokeOutline(s).length).toBe(strokeGeometry(s).outline.length / 2)
  })

  it('handles empty and single-point strokes', () => {
    const empty: InkStroke = { ...horiz(), points: [] }
    expect(strokeGeometry(empty).outline.length).toBe(0)
    const dot: InkStroke = { ...horiz(), points: [{ x: 10, y: 10, pressure: 0.5 }] }
    const g = strokeGeometry(dot)
    expect(g.outline.length).toBeGreaterThan(6)
    expect(pointInPolygon(g.outline, 10.5, 10.5)).toBe(true)
  })

  it('simulated pressure changes the outline', () => {
    const real = horiz()
    const sim: InkStroke = { ...real, simulatedPressure: true }
    expect(strokeGeometry(sim).outline).not.toEqual(strokeGeometry(real).outline)
  })
})

describe('pointInPolygon (non-zero)', () => {
  it('counts self-overlapping loops as inside', () => {
    // Square traversed twice in the same direction → winding 2 → inside.
    const sq = [0, 0, 10, 0, 10, 10, 0, 10]
    const twice = new Float64Array([...sq, ...sq])
    expect(pointInPolygon(twice, 5, 5)).toBe(true)
    expect(pointInPolygon(twice, 15, 5)).toBe(false)
  })
})

describe('hit testing', () => {
  const s = horiz() // ink covers y ∈ [-4, 4]
  it('hits on the ink and within tolerance only', () => {
    expect(hitTestStroke(s, { x: 50, y: 0 }, 0)).toBe(true)
    expect(hitTestStroke(s, { x: 50, y: 3.5 }, 0)).toBe(true)
    expect(hitTestStroke(s, { x: 50, y: 7 }, 2)).toBe(false)
    expect(hitTestStroke(s, { x: 50, y: 7 }, 3.5)).toBe(true)
    expect(hitTestStroke(s, { x: -6, y: 0 }, 1)).toBe(false)
    expect(hitTestStroke(s, { x: -6, y: 0 }, 2.5)).toBe(true)
  })

  it('segment hit detects a fast drag crossing the stroke', () => {
    const other = lineStroke({ x: 0, y: 50 }, { x: 100, y: 50 })
    const ids = strokesHitBySegment([s, other], { x: 50, y: -30 }, { x: 50, y: 30 }, 1)
    expect(ids).toEqual([s.id])
    expect(strokesHitBySegment([s, other], { x: 20, y: -30 }, { x: 80, y: 80 }, 1)).toEqual([s.id, other.id])
    expect(strokesHitBySegment([s, other], { x: 20, y: 20 }, { x: 80, y: 30 }, 1)).toEqual([])
  })
})
