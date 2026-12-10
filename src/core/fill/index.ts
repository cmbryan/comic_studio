/**
 * Flat-color fill (SPEC §5.8). Pure, synchronous; runs in the fill worker (screen density) and in
 * the export worker (print density, pxPerPageUnit = 1).
 *
 * Raster geometry: the raster covers the frame's bounds in PAGE space with `d` = pxPerPageUnit
 * raster px per page unit. Raster pixel (i, j) ↔ page point (bounds.x + (i+0.5)/d, bounds.y + (j+0.5)/d).
 * Content → raster: u = d·(offsetX + scale·cx), v = d·(offsetY + scale·cy).
 *
 * Steps:
 *  1. Boundary mask = union of all ink stroke outlines (same geometry as render/drawInk) + each
 *     stroke's 1px spine (hairline safety). Raster edge = frame bounds = boundary. Sketch ignored.
 *  2. Morphological closing (square SE, radius closeRadiusPx(d)); regions live on the closed mask.
 *  3. Fill actions in order: 4-connected scanline flood from each seed; seeds on the boundary or
 *     outside the raster are no-ops; later fills in an already-filled region recolor it.
 *  4. Each filled region grows into boundary pixels only (never into other regions): into ink
 *     pixels up to closeRadiusPx + dilateRadiusPx (Chebyshev) so it sits under ink anti-aliasing,
 *     and without limit into pixels the closing added that are not ink (bridged gaps, gaps to the
 *     frame edge, rounded inner corners) → no white halos or specks.
 *
 * Density: screen rasters must use displayFillDensity() so that the closing radius in PAGE units
 * equals the print one exactly (2px @ d=1 ≡ 1px @ d=0.5); otherwise a gap could look sealed on
 * screen and leak in print (or vice versa).
 */
import { FILL_CLOSE_RADIUS_PRINT_PX, FILL_DILATE_PRINT_PX } from '../constants'
import { strokeGeometry } from '../ink/geometry'
import { closeMask, createMask, drawPolyline, fillPolygon, type Affine, type Mask } from '../raster'
import type { FillAction, FrameContent, InkStroke, Point, Rect } from '../schema'

/** The subset of ComicFrame the fill depends on (what the worker receives). */
export interface FillFrameInput {
  bounds: Rect
  content: FrameContent
  inkStrokes: readonly InkStroke[]
  fills: readonly FillAction[]
}

export interface FillRasterData {
  width: number
  height: number
  /** RGBA, non-premultiplied, transparent where unfilled. Usable as `new ImageData(data, width, height)`. */
  data: Uint8ClampedArray<ArrayBuffer>
  /** Page-space rect the raster covers: starts at bounds.x/y, size width/d × height/d (≥ bounds). */
  pageRect: Rect
}

/** Max pixels of one on-screen frame raster (d=1 only if the frame fits). */
export const FILL_MAX_DISPLAY_PIXELS = 4_000_000

/**
 * Density for on-screen fill rasters (and the fill-eraser query) given the screen's device px per
 * page unit. Only densities where the closing radius is a whole number of px at the exact print
 * scale are used (0.5 and 1 with the pinned 2px radius), so screen and print agree on which gaps
 * leak. Below 0.5 the 0.5 raster is simply drawn downscaled.
 */
export function displayFillDensity(pxPerPageUnit: number, bounds: Pick<Rect, 'width' | 'height'>): number {
  const low = Math.min(1, 1 / FILL_CLOSE_RADIUS_PRINT_PX)
  const fitsHigh = bounds.width * bounds.height <= FILL_MAX_DISPLAY_PIXELS
  return pxPerPageUnit > Math.SQRT1_2 && fitsHigh ? 1 : low
}

/** Closing radius in raster px at density d (≥ 1). */
export function closeRadiusPx(d: number): number {
  return Math.max(1, Math.round(FILL_CLOSE_RADIUS_PRINT_PX * d))
}

/** Under-ink dilation radius in raster px at density d (≥ 1). */
export function dilateRadiusPx(d: number): number {
  return Math.max(1, Math.round(FILL_DILATE_PRINT_PX * d))
}

export function fillRasterSize(bounds: Rect, d: number): { width: number; height: number } {
  return {
    width: Math.max(1, Math.ceil(bounds.width * d - 1e-6)),
    height: Math.max(1, Math.ceil(bounds.height * d - 1e-6)),
  }
}

export function contentToRasterAffine(content: FrameContent, d: number): Affine {
  return { a: content.scale * d, tx: content.offsetX * d, ty: content.offsetY * d }
}

