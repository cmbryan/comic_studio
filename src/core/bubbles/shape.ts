/**
 * Procedural bubble geometry (SPEC §5.9), in PAGE coords. Shapes are unions of simple polygons:
 * render by stroking every polygon at 2× outline width, then filling every polygon, so the outline
 * only shows on the outside of the union (tail and body merge without seams).
 * Deterministic: jitter is seeded from the bubble id.
 */
import type { Point } from '../schema'
import type { BubbleLayout } from './layout'
import { hashString, seededRandom } from './rng'
import { SHAPE_JITTER } from './style'

export type Polygon = Point[]

export interface BubbleShape {
  /** Union of these = bubble body (incl. cloud bumps / burst spikes). */
  body: Polygon[]
  /** Tail parts (wedge, jagged bolt, or thought circles). Empty when there is no tail. */
  tail: Polygon[]
}

const TAU = Math.PI * 2
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Approximate polygon edge length (page px) used when sampling curves. */
const SEGMENT_PX = 6

function ellipsePerimeter(rx: number, ry: number): number {
  const h = ((rx - ry) * (rx - ry)) / ((rx + ry) * (rx + ry))
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
}

function ellipsePolygon(c: Point, rx: number, ry: number): Polygon {
  const n = clamp(Math.ceil(ellipsePerimeter(rx, ry) / SEGMENT_PX), 24, 480)
  const pts: Polygon = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU
    pts.push({ x: c.x + rx * Math.cos(t), y: c.y + ry * Math.sin(t) })
  }
  return pts
}

function circlePolygon(c: Point, r: number): Polygon {
  return ellipsePolygon(c, r, r)
}

/** Maps a fraction of the ellipse perimeter (0..1) to the parametric angle. */
function arcLengthParam(rx: number, ry: number): (frac: number) => number {
  const M = 720
  const cum = new Float64Array(M + 1)
  let px = rx
  let py = 0
  for (let i = 1; i <= M; i++) {
    const t = (i / M) * TAU
    const x = rx * Math.cos(t)
    const y = ry * Math.sin(t)
    cum[i] = cum[i - 1] + Math.hypot(x - px, y - py)
    px = x
    py = y
  }
  const total = cum[M]
  return (frac) => {
    const f = ((frac % 1) + 1) % 1
    const target = f * total
    let lo = 0
    let hi = M
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (cum[mid] < target) lo = mid
      else hi = mid
    }
    const seg = cum[hi] - cum[lo] || 1
    return ((lo + (target - cum[lo]) / seg) / M) * TAU
  }
}

/** Distance from the ellipse center to its boundary along unit direction u. */
function ellipseRadiusAlong(rx: number, ry: number, u: Point): number {
  return 1 / Math.sqrt((u.x / rx) ** 2 + (u.y / ry) ** 2)
}

function cloudBody(c: Point, layout: BubbleLayout, rand: () => number): Polygon[] {
  const { coreRx: rx, coreRy: ry, ornament: rb } = layout
  const n = Math.max(8, Math.round(ellipsePerimeter(rx, ry) / (1.45 * rb)))
  const param = arcLengthParam(rx, ry)
  const phase = rand()
  const parts: Polygon[] = [ellipsePolygon(c, rx, ry)]
  for (let i = 0; i < n; i++) {
    const t = param((i + phase + (rand() - 0.5) * 0.16) / n)
    const r = rb * (SHAPE_JITTER.bumpMin + rand() * (SHAPE_JITTER.bumpMax - SHAPE_JITTER.bumpMin))
    parts.push(circlePolygon({ x: c.x + rx * Math.cos(t), y: c.y + ry * Math.sin(t) }, r))
  }
  return parts
}

