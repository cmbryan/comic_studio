import { describe, expect, it } from 'vitest'
import { strokeGeometry } from '../ink/geometry'
import type { InkStroke } from '../schema'
import { closedBoundaryMask, computeFillRaster, displayFillDensity, fillActionIdsInRegion, parseHexColor, rasterizeInkMask, type FillRasterData } from './index'
import { boxWithGap, fillAt, frameInput, lineStroke } from './testShapes'

const BOUNDS = { x: 100, y: 50, width: 400, height: 400 }
const BOX = { x: 100, y: 100, width: 200, height: 200 }
const INSIDE = { x: 200, y: 200 }
const OUTSIDE = { x: 350, y: 350 }

/** RGBA at a content point (content.offset 0, scale 1 unless given). */
function rgbaAt(r: FillRasterData, contentPt: { x: number; y: number }, d = 1, content = { offsetX: 0, offsetY: 0, scale: 1 }) {
  const i = Math.floor(d * (content.offsetX + content.scale * contentPt.x))
  const j = Math.floor(d * (content.offsetY + content.scale * contentPt.y))
  const k = 4 * (j * r.width + i)
  return Array.from(r.data.slice(k, k + 4))
}

/** Minimum distance between two stroke outlines (vertex-to-vertex; outlines are dense). */
function outlineGap(a: InkStroke, b: InkStroke): number {
  const oa = strokeGeometry(a).outline
  const ob = strokeGeometry(b).outline
  let best = Infinity
  for (let i = 0; i < oa.length; i += 2)
    for (let j = 0; j < ob.length; j += 2) best = Math.min(best, Math.hypot(oa[i] - ob[j], oa[i + 1] - ob[j + 1]))
  return best
}

describe('parseHexColor', () => {
  it('parses common forms', () => {
    expect(parseHexColor('#ff8000')).toEqual([255, 128, 0, 255])
    expect(parseHexColor('#F80')).toEqual([255, 136, 0, 255])
    expect(parseHexColor('#ff800080')).toEqual([255, 128, 0, 128])
    expect(parseHexColor('nope')).toEqual([0, 0, 0, 255])
  })
})

