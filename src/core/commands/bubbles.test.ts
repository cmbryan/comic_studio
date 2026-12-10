import { describe, expect, it } from 'vitest'
import { anchorBubble, resolveBubble } from '../bubbles/position'
import { createFrame, createProject } from '../factories'
import { scaleFrameFromCorner, unanchorBubble } from '../geometry'
import type { ComicProject } from '../schema'
import {
  addBubble,
  addFrame,
  defaultTailTip,
  deleteBubble,
  deleteFrame,
  dropBubble,
  moveBubble,
  setBubbleSize,
  setBubbleTail,
  setBubbleText,
  setBubbleVariant,
  setBubbleWidth,
  updateFrame,
} from './index'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

/** One page with frame A (content offset + scale 2) and frame B. */
function fixture(): { p: ComicProject; pageId: string; a: string; b: string } {
  let p = createProject({ widthPx: 2000, heightPx: 3000 })
  const pageId = p.pages[0].id
  const fa = createFrame({ x: 100, y: 100, width: 800, height: 600 })
  fa.content = { offsetX: 10, offsetY: 20, scale: 2 }
  const fb = createFrame({ x: 100, y: 1000, width: 800, height: 600 })
  p = addFrame(p, pageId, undefined, fa).project
  p = addFrame(p, pageId, undefined, fb).project
  return { p: deepFreeze(p), pageId, a: fa.id, b: fb.id }
}

const page0 = (p: ComicProject) => p.pages[0]
const bubble0 = (p: ComicProject, id: string) => page0(p).bubbles.find((b) => b.id === id)!
const resolved = (p: ComicProject, id: string) => resolveBubble(page0(p), bubble0(p, id))

describe('addBubble', () => {
  it('outside frames: unanchored, default down-left tail', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 1500, y: 2500 })
    const b = bubble0(r.project, r.bubbleId)
    expect(b.anchorFrameId).toBeNull()
    expect({ x: b.x, y: b.y }).toEqual({ x: 1500, y: 2500 })
    expect(b.tailTip).toEqual(defaultTailTip({ x: 1500, y: 2500 }))
    expect(b.tailTip!.x).toBeLessThan(b.x)
    expect(b.tailTip!.y).toBeGreaterThan(b.y)
    expect(b.text).toBe('')
  })

  it('center inside a frame: auto-anchored, page position preserved', () => {
    const { p, pageId, a } = fixture()
    const r = addBubble(p, pageId, 'thought', { x: 400, y: 300 }, { text: 'hmm' })
    const b = bubble0(r.project, r.bubbleId)
    expect(b.anchorFrameId).toBe(a)
    expect(resolved(r.project, r.bubbleId).center).toEqual({ x: 400, y: 300 })
    expect(resolved(r.project, r.bubbleId).tailTip).toEqual(defaultTailTip({ x: 400, y: 300 }))
    expect(b.text).toBe('hmm')
  })

  it('caption has no tail', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'caption', { x: 400, y: 300 })
    expect(bubble0(r.project, r.bubbleId).tailTip).toBeNull()
  })
})

describe('move / drop', () => {
  it('moves center and tail together; drop anchors to the frame under the center', () => {
    const { p, pageId, b } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 1500, y: 300 })
    const before = resolved(r.project, r.bubbleId)
    let q = moveBubble(r.project, pageId, r.bubbleId, { x: 500, y: 1300 })
    expect(bubble0(q, r.bubbleId).anchorFrameId).toBeNull() // not until drop
    const mid = resolved(q, r.bubbleId)
    expect(mid.center).toEqual({ x: 500, y: 1300 })
    expect(mid.tailTip).toEqual({ x: before.tailTip!.x - 1000, y: before.tailTip!.y + 1000 })
    q = dropBubble(q, pageId, r.bubbleId)
    expect(bubble0(q, r.bubbleId).anchorFrameId).toBe(b)
    expect(resolved(q, r.bubbleId).center).toEqual(mid.center)
    expect(resolved(q, r.bubbleId).tailTip).toEqual(mid.tailTip)
  })

  it('drop outside all frames unanchors', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 400, y: 300 })
    let q = moveBubble(r.project, pageId, r.bubbleId, { x: 1500, y: 2500 })
    q = dropBubble(q, pageId, r.bubbleId)
    const bb = bubble0(q, r.bubbleId)
    expect(bb.anchorFrameId).toBeNull()
    expect({ x: bb.x, y: bb.y }).toEqual({ x: 1500, y: 2500 })
  })

  it('anchored bubble follows a moved frame and keeps its size when the frame scales', () => {
    const { p, pageId, a } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 400, y: 300 }, { width: 300 })
    const frame = page0(r.project).frames.find((f) => f.id === a)!
    const before = resolved(r.project, r.bubbleId)
    const moved = updateFrame(r.project, pageId, { ...frame, bounds: { ...frame.bounds, x: frame.bounds.x + 50, y: frame.bounds.y + 70 } })
    expect(resolved(moved, r.bubbleId).center).toEqual({ x: before.center.x + 50, y: before.center.y + 70 })
    const scaled = updateFrame(r.project, pageId, scaleFrameFromCorner(frame, 'se', 1.5))
    const sb = bubble0(scaled, r.bubbleId)
    expect(sb.width).toBe(300)
    expect(sb.sizePreset).toBe('normal')
  })
})

