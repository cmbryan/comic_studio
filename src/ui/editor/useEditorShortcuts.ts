/** Desktop keyboard shortcuts: undo/redo, delete frame, Escape = back / deselect. */
import { useEffect } from 'react'
import { backToFullPage, deleteFrameAction, redoAction, selectFrame, undoAction } from '../store/actions'
import { useEditorStore } from '../store/editorStore'

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export function useEditorShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redoAction()
        else undoAction()
        return
      }
      if (mod && key === 'y') {
        e.preventDefault()
        redoAction()
        return
      }
      const { mode, selectedFrameId } = useEditorStore.getState()
      if ((key === 'delete' || key === 'backspace') && mode === 'layout' && selectedFrameId) {
        e.preventDefault()
        deleteFrameAction(selectedFrameId)
        return
      }
      if (key === 'escape') {
        if (mode === 'draw') void backToFullPage()
        else selectFrame(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
