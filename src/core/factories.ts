/** Factories with spec defaults (SPEC §4, §5.1). Pure: callers pass `now` / ids where determinism matters. */
import {
  DEFAULT_BACKGROUND_COLOR,
  DEFAULT_BLEED_PX,
  DEFAULT_BUBBLE_WIDTH_PX,
  DEFAULT_DPI,
  DEFAULT_FRAME_BORDER,
  DEFAULT_INK_COLOR,
  DEFAULT_SAFE_MARGIN_PX,
  DEFAULT_SKETCH_OPACITY,
  PAGE_PRESETS,
  type PagePresetId,
} from './constants'
import { newId } from './ids'
import {
  CURRENT_SCHEMA_VERSION,
  type BubbleElement,
  type BubbleVariant,
  type ComicFrame,
  type ComicPage,
  type ComicProject,
  type FillAction,
  type InkPoint,
  type InkSizePreset,
  type InkStroke,
  type PageConfig,
  type PageLayoutType,
  type Point,
  type Rect,
} from './schema'

export interface NewProjectOptions {
  title?: string
  /** Either a preset id or explicit trim size in px. */
  preset?: PagePresetId
  widthPx?: number
  heightPx?: number
  dpi?: number
  bleedPx?: number
  safeMarginPx?: number
  now?: Date
}

export function createPageConfig(opts: NewProjectOptions = {}): PageConfig {
  const preset = PAGE_PRESETS.find((p) => p.id === (opts.preset ?? 'a4-portrait'))!
  return {
    widthPx: opts.widthPx ?? preset.widthPx,
    heightPx: opts.heightPx ?? preset.heightPx,
    dpi: opts.dpi ?? DEFAULT_DPI,
    bleedPx: opts.bleedPx ?? DEFAULT_BLEED_PX,
    safeMarginPx: opts.safeMarginPx ?? DEFAULT_SAFE_MARGIN_PX,
  }
}

/** New project with one empty single page. */
export function createProject(opts: NewProjectOptions = {}): ComicProject {
  const now = (opts.now ?? new Date()).toISOString()
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId(),
    title: opts.title?.trim() || 'My Comic',
    createdAt: now,
    updatedAt: now,
    pageConfig: createPageConfig(opts),
    assets: {},
    pages: [createPage('single')],
  }
}

export function createPage(layout: PageLayoutType = 'single'): ComicPage {
  return {
    id: newId(),
    layout,
    background: { type: 'solid', color: DEFAULT_BACKGROUND_COLOR },
    frames: [],
    bubbles: [],
  }
}

/** New frame; content origin at the frame's top-left, scale 1. */
export function createFrame(bounds: Rect): ComicFrame {
  return {
    id: newId(),
    bounds: { ...bounds },
    border: { ...DEFAULT_FRAME_BORDER },
    content: { offsetX: 0, offsetY: 0, scale: 1 },
    sketch: {
      visible: true,
      opacity: DEFAULT_SKETCH_OPACITY,
      locked: false,
      transform: { x: 0, y: 0, scale: 1, rotationDeg: 0 },
    },
    fills: [],
    inkStrokes: [],
  }
}

export function createInkStroke(
  points: InkPoint[],
  opts: { color?: string; sizePreset?: InkSizePreset; simulatedPressure: boolean },
): InkStroke {
  return {
    id: newId(),
    color: opts.color ?? DEFAULT_INK_COLOR,
    sizePreset: opts.sizePreset ?? 'medium',
    points,
    simulatedPressure: opts.simulatedPressure,
  }
}

export function createFillAction(seed: Point, color: string): FillAction {
  return { id: newId(), seed: { ...seed }, color }
}

export function createBubble(
  variant: BubbleVariant,
  center: Point,
  opts: { text?: string; width?: number; anchorFrameId?: string | null; tailTip?: Point | null } = {},
): BubbleElement {
  return {
    id: newId(),
    variant,
    text: opts.text ?? '',
    sizePreset: 'normal',
    width: opts.width ?? DEFAULT_BUBBLE_WIDTH_PX,
    x: center.x,
    y: center.y,
    anchorFrameId: opts.anchorFrameId ?? null,
    tailTip: variant === 'caption' ? null : (opts.tailTip ?? null),
  }
}

/** Trim size of a page in page px (spreads are double width). */
export function pageTrimSize(config: PageConfig, layout: PageLayoutType): { width: number; height: number } {
  return { width: layout === 'spread' ? config.widthPx * 2 : config.widthPx, height: config.heightPx }
}
