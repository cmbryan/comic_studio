import { describe, expect, it } from 'vitest'
import { createBubble, createFrame, createPage } from '../factories'
import type { BubbleElement, ComicFrame, ComicPage } from '../schema'
import { anchorBubble, autoAnchorBubble, frameAtPoint, resolveBubble, setBubblePagePosition } from './position'

function setup(): { page: ComicPage; frame: ComicFrame; bubble: BubbleElement } {
  const page = createPage()
  const frame = createFrame({ x: 100, y: 200, width: 1000, height: 800 })
  frame.content = { offsetX: 50, offsetY: 20, scale: 2 }
  page.frames.push(frame)
  // Anchored: center offset (300, 100) from content origin; tail tip at content (400, 300)
  const bubble = createBubble('speech', { x: 300, y: 100 }, { anchorFrameId: frame.id, tailTip: { x: 400, y: 300 } })
  page.bubbles.push(bubble)
  return { page, frame, bubble }
}

describe('resolveBubble', () => {
  it('unanchored: coords are page coords', () => {
    const page = createPage()
    const b = createBubble('speech', { x: 10, y: 20 }, { tailTip: { x: 50, y: 60 } })
    expect(resolveBubble(page, b)).toMatchObject({ center: { x: 10, y: 20 }, tailTip: { x: 50, y: 60 }, frame: null })
  })

  it('anchored: center = content origin + (x, y); tail via content scale', () => {
    const { page, frame, bubble } = setup()
    const r = resolveBubble(page, bubble)
    // content origin = (150, 220)
    expect(r.center).toEqual({ x: 450, y: 320 })
    expect(r.tailTip).toEqual({ x: 150 + 2 * 400, y: 220 + 2 * 300 })
    expect(r.frame).toBe(frame)
  })

  it('moving the frame moves bubble and tail by the same amount', () => {
    const { page, frame, bubble } = setup()
    const before = resolveBubble(page, bubble)
    frame.bounds = { ...frame.bounds, x: frame.bounds.x + 70, y: frame.bounds.y - 30 }
    const after = resolveBubble(page, bubble)
    expect(after.center).toEqual({ x: before.center.x + 70, y: before.center.y - 30 })
    expect(after.tailTip).toEqual({ x: before.tailTip!.x + 70, y: before.tailTip!.y - 30 })
  })

  it('corner-scaling the frame moves the bubble with the content origin but keeps its offset (no scaling); tail follows the art', () => {
    const { page, frame, bubble } = setup()
    // Corner handle: scale by k about the opposite (bottom-right) corner: content.scale *= k, offset *= k
    const k = 1.5
    const br = { x: frame.bounds.x + frame.bounds.width, y: frame.bounds.y + frame.bounds.height }
    frame.bounds = {
      x: br.x - frame.bounds.width * k,
      y: br.y - frame.bounds.height * k,
      width: frame.bounds.width * k,
      height: frame.bounds.height * k,
    }
    frame.content = { offsetX: 50 * k, offsetY: 20 * k, scale: 2 * k }
    const r = resolveBubble(page, bubble)
    const origin = { x: frame.bounds.x + frame.content.offsetX, y: frame.bounds.y + frame.content.offsetY }
    expect(r.center).toEqual({ x: origin.x + 300, y: origin.y + 100 }) // same page-px offset → same size/spacing
    expect(r.tailTip!.x).toBeCloseTo(origin.x + 3 * 400)
    expect(r.tailTip!.y).toBeCloseTo(origin.y + 3 * 300)
    expect(bubble.width).toBe(createBubble('speech', { x: 0, y: 0 }).width)
  })

  it('missing anchor frame: coords are treated as page coords', () => {
    const { page, bubble } = setup()
    page.frames = []
    expect(resolveBubble(page, bubble)).toMatchObject({ center: { x: 300, y: 100 }, tailTip: { x: 400, y: 300 }, frame: null })
  })

  it('captions have no tail', () => {
    const page = createPage()
    const b: BubbleElement = { ...createBubble('caption', { x: 0, y: 0 }), tailTip: { x: 5, y: 5 } }
    expect(resolveBubble(page, b).tailTip).toBeNull()
  })
})

