/**
 * Bubble text layout (SPEC §5.9): wrap to `bubble.width`, derive height. Pure and deterministic:
 * given the same measure function (same loaded fonts) the result is identical across reloads.
 */
import { BUBBLE_FONT_PX } from '../constants'
import type { BubbleElement, BubbleSizePreset, BubbleVariant } from '../schema'
import { BUBBLE_FONT_SPECS, BUBBLE_PADDING, MIN_TEXT_BLOCK_EM, MIN_WRAP_WIDTH_EM, SHAPE_JITTER } from './style'

/** Width of `text` rendered in CSS `font`, in the same units as the font size (page px). */
export type MeasureText = (text: string, font: string) => number

export interface BubbleLine {
  text: string
  width: number
  /** Alphabetic baseline, relative to the bubble center (page px). */
  baselineY: number
}

export interface BubbleLayout {
  variant: BubbleVariant
  /** CSS font string used for measuring and drawing. */
  font: string
  fontPx: number
  lineHeight: number
  /** Effective wrap width (bubble.width clamped to a sane minimum). */
  wrapWidth: number
  lines: BubbleLine[]
  /** Text block size: block width shrink-wraps the longest line (≥ a small minimum). */
  textWidth: number
  textHeight: number
  /** Half extents of the core ellipse (rect for captions) that contains text + padding. */
  coreRx: number
  coreRy: number
  /** Thought: bump radius. Shout: nominal spike length. 0 otherwise. */
  ornament: number
  /** Full body bounding box (incl. bumps/spikes; excl. tail), centered on the bubble center. */
  bodyWidth: number
  bodyHeight: number
}

/** CSS font string for a variant/size. Same string must be used to load, measure and draw. */
export function bubbleFont(variant: BubbleVariant, sizePreset: BubbleSizePreset): string {
  const spec = BUBBLE_FONT_SPECS[variant]
  return `${spec.weight} ${BUBBLE_FONT_PX[sizePreset]}px "${spec.family}"`
}

/** Every distinct font face bubbles use (one CSS font string per face, size irrelevant for loading). */
export function bubbleFontFaces(): { family: string; weight: number; font: string }[] {
  const seen = new Map<string, { family: string; weight: number; font: string }>()
  for (const spec of Object.values(BUBBLE_FONT_SPECS)) {
    const key = `${spec.weight} ${spec.family}`
    if (!seen.has(key)) seen.set(key, { family: spec.family, weight: spec.weight, font: `${spec.weight} 40px "${spec.family}"` })
  }
  return [...seen.values()]
}

/** Text as rendered (shout is uppercased; stored data is never mutated). */
export function displayText(variant: BubbleVariant, text: string): string {
  const t = text.replace(/\r\n?/g, '\n')
  return BUBBLE_FONT_SPECS[variant].uppercase ? t.toUpperCase() : t
}

/**
 * Greedy word wrap. Explicit newlines start new lines (empty paragraphs give empty lines);
 * runs of spaces collapse; words wider than `maxWidth` are broken between characters.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/[ \t]+/).filter((w) => w.length > 0)
    if (words.length === 0) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= maxWidth) {
        line = candidate
        continue
      }
      if (line) out.push(line)
      if (measure(word) <= maxWidth) {
        line = word
        continue
      }
      // Over-long word: break between characters (code points), at least one per line.
      const chars = Array.from(word)
      let chunk = ''
      for (const ch of chars) {
        if (chunk && measure(chunk + ch) > maxWidth) {
          out.push(chunk)
          chunk = ''
        }
        chunk += ch
      }
      line = chunk
    }
    out.push(line)
  }
  return out
}

/** Ellipse through the corner (a, b) of the padded text block, aspect softened to √(a/b). */
function ellipseAroundBox(a: number, b: number): { rx: number; ry: number } {
  const t = Math.min(3, Math.max(0.5, Math.sqrt(a / b)))
  const ry = Math.sqrt((a * a) / (t * t) + b * b)
  return { rx: t * ry, ry }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export function layoutBubble(
  bubble: Pick<BubbleElement, 'variant' | 'text' | 'sizePreset' | 'width'>,
  measure: MeasureText,
): BubbleLayout {
  const { variant } = bubble
  const spec = BUBBLE_FONT_SPECS[variant]
  const fontPx = BUBBLE_FONT_PX[bubble.sizePreset]
  const font = bubbleFont(variant, bubble.sizePreset)
  const lineHeight = fontPx * spec.lineHeight
  const wrapWidth = Math.max(bubble.width, fontPx * MIN_WRAP_WIDTH_EM)

  const m = (s: string) => measure(s, font)
  const texts = wrapText(displayText(variant, bubble.text), wrapWidth, m)
  const widths = texts.map((t) => (t ? m(t) : 0))
  const textHeight = texts.length * lineHeight
  const textWidth = Math.max(fontPx * MIN_TEXT_BLOCK_EM, ...widths)
  const lines: BubbleLine[] = texts.map((text, i) => ({
    text,
    width: widths[i],
    baselineY: -textHeight / 2 + lineHeight * (i + 0.5) + fontPx * spec.baseline,
  }))

  const pad = BUBBLE_PADDING[variant]
  const a = textWidth / 2 + pad.x * fontPx
  const b = textHeight / 2 + pad.y * fontPx

  let coreRx: number
  let coreRy: number
  let ornament = 0
  let outerX: number
  let outerY: number
  if (variant === 'caption') {
    coreRx = outerX = a
    coreRy = outerY = b
  } else {
    ;({ rx: coreRx, ry: coreRy } = ellipseAroundBox(a, b))
    const minR = Math.min(coreRx, coreRy)
    if (variant === 'thought') {
      ornament = clamp(0.3 * minR, 0.4 * fontPx, 0.85 * fontPx)
      outerX = coreRx + ornament * SHAPE_JITTER.bumpMax
      outerY = coreRy + ornament * SHAPE_JITTER.bumpMax
    } else if (variant === 'shout') {
      ornament = clamp(0.4 * minR, 0.5 * fontPx, 1.2 * fontPx)
      outerX = coreRx + ornament * SHAPE_JITTER.spikeMax
      outerY = coreRy + ornament * SHAPE_JITTER.spikeMax
    } else {
      outerX = coreRx
      outerY = coreRy
    }
  }

  return {
    variant,
    font,
    fontPx,
    lineHeight,
    wrapWidth,
    lines,
    textWidth,
    textHeight,
    coreRx,
    coreRy,
    ornament,
    bodyWidth: outerX * 2,
    bodyHeight: outerY * 2,
  }
}

