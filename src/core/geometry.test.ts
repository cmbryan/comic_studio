import { describe, expect, it } from 'vitest'
import { createBubble, createFrame, createPageConfig } from './factories'
import {
  bleedRect,
  contentOrigin,
  contentToPage,
  cornerAnchor,
  cornerScaleFactor,
  cropFrameEdge,
  EDGES,
  fitRectCamera,
  hitTestFrame,
  interpolateCamera,
  MIN_FRAME_SIZE_PX,
  moveFrame,
  pageToContent,
  pageToScreen,
  pinchCamera,
  resizeFrameByHandle,
  safeRects,
  scaleFrameFromCorner,
  screenToPage,
  trimRect,
  unanchorBubble,
  zoomCameraAt,
  CORNERS,
  type Camera,
} from './geometry'
import type { ComicFrame, Point } from './schema'

function frameWith(partial: Partial<Pick<ComicFrame, 'bounds' | 'content'>>): ComicFrame {
  const f = createFrame({ x: 100, y: 200, width: 400, height: 300 })
  return { ...f, ...partial }
}

const SAMPLE_CONTENT_PTS: Point[] = [
  { x: 0, y: 0 },
  { x: 10, y: 20 },
  { x: -50, y: 75 },
  { x: 333.3, y: -12.5 },
  { x: 800, y: 900 },
]

const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x, 6)
  expect(a.y).toBeCloseTo(b.y, 6)
}

describe('content ↔ page', () => {
  const f = frameWith({ content: { offsetX: 30, offsetY: -40, scale: 1.5 } })

  it('maps per SPEC §3', () => {
    expect(contentOrigin(f)).toEqual({ x: 130, y: 160 })
    expect(contentToPage(f, { x: 10, y: 20 })).toEqual({ x: 145, y: 190 })
  })

  it('round-trips', () => {
    for (const c of SAMPLE_CONTENT_PTS) close(pageToContent(f, contentToPage(f, c)), c)
  })
})

describe('frame move', () => {
  it('moves content with the frame', () => {
    const f = frameWith({ content: { offsetX: 5, offsetY: 7, scale: 2 } })
    const m = moveFrame(f, 50, -20)
    expect(m.content).toEqual(f.content)
    for (const c of SAMPLE_CONTENT_PTS) {
      const before = contentToPage(f, c)
      close(contentToPage(m, c), { x: before.x + 50, y: before.y - 20 })
    }
  })
})

describe('edge crop / reveal', () => {
  const f = frameWith({ content: { offsetX: 12, offsetY: -8, scale: 1.25 } })

  it.each(EDGES)('edge %s leaves page positions of content unchanged', (edge) => {
    for (const value of [-500, 0, 150, 260, 450, 900]) {
      const g = cropFrameEdge(f, edge, value)
      expect(g.content.scale).toBe(f.content.scale)
      for (const c of SAMPLE_CONTENT_PTS) close(contentToPage(g, c), contentToPage(f, c))
    }
  })

  it('changes only the dragged side', () => {
    const w = cropFrameEdge(f, 'w', 50)
    expect(w.bounds).toEqual({ x: 50, y: 200, width: 450, height: 300 })
    const e = cropFrameEdge(f, 'e', 600)
    expect(e.bounds).toEqual({ x: 100, y: 200, width: 500, height: 300 })
    const n = cropFrameEdge(f, 'n', 250)
    expect(n.bounds).toEqual({ x: 100, y: 250, width: 400, height: 250 })
    const s = cropFrameEdge(f, 's', 400)
    expect(s.bounds).toEqual({ x: 100, y: 200, width: 400, height: 200 })
  })

  it('clamps to the minimum size', () => {
    expect(cropFrameEdge(f, 'e', 0).bounds.width).toBe(MIN_FRAME_SIZE_PX)
    const w = cropFrameEdge(f, 'w', 10_000)
    expect(w.bounds.width).toBe(MIN_FRAME_SIZE_PX)
    expect(w.bounds.x + w.bounds.width).toBe(500)
  })
})

