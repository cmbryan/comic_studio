/** Draw Mode chrome: persistent "Back to Full Page", frame stepping, and the tool slot. */
import { backToFullPage, zoomToFrame } from '../store/actions'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { IconBack, IconFullPage, IconNext } from './icons'
import { SketchControls } from './sketch/SketchControls'
import { AddBubbleButton } from './bubbles/AddBubbleButton' // #22

export function DrawDock() {
  const activeId = useEditorStore((s) => s.activeFrameId)
  const pageId = useEditorStore((s) => s.currentPageId)
  const frameIds = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.frames.map((f) => f.id).join(' ') ?? '')
  const ids = frameIds ? frameIds.split(' ') : []
  const i = activeId ? ids.indexOf(activeId) : -1

  return (
    <div className="drawdock" role="toolbar" aria-label="Draw tools">
      <button className="primary drawdock__back" onClick={() => void backToFullPage()} data-testid="back-to-page">
        <IconFullPage />
        <span>Back to Full Page</span>
      </button>

      <div className="drawdock__frames">
        <button aria-label="Previous frame" disabled={i <= 0} onClick={() => void zoomToFrame(ids[i - 1])}>
          <IconBack />
        </button>
        <span className="drawdock__count">
          Frame {i + 1} / {ids.length}
        </span>
        <button aria-label="Next frame" disabled={i < 0 || i >= ids.length - 1} onClick={() => void zoomToFrame(ids[i + 1])}>
          <IconNext />
        </button>
      </div>

      <SketchControls />

      {/*
        ===== TOOL SLOT (Draw Mode) =====
        Future tickets add their tool buttons and option pickers here:
        ink (#13: size + INK_PALETTE), eraser (#14), bucket / fill eraser (#20: FILL_PALETTE + recent),
        bubbles (#22), sketch place/lock/hide (#16/#17).
        Select a tool with setTool(id) from ui/store/actions; options live in editor.toolOptions.
        Tools themselves register via registerTool() in src/input/tools.ts.
      */}
      <div className="drawdock__tools" data-slot="draw-tools" />
      <AddBubbleButton placement="dock" /> {/* #22 */}
    </div>
  )
}
