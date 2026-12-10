import { describe, expect, it } from 'vitest'
import { cleanUpSketchGray, cleanUpSketchRgba, estimateLevels, histogram, levelsLut, percentile, rgbaToGray } from './cleanup'

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Synthetic {
  gray: Uint8ClampedArray
  width: number
  height: number
  /** 0 = paper (far from any line), 1 = line, 2 = near a line / hatching (ignored) */
  kind: Uint8Array
}

/**
 * Paper with vignetting (center `paper`, corners `paper - vignette`), texture noise, thin pencil lines
 * (`lineFactor` × local paper) and a dense hatched block.
 */
function synthScan(paper: number, vignette: number, lineFactor = 0.45, seed = 1): Synthetic {
  const width = 480
  const height = 360
  const rand = rng(seed)
  const gray = new Uint8ClampedArray(width * height)
  const kind = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - width / 2) / (width / 2)
      const dy = (y - height / 2) / (height / 2)
      const local = paper - vignette * Math.min(1, (dx * dx + dy * dy) / 2) * 1.6 - (x < 60 ? vignette * 0.6 * (1 - x / 60) : 0)
      let v = local + (rand() - 0.5) * 8
      let k = 0
      // pencil lines: verticals every 60px, horizontals every 50px, 3px wide
      const onLine = x % 60 < 3 || y % 50 < 3
      const nearLine = x % 60 < 6 || x % 60 > 57 || y % 50 < 6 || y % 50 > 47
      const hatch = x >= 300 && x < 400 && y >= 120 && y < 220
      if (onLine) {
        v = local * lineFactor + (rand() - 0.5) * 10
        k = 1
      } else if (hatch) {
        if ((x + y) % 4 < 2) v = local * 0.5
        k = 2
      } else if (nearLine) k = 2
      gray[y * width + x] = v
      kind[y * width + x] = k
    }
  }
  return { gray, width, height, kind }
}

function stats(out: Uint8ClampedArray, kind: Uint8Array) {
  let paper = 0
  let paperWhite = 0
  const lines: number[] = []
  for (let i = 0; i < out.length; i++) {
    if (kind[i] === 0) {
      paper++
      if (out[i] >= 245) paperWhite++
    } else if (kind[i] === 1) lines.push(out[i])
  }
  lines.sort((a, b) => a - b)
  return { paperWhite: paperWhite / paper, lineMedian: lines[lines.length >> 1], lineP95: lines[Math.floor(lines.length * 0.95)] }
}

describe('histogram / percentile', () => {
  it('computes percentiles', () => {
    const h = histogram(Uint8Array.from([0, 10, 10, 20, 255]))
    expect(percentile(h, 0)).toBe(0)
    expect(percentile(h, 0.5)).toBe(10)
    expect(percentile(h, 0.8)).toBe(20)
    expect(percentile(h, 1)).toBe(255)
  })
})

describe('levels', () => {
  it('LUT maps black→0, white and above→255, monotonic', () => {
    const lut = levelsLut({ black: 40, white: 220, gamma: 1.25 })
    expect(lut[0]).toBe(0)
    expect(lut[40]).toBe(0)
    expect(lut[220]).toBe(255)
    expect(lut[255]).toBe(255)
    for (let v = 1; v < 256; v++) expect(lut[v]).toBeGreaterThanOrEqual(lut[v - 1])
    // gamma > 1 keeps midtones darker than linear
    expect(lut[130]).toBeLessThan(128)
  })
  it('limits contrast stretch on a nearly blank scan', () => {
    const h = new Uint32Array(256)
    h[230] = 1000
    h[225] = 10
    const l = estimateLevels(h, 235)
    expect(l.white - l.black).toBeGreaterThanOrEqual(96)
  })
})

describe('rgbaToGray', () => {
  it('uses luma weights', () => {
    const g = rgbaToGray(Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 200, 200, 200, 255]))
    expect([...g]).toEqual([77, 149, 29, 200])
  })
})

describe('cleanUpSketchGray', () => {
  const cases: [string, number, number][] = [
    ['white paper, mild shading', 245, 20],
    ['grey paper, strong vignetting', 200, 55],
    ['dark grey scan', 150, 30],
  ]
  for (const [name, paper, vignette] of cases) {
    it(`${name}: paper → white, pencil dark`, () => {
      const s = synthScan(paper, vignette)
      const out = s.gray.slice()
      cleanUpSketchGray(out, s.width, s.height)
      const r = stats(out, s.kind)
      expect(r.paperWhite).toBeGreaterThanOrEqual(0.95)
      expect(r.lineMedian).toBeLessThanOrEqual(90)
      expect(r.lineP95).toBeLessThanOrEqual(150)
    })
  }

  it('keeps light pencil visible', () => {
    const s = synthScan(220, 30, 0.75, 7)
    const out = s.gray.slice()
    cleanUpSketchGray(out, s.width, s.height)
    const r = stats(out, s.kind)
    expect(r.paperWhite).toBeGreaterThanOrEqual(0.95)
    expect(r.lineMedian).toBeLessThanOrEqual(140)
  })

  it('keeps dense hatching dark (not flattened into paper)', () => {
    const s = synthScan(210, 20)
    const out = s.gray.slice()
    cleanUpSketchGray(out, s.width, s.height)
    let dark = 0
    let n = 0
    for (let y = 130; y < 210; y++) {
      for (let x = 310; x < 390; x++) {
        if ((x + y) % 4 < 2) {
          n++
          if (out[y * s.width + x] < 128) dark++
        }
      }
    }
    expect(dark / n).toBeGreaterThan(0.9)
  })

  it('RGBA wrapper writes gray back opaque', () => {
    const rgba = new Uint8ClampedArray(64 * 64 * 4).fill(200)
    cleanUpSketchRgba(rgba, 64, 64)
    expect(rgba[0]).toBe(255)
    expect(rgba[3]).toBe(255)
  })
})
