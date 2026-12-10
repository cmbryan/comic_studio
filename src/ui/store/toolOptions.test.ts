import { beforeEach, describe, expect, it } from 'vitest'
import { resetEditorStore, useEditorStore } from './editorStore'
import { MAX_RECENT_FILL_COLORS, noteFillColorUsed, pushRecentColor } from './toolOptions'

describe('recent fill colors', () => {
  beforeEach(() => resetEditorStore())

  it('moves a used color to the front, dedupes case-insensitively, caps the length', () => {
    expect(pushRecentColor(['#aaaaaa', '#bbbbbb'], '#BBBBBB')).toEqual(['#bbbbbb', '#aaaaaa'])
    const many = Array.from({ length: MAX_RECENT_FILL_COLORS }, (_, i) => `#00000${i}`)
    const next = pushRecentColor(many, '#ffffff')
    expect(next).toHaveLength(MAX_RECENT_FILL_COLORS)
    expect(next[0]).toBe('#ffffff')
  })

  it('noteFillColorUsed updates the store only when the list changes', () => {
    noteFillColorUsed('#ff0000')
    const a = useEditorStore.getState().toolOptions
    expect(a.recentFillColors).toEqual(['#ff0000'])
    noteFillColorUsed('#FF0000')
    expect(useEditorStore.getState().toolOptions).toBe(a)
  })
})