describe('corner scale', () => {
  const f = frameWith({ content: { offsetX: 12, offsetY: -8, scale: 1.25 } })

  it.each(CORNERS)('corner %s scales content page positions by k about the anchor', (corner) => {
    const anchor = cornerAnchor(f.bounds, corner)
    for (const k of [0.5, 1, 1.7, 3]) {
      const g = scaleFrameFromCorner(f, corner, k)
      expect(g.content.scale).toBeCloseTo(f.content.scale * k)
      expect(g.bounds.width).toBeCloseTo(f.bounds.width * k)
      expect(g.bounds.height).toBeCloseTo(f.bounds.height * k)
      // anchor corner stays put
      close(cornerAnchor(g.bounds, corner), anchor)
      for (const c of SAMPLE_CONTENT_PTS) {
        const p = contentToPage(f, c)
        close(contentToPage(g, c), { x: anchor.x + k * (p.x - anchor.x), y: anchor.y + k * (p.y - anchor.y) })
      }
    }
  })

  it('derives k by projecting the pointer onto the diagonal, aspect locked', () => {
    // se corner at (500,500), anchor nw at (100,200); pointer at 2x along the diagonal
    expect(cornerScaleFactor(f.bounds, 'se', { x: 900, y: 800 })).toBeCloseTo(2)
    expect(cornerScaleFactor(f.bounds, 'nw', { x: 300, y: 350 })).toBeCloseTo(0.5)
    const g = resizeFrameByHandle(f, 'se', { x: 900, y: 800 })
    expect(g.bounds.width / g.bounds.height).toBeCloseTo(400 / 300)
  })

  it('never shrinks below the minimum size', () => {
    const k = cornerScaleFactor(f.bounds, 'se', { x: -1000, y: -1000 })
    expect(Math.min(f.bounds.width, f.bounds.height) * k).toBeCloseTo(MIN_FRAME_SIZE_PX)
  })
})

describe('page boxes', () => {
  const cfg = createPageConfig({ widthPx: 1000, heightPx: 1500, bleedPx: 38, safeMarginPx: 75 })

  it('spread is 2x wide with two safe areas', () => {
    expect(trimRect(cfg, 'spread')).toEqual({ x: 0, y: 0, width: 2000, height: 1500 })
    expect(bleedRect(cfg, 'single')).toEqual({ x: -38, y: -38, width: 1076, height: 1576 })
    const [l, r] = safeRects(cfg, 'spread')
    expect(l).toEqual({ x: 75, y: 75, width: 850, height: 1350 })
    expect(r.x).toBe(1075)
  })

  it('hit tests front-most frame first', () => {
    const a = createFrame({ x: 0, y: 0, width: 100, height: 100 })
    const b = createFrame({ x: 50, y: 50, width: 100, height: 100 })
    expect(hitTestFrame([a, b], { x: 60, y: 60 })).toBe(b)
    expect(hitTestFrame([a, b], { x: 10, y: 10 })).toBe(a)
    expect(hitTestFrame([a, b], { x: 500, y: 10 })).toBeUndefined()
  })
})

describe('bubbles', () => {
  it('unanchoring keeps the on-page position', () => {
    const f = frameWith({ content: { offsetX: 10, offsetY: 20, scale: 2 } })
    const b = createBubble('speech', { x: 30, y: 40 }, { anchorFrameId: f.id, tailTip: { x: 5, y: 6 } })
    const u = unanchorBubble(b, f)
    expect(u.anchorFrameId).toBeNull()
    expect({ x: u.x, y: u.y }).toEqual({ x: 140, y: 260 })
    expect(u.tailTip).toEqual({ x: 120, y: 232 })
  })
})

describe('camera', () => {
  const cam: Camera = { scale: 0.5, x: 40, y: -20 }

  it('page ↔ screen round-trips', () => {
    const p = { x: 123, y: 456 }
    close(screenToPage(cam, pageToScreen(cam, p)), p)
  })

  it('zooms about the cursor', () => {
    const s = { x: 300, y: 200 }
    const before = screenToPage(cam, s)
    const z = zoomCameraAt(cam, s, 2)
    expect(z.scale).toBe(1)
    close(screenToPage(z, s), before)
  })

  it('pinch keeps the start midpoint page point under the fingers', () => {
    const startMid = { x: 100, y: 100 }
    const p = screenToPage(cam, startMid)
    const c = pinchCamera(cam, startMid, 100, { x: 160, y: 130 }, 150)
    expect(c.scale).toBeCloseTo(0.75)
    close(pageToScreen(c, p), { x: 160, y: 130 })
  })

  it('fits a rect to ~85% of the inset viewport, centered', () => {
    const rect = { x: 100, y: 100, width: 400, height: 200 }
    const vp = { width: 1000, height: 800, insets: { top: 0, right: 0, bottom: 200, left: 0 } }
    const c = fitRectCamera(rect, vp)
    expect(c.scale).toBeCloseTo((1000 * 0.85) / 400)
    close(pageToScreen(c, { x: 300, y: 200 }), { x: 500, y: 300 })
  })

  it('interpolates exactly to its endpoints', () => {
    const a: Camera = { scale: 0.2, x: 10, y: 10 }
    const b: Camera = { scale: 2, x: -500, y: -300 }
    const mid = { x: 400, y: 300 }
    expect(interpolateCamera(a, b, 0, mid)).toEqual(a)
    expect(interpolateCamera(a, b, 1, mid)).toEqual(b)
    const h = interpolateCamera(a, b, 0.5, mid)
    expect(h.scale).toBeCloseTo(Math.sqrt(0.2 * 2))
  })
})
