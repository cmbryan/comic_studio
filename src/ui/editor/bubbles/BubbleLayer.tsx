/**
 * Bubble chrome over the canvas (#22): the selected-bubble bar and the text-edit overlay.
 * Mount once inside the editor stage (same box as the canvas, so screen coords line up).
 */
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { bubbleBodyRect, bubbleHandles } from '../../../core/bubbles/hitTest'
import { resolveBubble } from '../../../core/bubbles/position'
import { BUBBLE_FILL, BUBBLE_FONT_SPECS, BUBBLE_TEXT_COLOR } from '../../../core/bubbles/style'
import { panCamera, pageToScreen } from '../../../core/geometry'
import type { BubbleSizePreset, Point, Rect } from '../../../core/schema'
import { currentPage } from '../../store/actions'
import { setCamera } from '../../store/camera'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { IconTrash } from '../icons'
import {
  bubbleLayout,
  cancelBubbleEdit,
  deleteBubbleAction,
  finishBubbleEdit,
  setBubbleSizeAction,
  setBubbleVariantAction,
  startBubbleEdit,
  updateBubbleEditText,
  useBubbleEditStore,
  type BubbleEditSession,
} from './bubbleActions'
import { BUBBLE_LABELS, BUBBLE_VARIANTS, BubbleIcon, IconPencil } from './BubbleIcons'
import './bubbles.css'

/** e2e / debugging: on-page bubble geometry (page coords) of the current page. */
export interface BubbleGeometryHook {
  geometry(bubbleId: string): { center: Point; tail: Point | null; widthHandle: Point; body: Rect } | null
}

declare global {
  interface Window {
    __comicStudioBubbles?: BubbleGeometryHook
  }
}

function installBubbleTestHook(): void {
  window.__comicStudioBubbles = {
    geometry(bubbleId) {
      const page = currentPage()
      const b = page?.bubbles.find((x) => x.id === bubbleId)
      if (!page || !b) return null
      const layout = bubbleLayout(b)
      const h = bubbleHandles(page, b, layout)
      return { center: resolveBubble(page, b).center, tail: h.tail, widthHandle: h.width, body: bubbleBodyRect(page, b, layout) }
    },
  }
}

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export function BubbleLayer() {
  // Leaving the page / switching mode commits any open edit; Delete removes the selected bubble.
  useEffect(() => {
    installBubbleTestHook()
    const unsub = useEditorStore.subscribe((s, p) => {
      if (s.currentPageId !== p.currentPageId || s.mode !== p.mode) finishBubbleEdit()
    })
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      const id = useEditorStore.getState().selectedBubbleId
      if (!id) return
      e.preventDefault()
      deleteBubbleAction(id)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      unsub()
      window.removeEventListener('keydown', onKey)
      finishBubbleEdit()
    }
  }, [])

  return (
    <>
      <BubbleBar />
      <BubbleTextEditor />
    </>
  )
}

// --- selected bubble bar --------------------------------------------------------------------------

const SIZES: Array<{ id: BubbleSizePreset; label: string; px: number }> = [
  { id: 'small', label: 'Small text', px: 14 },
  { id: 'normal', label: 'Normal text', px: 19 },
  { id: 'big', label: 'Big text', px: 25 },
]

export function BubbleBar() {
  const id = useEditorStore((s) => s.selectedBubbleId)
  const pageId = useEditorStore((s) => s.currentPageId)
  const editing = useBubbleEditStore((s) => s.session !== null)
  // primitive selectors: no re-render while the bubble is dragged
  const variant = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.bubbles.find((b) => b.id === id)?.variant)
  const size = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.bubbles.find((b) => b.id === id)?.sizePreset)
  if (!id || editing || !variant) return null
  return (
    <div className="bubblebar" role="toolbar" aria-label="Selected bubble" data-testid="bubble-bar">
      <div className="bubblebar__group" role="group" aria-label="Bubble type">
        {BUBBLE_VARIANTS.map((v) => (
          <button key={v} aria-pressed={variant === v} aria-label={BUBBLE_LABELS[v]} title={BUBBLE_LABELS[v]} onClick={() => setBubbleVariantAction(id, v)}>
            <BubbleIcon variant={v} size={28} />
          </button>
        ))}
      </div>
      <div className="bubblebar__group" role="group" aria-label="Text size">
        {SIZES.map((s) => (
          <button key={s.id} aria-pressed={size === s.id} aria-label={s.label} title={s.label} onClick={() => setBubbleSizeAction(id, s.id)} data-testid={`bubble-size-${s.id}`}>
            <span className="bubblebar__size" style={{ fontSize: s.px }}>
              A
            </span>
          </button>
        ))}
      </div>
      <button className="primary" onClick={() => startBubbleEdit(id)} data-testid="edit-bubble-text">
        <IconPencil />
        <span className="label-wide">Edit text</span>
      </button>
      <button className="bubblebar__delete" onClick={() => deleteBubbleAction(id)} aria-label="Delete bubble" data-testid="delete-bubble">
        <IconTrash />
      </button>
    </div>
  )
}

