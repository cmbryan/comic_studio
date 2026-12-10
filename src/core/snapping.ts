/**
 * Frame snapping (SPEC §5.3): to other frames' edges (aligned, or one gutter apart) and to the
 * trim, bleed and safe-area guides (plus the spread gutter fold). All values in page px.
 * Callers convert their screen-space threshold with `thresholdPx / camera.scale`.
 */
import { FRAME_GUTTER_PX } from './constants'
import { bleedRect, cornerAnchor, edgeAxis, gutterFoldX, handlePoint, safeRects, trimRect, type Corner, type Edge } from './geometry'
import type { PageConfig, PageLayoutType, Point, Rect } from './schema'

export interface SnapTargets {
  xs: number[]
  ys: number[]
}

/** Lines that produced a snap, for drawing guides. */
export interface SnapGuides {
  xs: number[]
  ys: number[]
}

export const NO_GUIDES: SnapGuides = { xs: [], ys: [] }

/** Default snap distance on screen (CSS px). */
export const SNAP_THRESHOLD_SCREEN_PX = 12

const uniq = (v: number[]) => [...new Set(v)]

export function buildSnapTargets(
  config: PageConfig,
  layout: PageLayoutType,
  otherFrames: readonly Rect[],
  gutter = FRAME_GUTTER_PX,
): SnapTargets {
  const xs: number[] = []
  const ys: number[] = []
  const boxes = [trimRect(config, layout), bleedRect(config, layout), ...safeRects(config, layout)]
  for (const b of boxes) {
    xs.push(b.x, b.x + b.width)
    ys.push(b.y, b.y + b.height)
  }
  const fold = gutterFoldX(config, layout)
  if (fold !== null) xs.push(fold)
  for (const f of otherFrames) {
    const r = f.x + f.width
    const b = f.y + f.height
    xs.push(f.x, r, f.x - gutter, r + gutter)
    ys.push(f.y, b, f.y - gutter, b + gutter)
  }
  return { xs: uniq(xs), ys: uniq(ys) }
}

export interface SnapResult {
  /** Snapped value (== input when nothing within threshold). */
  value: number
  /** Target line snapped to, or null. */
  target: number | null
}

/** Snap a single coordinate to the nearest target within threshold. */
export function snapValue(value: number, targets: readonly number[], threshold: number): SnapResult {
  let best: number | null = null
  let bestD = threshold
  for (const t of targets) {
    const d = Math.abs(t - value)
    if (d <= bestD) {
      bestD = d
      best = t
    }
  }
  return best === null ? { value, target: null } : { value: best, target: best }
}

/** Best delta to snap any of `values` onto a target (smallest move wins). */
function snapAny(values: readonly number[], targets: readonly number[], threshold: number): { delta: number; target: number | null } {
  let delta = 0
  let target: number | null = null
  let bestD = Infinity
  for (const v of values) {
    const s = snapValue(v, targets, threshold)
    if (s.target !== null && Math.abs(s.value - v) < bestD) {
      bestD = Math.abs(s.value - v)
      delta = s.value - v
      target = s.target
    }
  }
  return { delta, target }
}

/** Snap a moving rect: returns the correction to add to its position, and the guides hit. */
export function snapRectMove(rect: Rect, targets: SnapTargets, threshold: number): { dx: number; dy: number; guides: SnapGuides } {
  const sx = snapAny([rect.x, rect.x + rect.width], targets.xs, threshold)
  const sy = snapAny([rect.y, rect.y + rect.height], targets.ys, threshold)
  return {
    dx: sx.delta,
    dy: sy.delta,
    guides: { xs: sx.target === null ? [] : [sx.target], ys: sy.target === null ? [] : [sy.target] },
  }
}

/** Snap the page coordinate an edge handle is being dragged to. */
export function snapEdge(edge: Edge, value: number, targets: SnapTargets, threshold: number): { value: number; guides: SnapGuides } {
  const axis = edgeAxis(edge)
  const s = snapValue(value, axis === 'x' ? targets.xs : targets.ys, threshold)
  const line = s.target === null ? [] : [s.target]
  return { value: s.value, guides: axis === 'x' ? { xs: line, ys: [] } : { xs: [], ys: line } }
}

/**
 * Snap a uniform corner scale. `k` is the unsnapped factor; the dragged corner's x or y (whichever
 * is closer to a target) is snapped and k recomputed from it, so the aspect ratio stays locked.
 */
export function snapCornerScale(
  rect: Rect,
  corner: Corner,
  k: number,
  targets: SnapTargets,
  threshold: number,
  minK = 0,
): { k: number; guides: SnapGuides } {
  const a = cornerAnchor(rect, corner)
  const c = handlePoint(rect, corner)
  const moved: Point = { x: a.x + k * (c.x - a.x), y: a.y + k * (c.y - a.y) }
  const sx = snapValue(moved.x, targets.xs, threshold)
  const sy = snapValue(moved.y, targets.ys, threshold)
  const dX = sx.target === null ? Infinity : Math.abs(sx.value - moved.x)
  const dY = sy.target === null ? Infinity : Math.abs(sy.value - moved.y)
  if (dX === Infinity && dY === Infinity) return { k, guides: NO_GUIDES }
  if (dX <= dY && c.x !== a.x) {
    const kx = (sx.value - a.x) / (c.x - a.x)
    if (kx >= minK) return { k: kx, guides: { xs: [sx.value], ys: [] } }
  }
  if (sy.target !== null && c.y !== a.y) {
    const ky = (sy.value - a.y) / (c.y - a.y)
    if (ky >= minK) return { k: ky, guides: { xs: [], ys: [sy.value] } }
  }
  return { k, guides: NO_GUIDES }
}
