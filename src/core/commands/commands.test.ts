import { describe, expect, it } from 'vitest'
import { FRAME_GUTTER_PX } from '../constants'
import { createBubble, createFrame, createInkStroke, createProject } from '../factories'
import { bubbleCenterOnPage, contentToPage } from '../geometry'
import type { ComicProject } from '../schema'
import {
  addFrame,
  addPage,
  applyFrameTemplate,
  bringFrameForward,
  deleteFrame,
  deletePage,
  duplicateFrame,
  duplicatePage,
  movePage,
  registerAsset,
  sendFrameBackward,
  setPageBackground,
  updateFrame,
} from './index'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

/** Project with 3 pages; page 0 has two frames, one with a stroke and an anchored bubble. */
function fixture(): ComicProject {
  let p = createProject({ widthPx: 1000, heightPx: 1500 })
  p = addPage(p, 'spread').project
  p = addPage(p, 'single').project
  const pageId = p.pages[0].id
  const a = createFrame({ x: 100, y: 100, width: 400, height: 300 })
  a.content = { offsetX: 10, offsetY: 20, scale: 2 }
  a.inkStrokes.push(createInkStroke([{ x: 1, y: 2, pressure: 0.5 }], { simulatedPressure: true }))
  const b = createFrame({ x: 100, y: 500, width: 400, height: 300 })
  p = addFrame(p, pageId, undefined, a).project
  p = addFrame(p, pageId, undefined, b).project
  const bubble = createBubble('speech', { x: 50, y: 60 }, { anchorFrameId: a.id, tailTip: { x: 7, y: 8 } })
  p = { ...p, pages: p.pages.map((pg, i) => (i === 0 ? { ...pg, bubbles: [bubble] } : pg)) }
  return deepFreeze(p)
}

describe('page commands', () => {
  it('adds single and spread pages at an index', () => {
    const p = fixture()
    const r = addPage(p, 'spread', 1)
    expect(r.project.pages).toHaveLength(4)
    expect(r.project.pages[1].id).toBe(r.pageId)
    expect(r.project.pages[1].layout).toBe('spread')
    expect(p.pages).toHaveLength(3) // input untouched
  })

  it('deletes a page but never the last one', () => {
    const p = fixture()
    const q = deletePage(p, p.pages[1].id)
    expect(q.pages.map((x) => x.id)).toEqual([p.pages[0].id, p.pages[2].id])
    const single = { ...p, pages: [p.pages[0]] }
    expect(() => deletePage(single, p.pages[0].id)).toThrow()
  })

  it('duplicates a page with fresh ids and remapped anchors', () => {
    const p = fixture()
    const r = duplicatePage(p, p.pages[0].id)
    const src = p.pages[0]
    const copy = r.project.pages[1]
    expect(copy.id).toBe(r.pageId)
    expect(copy.id).not.toBe(src.id)
    expect(copy.frames.map((f) => f.id)).not.toContain(src.frames[0].id)
    expect(copy.frames[0].inkStrokes[0].id).not.toBe(src.frames[0].inkStrokes[0].id)
    expect(copy.frames[0].inkStrokes[0].points).toEqual(src.frames[0].inkStrokes[0].points)
    expect(copy.bubbles[0].anchorFrameId).toBe(copy.frames[0].id)
  })

  it('moves pages', () => {
    const p = fixture()
    const ids = p.pages.map((x) => x.id)
    expect(movePage(p, 0, 2).pages.map((x) => x.id)).toEqual([ids[1], ids[2], ids[0]])
    expect(movePage(p, 2, 0).pages.map((x) => x.id)).toEqual([ids[2], ids[0], ids[1]])
    expect(movePage(p, 1, 1)).toBe(p)
  })

  it('sets an image background and registers the asset', () => {
    const p = fixture()
    const meta = { id: 'abc', mime: 'image/png' as const, widthPx: 10, heightPx: 20 }
    const q = setPageBackground(registerAsset(p, meta), p.pages[0].id, { type: 'image', color: '#FFFFFF', assetId: 'abc' })
    expect(q.assets.abc).toEqual(meta)
    expect(q.pages[0].background).toEqual({ type: 'image', color: '#FFFFFF', assetId: 'abc' })
    expect(q.pages[1]).toBe(p.pages[1]) // structural sharing
  })
})

