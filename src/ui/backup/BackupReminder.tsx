import { useEffect, useState } from 'react'
import { LOCAL_STORAGE_PREFIX } from '../../core/constants'
import { needsBackupReminder } from '../../storage/backup'
import { getProjectSummary, type ProjectSummary } from '../../storage/index'
import { BackupButton } from './BackupButton'
import './backup.css'

const SNOOZE_MS = 24 * 60 * 60 * 1000
const snoozeKey = (projectId: string) => `${LOCAL_STORAGE_PREFIX}backup-snooze:${projectId}`

function isSnoozed(projectId: string): boolean {
  try {
    const until = Number(localStorage.getItem(snoozeKey(projectId)))
    return Number.isFinite(until) && until > Date.now()
  } catch {
    return false
  }
}

function snooze(projectId: string): void {
  try {
    localStorage.setItem(snoozeKey(projectId), String(Date.now() + SNOOZE_MS))
  } catch {
    // storage unavailable: just hide for this session
  }
}

export interface BackupReminderProps {
  projectId: string
  /** Pass when already loaded (home screen) to skip the lookup. */
  summary?: ProjectSummary
  /** Forwarded to BackupButton, e.g. the editor's `autosaver.flush()`. */
  prepare?: () => Promise<void>
  onBackedUp?: () => void
}

/**
 * Gentle banner shown when a project changed and hasn't been backed up for BACKUP_REMINDER_DAYS.
 * "Not now" hides it for a day.
 */
export function BackupReminder({ projectId, summary, prepare, onBackedUp }: BackupReminderProps) {
  const [loaded, setLoaded] = useState<ProjectSummary | undefined>(summary)
  const [hidden, setHidden] = useState(() => isSnoozed(projectId))

  useEffect(() => {
    if (summary) {
      setLoaded(summary)
      return
    }
    let live = true
    void getProjectSummary(projectId).then((s) => live && setLoaded(s))
    return () => {
      live = false
    }
  }, [projectId, summary])

  if (hidden || !loaded || !needsBackupReminder(loaded)) return null

  return (
    <aside className="backup-reminder" role="status">
      <p>
        <strong>Time for a backup?</strong> This comic only lives on this device. Save a copy to Drive so it&apos;s
        safe.
      </p>
      <div className="backup-reminder-actions">
        <button
          type="button"
          className="ghost"
          onClick={() => {
            snooze(projectId)
            setHidden(true)
          }}
        >
          Not now
        </button>
        <BackupButton
          projectId={projectId}
          prepare={prepare}
          emphasis
          label="Back up now"
          onDone={(r) => {
            if (r === 'cancelled') return
            setHidden(true)
            onBackedUp?.()
          }}
        />
      </div>
    </aside>
  )
}