describe('anchorBubble', () => {
  it('unanchor → re-anchor round-trip keeps page position', () => {
    const { page, frame, bubble } = setup()
    const before = resolveBubble(page, bubble)
    const free = anchorBubble(page, bubble, null)
    expect(free.anchorFrameId).toBeNull()
    expect({ center: before.center, tailTip: before.tailTip }).toEqual({
      center: { x: free.x, y: free.y },
      tailTip: free.tailTip,
    })
    expect(resolveBubble(page, free).center).toEqual(before.center)
    const again = anchorBubble(page, free, frame.id)
    expect(again.anchorFrameId).toBe(frame.id)
    expect(again.x).toBeCloseTo(bubble.x)
    expect(again.y).toBeCloseTo(bubble.y)
    expect(again.tailTip!.x).toBeCloseTo(bubble.tailTip!.x)
    expect(again.tailTip!.y).toBeCloseTo(bubble.tailTip!.y)
  })

  it('moving between two frames keeps page position', () => {
    const { page, bubble } = setup()
    const other = createFrame({ x: 1200, y: 200, width: 500, height: 500 })
    other.content = { offsetX: -30, offsetY: 10, scale: 0.5 }
    page.frames.push(other)
    const before = resolveBubble(page, bubble)
    const moved = anchorBubble(page, bubble, other.id)
    const after = resolveBubble(page, moved)
    expect(after.frame).toBe(other)
    expect(after.center.x).toBeCloseTo(before.center.x)
    expect(after.center.y).toBeCloseTo(before.center.y)
    expect(after.tailTip!.x).toBeCloseTo(before.tailTip!.x)
    expect(after.tailTip!.y).toBeCloseTo(before.tailTip!.y)
  })

  it('unknown frame id unanchors; same anchor returns the same object', () => {
    const { page, frame, bubble } = setup()
    expect(anchorBubble(page, bubble, frame.id)).toBe(bubble)
    const r = anchorBubble(page, bubble, 'nope')
    expect(r.anchorFrameId).toBeNull()
    expect({ x: r.x, y: r.y }).toEqual(resolveBubble(page, bubble).center)
  })

  it('does not mutate inputs', () => {
    const { page, bubble } = setup()
    const snapshot = structuredClone(bubble)
    anchorBubble(page, bubble, null)
    expect(bubble).toEqual(snapshot)
  })
})

describe('setBubblePagePosition', () => {
  it('converts page coords into the stored (anchored) representation', () => {
    const { page, bubble } = setup()
    const b = setBubblePagePosition(page, bubble, { center: { x: 500, y: 600 }, tailTip: { x: 950, y: 1020 } })
    const r = resolveBubble(page, b)
    expect(r.center).toEqual({ x: 500, y: 600 })
    expect(r.tailTip).toEqual({ x: 950, y: 1020 })
    expect(b.anchorFrameId).toBe(bubble.anchorFrameId)
  })

  it('omitted fields keep their page position; null removes the tail', () => {
    const { page, bubble } = setup()
    const before = resolveBubble(page, bubble)
    const b = setBubblePagePosition(page, bubble, { center: { x: 0, y: 0 } })
    expect(resolveBubble(page, b).tailTip).toEqual(before.tailTip)
    expect(setBubblePagePosition(page, bubble, { tailTip: null }).tailTip).toBeNull()
  })
})

describe('frameAtPoint / autoAnchorBubble', () => {
  it('returns the topmost frame containing the point', () => {
    const page = createPage()
    const a = createFrame({ x: 0, y: 0, width: 100, height: 100 })
    const b = createFrame({ x: 50, y: 50, width: 100, height: 100 })
    page.frames.push(a, b)
    expect(frameAtPoint(page, { x: 10, y: 10 })).toBe(a)
    expect(frameAtPoint(page, { x: 75, y: 75 })).toBe(b)
    expect(frameAtPoint(page, { x: 500, y: 500 })).toBeNull()
  })

  it('anchors when the center is inside a frame, unanchors otherwise', () => {
    const { page, frame } = setup()
    const inside = createBubble('speech', { x: 500, y: 500 }, { tailTip: { x: 600, y: 600 } })
    const anchored = autoAnchorBubble(page, inside)
    expect(anchored.anchorFrameId).toBe(frame.id)
    expect(resolveBubble(page, anchored).center).toEqual({ x: 500, y: 500 })
    const moved = setBubblePagePosition(page, anchored, { center: { x: 5000, y: 5000 } })
    const freed = autoAnchorBubble(page, moved)
    expect(freed.anchorFrameId).toBeNull()
    expect({ x: freed.x, y: freed.y }).toEqual({ x: 5000, y: 5000 })
    expect(freed.tailTip!.x).toBeCloseTo(600)
  })
})
