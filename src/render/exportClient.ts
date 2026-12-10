/**
 * Main-thread API for print export (SPEC §5.12). Each export runs in its own short-lived
 * workers/export.worker.ts; cancel() terminates it, which also frees all of its memory.
 * Background image assets are read from storage here and handed to the worker as Blobs
 * (sketches are never exported, so their assets are never loaded).
 */
import { pdfFilename, pdfPageCount, pngFilename } from '../core/export'
import type { ComicProject } from '../core/schema'
import { getAsset } from '../storage'
import type { ExportWorkerRequest, ExportWorkerResponse } from '../workers/export.worker'

export interface ExportJob<T> {
  promise: Promise<T>
  cancel(): void
}

export interface ExportFile {
  blob: Blob
  filename: string
  /** Worker time (render + encode), ms. */
  ms: number
  /** PDF only: time spent drawing sheets vs JPEG-encoding + embedding them, ms. */
  renderMs?: number
  encodeMs?: number
}

export interface ExportProgress {
  done: number
  total: number
}

export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled')
    this.name = 'ExportCancelledError'
  }
}

/** Blobs of the background images used by `pageIndexes` (missing assets are skipped). */
async function backgroundAssets(project: ComicProject, pageIndexes: readonly number[]): Promise<Record<string, Blob>> {
  const ids = new Set<string>()
  for (const i of pageIndexes) {
    const bg = project.pages[i]?.background
    if (bg?.type === 'image' && bg.assetId) ids.add(bg.assetId)
  }
  const out: Record<string, Blob> = {}
  await Promise.all(
    [...ids].map(async (id) => {
      const blob = await getAsset(id)
      if (blob) out[id] = blob
    }),
  )
  return out
}

type Done = Exclude<ExportWorkerResponse, { type: 'progress' } | { type: 'error' }>

function runJob<T>(
  buildRequest: () => Promise<ExportWorkerRequest>,
  onDone: (res: Done) => T,
  onProgress?: (p: ExportProgress) => void,
): ExportJob<T> {
  let worker: Worker | undefined
  let settled = false
  let rejectFn: (e: Error) => void = () => {}

  const promise = new Promise<T>((resolve, reject) => {
    rejectFn = reject
    const finish = () => {
      settled = true
      worker?.terminate()
      worker = undefined
    }
    buildRequest()
      .then((req) => {
        if (settled) return
        worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), { type: 'module', name: 'export' })
        worker.onmessage = (e: MessageEvent<ExportWorkerResponse>) => {
          const res = e.data
          if (res.type === 'progress') {
            onProgress?.({ done: res.done, total: res.total })
            return
          }
          finish()
          if (res.type === 'error') return reject(new Error(res.message))
          try {
            resolve(onDone(res))
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)))
          }
        }
        worker.onerror = (e) => {
          finish()
          reject(new Error(e.message || 'Export worker failed'))
        }
        worker.postMessage(req)
      })
      .catch((e: unknown) => {
        if (settled) return
        finish()
        reject(e instanceof Error ? e : new Error(String(e)))
      })
  })

  return {
    promise,
    cancel() {
      if (settled) return
      settled = true
      worker?.terminate()
      worker = undefined
      rejectFn(new ExportCancelledError())
    },
  }
}

/** Current page as PNG: trim + bleed at the project DPI (spreads: the whole spread). */
export function exportPagePng(project: ComicProject, pageId: string): ExportJob<ExportFile> {
  const pageIndex = project.pages.findIndex((p) => p.id === pageId)
  return runJob(
    async () => {
      if (pageIndex < 0) throw new Error('Page not found')
      return { type: 'png', project, pageIndex, assets: await backgroundAssets(project, [pageIndex]) }
    },
    (res) => {
      if (res.type !== 'png') throw new Error('Unexpected export result')
      return { blob: res.blob, filename: pngFilename(project.title, pageIndex + 1), ms: res.ms }
    },
  )
}

/** Whole comic as a print-shop PDF (TrimBox/BleedBox; spreads split at the gutter). */
export function exportComicPdf(project: ComicProject, onProgress?: (p: ExportProgress) => void): ExportJob<ExportFile> {
  return runJob(
    async () => {
      onProgress?.({ done: 0, total: pdfPageCount(project.pages) })
      return { type: 'pdf', project, assets: await backgroundAssets(project, project.pages.map((_, i) => i)) }
    },
    (res) => {
      if (res.type !== 'pdf') throw new Error('Unexpected export result')
      return {
        blob: new Blob([res.bytes], { type: 'application/pdf' }),
        filename: pdfFilename(project.title),
        ms: res.ms,
        renderMs: res.renderMs,
        encodeMs: res.encodeMs,
      }
    },
    onProgress,
  )
}
