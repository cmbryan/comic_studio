import { describe, expect, it } from 'vitest'
import { BUBBLE_FONT_PX } from '../constants'
import type { BubbleElement } from '../schema'
import { bubbleFont, bubbleFontFaces, displayText, layoutBubble, wrapText, type MeasureText } from './layout'
import { BUBBLE_FONT_SPECS } from './style'

/** Fake monospace font: every code point is half the font size wide. */
const mono: MeasureText = (text, font) => {
  const px = Number(/([\d.]+)px/.exec(font)![1])
  return Array.from(text).length * px * 0.5
}
const charW = (px: number) => px * 0.5

type BubbleIn = Pick<BubbleElement, 'variant' | 'text' | 'sizePreset' | 'width'>
const speech = (text: string, width: number, sizePreset: BubbleElement['sizePreset'] = 'normal'): BubbleIn => ({
  variant: 'speech',
  text,
  sizePreset,
  width,
})

describe('wrapText', () => {
  const m = (s: string) => s.length * 10 // 10px per char

  it('wraps greedily at word boundaries', () => {
    expect(wrapText('the quick brown fox', 100, m)).toEqual(['the quick', 'brown fox'])
  })

  it('honors explicit newlines and keeps empty paragraphs', () => {
    expect(wrapText('one\n\ntwo three', 1000, m)).toEqual(['one', '', 'two three'])
    expect(wrapText('a\r\nb'.replace(/\r\n?/g, '\n'), 1000, m)).toEqual(['a', 'b'])
  })

  it('breaks words longer than the width between characters', () => {
    expect(wrapText('hi abcdefghijkl yo', 50, m)).toEqual(['hi', 'abcde', 'fghij', 'kl yo'])
  })

  it('always puts at least one character per line even when narrower than a character', () => {
    expect(wrapText('abc', 5, m)).toEqual(['a', 'b', 'c'])
  })

  it('collapses runs of spaces and trims', () => {
    expect(wrapText('  a    b  ', 1000, m)).toEqual(['a b'])
  })

  it('empty text gives a single empty line', () => {
    expect(wrapText('', 100, m)).toEqual([''])
  })
})

describe('layoutBubble', () => {
  const px = BUBBLE_FONT_PX.normal

  it('wraps to bubble.width and derives height from line count', () => {
    const width = charW(px) * 12 // 12 chars per line
    const one = layoutBubble(speech('hello', width), mono)
    const three = layoutBubble(speech('hello there my good friend ok', width), mono)
    expect(one.lines.map((l) => l.text)).toEqual(['hello'])
    expect(three.lines.map((l) => l.text)).toEqual(['hello there', 'my good', 'friend ok'])
    expect(three.textHeight).toBeCloseTo(3 * three.lineHeight)
    expect(three.textHeight).toBeCloseTo(3 * one.textHeight)
    expect(three.bodyHeight).toBeGreaterThan(one.bodyHeight)
    for (const l of three.lines) expect(l.width).toBeLessThanOrEqual(width)
  })

  it('text block shrink-wraps the longest line; body contains it with padding', () => {
    const l = layoutBubble(speech('hi there', 2000), mono)
    expect(l.textWidth).toBeCloseTo(charW(px) * 8)
    expect(l.bodyWidth).toBeGreaterThan(l.textWidth)
    expect(l.bodyHeight).toBeGreaterThan(l.textHeight)
    // text block corners lie inside the core ellipse
    const a = l.textWidth / 2
    const b = l.textHeight / 2
    expect((a / l.coreRx) ** 2 + (b / l.coreRy) ** 2).toBeLessThan(1)
  })

  it('handles explicit newlines (multi-paragraph)', () => {
    const l = layoutBubble(speech('Wait!\n\nGo', 2000), mono)
    expect(l.lines.map((x) => x.text)).toEqual(['Wait!', '', 'Go'])
  })

  it('breaks over-long words', () => {
    const l = layoutBubble(speech('A'.repeat(30), charW(px) * 10), mono)
    expect(l.lines.map((x) => x.text.length)).toEqual([10, 10, 10])
  })

  it('baselines are centered on the bubble center and spaced by line height', () => {
    const l = layoutBubble(speech('a\nb\nc', 2000), mono)
    const d1 = l.lines[1].baselineY - l.lines[0].baselineY
    const d2 = l.lines[2].baselineY - l.lines[1].baselineY
    expect(d1).toBeCloseTo(l.lineHeight)
    expect(d2).toBeCloseTo(l.lineHeight)
    // middle line's center sits on the bubble center
    expect(l.lines[1].baselineY).toBeCloseTo(l.fontPx * BUBBLE_FONT_SPECS.speech.baseline)
  })

  it('empty text still gives a sensible minimum bubble', () => {
    const l = layoutBubble(speech('', 480), mono)
    expect(l.lines).toHaveLength(1)
    expect(l.bodyWidth).toBeGreaterThan(px)
    expect(l.bodyHeight).toBeGreaterThan(px)
  })

  it('size presets scale text and body', () => {
    const s = layoutBubble(speech('hello', 2000, 'small'), mono)
    const b = layoutBubble(speech('hello', 2000, 'big'), mono)
    expect(b.fontPx).toBeGreaterThan(s.fontPx)
    expect(b.bodyHeight).toBeGreaterThan(s.bodyHeight)
    expect(b.bodyWidth).toBeGreaterThan(s.bodyWidth)
  })

  it('is deterministic (same input → identical layout)', () => {
    const input = speech('The dragon went that way!\nRun!', 300)
    expect(layoutBubble(input, mono)).toEqual(layoutBubble(structuredClone(input), mono))
  })

  it('shout renders uppercase without mutating data', () => {
    const b: BubbleIn = { variant: 'shout', text: 'boom', sizePreset: 'normal', width: 1000 }
    const l = layoutBubble(b, mono)
    expect(l.lines[0].text).toBe('BOOM')
    expect(b.text).toBe('boom')
    expect(displayText('speech', 'boom')).toBe('boom')
  })

  it('thought/shout bodies include bumps/spikes beyond the core ellipse; captions are rects', () => {
    for (const variant of ['thought', 'shout'] as const) {
      const l = layoutBubble({ variant, text: 'hello', sizePreset: 'normal', width: 1000 }, mono)
      expect(l.ornament).toBeGreaterThan(0)
      expect(l.bodyWidth).toBeGreaterThan(l.coreRx * 2)
    }
    const c = layoutBubble({ variant: 'caption', text: 'hello', sizePreset: 'normal', width: 1000 }, mono)
    expect(c.bodyWidth).toBeCloseTo(c.coreRx * 2)
    expect(c.bodyWidth).toBeGreaterThan(c.textWidth)
  })
})

describe('fonts', () => {
  it('uses Comic Neue for speech/thought/caption and Bangers for shout, at the pinned sizes', () => {
    expect(bubbleFont('speech', 'normal')).toBe(`700 ${BUBBLE_FONT_PX.normal}px "Comic Neue"`)
    expect(bubbleFont('caption', 'small')).toContain('"Comic Neue"')
    expect(bubbleFont('shout', 'big')).toBe(`400 ${BUBBLE_FONT_PX.big}px "Bangers"`)
    expect(bubbleFontFaces().map((f) => `${f.weight} ${f.family}`).sort()).toEqual(['400 Bangers', '700 Comic Neue'])
  })
})
