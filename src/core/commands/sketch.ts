/**
 * Sketch commands (SPEC §5.6 steps 4 & 6): one reference sketch per frame; place (transform),
 * lock, hide/show, remove. Plus the pure placement math the input layer uses (pan / pinch / twist,
 * rotate & scale about the sketch center). Pure: project in → new project out.
 */
import { DEFAULT_SKETCH_OPACITY } from '../constants'
import { defaultSketchTransform } from '../image/placement'
import type { AssetMeta, ComicFrame, ComicProject, Point, SketchTransform } from '../schema'
import { CommandError, mapFrame } from './util'
import { registerAsset } from './pages'

type Sketch = ComicFrame['sketch']

function mapSketch(project: ComicProject, pageId: string, frameId: string, fn: (s: Sketch, f: ComicFrame) => Sketch): ComicProject {
  return mapFrame(project, pageId, frameId, (f) => {
    const sketch = fn(f.sketch, f)
    return sketch === f.sketch ? f : { ...f, sketch }
  })
}

function requireSketch(s: Sketch): Sketch & { assetId: string } {
  if (!s.assetId) throw new CommandError('Frame has no sketch')
  return s as Sketch & { assetId: string }
}

/** Asset ids referenced by any frame sketch or page background. */
export function referencedAssetIds(project: ComicProject): Set<string> {
  const ids = new Set<string>()
  for (const page of project.pages) {
    if (page.background.assetId) ids.add(page.background.assetId)
    for (const f of page.frames) if (f.sketch.assetId) ids.add(f.sketch.assetId)
  }
  return ids
}

/** Drop registry entries nothing references (same project if none). */
export function pruneUnusedAssets(project: ComicProject): ComicProject {
  const used = referencedAssetIds(project)
  const unused = Object.keys(project.assets).filter((id) => !used.has(id))
  if (!unused.length) return project
  const assets = { ...project.assets }
  for (const id of unused) delete assets[id]
  return { ...project, assets }
}

/**
 * Add or replace the frame's sketch: registers the asset and places it cover-fitted (defaultSketchTransform),
 * visible and unlocked (ready to place). Opacity is kept. A replaced asset is unregistered if unused.
 */
export function setSketch(project: ComicProject, pageId: string, frameId: string, asset: AssetMeta): ComicProject {
  const withAsset = registerAsset(project, asset)
  const next = mapSketch(withAsset, pageId, frameId, (s, f) => ({
    visible: true,
    opacity: s.opacity > 0 ? s.opacity : DEFAULT_SKETCH_OPACITY,
    locked: false,
    assetId: asset.id,
    transform: defaultSketchTransform(f, asset.widthPx, asset.heightPx),
  }))
  return pruneUnusedAssets(next)
}

/** Remove the frame's sketch (fields reset to defaults); its asset is unregistered if unused. */
export function removeSketch(project: ComicProject, pageId: string, frameId: string): ComicProject {
  const next = mapSketch(project, pageId, frameId, (s) =>
    s.assetId ? { visible: true, opacity: s.opacity, locked: false, transform: { x: 0, y: 0, scale: 1, rotationDeg: 0 } } : s,
  )
  return pruneUnusedAssets(next)
}

export function updateSketchTransform(project: ComicProject, pageId: string, frameId: string, transform: SketchTransform): ComicProject {
  return mapSketch(project, pageId, frameId, (s) => {
    requireSketch(s)
    const t = s.transform
    if (t.x === transform.x && t.y === transform.y && t.scale === transform.scale && t.rotationDeg === transform.rotationDeg) return s
    return { ...s, transform: { ...transform } }
  })
}

/** Back to the default cover-fit placement ("Fit"). */
export function resetSketchTransform(project: ComicProject, pageId: string, frameId: string): ComicProject {
  return mapFrame(project, pageId, frameId, (f) => {
    const s = requireSketch(f.sketch)
    const meta = project.assets[s.assetId]
    if (!meta) throw new CommandError(`Asset ${s.assetId} not registered`)
    return mapFrameSketchTransform(f, defaultSketchTransform(f, meta.widthPx, meta.heightPx))
  })
}

