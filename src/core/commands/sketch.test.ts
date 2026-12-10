import { describe, expect, it } from 'vitest'
import { DEFAULT_SKETCH_OPACITY } from '../constants'
import { createFrame, createProject } from '../factories'
import { defaultSketchTransform } from '../image/placement'
import type { AssetMeta, ComicProject, SketchTransform } from '../schema'
import { addFrame } from './frames'
import { registerAsset, setPageBackground } from './pages'
import {
  normalizeDeg,
  panSketch,
  pinchSketch,
  pruneUnusedAssets,
  removeSketch,
  resetSketchTransform,
  scaleRotateSketch,
  setSketch,
  setSketchLocked,
  setSketchOpacity,
  setSketchVisible,
  sketchCenter,
  updateSketchTransform,
} from './sketch'
import { CommandError } from './util'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

const A: AssetMeta = { id: 'a'.repeat(64), mime: 'image/jpeg', widthPx: 800, heightPx: 400 }
const B: AssetMeta = { id: 'b'.repeat(64), mime: 'image/jpeg', widthPx: 300, heightPx: 600 }

function fixture(): { p: ComicProject; pageId: string; frameId: string; otherId: string } {
  let p = createProject({ widthPx: 1000, heightPx: 1500 })
  const pageId = p.pages[0].id
  const f = createFrame({ x: 100, y: 100, width: 400, height: 300 })
  f.content = { offsetX: 20, offsetY: 10, scale: 2 }
  const g = createFrame({ x: 100, y: 500, width: 400, height: 300 })
  p = addFrame(p, pageId, undefined, f).project
  p = addFrame(p, pageId, undefined, g).project
  return { p: deepFreeze(p), pageId, frameId: f.id, otherId: g.id }
}

const frameOf = (p: ComicProject, id: string) => p.pages[0].frames.find((f) => f.id === id)!

const close = (a: SketchTransform, b: SketchTransform) => {
  expect(a.x).toBeCloseTo(b.x, 6)
  expect(a.y).toBeCloseTo(b.y, 6)
  expect(a.scale).toBeCloseTo(b.scale, 9)
  expect(a.rotationDeg).toBeCloseTo(b.rotationDeg, 6)
}

describe('sketch commands', () => {
  it('setSketch registers the asset and places it cover-fitted, visible, unlocked', () => {
    const { p, pageId, frameId, otherId } = fixture()
    const q = setSketch(p, pageId, frameId, A)
    const f = frameOf(q, frameId)
    expect(q.assets[A.id]).toEqual(A)
    expect(f.sketch).toEqual({ visible: true, opacity: DEFAULT_SKETCH_OPACITY, locked: false, assetId: A.id, transform: defaultSketchTransform(f, 800, 400) })
    expect(frameOf(q, otherId)).toBe(frameOf(p, otherId))
    expect(frameOf(p, frameId).sketch.assetId).toBeUndefined()
  })

  it('replacing a sketch unregisters the old asset unless still referenced', () => {
    const { p, pageId, frameId, otherId } = fixture()
    let q = setSketch(p, pageId, frameId, A)
    q = setSketchLocked(q, pageId, frameId, true)
    q = setSketch(q, pageId, frameId, B)
    expect(Object.keys(q.assets)).toEqual([B.id])
    expect(frameOf(q, frameId).sketch.locked).toBe(false)
    expect(frameOf(q, frameId).sketch.assetId).toBe(B.id)

    // A also used by the other frame → kept
    let r = setSketch(p, pageId, otherId, A)
    r = setSketch(r, pageId, frameId, A)
    r = setSketch(r, pageId, frameId, B)
    expect(Object.keys(r.assets).sort()).toEqual([A.id, B.id])
  })

  it('keeps a custom opacity when replacing', () => {
    const { p, pageId, frameId } = fixture()
    let q = setSketch(p, pageId, frameId, A)
    q = setSketchOpacity(q, pageId, frameId, 0.5)
    q = setSketch(q, pageId, frameId, B)
    expect(frameOf(q, frameId).sketch.opacity).toBe(0.5)
  })

  it('updateSketchTransform replaces the transform; same values = same project', () => {
    const { p, pageId, frameId } = fixture()
    const q = setSketch(p, pageId, frameId, A)
    const t = { x: 1, y: 2, scale: 0.5, rotationDeg: 15 }
    const r = updateSketchTransform(q, pageId, frameId, t)
    expect(frameOf(r, frameId).sketch.transform).toEqual(t)
    expect(updateSketchTransform(r, pageId, frameId, { ...t })).toBe(r)
    expect(() => updateSketchTransform(p, pageId, frameId, t)).toThrow(CommandError)
  })

  it('resetSketchTransform restores the default fit', () => {
    const { p, pageId, frameId } = fixture()
    const q = setSketch(p, pageId, frameId, A)
    const moved = updateSketchTransform(q, pageId, frameId, { x: 9, y: 9, scale: 3, rotationDeg: 45 })
    const r = resetSketchTransform(moved, pageId, frameId)
    expect(frameOf(r, frameId).sketch.transform).toEqual(frameOf(q, frameId).sketch.transform)
    expect(resetSketchTransform(r, pageId, frameId)).toBe(r)
  })

  it('lock / visibility / opacity toggle; no-ops return the same project', () => {
    const { p, pageId, frameId } = fixture()
    const q = setSketch(p, pageId, frameId, A)
    const locked = setSketchLocked(q, pageId, frameId, true)
    expect(frameOf(locked, frameId).sketch.locked).toBe(true)
    expect(setSketchLocked(locked, pageId, frameId, true)).toBe(locked)
    const hidden = setSketchVisible(locked, pageId, frameId, false)
    expect(frameOf(hidden, frameId).sketch.visible).toBe(false)
    expect(frameOf(setSketchVisible(hidden, pageId, frameId, true), frameId).sketch.visible).toBe(true)
    expect(frameOf(setSketchOpacity(q, pageId, frameId, 7), frameId).sketch.opacity).toBe(1)
    expect(() => setSketchLocked(p, pageId, frameId, true)).toThrow(CommandError)
  })

  it('removeSketch clears the sketch and its unused asset', () => {
    const { p, pageId, frameId } = fixture()
    const q = setSketchLocked(setSketch(p, pageId, frameId, A), pageId, frameId, true)
    const r = removeSketch(q, pageId, frameId)
    const s = frameOf(r, frameId).sketch
    expect(s.assetId).toBeUndefined()
    expect(s.locked).toBe(false)
    expect(s.visible).toBe(true)
    expect(r.assets).toEqual({})
    expect(removeSketch(r, pageId, frameId)).toBe(r)
  })

  it('pruneUnusedAssets keeps background images', () => {
    const { p, pageId } = fixture()
    const q = setPageBackground(registerAsset(registerAsset(p, A), B), pageId, { type: 'image', color: '#FFFFFF', assetId: B.id })
    expect(Object.keys(pruneUnusedAssets(q).assets)).toEqual([B.id])
    const r = pruneUnusedAssets(q)
    expect(pruneUnusedAssets(r)).toBe(r)
  })
})

