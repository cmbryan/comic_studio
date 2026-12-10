/**
 * Scan clean-up (SPEC §5.6 step 3): grayscale + illumination flattening + auto-levels.
 * Goal: paper (white, cream or grey, with scanner shading/vignetting) → pure white; pencil → dark.
 *
 * Pipeline, all on an 8-bit single-channel buffer, in place where possible:
 *  1. Luma (BT.601).
 *  2. Paper background estimate on a coarse grid (~48 cells on the long side): per cell the 90th
 *     percentile (= local paper level as long as ≥10% of the cell is paper). Cells that are much darker
 *     than their neighbourhood AND textured are treated as drawing (dense hatching) and in-painted from
 *     neighbours; uniform dark cells are kept (shading, scanner lid). Grid is smoothed and bilinearly
 *     upsampled.
 *  3. Flatten: v * 255 / background → paper ≈ 255 everywhere, independent of tint and shading.
 *  4. Auto-levels: white point from the paper noise in clean paper cells (p5/p90), black point from the
 *     darkest 0.5% of the flattened image; linear map with a gamma > 1 so mid-grey pencil stays visible.
 */

export interface CleanupOptions {
  /** Target number of background cells along the long side. */
  gridCells?: number
  /** Midtone gamma (>1 darkens pencil). */
  gamma?: number
}

export interface Levels {
  /** Flattened value mapped to 0 */
  black: number
  /** Flattened value (and above) mapped to 255 */
  white: number
  gamma: number
}

export interface BackgroundGrid {
  cols: number
  rows: number
  /** Cell size in px (fractional: cells tile the image exactly) */
  cellW: number
  cellH: number
  /** Paper level per cell, row-major */
  values: Float32Array
}

const DEFAULT_GRID_CELLS = 48
const DEFAULT_GAMMA = 1.4
/** Max contrast stretch: black point is at least this far below the white point. */
const MIN_LEVEL_RANGE = 96
/** Safety margin below the paper noise floor (absorbs residual shading the coarse grid misses). */
const WHITE_MARGIN = 4

/** RGBA → luma (BT.601, integer approximation). */
export function rgbaToGray(rgba: ArrayLike<number>, out?: Uint8ClampedArray): Uint8ClampedArray {
  const n = rgba.length >> 2
  const gray = out ?? new Uint8ClampedArray(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    gray[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2] + 128) >> 8
  }
  return gray
}

/** Write gray into an RGBA buffer (R = G = B = gray, A = 255). */
export function grayIntoRgba(gray: ArrayLike<number>, rgba: Uint8ClampedArray): void {
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const v = gray[i]
    rgba[j] = v
    rgba[j + 1] = v
    rgba[j + 2] = v
    rgba[j + 3] = 255
  }
}

export function histogram(gray: ArrayLike<number>): Uint32Array {
  const h = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) h[gray[i]]++
  return h
}

/** Smallest value v such that at least fraction `p` of the samples are ≤ v. */
export function percentile(hist: ArrayLike<number>, p: number, offset = 0): number {
  let total = 0
  for (let v = 0; v < 256; v++) total += hist[offset + v]
  if (total === 0) return 0
  const target = Math.max(1, Math.ceil(p * total))
  let acc = 0
  for (let v = 0; v < 256; v++) {
    acc += hist[offset + v]
    if (acc >= target) return v
  }
  return 255
}

interface CellStats {
  grid: BackgroundGrid
  p5: Float32Array
  p10: Float32Array
}