function burstBody(c: Point, layout: BubbleLayout, rand: () => number): Polygon {
  const { coreRx: rx, coreRy: ry, ornament: L } = layout
  const n = clamp(Math.round(ellipsePerimeter(rx, ry) / (1.3 * L)), 10, 26)
  const param = arcLengthParam(rx, ry)
  const phase = rand()
  const pts: Polygon = []
  for (let i = 0; i < n; i++) {
    // valley on the core ellipse
    const tv = param((i + phase + (rand() - 0.5) * 0.2) / n)
    pts.push({ x: c.x + rx * Math.cos(tv), y: c.y + ry * Math.sin(tv) })
    // spike tip pushed out along a blend of the normal and the radial direction
    const ts = param((i + 0.5 + phase + (rand() - 0.5) * 0.3) / n)
    const ex = rx * Math.cos(ts)
    const ey = ry * Math.sin(ts)
    const nx = Math.cos(ts) / rx
    const ny = Math.sin(ts) / ry
    const nl = Math.hypot(nx, ny)
    const rl = Math.hypot(ex, ey)
    let dx = nx / nl + ex / rl
    let dy = ny / nl + ey / rl
    const dl = Math.hypot(dx, dy)
    dx /= dl
    dy /= dl
    const len = L * (SHAPE_JITTER.spikeMin + rand() * (SHAPE_JITTER.spikeMax - SHAPE_JITTER.spikeMin))
    pts.push({ x: c.x + ex + dx * len, y: c.y + ey + dy * len })
  }
  return pts
}

/**
 * Distance from the center, along unit direction u, beyond which a tail tip shows outside the body.
 * Thought/shout use the nominal outer extent of bumps/spikes.
 */
function tailExitRadius(layout: BubbleLayout, u: Point): number {
  const orn = layout.variant === 'thought' || layout.variant === 'shout' ? layout.ornament : 0
  return ellipseRadiusAlong(layout.coreRx + orn, layout.coreRy + orn, u)
}

function speechTail(c: Point, tip: Point, u: Point, layout: BubbleLayout, sign: number): Polygon {
  const { coreRx: rx, coreRy: ry, fontPx } = layout
  const rCore = ellipseRadiusAlong(rx, ry, u)
  const E = { x: c.x + u.x * rCore * 0.9, y: c.y + u.y * rCore * 0.9 }
  const D = Math.hypot(tip.x - E.x, tip.y - E.y)
  const hb = Math.min(clamp(0.24 * Math.min(rx, ry), 0.3 * fontPx, 0.65 * fontPx), Math.max(0.2 * fontPx, 0.4 * D))
  const perp = { x: -u.y, y: u.x }
  const bend = sign * 0.12 * D
  const Q = { x: (E.x + tip.x) / 2 + perp.x * bend, y: (E.y + tip.y) / 2 + perp.y * bend }
  const K = 24
  const left: Point[] = []
  const right: Point[] = []
  for (let k = 0; k <= K; k++) {
    const f = k / K
    const p = {
      x: (1 - f) * (1 - f) * E.x + 2 * f * (1 - f) * Q.x + f * f * tip.x,
      y: (1 - f) * (1 - f) * E.y + 2 * f * (1 - f) * Q.y + f * f * tip.y,
    }
    const dx = 2 * (1 - f) * (Q.x - E.x) + 2 * f * (tip.x - Q.x)
    const dy = 2 * (1 - f) * (Q.y - E.y) + 2 * f * (tip.y - Q.y)
    const dl = Math.hypot(dx, dy) || 1
    const w = hb * (1 - f)
    left.push({ x: p.x - (dy / dl) * w, y: p.y + (dx / dl) * w })
    right.push({ x: p.x + (dy / dl) * w, y: p.y - (dx / dl) * w })
  }
  return [
    { x: c.x + perp.x * hb, y: c.y + perp.y * hb },
    ...left,
    ...right.slice(0, -1).reverse(),
    { x: c.x - perp.x * hb, y: c.y - perp.y * hb },
  ]
}

function shoutTail(c: Point, tip: Point, u: Point, layout: BubbleLayout, sign: number): Polygon[] {
  const { coreRx: rx, coreRy: ry, fontPx } = layout
  const rCore = ellipseRadiusAlong(rx, ry, u)
  const E = { x: c.x + u.x * rCore * 0.9, y: c.y + u.y * rCore * 0.9 }
  const D = Math.hypot(tip.x - E.x, tip.y - E.y)
  const hb = Math.min(clamp(0.3 * Math.min(rx, ry), 0.4 * fontPx, 0.8 * fontPx), Math.max(0.25 * fontPx, 0.45 * D))
  const perp = { x: -u.y, y: u.x }
  const a = sign * Math.min(0.7 * hb, 0.2 * D)
  // Lightning bolt = union of two overlapping tapered quads; the lateral offset between them
  // makes the zig-zag step (convex parts, so no self-intersection).
  const at = (f: number, s: number): Point => ({
    x: E.x + (tip.x - E.x) * f + perp.x * s,
    y: E.y + (tip.y - E.y) * f + perp.y * s,
  })
  const w1 = 0.45 * hb
  const w2 = 0.5 * hb
  const upper: Polygon = [
    { x: c.x + perp.x * hb, y: c.y + perp.y * hb },
    at(0, hb),
    at(0.58, a + w1),
    at(0.58, a - w1),
    at(0, -hb),
    { x: c.x - perp.x * hb, y: c.y - perp.y * hb },
  ]
  const lower: Polygon = [at(0.4, -0.15 * a + w2), at(1, 0), at(0.4, -0.15 * a - w2)]
  return [upper, lower]
}

