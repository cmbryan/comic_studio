/**
 * Editor screen: loads the project (storage `loadProject`), then shows the editor shell.
 * `#/project/new-dev` creates + saves a demo project and redirects to it (development / e2e).
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { createDevProject } from './devProject'
import { loadProject, saveProject } from '../../storage'
import { clearAssetImages } from '../../render/assetImages'
import { navigate } from '../router'
import { openProjectInEditor } from '../store/actions'
import { CHROME_INSETS } from '../store/camera'
import { resetEditorStore, useEditorStore } from '../store/editorStore'
import { loadProjectIntoStore } from '../store/projectStore'
import { BubbleLayer } from './bubbles/BubbleLayer' // #22
import { DrawDock } from './DrawDock'
import { EditorCanvas } from './EditorCanvas'
import { FrameBar, LayoutRail } from './LayoutTools'
import { PageStrip } from './PageStrip'
import { installTestHook } from './testHook'
import { TopBar } from './TopBar'
import { useAutosave } from './useAutosave'
import { useEditorShortcuts } from './useEditorShortcuts'
import './EditorScreen.css'

type LoadState = { state: 'loading' } | { state: 'ready' } | { state: 'missing' } | { state: 'error'; message: string }

/** Shared across StrictMode's double effect run so only one dev project is created. */
let pendingDevProject: Promise<string> | null = null

export function EditorScreen({ projectId }: { projectId: string }) {
  const [load, setLoad] = useState<LoadState>({ state: 'loading' })

  useEffect(() => {
    let cancelled = false
    installTestHook()
    const run = async () => {
      if (projectId === 'new-dev') {
        pendingDevProject ??= (async () => {
          const p = createDevProject()
          await saveProject(p)
          return p.id
        })()
        const id = await pendingDevProject
        if (cancelled) return
        pendingDevProject = null
        location.replace(`#/project/${encodeURIComponent(id)}`)
        return
      }
      const project = await loadProject(projectId)
      if (cancelled) return
      if (!project) {
        setLoad({ state: 'missing' })
        return
      }
      clearAssetImages()
      resetEditorStore()
      loadProjectIntoStore(project)
      openProjectInEditor(project)
      setLoad({ state: 'ready' })
    }
    run().catch((err: unknown) => {
      if (!cancelled) setLoad({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    })
    return () => {
      cancelled = true
    }
  }, [projectId])

  if (load.state === 'ready') return <EditorView />
  if (load.state === 'loading') {
    return (
      <main className="editor-message">
        <p className="editor-message__loading">Opening your comic…</p>
      </main>
    )
  }
  return (
    <main className="editor-message">
      <h1>{load.state === 'missing' ? 'Project not found' : 'Something went wrong'}</h1>
      <p>{load.state === 'missing' ? "We couldn't find this comic. It may have been deleted." : load.message}</p>
      <button className="primary" onClick={() => navigate({ name: 'home' })}>
        Go to my comics
      </button>
    </main>
  )
}

function EditorView() {
  useAutosave()
  useEditorShortcuts()
  const mode = useEditorStore((s) => s.mode)
  const insets = CHROME_INSETS[mode]
  const style = {
    '--inset-top': `${insets.top}px`,
    '--inset-bottom': `${insets.bottom}px`,
    '--inset-left': `${insets.left}px`,
    '--inset-right': `${insets.right}px`,
  } as CSSProperties

  return (
    <main className={`editor editor--${mode}`} style={style} data-mode={mode}>
      <TopBar />
      <div className="stage">
        <EditorCanvas />
        <BubbleLayer /> {/* #22 */}
        {mode === 'layout' ? (
          <>
            <LayoutRail />
            <FrameBar />
          </>
        ) : (
          <DrawDock />
        )}
        <div className="stage__strip" hidden={mode !== 'layout'}>
          <PageStrip />
        </div>
      </div>
    </main>
  )
}
