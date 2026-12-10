/**
 * Backup (SPEC §5.11): build a `.comic`, hand it to the share sheet (Android → Drive etc.),
 * fall back to a download. lastBackupAt is recorded only when the share/download succeeded.
 */
import { BACKUP_REMINDER_DAYS } from '../core/constants'
import { COMIC_FILE_MIME, exportComicFile } from './comicFile'
import { recordBackup, type ProjectSummary } from './index'

export type BackupResult = 'shared' | 'downloaded' | 'cancelled'

const DAY_MS = 24 * 60 * 60 * 1000

/** Trigger a browser download of `blob` via a temporary <a download>. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.append(a)
  a.click()
  a.remove()
  // Give the browser time to start reading the blob before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function backupProject(projectId: string): Promise<BackupResult> {
  const { blob, filename } = await exportComicFile(projectId)
  const file = new File([blob], filename, { type: COMIC_FILE_MIME })
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      await recordBackup(projectId)
      return 'shared'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled'
      // NotAllowedError (e.g. user activation expired while zipping) etc.: fall back to a download.
    }
  }
  downloadBlob(blob, filename)
  await recordBackup(projectId)
  return 'downloaded'
}

/**
 * Gentle reminder rule: the project changed since its last backup (or was never backed up) AND
 * at least BACKUP_REMINDER_DAYS have passed since that backup (or since the project was created).
 */
export function needsBackupReminder(
  summary: Pick<ProjectSummary, 'createdAt' | 'updatedAt' | 'lastBackupAt'>,
  now: Date = new Date(),
): boolean {
  const since = Date.parse(summary.lastBackupAt ?? summary.createdAt)
  const changed = summary.lastBackupAt === undefined || Date.parse(summary.updatedAt) > since
  return changed && now.getTime() - since >= BACKUP_REMINDER_DAYS * DAY_MS
}
