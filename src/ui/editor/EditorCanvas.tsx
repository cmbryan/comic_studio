/**
 * Hosts the scene + preview canvases, the SceneRenderer and the PointerRouter. Renders once and
 * never re-renders from store changes: the renderer subscribes to the stores directly.
 */
import { useEffect, useRef } from 'react'
import { attachPointerRouter } from '../../input/PointerRouter'
import { SceneRenderer, type SceneState } from '../../render/SceneRenderer'
import { fitCurrentPage } from '../store/actions'
import { setViewportSize } from '../store/camera'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'

function sceneState(): SceneState {
  const project = useProjectStore.getState().project
  const ed = useEditorStore.getState()
  return {
    project,
    page: project?.pages.find((p) => p.id === ed.currentPageId),
    camera: ed.camera,
    mode: ed.mode,
    selectedFrameId: ed.selectedFrameId,
    activeFrameId: ed.activeFrameId,
    snapGuides: ed.snapGuides,
  }
}

export function EditorCanvas() {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const host = hostRef.current!
    const renderer = new SceneRenderer(sceneRef.current!, previewRef.current!, sceneState)

    const resize = () => {
      const r = host.getBoundingClientRect()
      const first = useEditorStore.getState().viewport.width <= 1
      setViewportSize(r.width, r.height)
      if (first) void fitCurrentPage()
      renderer.setSize(r.width, r.height, window.devicePixelRatio || 1)
    }
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    resize()

    const unsubProject = useProjectStore.subscribe(() => renderer.invalidate())
    const unsubEditor = useEditorStore.subscribe((s, p) => {
      if (
        s.camera !== p.camera ||
        s.currentPageId !== p.currentPageId ||
        s.mode !== p.mode ||
        s.selectedFrameId !== p.selectedFrameId ||
        s.activeFrameId !== p.activeFrameId ||
        s.snapGuides !== p.snapGuides
      )
        renderer.invalidate()
      if (s.mode !== p.mode || s.activeFrameId !== p.activeFrameId) renderer.clearPreview()
    })
    const detach = attachPointerRouter({ element: host, renderer })

    return () => {
      detach()
      unsubProject()
      unsubEditor()
      ro.disconnect()
      renderer.destroy()
    }
  }, [])

  return (
    <div ref={hostRef} className="editor-canvas" data-testid="editor-canvas">
      <canvas ref={sceneRef} className="editor-canvas__layer" />
      <canvas ref={previewRef} className="editor-canvas__layer" />
    </div>
  )
}
