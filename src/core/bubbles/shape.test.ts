import { describe, expect, it } from 'vitest'
import type { BubbleVariant, Point } from '../schema'
import { layoutBubble, type MeasureText } from './layout'
import { bubbleShape, pointInParts, pointInPolygon, tailVisible } from './shape'

const mono: MeasureText = (text, font) => Array.from(text).length * Number(/([\d.]+)px/.exec(font)![1]) * 0.5
const center: Point = { x: 1000, y: 1000 }
const layoutFor = (variant: BubbleVariant, text = 'Hello there friend') =>
  layoutBubble({ variant, text, sizePreset: 'normal', width: 400 }, mono)

function bbox(parts: Point[][]) {
  const pts = parts.flat()
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxY: Math.max(...pts.map((p) => p.y)),
  }
}

describe('bubbleShape', () => {
  const variants: BubbleVariant[] = ['speech', 'thought', 'shout', 'caption']

  it.each(variants)('%s: body contains the text block and fits the layout body box', (v) => {
    const l = layoutFor(v)
    const s = bubbleShape('abc', l, center, null)
    const a = l.textWidth / 2
    const b = l.textHeight / 2
    for (const corner of [
      { x: center.x - a, y: center.y - b },
      { x: center.x + a, y: center.y - b },
      { x: center.x + a, y: center.y + b },
      { x: center.x - a, y: center.y + b },
    ]) {
      expect(pointInParts(corner, s.body)).toBe(true)
    }
    const bb = bbox(s.body)
    expect(bb.maxX - center.x).toBeLessThanOrEqual(l.bodyWidth / 2 + 1e-6)
    expect(center.x - bb.minX).toBeLessThanOrEqual(l.bodyWidth / 2 + 1e-6)
    expect(bb.maxY - center.y).toBeLessThanOrEqual(l.bodyHeight / 2 + 1e-6)
    expect(center.y - bb.minY).toBeLessThanOrEqual(l.bodyHeight / 2 + 1e-6)
  })

  it('is deterministic per id and varies between ids (cloud/burst jitter)', () => {
    for (const v of ['thought', 'shout'] as const) {
      const l = layoutFor(v)
      const tip = { x: 1600, y: 1500 }
      expect(bubbleShape('id-1', l, center, tip)).toEqual(bubbleShape('id-1', l, center, tip))
      expect(bubbleShape('id-1', l, center, tip)).not.toEqual(bubbleShape('id-2', l, center, tip))
    }
  })

  it('tails reach the tip; none when tip is null or inside the body; captions never have tails', () => {
    for (const v of ['speech', 'thought', 'shout'] as const) {
      const l = layoutFor(v)
      const tip = { x: center.x + 200, y: center.y + 700 }
      const s = bubbleShape('x', l, center, tip)
      expect(s.tail.length).toBeGreaterThan(0)
      const bb = bbox(s.tail)
      expect(bb.maxY).toBeGreaterThanOrEqual(tip.y - l.fontPx) // reaches (thought: circle centered on) the tip
      expect(bubbleShape('x', l, center, null).tail).toEqual([])
      expect(bubbleShape('x', l, center, { x: center.x + 5, y: center.y + 5 }).tail).toEqual([])
      expect(tailVisible(l, center, { x: center.x + 5, y: center.y + 5 })).toBe(false)
    }
    const cap = layoutFor('caption')
    expect(bubbleShape('x', cap, center, { x: 0, y: 0 }).tail).toEqual([])
  })

  it('speech tail ends at the tip point', () => {
    const l = layoutFor('speech')
    const tip = { x: center.x - 500, y: center.y + 500 }
    const [tail] = bubbleShape('x', l, center, tip).tail
    const nearest = Math.min(...tail.map((p) => Math.hypot(p.x - tip.x, p.y - tip.y)))
    expect(nearest).toBeLessThan(1e-6)
  })

  it('thought trail circles shrink toward the tip', () => {
    const l = layoutFor('thought')
    const parts = bubbleShape('x', l, center, { x: center.x, y: center.y + 900 }).tail
    expect(parts.length).toBeGreaterThanOrEqual(2)
    const radii = parts.map((p) => (bbox([p]).maxX - bbox([p]).minX) / 2)
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeLessThan(radii[i - 1])
  })
})

describe('pointInPolygon', () => {
  it('works for a square', () => {
    const sq = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true)
    expect(pointInPolygon({ x: 15, y: 5 }, sq)).toBe(false)
  })
})