/** Step 1: binary boundary mask of all ink strokes, raster-clipped. */
export function rasterizeInkMask(frame: Pick<FillFrameInput, 'bounds' | 'content' | 'inkStrokes'>, d: number): Mask {
  const { width, height } = fillRasterSize(frame.bounds, d)
  const mask = createMask(width, height)
  const t = contentToRasterAffine(frame.content, d)
  for (const stroke of frame.inkStrokes) {
    const g = strokeGeometry(stroke)
    if (g.outline.length === 0) continue
    const x0 = t.a * g.bbox.x + t.tx
    const y0 = t.a * g.bbox.y + t.ty
    const x1 = x0 + t.a * g.bbox.width
    const y1 = y0 + t.a * g.bbox.height
    if (x1 < -1 || y1 < -1 || x0 > width + 1 || y0 > height + 1) continue
    fillPolygon(mask, g.outline, t)
    drawPolyline(mask, g.spine, t)
  }
  return mask
}

/** Steps 1–2: closed boundary mask. */
export function closedBoundaryMask(frame: Pick<FillFrameInput, 'bounds' | 'content' | 'inkStrokes'>, d: number): Mask {
  return closeMask(rasterizeInkMask(frame, d), closeRadiusPx(d))
}

/** Raster pixel index for a content point, or -1 if outside the raster. */
function seedIndex(mask: Mask, t: Affine, p: Point): number {
  const i = Math.floor(t.a * p.x + t.tx)
  const j = Math.floor(t.a * p.y + t.ty)
  if (!(i >= 0 && j >= 0 && i < mask.width && j < mask.height)) return -1
  return j * mask.width + i
}

/**
 * 4-connected scanline flood fill over non-boundary pixels with region[p] === 0, writing `id`.
 * `stack` is reused scratch storage.
 */
function floodRegion(mask: Mask, region: Int32Array, start: number, id: number, stack: number[]): void {
  const { width, data: wall } = mask
  const height = mask.height
  stack.length = 0
  stack.push(start)
  while (stack.length > 0) {
    const p = stack.pop()!
    if (region[p] !== 0) continue
    const y = (p / width) | 0
    const row = y * width
    let lx = p - row
    let rx = lx
    while (lx > 0 && wall[row + lx - 1] === 0 && region[row + lx - 1] === 0) lx--
    while (rx < width - 1 && wall[row + rx + 1] === 0 && region[row + rx + 1] === 0) rx++
    region.fill(id, row + lx, row + rx + 1)
    if (y > 0) pushSpans(wall, region, row - width, lx, rx, stack)
    if (y < height - 1) pushSpans(wall, region, row + width, lx, rx, stack)
  }
}

function pushSpans(wall: Uint8Array, region: Int32Array, row: number, lx: number, rx: number, stack: number[]): void {
  let inSpan = false
  for (let x = lx; x <= rx; x++) {
    const p = row + x
    const open = wall[p] === 0 && region[p] === 0
    if (open && !inSpan) stack.push(p)
    inSpan = open
  }
}

/** Parse '#rgb' | '#rgba' | '#rrggbb' | '#rrggbbaa' → [r, g, b, a]; unknown → opaque black. */
export function parseHexColor(color: string): [number, number, number, number] {
  const h = color.startsWith('#') ? color.slice(1) : color
  const ok = /^[0-9a-fA-F]+$/.test(h)
  if (ok && (h.length === 3 || h.length === 4)) {
    const v = h.split('').map((c) => parseInt(c + c, 16))
    return [v[0], v[1], v[2], h.length === 4 ? v[3] : 255]
  }
  if (ok && (h.length === 6 || h.length === 8)) {
    const v = [0, 2, 4, 6].map((k) => (k < h.length ? parseInt(h.slice(k, k + 2), 16) : 255))
    return [v[0], v[1], v[2], v[3]]
  }
  return [0, 0, 0, 255]
}

interface Regions {
  /** Raw ink mask (step 1). */
  ink: Mask
  /** Closed boundary mask (step 2). */
  mask: Mask
  /** Region id per pixel (0 = none); after growUnderInk also set on boundary pixels. */
  region: Int32Array
  /** RGBA per region id. */
  colors: [number, number, number, number][]
}

/** Steps 1–3. */
function computeRegions(frame: FillFrameInput, d: number): Regions {
  const ink = rasterizeInkMask(frame, d)
  const mask = closeMask(ink, closeRadiusPx(d))
  const region = new Int32Array(mask.width * mask.height)
  const colors: [number, number, number, number][] = [[0, 0, 0, 0]]
  const t = contentToRasterAffine(frame.content, d)
  const stack: number[] = []
  for (const fill of frame.fills) {
    const p = seedIndex(mask, t, fill.seed)
    if (p < 0 || mask.data[p] !== 0) continue
    let id = region[p]
    if (id === 0) {
      id = colors.length
      colors.push([0, 0, 0, 0])
      floodRegion(mask, region, p, id, stack)
    }
    colors[id] = parseHexColor(fill.color)
  }
  return { ink, mask, region, colors }
}