describe('placement math', () => {
  const img = { width: 200, height: 100 }
  const t0: SketchTransform = { x: 10, y: 20, scale: 2, rotationDeg: 0 }

  it('pans', () => {
    expect(panSketch(t0, 5, -3)).toEqual({ x: 15, y: 17, scale: 2, rotationDeg: 0 })
  })

  it('scales and rotates about the center', () => {
    const t = scaleRotateSketch(t0, img, 0.5, 30)
    expect(sketchCenter(t, img)).toEqual(sketchCenter(t0, img))
    expect(t.scale).toBe(1)
    expect(t.rotationDeg).toBe(30)
    expect(scaleRotateSketch(t0, img, 1, 200).rotationDeg).toBe(-160)
  })

  it('normalizes angles to (-180, 180]', () => {
    expect(normalizeDeg(180)).toBe(180)
    expect(normalizeDeg(-180)).toBe(180)
    expect(normalizeDeg(370)).toBe(10)
    expect(Object.is(normalizeDeg(-360), 0)).toBe(true)
  })

  it('pinch: same pointers = identity; pure translation = pan', () => {
    const a = { x: 0, y: 0 }
    const b = { x: 100, y: 0 }
    close(pinchSketch(t0, img, a, b, a, b), t0)
    close(pinchSketch(t0, img, a, b, { x: 5, y: 7 }, { x: 105, y: 7 }), panSketch(t0, 5, 7))
  })

  it('pinch: spreading fingers about the center scales about the center', () => {
    const c = sketchCenter(t0, img) // (210, 120)
    const t = pinchSketch(t0, img, { x: c.x - 50, y: c.y }, { x: c.x + 50, y: c.y }, { x: c.x - 100, y: c.y }, { x: c.x + 100, y: c.y })
    expect(t.scale).toBeCloseTo(4)
    expect(sketchCenter(t, img).x).toBeCloseTo(c.x)
    expect(sketchCenter(t, img).y).toBeCloseTo(c.y)
  })

  it('pinch: a quarter twist about a finger rotates the center around it', () => {
    const a = { x: 0, y: 0 }
    const t = pinchSketch(t0, img, a, { x: 100, y: 0 }, a, { x: 0, y: 100 })
    expect(t.rotationDeg).toBeCloseTo(90)
    expect(t.scale).toBeCloseTo(2)
    const c0 = sketchCenter(t0, img)
    const c1 = sketchCenter(t, img)
    // rotate c0 by +90° about a: (x, y) → (−y, x)
    expect(c1.x).toBeCloseTo(-c0.y)
    expect(c1.y).toBeCloseTo(c0.x)
  })

  it('pinch: scale limits clamp', () => {
    const t = pinchSketch(t0, img, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 1000, y: 0 }, { min: 0.5, max: 3 })
    expect(t.scale).toBe(3)
  })
})
