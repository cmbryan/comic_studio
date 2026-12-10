/**
 * Project data model (SPEC §4). This is the persisted shape: keep it plain JSON.
 * Any change to persisted fields requires a schemaVersion bump + migration in core/migrations.
 */

export const CURRENT_SCHEMA_VERSION = 1 as const

export interface ComicProject {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION
  id: string
  title: string
  createdAt: string // ISO 8601
  updatedAt: string
  pageConfig: PageConfig
  /** Asset registry. Binary data stored separately (IndexedDB / zip /assets/) */
  assets: Record<string, AssetMeta>
  /** Array order = page order */
  pages: ComicPage[]
}

export interface PageConfig {
  /** TRIM size of a single page, in px at dpi */
  widthPx: number
  heightPx: number
  dpi: number // default 300
  bleedPx: number // default 0.125in = 38px @ 300dpi
  safeMarginPx: number // default 0.25in inside trim; guide only
}

export interface AssetMeta {
  id: string // content hash (SHA-256 hex)
  mime: 'image/jpeg' | 'image/png'
  widthPx: number
  heightPx: number
}

export type PageLayoutType = 'single' | 'spread'

export interface ComicPage {
  id: string
  /** 'spread' trim = (widthPx * 2) x heightPx; gutter fold at x = widthPx */
  layout: PageLayoutType
  background: {
    type: 'solid' | 'image'
    color: string // default '#FFFFFF'
    assetId?: string // image covers trim + bleed
  }
  /** Array order = back-to-front */
  frames: ComicFrame[]
  /** All bubbles live at page level */
  bubbles: BubbleElement[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface FrameContent {
  offsetX: number
  offsetY: number
  scale: number
}

export interface SketchTransform {
  x: number
  y: number
  scale: number
  rotationDeg: number
}

export interface ComicFrame {
  id: string
  /** Page coords. May extend into bleed for full-bleed panels. Rectangular only. */
  bounds: Rect
  border: { visible: boolean; color: string; widthPx: number }
  /** Maps frame content space to page space (see SPEC §3) */
  content: FrameContent
  /** Layer 1 (bottom): reference sketch. Never exported. Never a fill boundary. */
  sketch: {
    visible: boolean
    opacity: number // default 0.30
    locked: boolean
    assetId?: string // cleaned, grayscale JPEG
    /** Content coords: image top-left position, uniform scale (content units per image px), rotation about image center */
    transform: SketchTransform
  }
  /** Layer 2: flat color. Source of truth = ordered fill actions; rendered via cached raster. */
  fills: FillAction[]
  /** Layer 3 (top, clipped): vector ink */
  inkStrokes: InkStroke[]
}

export interface FillAction {
  id: string
  /** Seed point in frame content coords */
  seed: Point
  color: string
}

export type InkSizePreset = 'fine' | 'medium' | 'thick'

export interface InkPoint {
  x: number
  y: number
  pressure: number
}

export interface InkStroke {
  id: string
  color: string // from ink palette; default '#000000'
  sizePreset: InkSizePreset
  /** Content coords + pressure [0..1]. simulatedPressure = true if input lacked real pressure. */
  points: InkPoint[]
  simulatedPressure: boolean
}

export type BubbleVariant = 'speech' | 'thought' | 'shout' | 'caption'
export type BubbleSizePreset = 'small' | 'normal' | 'big'

export interface BubbleElement {
  id: string
  variant: BubbleVariant
  text: string
  sizePreset: BubbleSizePreset
  /** Wrap width in page px (user-resizable). Height derived from text at render time. */
  width: number
  /**
   * Bubble center.
   * - Unanchored: page coords.
   * - Anchored: offset in page px from the anchor frame's content origin.
   */
  x: number
  y: number
  /** Frame this bubble follows when the frame moves. Bubble does not scale with frame. */
  anchorFrameId?: string | null
  /**
   * Tail tip; null for 'caption'.
   * - Unanchored: page coords.
   * - Anchored: frame content coords (follows the art when the frame scales).
   */
  tailTip?: Point | null
}
