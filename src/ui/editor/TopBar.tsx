import { useStore } from 'zustand'
import { navigate } from '../router'
import { redoAction, undoAction } from '../store/actions'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { EditorBackup } from './backup/EditorBackup'
import { ExportButton } from './export/ExportButton'
import { IconHome, IconRedo, IconUndo } from './icons'

export function TopBar() {
  const title = useProjectStore((s) => s.project?.title ?? '')
  const mode = useEditorStore((s) => s.mode)
  const canUndo = useStore(useProjectStore.temporal, (t) => t.pastStates.length > 0)
  const canRedo = useStore(useProjectStore.temporal, (t) => t.futureStates.length > 0)

  return (
    <header className="topbar">
      <button className="ghost topbar__home" onClick={() => navigate({ name: 'home' })} aria-label="Home">
        <IconHome />
        <span className="label-wide">Home</span>
      </button>
      <h1 className="topbar__title" title={title}>{title}</h1>
      <span className={`mode-pill mode-pill--${mode}`} data-testid="mode-indicator">
        {mode === 'draw' ? 'Draw' : 'Layout'}
      </span>
      <EditorBackup />
      <div className="topbar__history">
        <button className="history-btn" onClick={undoAction} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
          <IconUndo />
          <span>Undo</span>
        </button>
        <button className="history-btn" onClick={redoAction} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
          <IconRedo />
          <span>Redo</span>
        </button>
      </div>
      <ExportButton />
    </header>
  )
}
