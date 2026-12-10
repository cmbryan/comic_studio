/**
 * Pinned rendering constants (SPEC §4.1) and app-wide defaults.
 * Anything that affects how a saved project looks must live here so screen and print agree.
 */
import type { BubbleSizePreset, InkSizePreset } from './schema'

export const DEFAULT_DPI = 300

/** Inches → px at the given DPI, rounded (0.125in @300 = 38px per spec). */
export const inToPx = (inches: number, dpi = DEFAULT_DPI): number => Math.round(inches * dpi)
export const mmToPx = (mm: number, dpi = DEFAULT_DPI): number => Math.round((mm / 25.4) * dpi)
/** Points (1/72in) → px. Not rounded: used for font sizes. */
export const ptToPx = (pt: number, dpi = DEFAULT_DPI): number => (pt / 72) * dpi

export const DEFAULT_BLEED_IN = 0.125
export const DEFAULT_SAFE_MARGIN_IN = 0.25
export const FRAME_GUTTER_IN = 0.125

export const DEFAULT_BLEED_PX = inToPx(DEFAULT_BLEED_IN) // 38
export const DEFAULT_SAFE_MARGIN_PX = inToPx(DEFAULT_SAFE_MARGIN_IN) // 75
export const FRAME_GUTTER_PX = inToPx(FRAME_GUTTER_IN) // 38

export type PagePresetId = 'a4-portrait' | 'us-comic' | 'square-zine'

export interface PagePreset {
  id: PagePresetId
  label: string
  widthPx: number
  heightPx: number
}

export const PAGE_PRESETS: readonly PagePreset[] = [
  { id: 'a4-portrait', label: 'A4 Portrait', widthPx: mmToPx(210), heightPx: mmToPx(297) }, // 2480 x 3508
  { id: 'us-comic', label: 'US Comic (6.625" × 10.25")', widthPx: inToPx(6.625), heightPx: inToPx(10.25) }, // 1988 x 3075
  { id: 'square-zine', label: 'Square Zine (8" × 8")', widthPx: inToPx(8), heightPx: inToPx(8) }, // 2400 x 2400
]

/** Ink widths in page px @300 DPI at content scale 1.0. Multiply by frame content.scale. */
export const INK_WIDTHS: Record<InkSizePreset, number> = {
  fine: 4,
  medium: 8,
  thick: 16,
}

/**
 * perfect-freehand options, pinned. `size` comes from INK_WIDTHS (content units);
 * `simulatePressure` comes from stroke.simulatedPressure.
 */
export const FREEHAND_OPTIONS = {
  thinning: 0.55,
  smoothing: 0.5,
  streamline: 0.45,
  start: { taper: 0, cap: true },
  end: { taper: 0, cap: true },
  last: true,
} as const

export const DEFAULT_INK_COLOR = '#000000'

/** Black + 8 fixed colors. No custom ink colors (SPEC §9). */
export const INK_PALETTE: readonly string[] = [
  '#000000',
  '#5b5b5b',
  '#d7263d',
  '#f46036',
  '#f9c80e',
  '#1b998b',
  '#2e86de',
  '#6a4c93',
  '#ffffff',
]

/** ~24 curated flat colors for fills/backgrounds. Custom picker lives behind "More". */
export const FILL_PALETTE: readonly string[] = [
  '#ffffff', '#f2e8cf', '#ffd6a5', '#fdb385', '#f4a261', '#e76f51',
  '#d62828', '#9d0208', '#ffb3c6', '#c77dff', '#7b2cbf', '#3c096c',
  '#a2d2ff', '#4cc9f0', '#1d70b8', '#023e8a', '#b7e4c7', '#52b788',
  '#2d6a4f', '#ffe066', '#f9c74f', '#bc6c25', '#6f4518', '#adb5bd',
]

export const DEFAULT_BACKGROUND_COLOR = '#FFFFFF'

export const FONT_FAMILIES = {
  body: 'Comic Neue',
  shout: 'Bangers',
} as const

/** Bubble font sizes, page px @300 DPI. */
export const BUBBLE_FONT_PX: Record<BubbleSizePreset, number> = {
  small: ptToPx(9), // 37.5
  normal: ptToPx(11), // ~45.8
  big: ptToPx(14), // ~58.3
}

export const DEFAULT_BUBBLE_WIDTH_PX = inToPx(1.6)

export const DEFAULT_SKETCH_OPACITY = 0.3
/** Faint cyan/blue tint applied to the cleaned sketch on screen. */
export const SKETCH_TINT = '#1e90ff'

export const DEFAULT_FRAME_BORDER = { visible: true, color: '#000000', widthPx: 8 } as const

/** Fill: morphological closing radius at print resolution (px @300 DPI). Scale proportionally. */
export const FILL_CLOSE_RADIUS_PRINT_PX = 2
/** Fill: dilation under ink to kill anti-aliasing halos (px @300 DPI). */
export const FILL_DILATE_PRINT_PX = 2

export const UNDO_HISTORY_DEPTH = 200
export const AUTOSAVE_DEBOUNCE_MS = 1000
export const BACKUP_REMINDER_DAYS = 7

/** Storage naming (origin is shared with other Pages sites, SPEC §2.2). */
export const DB_NAME = 'comic-studio'
export const LOCAL_STORAGE_PREFIX = 'comic-studio:'
