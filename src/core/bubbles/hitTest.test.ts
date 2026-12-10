import { describe, expect, it } from 'vitest'
import { createBubble, createFrame, createPage } from '../factories'
import { bubbleHandles, hitTestBubble, widthFromHandleDrag } from './hitTest'
import { layoutBubble, type MeasureText } from './layout'

const mono: MeasureText = (text, font) => Array.from(text).length * Number(/([\d.]+)px/.exec(font)![1]) * 0.5

function setup() {
  const page = createPage()
  const frame = createFrame({ x: 0, y: 0, width: 2000, height: 2000 })
  frame.content = { offsetX: 100, offsetY: 100, scale: 2 }
  page.frames.push(frame)
  // Anchored at page center (1100, 1100); tail tip content (550, 800) → page (1200, 1700)
  const bubble = createBubble('speech', { x: 1000, y: 1000 }, { text: 'Hello there', anchorFrameId: frame.id, tailTip: { x: 550, y: 800 } })
  page.bubbles.push(bubble)
  const layout = layoutBubble(bubble, mono)
  return { page, bubble, layout }
}

describe('hitTestBubble', () => {
  it('classifies tail handle, width handle, body and miss (page coords, anchored)', () => {
    const { page, bubble, layout } = setup()
    const h = bubbleHandles(page, bubble, layout)
    expect(h.tail).toEqual({ x: 1200, y: 1700 })
    expect(h.width).toEqual({ x: 1100 + layout.bodyWidth / 2, y: 1100 })
    expect(hitTestBubble(page, bubble, layout, { x: 1205, y: 1695 }, 30)).toBe('tail-handle')
    expect(hitTestBubble(page, bubble, layout, { x: h.width.x + 10, y: 1100 }, 30)).toBe('width-handle')
    expect(hitTestBubble(page, bubble, layout, { x: 1100, y: 1100 }, 30)).toBe('body')
    expect(hitTestBubble(page, bubble, layout, { x: 1100, y: 1100 - layout.bodyHeight / 2 - 50 }, 30)).toBeNull()
    expect(hitTestBubble(page, bubble, layout, { x: 1800, y: 300 }, 30)).toBeNull()
  })

  it('handles win over the body; captions have no tail handle', () => {
    const page = createPage()
    const cap = createBubble('caption', { x: 500, y: 500 }, { text: 'Meanwhile' })
    const layout = layoutBubble(cap, mono)
    expect(bubbleHandles(page, cap, layout).tail).toBeNull()
    // huge radius: covers the body center too, but the width handle wins
    expect(hitTestBubble(page, cap, layout, { x: 500, y: 500 }, layout.bodyWidth)).toBe('width-handle')
    expect(hitTestBubble(page, cap, layout, { x: 500, y: 500 }, 1)).toBe('body')
  })
})

describe('widthFromHandleDrag', () => {
  it('starts from the current text block width and grows symmetrically', () => {
    const { layout } = setup()
    expect(widthFromHandleDrag(layout, 0)).toBeGreaterThanOrEqual(layout.textWidth)
    expect(widthFromHandleDrag(layout, 0)).toBeLessThan(layout.textWidth + 1)
    expect(widthFromHandleDrag(layout, 50)).toBeCloseTo(Math.ceil(layout.textWidth + 100))
    expect(widthFromHandleDrag(layout, -1e6)).toBeGreaterThan(0)
  })

  it('re-laying out at the drag-start width does not rewrap', () => {
    const { bubble, layout } = setup()
    const relaid = layoutBubble({ ...bubble, width: widthFromHandleDrag(layout, 0) }, mono)
    expect(relaid.lines.map((l) => l.text)).toEqual(layout.lines.map((l) => l.text))
  })
})
