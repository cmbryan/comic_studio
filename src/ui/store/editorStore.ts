/**
 * Editor store: UI state that is NOT undoable (SPEC §5.10): mode, current page, selection,
 * camera, tool + tool options, transient snap guides. Plain Zustand.
 *
 * Hot paths (camera during pan/zoom, snap guides during drags) are written here directly by
 * src/input; the canvas renderer subscribes outside React. React chrome should select narrowly
 * (never the camera) to avoid re-rendering per pointer move.
 */
import { create } from 'zustand'
import { DEFAULT_INK_COLOR, FILL_PALETTE } from '../../core/constants'
import type { Camera } from '../../core/geometry'
import type { BubbleVariant, InkSizePreset } from '../../core/schema'
import { NO_GUIDES, type SnapGuides } from '../../core/snapping'

export type EditorMode = 'layout' | 'draw'

/**
 * Draw Mode tools. 'placeholder' is the seam demo (src/input/tools.ts); later tickets register
 * 'ink', 'eraser', 'bucket', 'fill-eraser', 'bubble', 'sketch' under these ids.
 */
export type ToolId = 'placeholder' | 'ink' | 'eraser' | 'bucket' | 'fill-eraser' | 'bubble' | 'sketch'

export interface ToolOptions {
  inkColor: string
  inkSize: InkSizePreset
  fillColor: string
  /** Most recent first, small fixed length (fill palette "recent colors" row). */
  recentFillColors: string[]
  bubbleVariant: BubbleVariant
}

export interface EditorState {
  mode: EditorMode
  currentPageId: string | null
  /** Layout Mode selection (one frame). */
  selectedFrameId: string | null
  /** Bubble selection (for the bubbles ticket). */
  selectedBubbleId: string | null
  /** Draw Mode target frame. */
  activeFrameId: string | null
  camera: Camera
  /** Canvas size in CSS px (chrome insets per mode: camera.ts CHROME_INSETS). */
  viewport: { width: number; height: number }
  /** True while a Zoom to Frame / Back to Full Page animation runs. */
  cameraAnimating: boolean
  tool: ToolId
  toolOptions: ToolOptions
  /** Lines to highlight while a frame drag is snapping (page coords). */
  snapGuides: SnapGuides
}

export const INITIAL_EDITOR_STATE: EditorState = {
  mode: 'layout',
  currentPageId: null,
  selectedFrameId: null,
  selectedBubbleId: null,
  activeFrameId: null,
  camera: { scale: 0.2, x: 0, y: 0 },
  viewport: { width: 1, height: 1 },
  cameraAnimating: false,
  tool: 'placeholder',
  toolOptions: {
    inkColor: DEFAULT_INK_COLOR,
    inkSize: 'medium',
    fillColor: FILL_PALETTE[4],
    recentFillColors: [],
    bubbleVariant: 'speech',
  },
  snapGuides: NO_GUIDES,
}

export const useEditorStore = create<EditorState>()(() => ({ ...INITIAL_EDITOR_STATE }))

export type EditorStore = typeof useEditorStore

export function resetEditorStore(): void {
  useEditorStore.setState({ ...INITIAL_EDITOR_STATE }, true)
}
