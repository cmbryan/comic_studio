/** Draw tool option setters (editor.toolOptions; not undoable, not persisted). */
import type { InkSizePreset } from '../../core/schema'
import { useEditorStore, type ToolOptions } from './editorStore'

/** Max entries in the fill palette's "recent colors" row. */
export const MAX_RECENT_FILL_COLORS = 8

function patch(p: Partial<ToolOptions>): void {
  useEditorStore.setState((s) => ({ toolOptions: { ...s.toolOptions, ...p } }))
}

export function setInkColor(color: string): void {
  patch({ inkColor: color })
}

export function setInkSize(size: InkSizePreset): void {
  patch({ inkSize: size })
}

export function setFillColor(color: string): void {
  patch({ fillColor: color })
}

/** Most-recent-first list with `color` moved/added to the front (case-insensitive), capped. */
export function pushRecentColor(list: readonly string[], color: string, max = MAX_RECENT_FILL_COLORS): string[] {
  const c = color.toLowerCase()
  return [c, ...list.filter((x) => x.toLowerCase() !== c)].slice(0, max)
}

/** Record a fill color as used (bucket tap). */
export function noteFillColorUsed(color: string): void {
  const recent = useEditorStore.getState().toolOptions.recentFillColors
  const next = pushRecentColor(recent, color)
  if (next.length !== recent.length || next.some((x, i) => x !== recent[i])) patch({ recentFillColors: next })
}