describe('frame commands', () => {
  it('adds a default frame inside the page and cascades repeats', () => {
    const p = fixture()
    const pageId = p.pages[2].id
    const r1 = addFrame(p, pageId)
    const r2 = addFrame(r1.project, pageId)
    const [f1, f2] = r2.project.pages[2].frames
    expect(f1.id).toBe(r1.frameId)
    expect(f2.id).toBe(r2.frameId)
    expect(f2.bounds.x - f1.bounds.x).toBe(FRAME_GUTTER_PX * 2)
    expect(f1.bounds.x).toBeGreaterThan(0)
    expect(f1.bounds.x + f1.bounds.width).toBeLessThan(1000)
  })

  it('updates a frame', () => {
    const p = fixture()
    const f = p.pages[0].frames[1]
    const q = updateFrame(p, p.pages[0].id, { ...f, bounds: { ...f.bounds, x: 0 } })
    expect(q.pages[0].frames[1].bounds.x).toBe(0)
    expect(q.pages[0].frames[0]).toBe(p.pages[0].frames[0])
  })

  it('deleting a frame unanchors its bubbles at the same page position', () => {
    const p = fixture()
    const page = p.pages[0]
    const frame = page.frames[0]
    const bubble = page.bubbles[0]
    const before = bubbleCenterOnPage(bubble, frame)
    const tailBefore = contentToPage(frame, bubble.tailTip!)
    const q = deleteFrame(p, page.id, frame.id)
    expect(q.pages[0].frames.map((f) => f.id)).toEqual([page.frames[1].id])
    const b = q.pages[0].bubbles[0]
    expect(b.anchorFrameId).toBeNull()
    expect({ x: b.x, y: b.y }).toEqual(before)
    expect(b.tailTip).toEqual(tailBefore)
  })

  it('duplicates a frame right above the original, offset, with fresh ids', () => {
    const p = fixture()
    const page = p.pages[0]
    const r = duplicateFrame(p, page.id, page.frames[0].id)
    const frames = r.project.pages[0].frames
    expect(frames).toHaveLength(3)
    expect(frames[1].id).toBe(r.frameId)
    expect(frames[1].bounds.x).toBe(page.frames[0].bounds.x + FRAME_GUTTER_PX * 2)
    expect(frames[1].content).toEqual(page.frames[0].content)
    expect(frames[1].inkStrokes[0].id).not.toBe(page.frames[0].inkStrokes[0].id)
  })

  it('changes z-order one step at a time', () => {
    const p = fixture()
    const page = p.pages[0]
    const [a, b] = page.frames
    expect(bringFrameForward(p, page.id, a.id).pages[0].frames.map((f) => f.id)).toEqual([b.id, a.id])
    expect(sendFrameBackward(p, page.id, b.id).pages[0].frames.map((f) => f.id)).toEqual([b.id, a.id])
    expect(bringFrameForward(p, page.id, b.id)).toBe(p)
    expect(sendFrameBackward(p, page.id, a.id)).toBe(p)
  })

  it('applies a template reusing frames and keeping art', () => {
    const p = fixture()
    const page = p.pages[0]
    const q = applyFrameTemplate(p, page.id, 'three-row')
    const frames = q.pages[0].frames
    expect(frames).toHaveLength(3)
    expect(frames[0].id).toBe(page.frames[0].id)
    expect(frames[0].inkStrokes).toBe(page.frames[0].inkStrokes)
    // shrinking to one panel drops the empty frame, keeps the one with ink
    const r = applyFrameTemplate(q, page.id, 'one')
    expect(r.pages[0].frames.map((f) => f.id)).toEqual([page.frames[0].id])
  })
})
