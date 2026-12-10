/**
 * `.comic` files (SPEC §5.11): ZIP with `project.json` + `assets/<sha256>.<jpg|png>`,
 * plus an optional `thumbnail.<png|jpg>` cover so imports show art on the home screen immediately.
 */
import JSZip from 'jszip'
import { newId } from '../core/ids'
import type { AssetMeta, ComicProject } from '../core/schema'
import { parseProject, ProjectValidationError, serializeProject } from '../core/validate'
import {
  getAsset,
  getCoverThumbnail,
  getProjectSummary,
  loadProject,
  putAsset,
  saveCoverThumbnail,
  saveProject,
} from './index'

export const COMIC_FILE_EXTENSION = '.comic'
export const COMIC_FILE_MIME = 'application/zip'

const extFor = (mime: string): 'png' | 'jpg' => (mime === 'image/png' ? 'png' : 'jpg')

/** File-system-safe name from a title: "Robot: Knight?" → "Robot Knight.comic". */
export function comicFilename(title: string): string {
  // eslint-disable-next-line no-control-regex -- strip control chars from filenames
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${base || 'My Comic'}${COMIC_FILE_EXTENSION}`
}

export async function exportComicFile(projectId: string): Promise<{ blob: Blob; filename: string }> {
  const project = await loadProject(projectId)
  if (!project) throw new Error(`Project ${projectId} not found`)
  const zip = new JSZip()
  zip.file('project.json', serializeProject(project))
  for (const meta of Object.values(project.assets)) {
    const blob = await getAsset(meta.id)
    if (!blob) throw new Error(`Image ${meta.id} is missing from storage`)
    // Already-compressed images: store, don't deflate.
    zip.file(`assets/${meta.id}.${extFor(meta.mime)}`, await blob.arrayBuffer(), { compression: 'STORE' })
  }
  const thumb = await getCoverThumbnail(projectId)
  if (thumb) zip.file(`thumbnail.${extFor(thumb.type)}`, await thumb.arrayBuffer(), { compression: 'STORE' })
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: COMIC_FILE_MIME }), filename: comicFilename(project.title) }
}

async function readZip(file: Blob): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(await file.arrayBuffer())
  } catch {
    throw new ProjectValidationError('This file is not a .comic file (it could not be opened as a zip)')
  }
}

/**
 * Import a `.comic` file: validate + migrate project.json, store assets (verifying each hash),
 * give the project a new id if one with the same id exists, save, and return it.
 */
export async function importComicFile(file: Blob): Promise<ComicProject> {
  const zip = await readZip(file)
  const json = zip.file('project.json')
  if (!json) throw new ProjectValidationError('This .comic file has no project.json inside')
  const project = parseProject(await json.async('string'))

  const stored: Record<string, AssetMeta> = {}
  for (const meta of Object.values(project.assets)) {
    const entry = zip.file(`assets/${meta.id}.png`) ?? zip.file(`assets/${meta.id}.jpg`) ?? zip.file(`assets/${meta.id}.jpeg`)
    if (!entry) throw new ProjectValidationError(`Image ${meta.id} is missing from this .comic file`)
    const bytes = await entry.async('uint8array')
    const put = await putAsset(new Blob([bytes as Uint8Array<ArrayBuffer>]), { widthPx: meta.widthPx, heightPx: meta.heightPx })
    if (put.id !== meta.id) throw new ProjectValidationError(`Image ${meta.id} is damaged (its contents do not match its name)`)
    stored[meta.id] = { ...meta, mime: put.mime }
  }

  const id = (await getProjectSummary(project.id)) ? newId() : project.id
  const imported: ComicProject = { ...project, id, assets: stored }
  await saveProject(imported)

  const thumb = zip.file(/^thumbnail\.(png|jpg)$/)[0]
  if (thumb) {
    const type = thumb.name.endsWith('.png') ? 'image/png' : 'image/jpeg'
    await saveCoverThumbnail(id, new Blob([(await thumb.async('uint8array')) as Uint8Array<ArrayBuffer>], { type }))
  }
  return imported
}
