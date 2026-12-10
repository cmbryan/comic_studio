import { describe, expect, it } from 'vitest'
import { layoutBubble, type MeasureText } from '../core/bubbles/layout'
import { bubbleHandles } from '../core/bubbles/hitTest'
import { createBubble, createPage } from '../core/factories'
import type { BubbleElement } from '../core/schema'
import { bubblePointerAction, isDoubleTap, pickBubble } from './bubblePolicy'

const mono: MeasureText = (text, font) => Array.from(text).length * Number(/([\d.]+)px/.exec(font)![1]) * 0.5
const layoutOf = (b: BubbleElement) => layoutBubble(b, mono)

function setup() {
  const page = createPage()
  const back = createBubble('speech', { x: 1000, y: 1000 }, { text: 'Back', tailTip: { x: 900, y: 1300 } })
  const front = createBubble('speech', { x: 1050, y: 1000 }, { text: 'Front', tailTip: { x: 1500, y: 1500 } })
  page.bubbles.push(back, front)
  return { page, back, front }
}

describe('pickBubble', () => {
  it('front-most body wins; misses return null', () => {
    const { page, front } = setup()
    expect(pickBubble(page, layoutOf, { x: 1040, y: 1000 }, 30, null)).toEqual({ bubbleId: front.id, part: 'body' })
    expect(pickBubble(page, layoutOf, { x: 5000, y: 5000 }, 30, null)).toBeNull()
  })

  it('handles only for the selected bubble, and they win over other bodies', () => {
    const { page, back, front } = setup()
    const tip = bubbleHandles(page, back, layoutOf(back)).tail!
    // unselected: the tail tip is outside every body → miss
    expect(pickBubble(page, layoutOf, tip, 30, null)).toBeNull()
    expect(pickBubble(page, layoutOf, tip, 30, back.id)).toEqual({ bubbleId: back.id, part: 'tail-handle' })
    // back's width handle lies inside the front bubble's body: selected handle still wins
    const w = bubbleHandles(page, back, layoutOf(back)).width
    expect(pickBubble(page, layoutOf, w, 30, back.id)).toEqual({ bubbleId: back.id, part: 'width-handle' })
    expect(pickBubble(page, layoutOf, w, 30, front.id)?.bubbleId).toBe(front.id)
  })
})

describe('pickBubble with oversized handle targets', () => {
  it('inside the body the nearer of handle / center wins', () => {
    const { page, back } = setup()
    const layout = layoutOf(back)
    const huge = layout.bodyWidth // radius covering the whole body
    // only `back`, so the front bubble doesn't cover the probe points
    const solo = { ...page, bubbles: [back] }
    const w = bubbleHandles(solo, back, layout).width
    expect(pickBubble(solo, layoutOf, { x: 1000 - 5, y: 1000 }, huge, back.id)?.part).toBe('body')
    expect(pickBubble(solo, layoutOf, { x: w.x - 5, y: w.y }, huge, back.id)?.part).toBe('width-handle')
  })
})

describe('bubblePointerAction', () => {
  it('Layout Mode always drags; Draw Mode drags only the selected bubble', () => {
    const pick = { bubbleId: 'a', part: 'body' as const }
    expect(bubblePointerAction('layout', pick, null)).toBe('drag')
    expect(bubblePointerAction('draw', pick, null)).toBe('tap')
    expect(bubblePointerAction('draw', pick, 'b')).toBe('tap')
    expect(bubblePointerAction('draw', pick, 'a')).toBe('drag')
  })
})

describe('isDoubleTap', () => {
  const t = (bubbleId: string, time: number, x = 0) => ({ bubbleId, time, pt: { x, y: 0 } })
  it('same bubble, quick, close', () => {
    expect(isDoubleTap(null, t('a', 0))).toBe(false)
    expect(isDoubleTap(t('a', 0), t('a', 200))).toBe(true)
    expect(isDoubleTap(t('a', 0), t('b', 200))).toBe(false)
    expect(isDoubleTap(t('a', 0), t('a', 500))).toBe(false)
    expect(isDoubleTap(t('a', 0), t('a', 200, 50))).toBe(false)
  })
})
