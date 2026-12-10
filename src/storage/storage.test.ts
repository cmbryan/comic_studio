import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFrame, createProject } from '../core/factories'
import type { AssetMeta, ComicProject } from '../core/schema'
import {
  ASSET_GC_GRACE_MS,
  deleteProject,
  duplicateProject,
  getAsset,
  getCoverThumbnail,
  getProjectSummary,
  listProjects,
  loadProject,
  putAsset,
  recordBackup,
  saveCoverThumbnail,
  saveProject,
} from './index'
import { closeDb } from './db'
import { countAssets, fakeJpeg, fakePng, resetDb } from './testUtils'

const SIZE = { widthPx: 10, heightPx: 20 }

function withSketch(p: ComicProject, asset: AssetMeta): ComicProject {
  const frame = createFrame({ x: 0, y: 0, width: 100, height: 100 })
  frame.sketch.assetId = asset.id
  return {
    ...p,
    assets: { ...p.assets, [asset.id]: asset },
    pages: [{ ...p.pages[0], frames: [...p.pages[0].frames, frame] }],
  }
}

/** Make previously stored assets old enough to be GC candidates. */
const skipGrace = () => vi.setSystemTime(Date.now() + ASSET_GC_GRACE_MS + 1000)

describe('storage', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await resetDb()
  })
  afterEach(() => vi.useRealTimers())

  it('saves, lists and reloads projects (survives a new connection)', async () => {
    const a = createProject({ title: 'A', now: new Date('2026-01-01T00:00:00Z') })
    const b = createProject({ title: 'B', now: new Date('2026-02-01T00:00:00Z') })
    await saveProject(a)
    await saveProject(b)
    await closeDb()
    expect((await listProjects()).map((s) => s.title)).toEqual(['B', 'A'])
    expect(await loadProject(a.id)).toEqual(a)
    expect(await loadProject('nope')).toBeUndefined()
    const s = await getProjectSummary(a.id)
    expect(s).toEqual({ id: a.id, title: 'A', createdAt: a.createdAt, updatedAt: a.updatedAt, pageCount: 1 })
  })

  it('stores the same image once (content hash dedup)', async () => {
    const m1 = await putAsset(fakePng(1), SIZE)
    const m2 = await putAsset(fakePng(1), SIZE)
    expect(m1.id).toBe(m2.id)
    expect(m1.id).toMatch(/^[0-9a-f]{64}$/)
    expect(m1.mime).toBe('image/png')
    expect(await countAssets()).toBe(1)
    const j = await putAsset(new Blob([await fakeJpeg(1).arrayBuffer()]), SIZE) // no Blob.type: sniffed
    expect(j.mime).toBe('image/jpeg')
    expect(await countAssets()).toBe(2)
    const back = await getAsset(m1.id)
    expect(new Uint8Array(await back!.arrayBuffer())).toEqual(new Uint8Array(await fakePng(1).arrayBuffer()))
    expect(back!.type).toBe('image/png')
  })

  it('rejects non-image bytes', async () => {
    await expect(putAsset(new Blob(['hello']), SIZE)).rejects.toThrow(/PNG and JPEG/)
  })

  it('GCs assets not referenced by any project, honoring keepAssetIds and other projects', async () => {
    const used = await putAsset(fakePng(1), SIZE)
    const shared = await putAsset(fakePng(2), SIZE)
    const undoOnly = await putAsset(fakePng(3), SIZE)
    const orphan = await putAsset(fakePng(4), SIZE)
    const p1 = withSketch(withSketch(createProject(), used), shared)
    const p2 = withSketch(createProject(), shared)
    await saveProject(p2)
    skipGrace()
    await saveProject(p1, { keepAssetIds: [undoOnly.id] })
    expect(await getAsset(used.id)).toBeDefined()
    expect(await getAsset(shared.id)).toBeDefined()
    expect(await getAsset(undoOnly.id)).toBeDefined()
    expect(await getAsset(orphan.id)).toBeUndefined()

    // p1 drops its sketches; shared still used by p2, undo-only asset no longer kept
    await saveProject({ ...p1, assets: {}, pages: createProject().pages })
    expect(await getAsset(used.id)).toBeUndefined()
    expect(await getAsset(undoOnly.id)).toBeUndefined()
    expect(await getAsset(shared.id)).toBeDefined()

    await deleteProject(p2.id)
    expect(await getAsset(shared.id)).toBeUndefined()
  })

  it('does not GC freshly stored assets (grace period)', async () => {
    const fresh = await putAsset(fakePng(9), SIZE)
    await saveProject(createProject())
    expect(await getAsset(fresh.id)).toBeDefined()
  })

  it('duplicates with new id, "(copy)" title and thumbnail', async () => {
    const asset = await putAsset(fakePng(1), SIZE)
    const p = withSketch(createProject({ title: 'Dragon' }), asset)
    await saveProject(p)
    await saveCoverThumbnail(p.id, fakePng(7))
    const copy = await duplicateProject(p.id)
    expect(copy.id).not.toBe(p.id)
    expect(copy.title).toBe('Dragon (copy)')
    expect(await loadProject(copy.id)).toEqual(copy)
    expect(copy.pages).toEqual(p.pages)
    expect(await getCoverThumbnail(copy.id)).toBeDefined()
    expect(await listProjects()).toHaveLength(2)
    await expect(duplicateProject('missing')).rejects.toThrow(/not found/)
  })

  it('delete removes project, summary and thumbnail', async () => {
    const p = createProject()
    await saveProject(p)
    await saveCoverThumbnail(p.id, fakePng(1))
    await deleteProject(p.id)
    expect(await loadProject(p.id)).toBeUndefined()
    expect(await getCoverThumbnail(p.id)).toBeUndefined()
    expect(await listProjects()).toEqual([])
  })

  it('records lastBackupAt and keeps it across saves', async () => {
    const p = createProject()
    await saveProject(p)
    await recordBackup(p.id, new Date('2026-03-01T00:00:00Z'))
    await saveProject({ ...p, title: 'Renamed', updatedAt: '2026-03-02T00:00:00.000Z' })
    const [s] = await listProjects()
    expect(s.title).toBe('Renamed')
    expect(s.lastBackupAt).toBe('2026-03-01T00:00:00.000Z')
  })

  it('thumbnails round-trip with type', async () => {
    await saveCoverThumbnail('x', fakeJpeg(3))
    const t = await getCoverThumbnail('x')
    expect(t!.type).toBe('image/jpeg')
    expect(t!.size).toBe(7)
  })
})