function cellStats(gray: ArrayLike<number>, width: number, height: number, gridCells: number): CellStats {
  const cellTarget = Math.max(4, Math.max(width, height) / gridCells)
  const cols = Math.max(1, Math.round(width / cellTarget))
  const rows = Math.max(1, Math.round(height / cellTarget))
  const cellW = width / cols
  const cellH = height / rows
  const hists = new Uint32Array(cols * rows * 256)
  const colOf = new Int32Array(width)
  for (let x = 0; x < width; x++) colOf[x] = Math.min(cols - 1, Math.floor(x / cellW))
  for (let y = 0; y < height; y++) {
    const rowBase = Math.min(rows - 1, Math.floor(y / cellH)) * cols
    const o = y * width
    for (let x = 0; x < width; x++) hists[(rowBase + colOf[x]) * 256 + gray[o + x]]++
  }
  const n = cols * rows
  const values = new Float32Array(n)
  const p5 = new Float32Array(n)
  const p10 = new Float32Array(n)
  for (let c = 0; c < n; c++) {
    values[c] = percentile(hists, 0.9, c * 256)
    p5[c] = percentile(hists, 0.05, c * 256)
    p10[c] = percentile(hists, 0.1, c * 256)
  }
  return { grid: { cols, rows, cellW, cellH, values }, p5, p10 }
}

/** Max over a (2r+1)² neighbourhood on the grid. */
function gridMax(src: Float32Array, cols: number, rows: number, r: number): Float32Array {
  const out = new Float32Array(src.length)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let m = 0
      for (let yy = Math.max(0, y - r); yy <= Math.min(rows - 1, y + r); yy++) {
        for (let xx = Math.max(0, x - r); xx <= Math.min(cols - 1, x + r); xx++) m = Math.max(m, src[yy * cols + xx])
      }
      out[y * cols + x] = m
    }
  }
  return out
}

/**
 * Separable [1 2 1]/4 blur on the grid. Edges are padded by linear extrapolation so that shading
 * gradients running into the scan border (vignetting) are not flattened by the smoothing.
 */
function gridBlur(src: Float32Array, cols: number, rows: number): Float32Array {
  const blur1d = (get: (i: number) => number, n: number, set: (i: number, v: number) => void): void => {
    if (n < 2) {
      if (n === 1) set(0, get(0))
      return
    }
    for (let i = 0; i < n; i++) {
      const c = get(i)
      const l = i > 0 ? get(i - 1) : 2 * c - get(1)
      const r = i < n - 1 ? get(i + 1) : 2 * c - get(n - 2)
      set(i, (l + 2 * c + r) / 4)
    }
  }
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < rows; y++) {
    blur1d((i) => src[y * cols + i], cols, (i, v) => (tmp[y * cols + i] = v))
  }
  for (let x = 0; x < cols; x++) {
    blur1d((i) => tmp[i * cols + x], rows, (i, v) => (out[i * cols + x] = v))
  }
  return out
}

/**
 * Coarse paper-level map. `values` are in gray levels (≥ 1). Cells that look like drawing (dark relative
 * to the neighbourhood and textured) are in-painted from accepted neighbours.
 */
export function estimatePaperBackground(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  opts: CleanupOptions = {},
): BackgroundGrid & { p5: Float32Array } {
  const { grid, p5, p10 } = cellStats(gray, width, height, opts.gridCells ?? DEFAULT_GRID_CELLS)
  const { cols, rows, values } = grid
  const n = cols * rows
  const neighMax = gridMax(values, cols, rows, 2)
  const accepted = new Uint8Array(n)
  let anyAccepted = false
  for (let c = 0; c < n; c++) {
    const hi = values[c]
    const brightEnough = hi >= neighMax[c] * 0.85
    const uniform = hi - p10[c] <= Math.max(10, hi * 0.08)
    if (brightEnough || uniform) {
      accepted[c] = 1
      anyAccepted = true
    }
  }
  const filled = Float32Array.from(values)
  if (!anyAccepted) {
    filled.fill(Math.max(...values))
  } else {
    // Grow accepted region into rejected cells (mean of accepted 8-neighbours), until all filled.
    let pending = n - accepted.reduce((a, b) => a + b, 0)
    while (pending > 0) {
      const next = accepted.slice()
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const c = y * cols + x
          if (accepted[c]) continue
          let s = 0
          let k = 0
          for (let yy = Math.max(0, y - 1); yy <= Math.min(rows - 1, y + 1); yy++) {
            for (let xx = Math.max(0, x - 1); xx <= Math.min(cols - 1, x + 1); xx++) {
              const cc = yy * cols + xx
              if (accepted[cc]) {
                s += filled[cc]
                k++
              }
            }
          }
          if (k > 0) {
            filled[c] = s / k
            next[c] = 1
            pending--
          }
        }
      }
      accepted.set(next)
    }
  }
  let smooth = gridBlur(filled, cols, rows)
  smooth = gridBlur(smooth, cols, rows)
  for (let c = 0; c < n; c++) smooth[c] = Math.max(1, smooth[c])
  return { ...grid, values: smooth, p5: p5.map((v, c) => v / Math.max(1, values[c]) * 255) }
}

