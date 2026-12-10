import { describe, expect, it } from 'vitest'
import { FRAME_GUTTER_PX } from './constants'
import { createPageConfig } from './factories'
import { buildSnapTargets, snapCornerScale, snapEdge, snapRectMove, snapValue } from './snapping'

const cfg = createPageConfig({ widthPx: 1000, heightPx: 1500, bleedPx: 38, safeMarginPx: 75 })

describe('snapping', () => {
  const other = { x: 100, y: 100, width: 300, height: 200 }
  const targets = buildSnapTargets(cfg, 'single', [other])

  it('includes trim, bleed, safe and gutter-distance targets', () => {
    expect(targets.xs).toEqual(expect.arrayContaining([0, 1000, -38, 1038, 75, 925, 100, 400, 100 - FRAME_GUTTER_PX, 400 + FRAME_GUTTER_PX]))
    expect(targets.ys).toEqual(expect.arrayContaining([0, 1500, -38, 1538, 75, 1425]))
  })

  it('includes the spread gutter fold', () => {
    expect(buildSnapTargets(cfg, 'spread', []).xs).toContain(1000)
  })

  it('snaps a value within threshold only', () => {
    expect(snapValue(80, targets.xs, 10)).toEqual({ value: 75, target: 75 })
    expect(snapValue(60, [75], 10)).toEqual({ value: 60, target: null })
  })

  it('snaps a moved frame one gutter right of another frame', () => {
    const rect = { x: 400 + FRAME_GUTTER_PX + 6, y: 103, width: 200, height: 200 }
    const s = snapRectMove(rect, targets, 10)
    expect(rect.x + s.dx).toBe(400 + FRAME_GUTTER_PX)
    expect(rect.y + s.dy).toBe(100)
    expect(s.guides.xs).toEqual([400 + FRAME_GUTTER_PX])
  })

  it('snaps edges on their axis', () => {
    expect(snapEdge('e', 921, targets, 10).value).toBe(925)
    expect(snapEdge('s', 1420, targets, 10)).toEqual({ value: 1425, guides: { xs: [], ys: [1425] } })
  })

  it('corner snapping keeps the aspect ratio', () => {
    const rect = { x: 75, y: 500, width: 400, height: 200 }
    // dragging se: unsnapped k puts right edge at 75 + 400*2.1 = 915 → snaps to 925
    const s = snapCornerScale(rect, 'se', 2.1, targets, 15)
    expect(75 + 400 * s.k).toBeCloseTo(925)
    expect(s.guides.xs).toEqual([925])
  })

  it('returns no change when nothing is close', () => {
    const t = { xs: [0], ys: [0] }
    expect(snapRectMove({ x: 500, y: 500, width: 10, height: 10 }, t, 10)).toEqual({ dx: 0, dy: 0, guides: { xs: [], ys: [] } })
  })
})
