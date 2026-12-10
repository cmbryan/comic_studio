import 'fake-indexeddb/auto'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFrame, createInkStroke, createProject } from '../core/factories'
import type { ComicProject } from '../core/schema'
import { ProjectValidationError } from '../core/validate'
import { backupProject, needsBackupReminder } from './backup'
import { comicFilename, exportComicFile, importComicFile } from './comicFile'
import {
  deleteProject,
  getAsset,
  getCoverThumbnail,
  getProjectSummary,
  listProjects,
  loadProject,
  putAsset,
  saveCoverThumbnail,
  saveProject,
} from './index'
import { fakeJpeg, fakePng, resetDb } from './testUtils'

async function makeProject(): Promise<ComicProject> {
  const sketch = await putAsset(fakeJpeg(1), { widthPx: 1200, heightPx: 900 })
  const bg = await putAsset(fakePng(2), { widthPx: 2556, heightPx: 3584 })
  const p = createProject({ title: 'Robot Knight' })
  const frame = createFrame({ x: 10, y: 10, width: 500, height: 400 })
  frame.sketch.assetId = sketch.id
  frame.inkStrokes.push(createInkStroke([{ x: 1, y: 2, pressure: 0.5 }], { simulatedPressure: false }))
  p.pages[0].frames.push(frame)
  p.pages[0].background = { type: 'image', color: '#FFFFFF', assetId: bg.id }
  p.assets = { [sketch.id]: sketch, [bg.id]: bg }
  await saveProject(p)
  await saveCoverThumbnail(p.id, fakePng(5))
  return p
}

describe('.comic export/import', () => {
  beforeEach(resetDb)

  it('exports a zip with project.json and assets/<hash>.<ext>', async () => {
    const p = await makeProject()
    const { blob, filename } = await exportComicFile(p.id)
    expect(filename).toBe('Robot Knight.comic')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort()
    const [jpg, png] = [Object.values(p.assets).find((a) => a.mime === 'image/jpeg')!, Object.values(p.assets).find((a) => a.mime === 'image/png')!]
    expect(names).toEqual([`assets/${jpg.id}.jpg`, `assets/${png.id}.png`, 'project.json', 'thumbnail.png'].sort())
    expect(JSON.parse(await zip.file('project.json')!.async('string'))).toEqual(p)
  })

  it('round-trips onto a fresh device', async () => {
    const p = await makeProject()
    const { blob } = await exportComicFile(p.id)
    await resetDb() // "another device"
    const imported = await importComicFile(blob)
    expect(imported).toEqual(p)
    expect(await loadProject(p.id)).toEqual(p)
    for (const id of Object.keys(p.assets)) expect(await getAsset(id)).toBeDefined()
    expect(await getCoverThumbnail(p.id)).toBeDefined()
  })

  it('assigns a new id when the project already exists', async () => {
    const p = await makeProject()
    const { blob } = await exportComicFile(p.id)
    const imported = await importComicFile(blob)
    expect(imported.id).not.toBe(p.id)
    expect({ ...imported, id: p.id }).toEqual(p)
    expect(await listProjects()).toHaveLength(2)
    // assets are shared, deleting the original keeps the copy's images
    await deleteProject(p.id)
    for (const id of Object.keys(p.assets)) expect(await getAsset(id)).toBeDefined()
  })

  it('rejects non-zip files, missing project.json, bad JSON and tampered assets', async () => {
    await expect(importComicFile(new Blob(['nope']))).rejects.toThrow(/not a .comic file/)

    const empty = await new JSZip().generateAsync({ type: 'uint8array' })
    await expect(importComicFile(new Blob([empty as Uint8Array<ArrayBuffer>]))).rejects.toThrow(/no project.json/)

    const badJson = new JSZip().file('project.json', '{"schemaVersion":1,"id":"x"}')
    await expect(importComicFile(new Blob([(await badJson.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>]))).rejects.toThrow(
      ProjectValidationError,
    )

    const p = await makeProject()
    const zip = await JSZip.loadAsync(await (await exportComicFile(p.id)).blob.arrayBuffer())
    const jpg = Object.values(p.assets).find((a) => a.mime === 'image/jpeg')!
    zip.file(`assets/${jpg.id}.jpg`, await fakeJpeg(99).arrayBuffer())
    const tampered = new Blob([(await zip.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>])
    await expect(importComicFile(tampered)).rejects.toThrow(/damaged/)

    zip.remove(`assets/${jpg.id}.jpg`)
    const missing = new Blob([(await zip.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>])
    await expect(importComicFile(missing)).rejects.toThrow(/missing/)
  })

  it('makes safe filenames', () => {
    expect(comicFilename('A/B: "C"?')).toBe('AB C.comic')
    expect(comicFilename('   ')).toBe('My Comic.comic')
  })
})

describe('backupProject', () => {
  let clicked: { download: string; href: string }[]

  beforeEach(async () => {
    await resetDb()
    clicked = []
    vi.stubGlobal('document', {
      body: { append: () => {} },
      createElement: () => {
        const a = { download: '', href: '', style: {}, remove: () => {}, click: () => clicked.push(a) }
        return a
      },
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shares the .comic file when the share sheet supports files, then records the backup', async () => {
    const p = await makeProject()
    const share = vi.fn(async () => {})
    vi.stubGlobal('navigator', { share, canShare: () => true })
    expect(await backupProject(p.id)).toBe('shared')
    const files = (share.mock.calls[0] as unknown as [{ files: File[] }])[0].files
    expect(files[0].name).toBe('Robot Knight.comic')
    expect((await getProjectSummary(p.id))!.lastBackupAt).toBeDefined()
    expect(clicked).toHaveLength(0)
  })

  it('does not record a cancelled share', async () => {
    const p = await makeProject()
    const share = vi.fn(async () => {
      throw new DOMException('cancelled', 'AbortError')
    })
    vi.stubGlobal('navigator', { share, canShare: () => true })
    expect(await backupProject(p.id)).toBe('cancelled')
    expect((await getProjectSummary(p.id))!.lastBackupAt).toBeUndefined()
  })

  it('falls back to a download when files cannot be shared', async () => {
    const p = await makeProject()
    vi.stubGlobal('navigator', { share: vi.fn(), canShare: () => false })
    expect(await backupProject(p.id)).toBe('downloaded')
    expect(clicked[0].download).toBe('Robot Knight.comic')
    expect((await getProjectSummary(p.id))!.lastBackupAt).toBeDefined()
  })

  it('falls back to a download when share fails for another reason', async () => {
    const p = await makeProject()
    vi.stubGlobal('navigator', {
      share: async () => {
        throw new DOMException('no activation', 'NotAllowedError')
      },
      canShare: () => true,
    })
    expect(await backupProject(p.id)).toBe('downloaded')
  })
})

describe('needsBackupReminder', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString()
  const at = (n: number) => new Date(day(n))

  it('never backed up: reminds once the project is a week old', () => {
    const s = { createdAt: day(0), updatedAt: day(1) }
    expect(needsBackupReminder(s, at(6))).toBe(false)
    expect(needsBackupReminder(s, at(7))).toBe(true)
  })

  it('backed up: reminds only if changed since and a week has passed', () => {
    expect(needsBackupReminder({ createdAt: day(0), updatedAt: day(3), lastBackupAt: day(2) }, at(8))).toBe(false)
    expect(needsBackupReminder({ createdAt: day(0), updatedAt: day(3), lastBackupAt: day(2) }, at(9))).toBe(true)
    expect(needsBackupReminder({ createdAt: day(0), updatedAt: day(2), lastBackupAt: day(3) }, at(30))).toBe(false)
  })
})
