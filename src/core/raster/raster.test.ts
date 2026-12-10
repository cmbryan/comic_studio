import { describe, expect, it } from 'vitest'
import { closeMask, createMask, drawPolyline, fillPolygon, type Mask } from './index'

const ID = { a: 1, tx: 0, ty: 0 }
const count = (m: Mask) => m.data.reduce((s, v) => s + v, 0)

describe('fillPolygon', () => {
  it('fills pixel centers inside an axis-aligned rect exactly', () => {
    const m = createMask(20, 20)
    fillPolygon(m, new Float64Array([2, 3, 12, 3, 12, 8, 2, 8]), ID)
    expect(count(m)).toBe(10 * 5)
    expect(m.data[3 * 20 + 2]).toBe(1)
    expect(m.data[8 * 20 + 2]).toBe(0)
  })

  it('uses non-zero winding (overlapping same-direction loops stay filled)', () => {
    const m = createMask(20, 20)
    // Two overlapping squares in one polygon, same orientation: overlap has winding 2.
    fillPolygon(m, new Float64Array([0, 0, 10, 0, 10, 10, 0, 10, 0, 0, 5, 5, 15, 5, 15, 15, 5, 15, 5, 5]), ID)
    expect(m.data[7 * 20 + 7]).toBe(1) // overlap
    expect(m.data[2 * 20 + 2]).toBe(1)
    expect(m.data[12 * 20 + 12]).toBe(1)
  })

  it('applies the affine and clips to the mask', () => {
    const m = createMask(10, 10)
    fillPolygon(m, new Float64Array([-10, -10, 10, -10, 10, 10, -10, 10]), { a: 2, tx: 5, ty: 5 })
    expect(count(m)).toBe(100)
  })
})

describe('drawPolyline', () => {
  it('draws an 8-connected line', () => {
    const m = createMask(10, 10)
    drawPolyline(m, new Float64Array([0.5, 0.5, 9.5, 9.5]), ID)
    expect(count(m)).toBe(10)
    for (let k = 0; k < 10; k++) expect(m.data[k * 10 + k]).toBe(1)
  })
})

describe('closeMask', () => {
  it('bridges gaps ≤ 2r, keeps larger ones, does not grow from the edge', () => {
    const m = createMask(40, 21)
    for (let x = 0; x < 40; x++) if (x < 10 || (x >= 14 && x < 24) || x >= 29) m.data[10 * 40 + x] = 1
    // gaps: x 10..13 (4px) and 24..28 (5px)
    const c = closeMask(m, 2)
    expect(c.data[10 * 40 + 12]).toBe(1)
    expect(c.data[10 * 40 + 26]).toBe(0)
    expect(c.data[0]).toBe(0) // corner stays clear
    expect(c.data[7 * 40 + 20]).toBe(0) // no growth beside the line
  })

  it('closes a gap between ink and the raster edge', () => {
    const m = createMask(20, 20)
    for (let y = 0; y < 20; y++) m.data[y * 20 + 3] = 1 // vertical line, 3px from left edge
    const c = closeMask(m, 2)
    expect(c.data[10 * 20 + 1]).toBe(1)
  })
})