function thoughtTrail(c: Point, u: Point, dist: number, layout: BubbleLayout): Polygon[] {
  // Shrinking circles from the cloud to the tip (smallest centered on the tip); longer trails get
  // more circles so the spacing stays comic-like.
  const outer = layout.ornament * SHAPE_JITTER.bumpMax
  const s0 = ellipseRadiusAlong(layout.coreRx + outer, layout.coreRy + outer, u) + 0.25 * layout.ornament
  const avail = dist - s0
  const r0 = clamp(avail * 0.18, 0.22 * layout.fontPx, 0.5 * layout.fontPx)
  const n = avail < 2.4 * r0 ? 1 : clamp(Math.round(avail / (2.6 * r0)), 2, 6)
  const rLast = 0.4 * r0
  const radii = Array.from({ length: n }, (_, k) => (n === 1 ? rLast : r0 + ((rLast - r0) * k) / (n - 1)))
  const first = s0 + radii[0] * 1.2
  return radii.map((r, k) => {
    const d = n === 1 ? dist : first + ((dist - first) * k) / (n - 1)
    return circlePolygon({ x: c.x + u.x * d, y: c.y + u.y * d }, r)
  })
}

/** Whether a (page) tail tip is far enough outside the body to draw a tail. */
export function tailVisible(layout: BubbleLayout, center: Point, tailTip: Point | null): boolean {
  if (!tailTip || layout.variant === 'caption') return false
  const dx = tailTip.x - center.x
  const dy = tailTip.y - center.y
  const dist = Math.hypot(dx, dy)
  if (dist < 1e-6) return false
  return dist > tailExitRadius(layout, { x: dx / dist, y: dy / dist }) + 0.35 * layout.fontPx
}

/** Body + tail polygons in page coords. `seedId` is the bubble id (shape jitter seed). */
export function bubbleShape(seedId: string, layout: BubbleLayout, center: Point, tailTip: Point | null): BubbleShape {
  const rand = seededRandom(hashString(seedId))
  const sign = rand() < 0.5 ? -1 : 1
  let body: Polygon[]
  switch (layout.variant) {
    case 'caption': {
      const { coreRx: a, coreRy: b } = layout
      body = [[
        { x: center.x - a, y: center.y - b },
        { x: center.x + a, y: center.y - b },
        { x: center.x + a, y: center.y + b },
        { x: center.x - a, y: center.y + b },
      ]]
      return { body, tail: [] }
    }
    case 'speech':
      body = [ellipsePolygon(center, layout.coreRx, layout.coreRy)]
      break
    case 'thought':
      body = cloudBody(center, layout, rand)
      break
    case 'shout':
      body = [burstBody(center, layout, rand)]
      break
  }
  if (!tailTip || !tailVisible(layout, center, tailTip)) return { body, tail: [] }
  const dist = Math.hypot(tailTip.x - center.x, tailTip.y - center.y)
  const u = { x: (tailTip.x - center.x) / dist, y: (tailTip.y - center.y) / dist }
  const tail =
    layout.variant === 'speech'
      ? [speechTail(center, tailTip, u, layout, sign)]
      : layout.variant === 'shout'
        ? shoutTail(center, tailTip, u, layout, sign)
        : thoughtTrail(center, u, dist, layout)
  return { body, tail }
}

/** Even-odd point-in-polygon. */
export function pointInPolygon(pt: Point, poly: Polygon): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function pointInParts(pt: Point, parts: readonly Polygon[]): boolean {
  return parts.some((p) => pointInPolygon(pt, p))
}
