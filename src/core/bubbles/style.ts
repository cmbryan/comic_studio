/**
 * Bubble look constants (page px @300 DPI, or multiples of the font size). Kept next to the bubble
 * geometry because they shape the layout; screen and print both read them from here.
 * Changing any value changes how saved projects look.
 */
import { FONT_FAMILIES } from '../constants'
import type { BubbleVariant } from '../schema'

/** Visible outline width in page px. */
export const BUBBLE_OUTLINE_PX = 5
export const BUBBLE_OUTLINE_COLOR = '#000000'
export const BUBBLE_TEXT_COLOR = '#000000'

export const BUBBLE_FILL: Record<BubbleVariant, string> = {
  speech: '#ffffff',
  thought: '#ffffff',
  shout: '#ffffff',
  caption: '#fff4b8', // classic pale-yellow caption box
}

export interface BubbleFontSpec {
  family: string
  weight: 400 | 700
  /** Line height as a multiple of font px. */
  lineHeight: number
  /** Alphabetic baseline below the line's vertical center, as a multiple of font px. */
  baseline: number
  uppercase: boolean
}

const COMIC: BubbleFontSpec = { family: FONT_FAMILIES.body, weight: 700, lineHeight: 1.12, baseline: 0.3, uppercase: false }
const SHOUT: BubbleFontSpec = { family: FONT_FAMILIES.shout, weight: 400, lineHeight: 1.02, baseline: 0.36, uppercase: true }

export const BUBBLE_FONT_SPECS: Record<BubbleVariant, BubbleFontSpec> = {
  speech: COMIC,
  thought: COMIC,
  shout: SHOUT,
  caption: COMIC,
}

/** Padding between text block and the body's core ellipse/rect, × font px. */
export const BUBBLE_PADDING: Record<BubbleVariant, { x: number; y: number }> = {
  speech: { x: 0.35, y: 0.3 },
  thought: { x: 0.25, y: 0.2 },
  shout: { x: 0.3, y: 0.25 },
  caption: { x: 0.45, y: 0.32 },
}

/** Text block never narrower than this (× font px), so "!" still gets a readable bubble. */
export const MIN_TEXT_BLOCK_EM = 1.6
/** Smallest allowed wrap width (× font px). */
export const MIN_WRAP_WIDTH_EM = 1

/** Jitter ranges for procedural shapes (× nominal size); the max values bound the body box. */
export const SHAPE_JITTER = {
  bumpMin: 0.85,
  bumpMax: 1.15,
  spikeMin: 0.7,
  spikeMax: 1.3,
} as const