describe('computeFillRaster (print density d=1)', () => {
  it('raster covers the frame bounds in page space', () => {
    const r = computeFillRaster(frameInput(BOUNDS, [], [fillAt(INSIDE, '#ff0000')]), 1)
    expect(r.width).toBe(400)
    expect(r.height).toBe(400)
    expect(r.pageRect).toEqual(BOUNDS)
  })

  it('fills a closed shape and nothing outside it', () => {
    const r = computeFillRaster(frameInput(BOUNDS, boxWithGap(BOX, 0), [fillAt(INSIDE, '#ff0000')]), 1)
    expect(rgbaAt(r, INSIDE)).toEqual([255, 0, 0, 255])
    expect(rgbaAt(r, OUTSIDE)).toEqual([0, 0, 0, 0])
  })

  it('without ink, a fill covers the whole frame (bounds are the boundary)', () => {
    const r = computeFillRaster(frameInput(BOUNDS, [], [fillAt(INSIDE, '#00ff00')]), 1)
    expect(rgbaAt(r, { x: 0, y: 0 })).toEqual([0, 255, 0, 255])
    expect(rgbaAt(r, { x: 399, y: 399 })).toEqual([0, 255, 0, 255])
  })

  it('a 2px gap in a medium-ink outline does NOT leak', () => {
    const strokes = boxWithGap(BOX, 2)
    expect(outlineGap(strokes[3], strokes[4])).toBeCloseTo(2, 0)
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt(INSIDE, '#ff0000')]), 1)
    expect(rgbaAt(r, INSIDE)).toEqual([255, 0, 0, 255])
    expect(rgbaAt(r, OUTSIDE)).toEqual([0, 0, 0, 0])
    // The bridged gap itself is colored (no white dot in the line).
    expect(rgbaAt(r, { x: 200, y: 100 })).toEqual([255, 0, 0, 255])
  })

  it('a 6px gap DOES leak', () => {
    const strokes = boxWithGap(BOX, 6)
    expect(outlineGap(strokes[3], strokes[4])).toBeCloseTo(6, 0)
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt(INSIDE, '#ff0000')]), 1)
    expect(rgbaAt(r, OUTSIDE)).toEqual([255, 0, 0, 255])
  })

  it('a second fill in the same region replaces the first; other regions keep theirs', () => {
    const strokes = boxWithGap(BOX, 0)
    const fills = [fillAt(INSIDE, '#ff0000'), fillAt(OUTSIDE, '#0000ff'), fillAt({ x: 150, y: 250 }, '#00ff00')]
    const r = computeFillRaster(frameInput(BOUNDS, strokes, fills), 1)
    expect(rgbaAt(r, INSIDE)).toEqual([0, 255, 0, 255])
    expect(rgbaAt(r, OUTSIDE)).toEqual([0, 0, 255, 255])
  })

  it('seeds on ink or outside the frame are no-ops', () => {
    const strokes = boxWithGap(BOX, 0)
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt({ x: 100, y: 200 }, '#ff0000'), fillAt({ x: -500, y: 0 }, '#ff0000')]), 1)
    expect(r.data.every((v) => v === 0)).toBe(true)
  })

  it('fill extends under the ink (no halo) but not into the neighbouring region', () => {
    const strokes = boxWithGap(BOX, 0) // medium: ink spans x ∈ [96, 104] on the left edge
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt(INSIDE, '#ff0000')]), 1)
    expect(rgbaAt(r, { x: 103.5, y: 200 })).toEqual([255, 0, 0, 255]) // under the ink's inner edge
    expect(rgbaAt(r, { x: 100.5, y: 200 })).toEqual([255, 0, 0, 255]) // up to the centerline (2+2px)
    expect(rgbaAt(r, { x: 95.5, y: 200 })).toEqual([0, 0, 0, 0]) // outer region untouched
  })

  it('a small gap between ink and the frame edge is sealed and colored (no white speck)', () => {
    const s = lineStroke({ x: 200, y: 10 }, { x: 200, y: 390 }, 'thick') // caps end 2 units from top/bottom edges
    const r = computeFillRaster(frameInput(BOUNDS, [s], [fillAt({ x: 100, y: 200 }, '#ff0000')]), 1)
    expect(rgbaAt(r, { x: 300, y: 200 })).toEqual([0, 0, 0, 0]) // right side sealed off
    expect(rgbaAt(r, { x: 200, y: 399 })).toEqual([255, 0, 0, 255]) // bridges next to the caps are filled
    expect(rgbaAt(r, { x: 200, y: 0 })).toEqual([255, 0, 0, 255])
  })

  it('sketch is never a boundary (fill only depends on bounds, content, ink, fills)', () => {
    const fills = [fillAt(INSIDE, '#ff0000')]
    const plain = computeFillRaster(frameInput(BOUNDS, [], fills), 1)
    const frameWithSketch = {
      ...frameInput(BOUNDS, [], fills),
      sketch: { visible: true, opacity: 1, locked: true, assetId: 'abc', transform: { x: 0, y: 0, scale: 1, rotationDeg: 0 } },
    }
    const withSketch = computeFillRaster(frameWithSketch, 1)
    expect(withSketch.data).toEqual(plain.data)
  })

  it('honors content.scale and offset', () => {
    const content = { offsetX: 50, offsetY: -20, scale: 0.5 }
    const strokes = boxWithGap(BOX, 0)
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt(INSIDE, '#ff0000')], content), 1)
    // Box spans content 100..300 → raster 50+50..50+150 = 100..200 (x), -20+50..-20+150 = 30..130 (y).
    expect(rgbaAt(r, INSIDE, 1, content)).toEqual([255, 0, 0, 255])
    expect(rgbaAt(r, { x: 0, y: 0 })).toEqual([0, 0, 0, 0]) // raster (0, 0): outside the box
    const k = 4 * (80 * r.width + 150) // raster (150, 80) = content (200, 200)
    expect(Array.from(r.data.slice(k, k + 4))).toEqual([255, 0, 0, 255])
    const k2 = 4 * (80 * r.width + 250) // right of the box
    expect(Array.from(r.data.slice(k2, k2 + 4))).toEqual([0, 0, 0, 0])
  })

  it('scaled-down ink still blocks at low density (hairline spine)', () => {
    // Fine ink at scale 0.25 and d=0.25 → ~0.25px wide: outline alone would drop out.
    const content = { offsetX: 0, offsetY: 0, scale: 0.25 }
    const strokes = boxWithGap({ x: 400, y: 400, width: 800, height: 800 }, 0, 'fine')
    const r = computeFillRaster(frameInput(BOUNDS, strokes, [fillAt({ x: 800, y: 800 }, '#ff0000')], content), 0.25)
    expect(rgbaAt(r, { x: 800, y: 800 }, 0.25, content)).toEqual([255, 0, 0, 255])
    expect(rgbaAt(r, { x: 1400, y: 1400 }, 0.25, content)).toEqual([0, 0, 0, 0])
  })
})

