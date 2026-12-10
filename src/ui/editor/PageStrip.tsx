/**
 * Bottom page strip (SPEC §5.2): lazily rendered thumbnails, add single/spread, duplicate,
 * delete, and pointer-based drag reorder (mouse/pen: drag; touch: pull the thumbnail up, then
 * slide sideways — sideways-first swipes scroll the strip).
 */
import { memo, useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { onAssetImageLoaded } from '../../render/assetImages'
import { onFillRasterUpdate } from '../../render/fillCache'
import { drawThumbnail, thumbnailSize } from '../../render/thumbnails'
import { addPageAction, deletePageAction, duplicatePageAction, goToPage, movePageAction } from '../store/actions'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { IconCopy, IconPage, IconSpread, IconTrash } from './icons'

const THUMB_HEIGHT = 84
const THUMB_REDRAW_MS = 250

interface DragState {
  pointerId: number
  from: number
  startX: number
  startY: number
  active: boolean
  x: number
  y: number
  insertAt: number
}

export function PageStrip() {
  const pageIds = useProjectStore(useShallow((s) => s.project?.pages.map((p) => p.id) ?? []))
  const currentPageId = useEditorStore((s) => s.currentPageId)
  const listRef = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const update = (d: DragState | null) => {
    dragRef.current = d
    setDrag(d)
  }

  // keep the current page visible
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-page-id="${currentPageId}"]`)
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [currentPageId])

  const insertionIndex = (clientX: number): number => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-page-id]') ?? [])]
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect()
      if (clientX < r.left + r.width / 2) return i
    }
    return items.length
  }

  const onPointerDown = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return
    update({ pointerId: e.pointerId, from: index, startX: e.clientX, startY: e.clientY, active: false, x: e.clientX, y: e.clientY, insertAt: index })
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!d.active) {
      const start = e.pointerType === 'touch' ? Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) : Math.hypot(dx, dy) > 6
      if (!start) return
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    update({ ...d, active: true, x: e.clientX, y: e.clientY, insertAt: insertionIndex(e.clientX) })
  }

  const onPointerUp = (e: React.PointerEvent, pageId: string) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    update(null)
    if (!d.active) {
      goToPage(pageId)
      return
    }
    const to = d.insertAt > d.from ? d.insertAt - 1 : d.insertAt
    if (to !== d.from) movePageAction(d.from, to)
  }

  const canDelete = pageIds.length > 1

  return (
    <section className="pagestrip" aria-label="Pages">
      <div className="pagestrip__actions">
        <button onClick={() => addPageAction('single')} data-testid="add-page">
          <IconPage />
          <span>+ Page</span>
        </button>
        <button onClick={() => addPageAction('spread')} data-testid="add-spread">
          <IconSpread />
          <span>+ Spread</span>
        </button>
      </div>

      <ol ref={listRef} className="pagestrip__list" data-testid="page-strip">
        {pageIds.map((id, i) => (
          <li
            key={id}
            data-page-id={id}
            className={[
              'pagestrip__item',
              id === currentPageId ? 'is-current' : '',
              drag?.active && drag.from === i ? 'is-dragging' : '',
              drag?.active && drag.insertAt === i ? 'insert-before' : '',
              drag?.active && i === pageIds.length - 1 && drag.insertAt === pageIds.length ? 'insert-after' : '',
            ].join(' ')}
            onPointerDown={(e) => onPointerDown(e, i)}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => onPointerUp(e, id)}
            onPointerCancel={() => update(null)}
            aria-current={id === currentPageId ? 'page' : undefined}
          >
            <PageThumb pageId={id} />
            <span className="pagestrip__num">{i + 1}</span>
          </li>
        ))}
      </ol>

      <div className="pagestrip__actions">
        <button onClick={() => currentPageId && duplicatePageAction(currentPageId)} aria-label="Duplicate page" data-testid="duplicate-page">
          <IconCopy />
          <span className="label-wide">Copy page</span>
        </button>
        <button className="pagestrip__delete" disabled={!canDelete} onClick={() => currentPageId && deletePageAction(currentPageId)} aria-label="Delete page" data-testid="delete-page">
          <IconTrash />
        </button>
      </div>

      {drag?.active && (
        <div className="pagestrip__ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.from + 1}
        </div>
      )}
    </section>
  )
}

/** One thumbnail: drawn when scrolled into view, redrawn (debounced) when its page changes. */
const PageThumb = memo(function PageThumb({ pageId }: { pageId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const layout = useProjectStore((s) => s.project?.pages.find((p) => p.id === pageId)?.layout ?? 'single')
  const config = useProjectStore((s) => s.project?.pageConfig)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let visible = false
    let dirty = true
    let timer: number | undefined
    let lastPage: unknown = null

    const draw = () => {
      timer = undefined
      const project = useProjectStore.getState().project
      const page = project?.pages.find((p) => p.id === pageId)
      if (!project || !page) return
      const dpr = window.devicePixelRatio || 1
      const size = thumbnailSize(project, page, THUMB_HEIGHT)
      const w = Math.round(size.width * dpr)
      const h = Math.round(size.height * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      drawThumbnail(canvas, project, page)
      lastPage = page
      dirty = false
    }
    const schedule = (delay: number) => {
      if (!visible) {
        dirty = true
        return
      }
      if (timer === undefined) timer = window.setTimeout(draw, delay)
    }

    const io = new IntersectionObserver((entries) => {
      visible = entries.some((en) => en.isIntersecting)
      if (visible && dirty) schedule(0)
    })
    io.observe(canvas)

    const unsub = useProjectStore.subscribe((s) => {
      const page = s.project?.pages.find((p) => p.id === pageId)
      if (page && page !== lastPage) schedule(THUMB_REDRAW_MS)
    })
    const unsubAsset = onAssetImageLoaded(() => schedule(0))
    const unsubFill = onFillRasterUpdate(() => schedule(THUMB_REDRAW_MS))
    return () => {
      io.disconnect()
      unsub()
      unsubAsset()
      unsubFill()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [pageId])

  const aspect = config ? ((layout === 'spread' ? 2 : 1) * config.widthPx + 2 * config.bleedPx) / (config.heightPx + 2 * config.bleedPx) : 0.7
  return <canvas ref={canvasRef} className="pagestrip__thumb" style={{ height: THUMB_HEIGHT, width: Math.round(THUMB_HEIGHT * aspect) }} />
})