// --- text editing overlay -------------------------------------------------------------------------

export function BubbleTextEditor() {
  const session = useBubbleEditStore((s) => s.session)
  if (!session) return null
  return <BubbleTextBox key={session.bubbleId} session={session} />
}

/** Extra room so the caret / trailing space never forces the textarea to wrap earlier than canvas. */
const WRAP_SLACK_EM = 0.6

function BubbleTextBox({ session }: { session: BubbleEditSession }) {
  const page = useProjectStore((s) => s.project?.pages.find((p) => p.id === session.pageId))
  const bubble = page?.bubbles.find((b) => b.id === session.bubbleId)
  const camera = useEditorStore((s) => s.camera)
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // Soft keyboard: keep the box (and Done) inside the visual viewport; undo browser auto-scrolls
  // of the stage that try to reveal the focused textarea.
  useEffect(() => {
    const el = ref.current
    const stage = el?.closest('.stage') as HTMLElement | null
    const vv = window.visualViewport
    const keepVisible = () => {
      if (!el) return
      if (stage && (stage.scrollTop || stage.scrollLeft)) {
        stage.scrollTop = 0
        stage.scrollLeft = 0
      }
      if (!vv) return
      const r = el.getBoundingClientRect()
      const bottom = vv.offsetTop + vv.height - 16
      const need = r.bottom + 72 - bottom // 72: Done button below the box
      const room = r.top - (vv.offsetTop + 8)
      if (need > 0 && room > 0) setCamera(panCamera(useEditorStore.getState().camera, 0, -Math.min(need, room)))
    }
    vv?.addEventListener('resize', keepVisible)
    vv?.addEventListener('scroll', keepVisible)
    stage?.addEventListener('scroll', keepVisible)
    return () => {
      vv?.removeEventListener('resize', keepVisible)
      vv?.removeEventListener('scroll', keepVisible)
      stage?.removeEventListener('scroll', keepVisible)
    }
  }, [])

  if (!page || !bubble) return null
  const layout = bubbleLayout(bubble)
  const spec = BUBBLE_FONT_SPECS[bubble.variant]
  const k = camera.scale
  const width = (Math.min(layout.wrapWidth, layout.textWidth) + layout.fontPx * WRAP_SLACK_EM) * k
  const height = Math.max(layout.textHeight, layout.lineHeight) * k
  const c = pageToScreen(camera, resolveBubble(page, bubble).center)
  const boxStyle: CSSProperties = {
    left: c.x - width / 2,
    top: c.y - height / 2,
    width,
    height,
    font: `${spec.weight} ${layout.fontPx * k}px "${spec.family}"`,
    lineHeight: `${layout.lineHeight * k}px`,
    textTransform: spec.uppercase ? 'uppercase' : 'none',
    background: BUBBLE_FILL[bubble.variant],
    color: BUBBLE_TEXT_COLOR,
  }
  const doneTop = Math.max(c.y + (layout.bodyHeight / 2) * k, c.y + height / 2) + 14

  return (
    <>
      <textarea
        ref={ref}
        className="bubble-edit"
        style={boxStyle}
        value={bubble.text}
        aria-label="Bubble text"
        data-testid="bubble-text"
        spellCheck={false}
        autoCapitalize="sentences"
        enterKeyHint="enter"
        onChange={(e) => updateBubbleEditText(e.target.value)}
        onBlur={() => finishBubbleEdit()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            cancelBubbleEdit()
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            finishBubbleEdit()
          }
        }}
      />
      <button
        className="primary bubble-edit__done"
        style={{ left: c.x, top: doneTop }}
        // keep focus in the textarea until the click lands
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => finishBubbleEdit()}
        data-testid="bubble-text-done"
      >
        Done
      </button>
    </>
  )
}
