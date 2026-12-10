import { describe, expect, it } from 'vitest'
import {
  aspectRectFromDrag,
  conformToAspect,
  coverFit,
  freeRectFromDrag,
  largestCenteredRect,
  moveRect,
  oppositeCorner,
  sketchOutputSize,
  toPixelRect,
} from './region'

const img = { width: 1000, height: 600 }

describe('largestCenteredRect', () => {
  it('fits a wide aspect to the width', () => {
    expect(largestCenteredRect(img, 2)).toEqual({ x: 0, y: 50, width: 1000, height: 500 })
  })
  it('fits a tall aspect to the height', () => {
    expect(largestCenteredRect(img, 0.5)).toEqual({ x: 350, y: 0, width: 300, height: 600 })
  })
})

describe('aspectRectFromDrag', () => {
  it('keeps the aspect and contains the pointer (down-right)', () => {
    const r = aspectRectFromDrag({ x: 100, y: 100 }, { x: 300, y: 150 }, 2, img)
    expect(r).toEqual({ x: 100, y: 100, width: 200, height: 100 })
    const r2 = aspectRectFromDrag({ x: 100, y: 100 }, { x: 150, y: 300 }, 2, img)
    expect(r2).toEqual({ x: 100, y: 100, width: 400, height: 200 })
  })
  it('works in every quadrant with the anchor as the fixed corner', () => {
    const r = aspectRectFromDrag({ x: 500, y: 300 }, { x: 300, y: 200 }, 2, img)
    expect(r).toEqual({ x: 300, y: 200, width: 200, height: 100 })
    const r2 = aspectRectFromDrag({ x: 500, y: 300 }, { x: 700, y: 200 }, 2, img)
    expect(r2).toEqual({ x: 500, y: 200, width: 200, height: 100 })
  })
  it('shrinks to stay inside the image, keeping the aspect', () => {
    const r = aspectRectFromDrag({ x: 900, y: 100 }, { x: 2000, y: 2000 }, 1.5, img)
    expect(r.x).toBe(900)
    expect(r.width).toBeCloseTo(100)
    expect(r.width / r.height).toBeCloseTo(1.5)
    const r2 = aspectRectFromDrag({ x: 100, y: 500 }, { x: 900, y: -900 }, 1, img)
    expect(r2).toEqual({ x: 100, y: 0, width: 500, height: 500 })
  })
  it('clamps an anchor outside the image', () => {
    const r = aspectRectFromDrag({ x: -50, y: -50 }, { x: 200, y: 200 }, 1, img)
    expect(r).toEqual({ x: 0, y: 0, width: 200, height: 200 })
  })
})

describe('freeRectFromDrag', () => {
  it('normalises and clamps', () => {
    expect(freeRectFromDrag({ x: 300, y: 50 }, { x: -20, y: 900 }, img)).toEqual({ x: 0, y: 50, width: 300, height: 550 })
  })
})

describe('moveRect', () => {
  it('clamps to the image', () => {
    const r = { x: 100, y: 100, width: 200, height: 100 }
    expect(moveRect(r, 5000, -5000, img)).toEqual({ x: 800, y: 0, width: 200, height: 100 })
  })
})

describe('conformToAspect', () => {
  it('keeps center and area when it fits', () => {
    const r = conformToAspect({ x: 400, y: 200, width: 200, height: 200 }, 4, img)
    expect(r.width / r.height).toBeCloseTo(4)
    expect(r.width * r.height).toBeCloseTo(40000)
    expect(r.x + r.width / 2).toBeCloseTo(500)
    expect(r.y + r.height / 2).toBeCloseTo(300)
  })
  it('shrinks and shifts to stay inside', () => {
    const r = conformToAspect({ x: 0, y: 0, width: 1000, height: 600 }, 0.25, img)
    expect(r.height).toBeCloseTo(600)
    expect(r.width).toBeCloseTo(150)
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(1000)
  })
})

describe('corners', () => {
  it('opposite corner is the anchor for a handle drag', () => {
    const r = { x: 10, y: 20, width: 100, height: 50 }
    expect(oppositeCorner(r, 'nw')).toEqual({ x: 110, y: 70 })
    expect(oppositeCorner(r, 'se')).toEqual({ x: 10, y: 20 })
    expect(oppositeCorner(r, 'ne')).toEqual({ x: 10, y: 70 })
  })
})

describe('toPixelRect', () => {
  it('rounds outward and stays inside', () => {
    expect(toPixelRect({ x: 10.4, y: -3, width: 20.2, height: 700 }, img)).toEqual({ x: 10, y: 0, width: 21, height: 600 })
  })
})

describe('coverFit', () => {
  it('covers and centers', () => {
    expect(coverFit({ width: 100, height: 100 }, { x: 0, y: 0, width: 200, height: 100 })).toEqual({ x: 0, y: -50, width: 200, height: 200 })
  })
})

describe('sketchOutputSize', () => {
  it('caps at 2× the frame size (cover sense), preserving aspect', () => {
    const s = sketchOutputSize({ width: 8000, height: 6000 }, { width: 1200, height: 900 })
    expect(s).toEqual({ scale: 0.3, width: 2400, height: 1800 })
  })
  it('never upscales', () => {
    const s = sketchOutputSize({ width: 500, height: 400 }, { width: 2400, height: 1800 })
    expect(s).toEqual({ scale: 1, width: 500, height: 400 })
  })
  it('free crop: the covering axis decides', () => {
    // wide crop into a square frame: height must cover 2×1000
    const s = sketchOutputSize({ width: 8000, height: 4000 }, { width: 1000, height: 1000 })
    expect(s.height).toBe(2000)
    expect(s.width).toBe(4000)
  })
})
