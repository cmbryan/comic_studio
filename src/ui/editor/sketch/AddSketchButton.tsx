/**
 * "Add Sketch" / "Replace sketch" for a frame: opens the sketch import dialog and, on "Use sketch",
 * stores + sets the sketch (one undo step) and opens the frame in Draw Mode for placement.
 * Self-contained: used by the Layout frame bar and the Draw Mode sketch controls.
 */
import { useRef, useState } from 'react'
import { SketchImportDialog } from '../../sketch/SketchImportDialog'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { IconSketch } from './icons'
import { findFrame, importSketch } from './sketchActions'
import './sketch.css'

export interface AddSketchButtonProps {
  /** Defaults to the selected frame (Layout) / active frame (Draw). */
  frameId?: string
  className?: string
}

export function AddSketchButton({ frameId: frameIdProp, className }: AddSketchButtonProps) {
  const pageId = useEditorStore((s) => s.currentPageId)
  const fallbackId = useEditorStore((s) => (s.mode === 'draw' ? s.activeFrameId : s.selectedFrameId))
  const frameId = frameIdProp ?? fallbackId
  const hasSketch = useProjectStore((s) => !!(pageId && frameId && findFrame(s.project, pageId, frameId)?.sketch.assetId))
  const [open, setOpen] = useState(false)
  if (!pageId || !frameId) return null
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        data-testid="add-sketch"
      >
        <IconSketch />
        <span>{hasSketch ? 'Replace sketch' : 'Add Sketch'}</span>
      </button>
      {open && <SketchImportFlow pageId={pageId} frameId={frameId} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The import dialog for one frame, sized to that frame (page px). */
export function SketchImportFlow({ pageId, frameId, onClose }: { pageId: string; frameId: string; onClose: () => void }) {
  const bounds = useProjectStore((s) => findFrame(s.project, pageId, frameId)?.bounds)
  const saving = useRef(false)
  // Frame size is fixed while the dialog is open (it is modal).
  const [size] = useState(() => (bounds ? { w: Math.max(1, Math.round(bounds.width)), h: Math.max(1, Math.round(bounds.height)) } : null))
  if (!size) return null
  return (
    <SketchImportDialog
      frameWidthPx={size.w}
      frameHeightPx={size.h}
      onCancel={onClose}
      onDone={async (result) => {
        if (saving.current) return
        saving.current = true
        try {
          await importSketch(pageId, frameId, result)
          onClose()
        } catch (err) {
          console.error('adding the sketch failed', err)
          saving.current = false
        }
      }}
    />
  )
}