/** In place: v ← min(255, v * 255 / background(x, y)), background bilinearly interpolated. */
export function flattenIllumination(gray: Uint8ClampedArray, width: number, height: number, bg: BackgroundGrid): void {
  const { cols, rows, cellW, cellH, values } = bg
  const x0 = new Int32Array(width)
  const x1 = new Int32Array(width)
  const fx = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const gx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cellW - 0.5))
    x0[x] = Math.floor(gx)
    x1[x] = Math.min(cols - 1, x0[x] + 1)
    fx[x] = gx - x0[x]
  }
  const rowVals = new Float32Array(cols)
  for (let y = 0; y < height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cellH - 0.5))
    const r0 = Math.floor(gy)
    const r1 = Math.min(rows - 1, r0 + 1)
    const fy = gy - r0
    for (let c = 0; c < cols; c++) rowVals[c] = values[r0 * cols + c] * (1 - fy) + values[r1 * cols + c] * fy
    const o = y * width
    for (let x = 0; x < width; x++) {
      const b = rowVals[x0[x]] * (1 - fx[x]) + rowVals[x1[x]] * fx[x]
      gray[o + x] = (gray[o + x] * 255) / b // Uint8ClampedArray rounds + clamps
    }
  }
}

/**
 * Levels for a flattened image. `paperLow` = flattened level of the 5th percentile of paper (from clean
 * paper cells); everything at or above it becomes white.
 */
export function estimateLevels(flatHist: ArrayLike<number>, paperLow: number, gamma = DEFAULT_GAMMA): Levels {
  const white = Math.min(250, Math.max(160, Math.round(paperLow) - WHITE_MARGIN))
  const darkest = percentile(flatHist, 0.005)
  const black = Math.max(0, Math.min(darkest, white - MIN_LEVEL_RANGE))
  return { black, white, gamma }
}

export function levelsLut({ black, white, gamma }: Levels): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) {
    const t = Math.min(1, Math.max(0, (v - black) / (white - black)))
    lut[v] = Math.round(255 * Math.pow(t, gamma))
  }
  return lut
}

/**
 * Median paper-noise floor (p5 relative to p90 → flattened level) over clean paper cells: cells whose
 * 5th percentile is already close to their paper level (no pencil in them).
 */
function paperLowLevel(p5Flat: Float32Array): number {
  const clean = [...p5Flat].filter((v) => v >= 255 * 0.75).sort((a, b) => a - b)
  if (clean.length === 0) return 230
  return clean[Math.floor(clean.length / 2)]
}

/**
 * Full clean-up, in place on a gray buffer. Returns the levels used (for diagnostics/tests).
 */
export function cleanUpSketchGray(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  opts: CleanupOptions = {},
): Levels {
  const bg = estimatePaperBackground(gray, width, height, opts)
  flattenIllumination(gray, width, height, bg)
  const levels = estimateLevels(histogram(gray), paperLowLevel(bg.p5), opts.gamma)
  const lut = levelsLut(levels)
  for (let i = 0; i < gray.length; i++) gray[i] = lut[gray[i]]
  return levels
}

/** Convenience: RGBA in → cleaned gray written back into the same RGBA buffer. */
export function cleanUpSketchRgba(rgba: Uint8ClampedArray, width: number, height: number, opts?: CleanupOptions): Levels {
  const gray = rgbaToGray(rgba)
  const levels = cleanUpSketchGray(gray, width, height, opts)
  grayIntoRgba(gray, rgba)
  return levels
}
