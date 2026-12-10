/** Draw Mode chrome: persistent "Back to Full Page", frame stepping, tools + options, settings. */
import { useState } from 'react'
import { backToFullPage, zoomToFrame } from '../store/actions'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { IconBack, IconFullPage, IconNext } from './icons'
import { AddBubbleButton } from './bubbles/AddBubbleButton' // #22
import { SketchControls } from './sketch/SketchControls'
import { ToolButtons, ToolOptions } from './tools/DrawTools'
import { SettingsSheet } from './tools/SettingsSheet'
import { IconGear } from './tools/toolIcons'

export function DrawDock() {
  const activeId = useEditorStore((s) => s.activeFrameId)
  const pageId = useEditorStore((s) => s.currentPageId)
  const frameIds = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.frames.map((f) => f.id).join(' ') ?? '')
  const ids = frameIds ? frameIds.split(' ') : []
  const i = activeId ? ids.indexOf(activeId) : -1
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <div className="drawdock" role="toolbar" aria-label="Draw tools">
      <button className="primary drawdock__back" onClick={() => void backToFullPage()} data-testid="back-to-page">
        <IconFullPage />
        <span className="label-wide">Back to Full Page</span>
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

      {/*
        ===== TOOL SLOT (Draw Mode) =====
        Ink / Eraser / Fill buttons + options of the active tool (tools/DrawTools.tsx; add a tool
        button there via DRAW_TOOL_BUTTONS). Other features (bubbles #22, sketch place/lock/hide
        #16/#17) render their buttons in the `draw-extras` slot below.
      */}
      <div className="drawdock__tools" data-slot="draw-tools">
        <ToolButtons />
        <ToolOptions />
      </div>
      <div className="drawdock__tools" data-slot="draw-extras">
        <SketchControls />
        <AddBubbleButton placement="dock" /> {/* #22 */}
      </div>

      <button className="ghost drawdock__settings" aria-label="Settings" onClick={() => setSettingsOpen(true)} data-testid="open-settings">
        <IconGear />
      </button>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  )
}