describe('screen density agrees with print on leaks', () => {
  it.each([0.2, 0.3, 0.5, 0.8])('screen ppu %f', (ppu) => {
    const d = displayFillDensity(ppu, BOUNDS)
    const leaks = (gap: number) => {
      const r = computeFillRaster(frameInput(BOUNDS, boxWithGap(BOX, gap), [fillAt(INSIDE, '#ff0000')]), d)
      return rgbaAt(r, OUTSIDE, d)[3] !== 0
    }
    expect(leaks(2)).toBe(false)
    expect(leaks(6)).toBe(true)
  })
})

describe('fillActionIdsInRegion', () => {
  it('returns ids of fills seeded in the tapped region only', () => {
    const strokes = boxWithGap(BOX, 0)
    const a = fillAt(INSIDE, '#ff0000')
    const b = fillAt({ x: 120, y: 280 }, '#00ff00')
    const c = fillAt(OUTSIDE, '#0000ff')
    const frame = frameInput(BOUNDS, strokes, [a, c, b])
    expect(fillActionIdsInRegion(frame, { x: 250, y: 150 }, 0.5)).toEqual([a.id, b.id])
    expect(fillActionIdsInRegion(frame, { x: 10, y: 10 }, 0.5)).toEqual([c.id])
    expect(fillActionIdsInRegion(frame, { x: 100, y: 200 }, 0.5)).toEqual([]) // on ink
    expect(fillActionIdsInRegion(frame, { x: 9999, y: 0 }, 0.5)).toEqual([]) // outside
  })
})

describe('masks', () => {
  it('rasterized ink matches the drawn outline width', () => {
    const s = lineStroke({ x: 50, y: 100 }, { x: 350, y: 100 }, 'thick')
    const m = rasterizeInkMask(frameInput({ x: 0, y: 0, width: 400, height: 200 }, [s]), 1)
    let rows = 0
    for (let j = 0; j < 200; j++) rows += m.data[j * 400 + 200]
    expect(rows).toBe(16)
  })

  it('closing bridges small gaps only', () => {
    const f = (gap: number) => frameInput({ x: 0, y: 0, width: 400, height: 200 }, [
      lineStroke({ x: 50, y: 100 }, { x: 200 - gap / 2 - 4, y: 100 }),
      lineStroke({ x: 200 + gap / 2 + 4, y: 100 }, { x: 350, y: 100 }),
    ])
    expect(closedBoundaryMask(f(2), 1).data[100 * 400 + 200]).toBe(1)
    expect(closedBoundaryMask(f(6), 1).data[100 * 400 + 200]).toBe(0)
  })
})

describe('performance', () => {
  it('full-page frame at screen density computes fast', () => {
    const page = { x: 0, y: 0, width: 2480, height: 3508 }
    const strokes: InkStroke[] = []
    // 6 panels-worth of boxes plus scribbles ≈ 120 strokes.
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 2; c++) {
        const box = { x: 100 + c * 1200, y: 100 + r * 1150, width: 1100, height: 1050 }
        strokes.push(...boxWithGap(box, 0, 'medium'))
        for (let k = 0; k < 15; k++) {
          const y = box.y + 60 + k * 65
          strokes.push(lineStroke({ x: box.x + 50, y }, { x: box.x + box.width - 50, y: y + 30 }, 'fine', 4))
        }
      }
    const fills = [fillAt({ x: 50, y: 50 }, '#ffd6a5')]
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) fills.push(fillAt({ x: 150 + c * 1200, y: 140 + r * 1150 }, '#4cc9f0'))
    const frame = frameInput(page, strokes, fills)
    for (const d of [0.5]) {
      computeFillRaster(frame, d) // warm-up (JIT + memoized stroke geometry)
      const t0 = Date.now()
      const N = 5
      for (let k = 0; k < N; k++) computeFillRaster(frame, d)
      const ms = (Date.now() - t0) / N
      console.log(`[fill bench] full page ${strokes.length} strokes, screen d=${d}: ${ms.toFixed(1)} ms`)
      expect(ms).toBeLessThan(200)
    }
    const t0 = Date.now()
    computeFillRaster(frame, 1)
    console.log(`[fill bench] full page print d=1: ${Date.now() - t0} ms`)
  })
})