describe('width, tail, text, size, variant, delete', () => {
  it('setBubbleWidth rounds and is a no-op when unchanged', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 1500, y: 2500 }, { width: 400 })
    const q = setBubbleWidth(r.project, pageId, r.bubbleId, 612.4)
    expect(bubble0(q, r.bubbleId).width).toBe(612)
    expect(setBubbleWidth(q, pageId, r.bubbleId, 612)).toBe(q)
  })

  it('setBubbleTail takes page coords (anchored → content coords); ignored for captions', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 400, y: 300 })
    const q = setBubbleTail(r.project, pageId, r.bubbleId, { x: 210, y: 520 })
    expect(resolved(q, r.bubbleId).tailTip).toEqual({ x: 210, y: 520 })
    // content origin (110, 120), scale 2 → content (50, 200)
    expect(bubble0(q, r.bubbleId).tailTip).toEqual({ x: 50, y: 200 })
    const c = addBubble(p, pageId, 'caption', { x: 400, y: 300 })
    expect(setBubbleTail(c.project, pageId, c.bubbleId, { x: 1, y: 2 })).toBe(c.project)
  })

  it('setBubbleText / setBubbleSize', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 400, y: 300 })
    const q = setBubbleText(r.project, pageId, r.bubbleId, 'Hello!')
    expect(bubble0(q, r.bubbleId).text).toBe('Hello!')
    expect(setBubbleText(q, pageId, r.bubbleId, 'Hello!')).toBe(q)
    expect(bubble0(setBubbleSize(q, pageId, r.bubbleId, 'big'), r.bubbleId).sizePreset).toBe('big')
  })

  it('setBubbleVariant drops the tail for captions and restores a default tail after', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 1500, y: 2500 })
    const cap = setBubbleVariant(r.project, pageId, r.bubbleId, 'caption')
    expect(bubble0(cap, r.bubbleId)).toMatchObject({ variant: 'caption', tailTip: null })
    const back = setBubbleVariant(cap, pageId, r.bubbleId, 'shout')
    expect(bubble0(back, r.bubbleId).variant).toBe('shout')
    expect(resolved(back, r.bubbleId).tailTip).toEqual(defaultTailTip({ x: 1500, y: 2500 }))
    const thought = setBubbleVariant(r.project, pageId, r.bubbleId, 'thought')
    expect(bubble0(thought, r.bubbleId).tailTip).toEqual(bubble0(r.project, r.bubbleId).tailTip)
  })

  it('deleteBubble removes it; unknown ids throw', () => {
    const { p, pageId } = fixture()
    const r = addBubble(p, pageId, 'speech', { x: 400, y: 300 })
    const q = deleteBubble(r.project, pageId, r.bubbleId)
    expect(page0(q).bubbles).toHaveLength(0)
    expect(() => deleteBubble(q, pageId, r.bubbleId)).toThrow()
  })
})

describe('frame delete detaches bubbles (same semantics as anchorBubble)', () => {
  it('geometry.unanchorBubble ≡ core/bubbles anchorBubble(…, null)', () => {
    const { p, pageId, a } = fixture()
    let q = addBubble(p, pageId, 'speech', { x: 400, y: 300 }).project
    q = setBubbleTail(q, pageId, page0(q).bubbles[0].id, { x: 333, y: 444 })
    const page = page0(q)
    const bubble = page.bubbles[0]
    const frame = page.frames.find((f) => f.id === a)!
    expect(unanchorBubble(bubble, frame)).toEqual(anchorBubble(page, bubble, null))
    const after = deleteFrame(q, pageId, a)
    const db = page0(after).bubbles[0]
    expect(db.anchorFrameId).toBeNull()
    expect(resolveBubble(page0(after), db).center).toEqual({ x: 400, y: 300 })
    expect(resolveBubble(page0(after), db).tailTip).toEqual({ x: 333, y: 444 })
  })
})
