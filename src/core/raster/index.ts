/**
 * Pure binary rasterization into a Uint8Array mask (1 byte per pixel, row-major).
 * Raster coordinates: pixel (i, j) covers [i, i+1) × [j, j+1); its sample point is the center
 * (i + 0.5, j + 0.5). Input geometry is mapped with a uniform-scale affine `u = a·x + tx`, `v = a·y + ty`.
 */

export interface Mask {
  width: number
  height: number
  data: Uint8Array
}

/** Uniform scale + translation from source coords to raster coords. */
export interface Affine {
  a: number
  tx: number
  ty: number
}

export function createMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) }
}

/**
 * Fill a closed polygon (flat [x0, y0, x1, y1, ...]) with the NON-ZERO winding rule, sampling
 * pixel centers. Self-intersecting polygons (perfect-freehand outlines) are handled. Pixels
 * already set stay set (union). Clipped to the mask.
 */
export function fillPolygon(mask: Mask, poly: Float64Array, t: Affine, value = 1): void {
  const n = poly.length >> 1
  if (n < 3) return
  const { width, height, data } = mask
  // Edge table (only edges crossing at least one in-mask scanline center).
  const eStart = new Int32Array(n)
  const eEnd = new Int32Array(n)
  const eX = new Float64Array(n)
  const eDx = new Float64Array(n)
  const eDir = new Int8Array(n)
  let ne = 0
  let rowMin = height
  let rowMax = -1
  let px = t.a * poly[2 * n - 2] + t.tx
  let py = t.a * poly[2 * n - 1] + t.ty
  for (let k = 0; k < n; k++) {
    const qx = t.a * poly[2 * k] + t.tx
    const qy = t.a * poly[2 * k + 1] + t.ty
    if (py !== qy) {
      const down = qy > py
      const x0 = down ? px : qx
      const y0 = down ? py : qy
      const x1 = down ? qx : px
      const y1 = down ? qy : py
      // Scanline j is crossed if y0 <= j + 0.5 < y1.
      let j0 = Math.ceil(y0 - 0.5)
      let j1 = Math.ceil(y1 - 0.5) - 1
      if (j0 < 0) j0 = 0
      if (j1 > height - 1) j1 = height - 1
      if (j0 <= j1) {
        const dx = (x1 - x0) / (y1 - y0)
        eStart[ne] = j0
        eEnd[ne] = j1
        eX[ne] = x0 + (j0 + 0.5 - y0) * dx
        eDx[ne] = dx
        eDir[ne] = down ? 1 : -1
        if (j0 < rowMin) rowMin = j0
        if (j1 > rowMax) rowMax = j1
        ne++
      }
    }
    px = qx
    py = qy
  }
  if (ne === 0) return
  // Bucket edges by start row.
  const rows = rowMax - rowMin + 1
  const head = new Int32Array(rows).fill(-1)
  const next = new Int32Array(ne)
  for (let e = 0; e < ne; e++) {
    const r = eStart[e] - rowMin
    next[e] = head[r]
    head[r] = e
  }
  const active = new Int32Array(ne)
  const xs = new Float64Array(ne)
  const ds = new Int8Array(ne)
  let na = 0
  for (let j = rowMin; j <= rowMax; j++) {
    // Drop finished edges, add new ones.
    let w = 0
    for (let k = 0; k < na; k++) if (eEnd[active[k]] >= j) active[w++] = active[k]
    na = w
    for (let e = head[j - rowMin]; e !== -1; e = next[e]) active[na++] = e
    if (na === 0) continue
    // Crossings sorted by x (insertion sort; active lists are short).
    for (let k = 0; k < na; k++) {
      const e = active[k]
      const x = eX[e]
      const d = eDir[e]
      let m = k - 1
      while (m >= 0 && xs[m] > x) {
        xs[m + 1] = xs[m]
        ds[m + 1] = ds[m]
        m--
      }
      xs[m + 1] = x
      ds[m + 1] = d
      eX[e] = x + eDx[e]
    }
    const rowOff = j * width
    let winding = 0
    let spanStart = 0
    for (let k = 0; k < na; k++) {
      const before = winding
      winding += ds[k]
      if (before === 0 && winding !== 0) spanStart = xs[k]
      else if (before !== 0 && winding === 0) {
        let i0 = Math.ceil(spanStart - 0.5)
        let i1 = Math.ceil(xs[k] - 0.5) - 1
        if (i0 < 0) i0 = 0
        if (i1 > width - 1) i1 = width - 1
        if (i0 <= i1) data.fill(value, rowOff + i0, rowOff + i1 + 1)
      }
    }
  }
}

/**
 * Draw an open polyline (flat coords) as an 8-connected 1-pixel line (Bresenham). Guarantees
 * that hairline strokes thinner than a pixel still form a closed barrier for a 4-connected fill.
 */