/**
 * Step 4: grow filled regions into boundary pixels (8-connected BFS). Stepping onto an ink pixel
 * costs 1 (limit `r`, Chebyshev-like); stepping onto a closing-added non-ink pixel costs 0, so
 * bridged gaps are always covered. Never enters non-boundary pixels (other regions).
 */
function growUnderInk({ ink, mask, region }: Regions, r: number): void {
  const { width, height, data: wall } = mask
  const isInk = ink.data
  const n = width * height
  const dist = new Uint8Array(n)
  let queue = new Int32Array(1024)
  let qEnd = 0
  // Seed: boundary pixels touching a filled region pixel.
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const p = row + x
      if (wall[p] === 0) continue
      let id = 0
      for (let dy = -1; dy <= 1 && id === 0; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= width) continue
          const q = yy * width + xx
          if (wall[q] === 0 && region[q] !== 0) {
            id = region[q]
            break
          }
        }
      }
      if (id === 0) continue
      region[p] = id
      dist[p] = isInk[p]
      if (qEnd === queue.length) queue = growQueue(queue)
      queue[qEnd++] = p
    }
  }
  for (let qi = 0; qi < qEnd; qi++) {
    const p = queue[qi]
    const k = dist[p]
    const y = (p / width) | 0
    const x = p - y * width
    const id = region[p]
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= height) continue
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        if (xx < 0 || xx >= width) continue
        const q = yy * width + xx
        if (wall[q] === 0 || region[q] !== 0) continue
        const kq = k + isInk[q]
        if (kq > r) continue
        region[q] = id
        dist[q] = kq
        if (qEnd === queue.length) queue = growQueue(queue)
        queue[qEnd++] = q
      }
    }
  }
}

function growQueue(q: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const bigger = new Int32Array(q.length * 2)
  bigger.set(q)
  return bigger
}

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1

function packRGBA([r, g, b, a]: [number, number, number, number]): number {
  return LITTLE_ENDIAN ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
}

/**
 * Full fill raster for a frame at density `pxPerPageUnit` (1 = print, ~0.25–0.5 = screen).
 * Frames without fills yield a fully transparent raster.
 */
export function computeFillRaster(frame: FillFrameInput, pxPerPageUnit: number): FillRasterData {
  const d = pxPerPageUnit
  const { width, height } = fillRasterSize(frame.bounds, d)
  const pageRect = { x: frame.bounds.x, y: frame.bounds.y, width: width / d, height: height / d }
  const data = new Uint8ClampedArray(width * height * 4)
  if (frame.fills.length === 0) return { width, height, data, pageRect }
  const regions = computeRegions(frame, d)
  const { region, colors } = regions
  if (colors.length === 1) return { width, height, data, pageRect }
  growUnderInk(regions, closeRadiusPx(d) + dilateRadiusPx(d))
  const packed = new Uint32Array(colors.length)
  for (let k = 1; k < colors.length; k++) packed[k] = packRGBA(colors[k])
  const out = new Uint32Array(data.buffer)
  for (let p = 0; p < region.length; p++) {
    const id = region[p]
    if (id !== 0) out[p] = packed[id]
  }
  return { width, height, data, pageRect }
}

/** Synchronous entry point for the print export worker (pxPerPageUnit = 1 at 300 DPI). */
export const renderFillRasterSync = computeFillRaster

/**
 * Fill eraser query: ids of fill actions whose seed lies in the same closed-mask region as
 * `contentPt`. Empty if the point is on ink (boundary) or outside the frame raster.
 * `pxPerPageUnit` is the screen density; it is snapped with displayFillDensity so regions match
 * the displayed raster.
 */
export function fillActionIdsInRegion(frame: FillFrameInput, contentPt: Point, pxPerPageUnit: number): string[] {
  if (frame.fills.length === 0) return []
  const d = displayFillDensity(pxPerPageUnit, frame.bounds)
  const mask = closedBoundaryMask(frame, d)
  const t = contentToRasterAffine(frame.content, d)
  const p = seedIndex(mask, t, contentPt)
  if (p < 0 || mask.data[p] !== 0) return []
  const region = new Int32Array(mask.width * mask.height)
  floodRegion(mask, region, p, 1, [])
  const ids: string[] = []
  for (const fill of frame.fills) {
    const q = seedIndex(mask, t, fill.seed)
    if (q >= 0 && region[q] === 1) ids.push(fill.id)
  }
  return ids
}
