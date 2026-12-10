import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createProject, type NewProjectOptions } from '../../core/factories'
import { importComicFile } from '../../storage/comicFile'
import { deleteProject, duplicateProject, listProjects, type ProjectSummary, saveProject } from '../../storage/index'
import { navigate } from '../router'
import { Dialog } from './Dialog'
import { OpenFileIcon, PlusIcon } from './icons'
import { NewProjectDialog } from './NewProjectDialog'
import { ProjectCard } from './ProjectCard'
import './HomeScreen.css'

type Notice = { kind: 'ok' | 'error'; text: string }

function ConfirmDeleteDialog({ title, onCancel, onConfirm }: { title: string; onCancel: () => void; onConfirm: () => void }) {
  const id = useId()
  return (
    <Dialog onClose={onCancel} labelledBy={`${id}-t`} className="home-dialog confirm-delete">
      <h2 id={`${id}-t`}>Delete “{title}”?</h2>
      <p>This removes the comic from this device for good. If you might want it later, back it up first.</p>
      <div className="dialog-actions">
        <button type="button" autoFocus onClick={onCancel}>
          Keep it
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          Delete comic
        </button>
      </div>
    </Dialog>
  )
}

function EmptyDesk({ onNew }: { onNew: () => void }) {
  return (
    <section className="empty-desk">
      <svg className="empty-art" viewBox="0 0 240 150" aria-hidden>
        <rect x="6" y="6" width="104" height="64" rx="4" />
        <rect x="118" y="6" width="116" height="64" rx="4" />
        <rect x="6" y="78" width="228" height="66" rx="4" />
        <path className="empty-pencil" d="M150 120l58-46 10 12-58 46-14 2z" />
      </svg>
      <h2>Your desk is clear</h2>
      <p>Scan a sketch, ink it, color it in, add some speech bubbles. It all starts with a blank page.</p>
      <button type="button" className="primary big" onClick={onNew}>
        <PlusIcon /> Start my first comic
      </button>
    </section>
  )
}

export function HomeScreen() {
  const [projects, setProjects] = useState<ProjectSummary[]>()
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<ProjectSummary>()
  const [notice, setNotice] = useState<Notice>()
  const fileInput = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects())
    } catch (e) {
      setProjects([])
      setNotice({ kind: 'error', text: `Couldn't load your comics: ${(e as Error).message}` })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(undefined), notice.kind === 'error' ? 8000 : 3500)
    return () => clearTimeout(t)
  }, [notice])

  const report = (prefix: string) => (e: unknown) => setNotice({ kind: 'error', text: `${prefix}: ${(e as Error).message}` })

  const create = async (opts: NewProjectOptions) => {
    try {
      const project = createProject(opts)
      await saveProject(project) // also asks the browser to keep our storage
      setCreating(false)
      navigate({ name: 'editor', projectId: project.id })
    } catch (e) {
      report("Couldn't create the comic")(e)
    }
  }

  const duplicate = async (s: ProjectSummary) => {
    try {
      const copy = await duplicateProject(s.id)
      await refresh()
      setNotice({ kind: 'ok', text: `Made a copy: “${copy.title}”` })
    } catch (e) {
      report("Couldn't duplicate")(e)
    }
  }

  const confirmDelete = async () => {
    if (!toDelete) return
    const s = toDelete
    setToDelete(undefined)
    try {
      await deleteProject(s.id)
      await refresh()
      setNotice({ kind: 'ok', text: `Deleted “${s.title}”` })
    } catch (e) {
      report("Couldn't delete")(e)
    }
  }

  const importFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const p = await importComicFile(file)
      await refresh()
      setNotice({ kind: 'ok', text: `Imported “${p.title}”` })
    } catch (e) {
      report(`Couldn't import ${file.name}`)(e)
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const openNew = () => setCreating(true)

  return (
    <main className="home">
      <header className="home-header">
        <h1>Comic Studio</h1>
        <div className="home-actions">
          <button type="button" onClick={() => fileInput.current?.click()}>
            <OpenFileIcon /> Import .comic
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".comic,application/zip"
            hidden
            data-testid="import-input"
            onChange={(e) => void importFile(e.target.files?.[0])}
          />
        </div>
      </header>

      {projects && projects.length === 0 && <EmptyDesk onNew={openNew} />}

      {projects && projects.length > 0 && (
        <ul className="project-grid" aria-label="Your comics">
          <li className="new-tile-item">
            <button type="button" className="new-tile" onClick={openNew} aria-label="New comic">
              <span className="new-tile-plus" aria-hidden>
                <PlusIcon />
              </span>
              <span>New comic</span>
            </button>
          </li>
          {projects.map((s) => (
            <ProjectCard
              key={s.id}
              summary={s}
              onOpen={() => navigate({ name: 'editor', projectId: s.id })}
              onDuplicate={() => void duplicate(s)}
              onDelete={() => setToDelete(s)}
              onBackedUp={() => void refresh()}
            />
          ))}
        </ul>
      )}

      <div className={`home-notice ${notice?.kind ?? ''}`} role="status" aria-live="polite">
        {notice?.text}
      </div>

      {creating && <NewProjectDialog onCancel={() => setCreating(false)} onCreate={(o) => void create(o)} />}
      {toDelete && (
        <ConfirmDeleteDialog title={toDelete.title} onCancel={() => setToDelete(undefined)} onConfirm={() => void confirmDelete()} />
      )}
    </main>
  )
}
