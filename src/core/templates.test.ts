import { describe, expect, it } from 'vitest'
import { FRAME_GUTTER_PX } from './constants'
import { createPageConfig } from './factories'
import { safeRects } from './geometry'
import type { Rect } from './schema'
import { FRAME_TEMPLATES, templateRects } from './templates'

const cfg = createPageConfig({ preset: 'a4-portrait' })
const inside = (r: Rect, a: Rect) =>
  r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('frame templates', () => {
  it.each(FRAME_TEMPLATES.map((t) => [t.id, t.rows.reduce((s, n) => s + n, 0)] as const))(
    '%s has the right number of panels inside the safe area, gutters apart',
    (id, count) => {
      const [safe] = safeRects(cfg, 'single')
      const rects = templateRects(id, cfg, 'single')
      expect(rects).toHaveLength(count)
      for (const r of rects) expect(inside(r, safe)).toBe(true)
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i], rects[j])).toBe(false)
    },
  )

  it('fills the safe area edge to edge', () => {
    const [safe] = safeRects(cfg, 'single')
    const [r] = templateRects('one', cfg, 'single')
    expect(r).toEqual(safe)
  })

  it('uses FRAME_GUTTER_PX gutters', () => {
    const [a, b] = templateRects('two-row', cfg, 'single')
    expect(b.y - (a.y + a.height)).toBeCloseTo(FRAME_GUTTER_PX, 0)
    const [tl, tr, bl] = templateRects('grid-2x2', cfg, 'single')
    expect(tr.x - (tl.x + tl.width)).toBeCloseTo(FRAME_GUTTER_PX, 0)
    expect(bl.y - (tl.y + tl.height)).toBeCloseTo(FRAME_GUTTER_PX, 0)
  })

  it('2+1 has two top panels and one wide bottom panel', () => {
    const [a, b, c] = templateRects('two-plus-one', cfg, 'single')
    expect(a.y).toBe(b.y)
    expect(c.width).toBeGreaterThan(a.width + b.width)
  })

  it('applies per half on spreads', () => {
    const rects = templateRects('two-row', cfg, 'spread')
    expect(rects).toHaveLength(4)
    const [l, r] = safeRects(cfg, 'spread')
    expect(inside(rects[0], l) && inside(rects[1], l)).toBe(true)
    expect(inside(rects[2], r) && inside(rects[3], r)).toBe(true)
  })
})