export function drawPolyline(mask: Mask, pts: Float64Array, t: Affine, value = 1): void {
  const n = pts.length >> 1
  if (n === 0) return
  const { width, height, data } = mask
  let x0 = Math.floor(t.a * pts[0] + t.tx)
  let y0 = Math.floor(t.a * pts[1] + t.ty)
  if (n === 1 && x0 >= 0 && y0 >= 0 && x0 < width && y0 < height) data[y0 * width + x0] = value
  for (let k = 1; k < n; k++) {
    const x1 = Math.floor(t.a * pts[2 * k] + t.tx)
    const y1 = Math.floor(t.a * pts[2 * k + 1] + t.ty)
    if (!((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 >= width && x1 >= width) || (y0 >= height && y1 >= height))) {
      const dx = Math.abs(x1 - x0)
      const dy = -Math.abs(y1 - y0)
      const sx = x0 < x1 ? 1 : -1
      const sy = y0 < y1 ? 1 : -1
      let err = dx + dy
      let x = x0
      let y = y0
      for (;;) {
        if (x >= 0 && y >= 0 && x < width && y < height) data[y * width + x] = value
        if (x === x1 && y === y1) break
        const e2 = 2 * err
        if (e2 >= dy) {
          err += dy
          x += sx
        }
        if (e2 <= dx) {
          err += dx
          y += sy
        }
      }
    }
    x0 = x1
    y0 = y1
  }
}

/**
 * Binary closing (dilate then erode) with a square structuring element of the given radius
 * (side 2r+1). Pixels outside the mask count as SET (the raster edge is a boundary), so gaps ≤ 2r
 * between ink and the edge close too while the edge itself does not grow inward.
 * Bit-parallel: rows are packed 32 px per word; separable shifts/ORs (dilate) and ANDs (erode).
 * Returns a new mask.
 */
export function closeMask(src: Mask, r: number): Mask {
  const { width, height } = src
  if (r <= 0) return { width, height, data: src.data.slice() }
  const words = (width + 31) >>> 5
  const a = pack(src, words)
  const b = new Int32Array(words * height)
  rowPass(a, b, words, height, r, true)
  colPass(b, a, words, height, r, true)
  padOnes(a, width, words, height)
  rowPass(a, b, words, height, r, false)
  colPass(b, a, words, height, r, false)
  return { width, height, data: unpack(a, width, height, words) }
}

/** Last-word mask of bits beyond the row width (always kept set = "outside"). */
function padBits(width: number): number {
  const used = width & 31
  return used === 0 ? 0 : ~((1 << used) - 1)
}

function padOnes(w: Int32Array, width: number, words: number, height: number): void {
  const pad = padBits(width)
  if (pad === 0) return
  for (let y = 0, i = words - 1; y < height; y++, i += words) w[i] |= pad
}

function pack(src: Mask, words: number): Int32Array {
  const { width, height, data } = src
  const out = new Int32Array(words * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    const wrow = y * words
    for (let k = 0; k < words; k++) {
      const x0 = k << 5
      const n = Math.min(32, width - x0)
      let v = 0
      for (let i = 0; i < n; i++) if (data[row + x0 + i] !== 0) v |= 1 << i
      out[wrow + k] = v
    }
  }
  padOnes(out, width, words, height)
  return out
}

function unpack(w: Int32Array, width: number, height: number, words: number): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    const wrow = y * words
    for (let k = 0; k < words; k++) {
      const v = w[wrow + k]
      if (v === 0) continue
      const x0 = k << 5
      const n = Math.min(32, width - x0)
      for (let i = 0; i < n; i++) out[row + x0 + i] = (v >>> i) & 1
    }
  }
  return out
}

/** Row word at index i, with words outside the row reading as all-set. */
function wordAt(src: Int32Array, wrow: number, words: number, i: number): number {
  return i >= 0 && i < words ? src[wrow + i] : -1
}

/** dst = OR (dilate) / AND (erode) of the row shifted by -r..r pixels. Bit i of word k = pixel 32k+i. */
function rowPass(src: Int32Array, dst: Int32Array, words: number, height: number, r: number, dilate: boolean): void {
  for (let y = 0; y < height; y++) {
    const wrow = y * words
    for (let k = 0; k < words; k++) {
      let acc = src[wrow + k]
      for (let s = 1; s <= r; s++) {
        const q = s >>> 5
        const b = s & 31
        // Pixel x takes the value at x + s ...
        const lo = wordAt(src, wrow, words, k + q)
        const right = b === 0 ? lo : (lo >>> b) | (wordAt(src, wrow, words, k + q + 1) << (32 - b))
        // ... and at x - s.
        const hi = wordAt(src, wrow, words, k - q)
        const left = b === 0 ? hi : (hi << b) | (wordAt(src, wrow, words, k - q - 1) >>> (32 - b))
        acc = dilate ? acc | right | left : acc & right & left
      }
      dst[wrow + k] = acc
    }
  }
}

/** dst row y = OR / AND of rows y-r..y+r; rows outside the mask read as all-set. */
function colPass(src: Int32Array, dst: Int32Array, words: number, height: number, r: number, dilate: boolean): void {
  for (let y = 0; y < height; y++) {
    const wrow = y * words
    const outside = y - r < 0 || y + r >= height
    if (outside && dilate) {
      dst.fill(-1, wrow, wrow + words)
      continue
    }
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(height - 1, y + r)
    for (let k = 0; k < words; k++) {
      let acc = src[y0 * words + k]
      if (dilate) for (let yy = y0 + 1; yy <= y1; yy++) acc |= src[yy * words + k]
      else for (let yy = y0 + 1; yy <= y1; yy++) acc &= src[yy * words + k]
      dst[wrow + k] = acc
    }
  }
}