function mapFrameSketchTransform(f: ComicFrame, t: SketchTransform): ComicFrame {
  const o = f.sketch.transform
  if (o.x === t.x && o.y === t.y && o.scale === t.scale && o.rotationDeg === t.rotationDeg) return f
  return { ...f, sketch: { ...f.sketch, transform: t } }
}

export function setSketchLocked(project: ComicProject, pageId: string, frameId: string, locked: boolean): ComicProject {
  return mapSketch(project, pageId, frameId, (s) => (s.locked === locked ? s : { ...requireSketch(s), locked }))
}

export function setSketchVisible(project: ComicProject, pageId: string, frameId: string, visible: boolean): ComicProject {
  return mapSketch(project, pageId, frameId, (s) => (s.visible === visible ? s : { ...requireSketch(s), visible }))
}

export function setSketchOpacity(project: ComicProject, pageId: string, frameId: string, opacity: number): ComicProject {
  const o = Math.min(1, Math.max(0.05, opacity))
  return mapSketch(project, pageId, frameId, (s) => (s.opacity === o ? s : { ...requireSketch(s), opacity: o }))
}

// --- placement math (content coords) -------------------------------------------------------------

export interface ImageSize {
  width: number
  height: number
}

/** Sketch center in content coords. */
export function sketchCenter(t: SketchTransform, img: ImageSize): Point {
  return { x: t.x + (img.width * t.scale) / 2, y: t.y + (img.height * t.scale) / 2 }
}

function withCenter(center: Point, scale: number, rotationDeg: number, img: ImageSize): SketchTransform {
  return { x: center.x - (img.width * scale) / 2, y: center.y - (img.height * scale) / 2, scale, rotationDeg: normalizeDeg(rotationDeg) }
}

/** Angle in (-180, 180]. */
export function normalizeDeg(deg: number): number {
  let d = deg % 360
  if (d <= -180) d += 360
  if (d > 180) d -= 360
  return d === 0 ? 0 : d // no -0
}

/** Move by a content-space delta. */
export function panSketch(t: SketchTransform, dx: number, dy: number): SketchTransform {
  return { ...t, x: t.x + dx, y: t.y + dy }
}

/** Scale and/or rotate about the sketch center. */
export function scaleRotateSketch(t: SketchTransform, img: ImageSize, factor: number, deltaDeg: number): SketchTransform {
  return withCenter(sketchCenter(t, img), t.scale * factor, t.rotationDeg + deltaDeg, img)
}

/**
 * Two-pointer placement: the similarity (translate + uniform scale + rotation) that maps the start
 * pointer pair (a0, b0) onto the current pair (a, b), applied to the start transform. Content coords.
 * `scaleLimits` clamps the resulting scale.
 */
export function pinchSketch(
  start: SketchTransform,
  img: ImageSize,
  a0: Point,
  b0: Point,
  a: Point,
  b: Point,
  scaleLimits: { min: number; max: number } = { min: 0, max: Infinity },
): SketchTransform {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y)
  const d1 = Math.hypot(b.x - a.x, b.y - a.y)
  if (d0 < 1e-6 || d1 < 1e-6) return start
  const scale = Math.min(scaleLimits.max, Math.max(scaleLimits.min, start.scale * (d1 / d0)))
  const k = scale / start.scale
  const theta = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x)
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }
  const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const c0 = sketchCenter(start, img)
  const vx = c0.x - m0.x
  const vy = c0.y - m0.y
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)
  const center = { x: m1.x + k * (cos * vx - sin * vy), y: m1.y + k * (sin * vx + cos * vy) }
  return withCenter(center, scale, start.rotationDeg + (theta * 180) / Math.PI, img)
}
