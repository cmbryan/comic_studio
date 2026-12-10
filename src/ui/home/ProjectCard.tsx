import { useEffect, useState } from 'react'
import { needsBackupReminder } from '../../storage/backup'
import { COVER_UPDATED_EVENT, getCoverThumbnail, type ProjectSummary } from '../../storage/index'
import { BackupButton } from '../backup/BackupButton'
import { formatEdited, pageCountLabel } from './format'
import { CopyIcon, TrashIcon } from './icons'

function useCoverUrl(projectId: string, updatedAt: string): string | undefined {
  const [url, setUrl] = useState<string>()
  // The editor stores the cover asynchronously (possibly after we mount): reload when it lands.
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const onUpdated = (e: Event) => {
      if ((e as CustomEvent<string>).detail === projectId) setVersion((v) => v + 1)
    }
    window.addEventListener(COVER_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(COVER_UPDATED_EVENT, onUpdated)
  }, [projectId])
  useEffect(() => {
    let live = true
    let objectUrl: string | undefined
    void getCoverThumbnail(projectId).then((blob) => {
      if (!live || !blob) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })
    return () => {
      live = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [projectId, updatedAt, version])
  return url
}

/** Blank page with three panel outlines: stands in until the editor renders a cover. */
function PlaceholderCover() {
  return (
    <svg className="cover-placeholder" viewBox="0 0 120 160" aria-hidden>
      <rect x="10" y="10" width="100" height="56" rx="3" />
      <rect x="10" y="74" width="44" height="76" rx="3" />
      <rect x="62" y="74" width="48" height="76" rx="3" />
      <path d="M30 22h36a8 8 0 0 1 8 8v6a8 8 0 0 1-8 8H48l-9 8v-8h-9a8 8 0 0 1-8-8v-6a8 8 0 0 1 8-8z" />
    </svg>
  )
}

export interface ProjectCardProps {
  summary: ProjectSummary
  onOpen: () => void
  onDuplicate: () => void
  onDelete: () => void
  onBackedUp: () => void
}

export function ProjectCard({ summary, onOpen, onDuplicate, onDelete, onBackedUp }: ProjectCardProps) {
  const cover = useCoverUrl(summary.id, summary.updatedAt)
  const remind = needsBackupReminder(summary)
  return (
    <li className="project-card">
      <button type="button" className="card-open" onClick={onOpen} aria-label={`Open ${summary.title}`}>
        <span className="cover">{cover ? <img src={cover} alt="" draggable={false} /> : <PlaceholderCover />}</span>
        <span className="card-title">{summary.title}</span>
        <span className="card-meta">
          {pageCountLabel(summary.pageCount)}, {formatEdited(summary.updatedAt).toLowerCase()}
        </span>
      </button>
      {remind && <p className="card-reminder">Not backed up lately</p>}
      <div className="card-actions">
        <BackupButton projectId={summary.id} emphasis={remind} onDone={(r) => r !== 'cancelled' && onBackedUp()} />
        <button type="button" onClick={onDuplicate} aria-label={`Duplicate ${summary.title}`} title="Duplicate">
          <CopyIcon />
        </button>
        <button type="button" className="card-delete" onClick={onDelete} aria-label={`Delete ${summary.title}`} title="Delete">
          <TrashIcon />
        </button>
      </div>
    </li>
  )
}
