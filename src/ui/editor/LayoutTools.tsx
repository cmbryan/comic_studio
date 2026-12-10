/** Layout Mode chrome: left tool rail (add frame, templates, background, snapping) + frame bar. */
import { useCallback, useRef, useState } from 'react'
import { FILL_PALETTE } from '../../core/constants'
import { bleedRect } from '../../core/geometry'
import type { ComicPage, ComicProject } from '../../core/schema'
import { FRAME_TEMPLATES, templateRects, type FrameTemplateId } from '../../core/templates'
import { updateSettings, useSettings } from '../settings'
import {
  addFrameAction,
  applyTemplateAction,
  bringForwardAction,
  deleteFrameAction,
  duplicateFrameAction,
  importBackgroundImage,
  sendBackwardAction,
  setBackgroundColor,
  zoomToFrame,
} from '../store/actions'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { IconBackward, IconCopy, IconFocus, IconForward, IconFrame, IconImage, IconMagnet, IconPaint, IconTemplates, IconTrash } from './icons'
import { Popover } from './Popover'
import { AddSketchButton } from './sketch/AddSketchButton'
import { AddBubbleButton } from './bubbles/AddBubbleButton' // #22

function useCurrentPage(): ComicPage | undefined {
  const pageId = useEditorStore((s) => s.currentPageId)
  return useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId))
}

export function LayoutRail() {
  const [menu, setMenu] = useState<'templates' | 'background' | null>(null)
  const close = useCallback(() => setMenu(null), [])
  const settings = useSettings()
  const toggle = (m: 'templates' | 'background') => setMenu((cur) => (cur === m ? null : m))

  return (
    <nav className="rail" aria-label="Layout tools">
      <button className="rail__btn primary" onClick={addFrameAction} data-testid="add-frame">
        <IconFrame />
        <span>Frame</span>
      </button>
      <AddBubbleButton placement="rail" /> {/* #22 */}
      <button className="rail__btn" aria-expanded={menu === 'templates'} data-popover-anchor onClick={() => toggle('templates')}>
        <IconTemplates />
        <span>Layouts</span>
      </button>
      <button className="rail__btn" aria-label="Page background" aria-expanded={menu === 'background'} data-popover-anchor onClick={() => toggle('background')} data-testid="page-background">
        <IconPaint />
        <span>Page</span>
      </button>
      <button
        className="rail__btn"
        aria-pressed={settings.snapping}
        onClick={() => updateSettings({ snapping: !settings.snapping })}
        title="Snap frames to guides and other frames"
        data-testid="toggle-snap"
      >
        <IconMagnet />
        <span>Snap</span>
      </button>

      <Popover open={menu === 'templates'} onClose={close} label="Frame layouts" className="rail__popover">
        <TemplatesMenu onPick={close} />
      </Popover>
      <Popover open={menu === 'background'} onClose={close} label="Page background" className="rail__popover">
        <BackgroundMenu onDone={close} />
      </Popover>
    </nav>
  )
}

function TemplatesMenu({ onPick }: { onPick: () => void }) {
  const project = useProjectStore((s) => s.project)
  const page = useCurrentPage()
  if (!project || !page) return null
  return (
    <div className="templates">
      <p className="popover__title">Frame layouts</p>
      <div className="templates__grid">
        {FRAME_TEMPLATES.map((t) => (
          <button
            key={t.id}
            className="templates__item"
            onClick={() => {
              applyTemplateAction(t.id)
              onPick()
            }}
            data-testid={`template-${t.id}`}
          >
            <TemplatePreview project={project} page={page} id={t.id} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function TemplatePreview({ project, page, id }: { project: ComicProject; page: ComicPage; id: FrameTemplateId }) {
  const b = bleedRect(project.pageConfig, page.layout)
  return (
    <svg className="templates__preview" viewBox={`${b.x} ${b.y} ${b.width} ${b.height}`} aria-hidden="true">
      <rect x={b.x} y={b.y} width={b.width} height={b.height} className="templates__page" />
      {templateRects(id, project.pageConfig, page.layout).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} className="templates__cell" />
      ))}
    </svg>
  )
}

function BackgroundMenu({ onDone }: { onDone: () => void }) {
  const page = useCurrentPage()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  if (!page) return null
  const current = page.background.type === 'solid' ? page.background.color.toLowerCase() : null
  return (
    <div className="bgmenu">
      <p className="popover__title">Page background</p>
      <div className="bgmenu__swatches">
        {FILL_PALETTE.map((c) => (
          <button
            key={c}
            className="swatch"
            style={{ background: c }}
            aria-label={`Background ${c}`}
            aria-pressed={current === c.toLowerCase()}
            onClick={() => setBackgroundColor(page.id, c)}
          />
        ))}
      </div>
      <button className="bgmenu__image" disabled={busy} onClick={() => fileRef.current?.click()}>
        <IconImage />
        <span>{busy ? 'Adding…' : 'Use a picture'}</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="background-file"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setBusy(true)
          try {
            await importBackgroundImage(page.id, file)
            onDone()
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

/** Contextual bar for the selected frame. */
export function FrameBar() {
  const selectedId = useEditorStore((s) => s.selectedFrameId)
  const pageId = useEditorStore((s) => s.currentPageId)
  // primitive selectors: no re-render while a frame is dragged
  const index = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.frames.findIndex((f) => f.id === selectedId) ?? -1)
  const count = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.frames.length ?? 0)
  if (!selectedId || index < 0) return null
  const last = count - 1
  return (
    <div className="framebar" role="toolbar" aria-label="Selected frame">
      <button className="primary" onClick={() => void zoomToFrame(selectedId)} data-testid="focus-frame">
        <IconFocus />
        <span>Draw in frame</span>
      </button>
      <AddSketchButton frameId={selectedId} />
      <button onClick={() => duplicateFrameAction(selectedId)} aria-label="Duplicate frame">
        <IconCopy />
        <span className="label-wide">Copy</span>
      </button>
      <button onClick={() => bringForwardAction(selectedId)} disabled={index === last} aria-label="Bring forward">
        <IconForward />
        <span className="label-wide">Forward</span>
      </button>
      <button onClick={() => sendBackwardAction(selectedId)} disabled={index === 0} aria-label="Send back">
        <IconBackward />
        <span className="label-wide">Back</span>
      </button>
      <button className="framebar__delete" onClick={() => deleteFrameAction(selectedId)} aria-label="Delete frame" data-testid="delete-frame">
        <IconTrash />
      </button>
    </div>
  )
}
