import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib'

/* Print export (#25–#27): PNG of the current page and the print-shop PDF, via the Export sheet. */

const OUT_DIR = process.env.EXPORT_E2E_OUT // set to keep the exported files for a visual check

async function openDevProject(page: Page) {
  await page.goto('./#/project/new-dev')
  await page.waitForFunction(() => !location.hash.includes('new-dev') && !!window.__comicStudio?.getProject())
  await expect(page.getByTestId('editor-canvas')).toBeVisible()
}

/**
 * Decorate the dev project in place: fills in the smiley frame (inside the face + around it), a
 * bubble on page 1; ink + fills across the gutter of the spread (page 2). One undo step, no reload.
 */
async function decorateDevProject(page: Page) {
  await page.evaluate(() => {
    const s = window.__comicStudio!
    const p = structuredClone(s.getProject()!)
    const uid = () => crypto.randomUUID()
    const [single, spread] = p.pages
    const f0 = single.frames[0]
    const cx = f0.bounds.width / 2
    const cy = f0.bounds.height / 2
    const r = Math.min(cx, cy) * 0.7
    f0.fills = [
      { id: uid(), seed: { x: cx - r * 0.6, y: cy + r * 0.05 }, color: '#FFD23F' }, // face
      { id: uid(), seed: { x: 20, y: 20 }, color: '#7EC8E3' }, // sky around it
    ]
    single.bubbles = [
      { id: uid(), variant: 'speech', text: 'Hello printer!', sizePreset: 'big', width: 700, x: 1800, y: 2300, anchorFrameId: null, tailTip: { x: 1500, y: 2700 } },
    ]
    const w = p.pageConfig.widthPx
    // spread: a full-bleed frame across the gutter with a diagonal band + fills on both sides
    const top = spread.frames[0]
    top.bounds = { x: -p.pageConfig.bleedPx, y: -p.pageConfig.bleedPx, width: 2 * w + 2 * p.pageConfig.bleedPx, height: top.bounds.height + p.pageConfig.bleedPx }
    top.content = { offsetX: 0, offsetY: 0, scale: 1 }
    const line = (ax: number, ay: number, bx: number, by: number) => {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4)
      return {
        id: uid(),
        color: '#000000',
        sizePreset: 'thick' as const,
        simulatedPressure: false,
        points: Array.from({ length: n + 1 }, (_, i) => ({ x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n, pressure: 0.5 })),
      }
    }
    const h = top.bounds.height
    top.inkStrokes = [line(0, h * 0.9, top.bounds.width, h * 0.1), line(0, h, top.bounds.width, h * 0.2)]
    top.fills = [
      { id: uid(), seed: { x: 50, y: 50 }, color: '#FF8C42' },
      { id: uid(), seed: { x: top.bounds.width / 2, y: h * 0.55 }, color: '#8E5CF6' },
      { id: uid(), seed: { x: top.bounds.width - 50, y: h - 50 }, color: '#4CD29A' },
    ]
    spread.bubbles = [
      { id: uid(), variant: 'shout', text: 'ACROSS THE FOLD!', sizePreset: 'big', width: 900, x: w, y: h + 400, anchorFrameId: null, tailTip: { x: w - 300, y: h - 100 } },
    ]
    s.project.setState({ project: p })
  })
}

async function goToPage(page: Page, index: number) {
  await page.evaluate((i) => {
    const s = window.__comicStudio!
    s.editor.setState({ currentPageId: s.getProject()!.pages[i].id })
  }, index)
}

async function exportVia(page: Page, kind: 'png' | 'pdf') {
  await page.getByTestId('export-open').click()
  await expect(page.getByTestId('export-sheet')).toBeVisible()
  const t0 = Date.now()
  await page.getByTestId(`export-${kind}`).click()
  const button = page.getByTestId('export-download')
  await expect(button).toBeVisible({ timeout: 90_000 })
  const ms = Date.now() - t0
  const ready = page.getByTestId('export-ready')
  const workerMs = { total: await ready.getAttribute('data-ms'), render: await ready.getAttribute('data-render-ms'), encode: await ready.getAttribute('data-encode-ms') }
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  const bytes = await readFile((await download.path())!)
  if (OUT_DIR) await download.saveAs(`${OUT_DIR}/${download.suggestedFilename()}`)
  return { bytes, filename: download.suggestedFilename(), ms, workerMs }
}

function pngInfo(bytes: Buffer) {
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] }
}

/** Decode images in the page and sample/compare pixels. */
type Sample = { x: number; y: number }
async function samplePng(page: Page, bytes: Buffer, points: Sample[]) {
  return page.evaluate(
    async ({ b64, points }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob()
      const bmp = await createImageBitmap(blob)
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const ctx = c.getContext('2d')!
      ctx.drawImage(bmp, 0, 0)
      return points.map(({ x, y }) => Array.from(ctx.getImageData(x, y, 1, 1).data))
    },
    { b64: bytes.toString('base64'), points },
  )
}

/** The embedded page JPEG of a PDF page (the export draws exactly one image per page). */
function pageJpeg(p: PDFPage): Uint8Array {
  const xobjects = p.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const [key] = xobjects.keys()
  const stream = xobjects.lookup(key)
  if (!(stream instanceof PDFRawStream)) throw new Error('page image is not a raw stream')
  expect(stream.dict.get(PDFName.of('Filter'))?.toString()).toBe('/DCTDecode')
  return stream.contents
}

const box = (b: { x: number; y: number; width: number; height: number }) => [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100)
const pt = (px: number) => (px / 300) * 72

test.describe('print export', () => {
  test.beforeEach(async ({ page }) => {
    await openDevProject(page)
    await decorateDevProject(page)
  })

  test('PNG of an A4 page is (2480+76)×(3584) px, opaque, art without guides', async ({ page }) => {
    await goToPage(page, 0)
    const { bytes, filename } = await exportVia(page, 'png')
    expect(filename).toBe('dev-comic-page-1.png')
    const info = pngInfo(bytes)
    expect(info).toMatchObject({ width: 2480 + 76, height: 3508 + 76 })

    const project = await page.evaluate(() => window.__comicStudio!.getProject()!)
    const b = project.pageConfig.bleedPx
    const f0 = project.pages[0].frames[0]
    const cx = f0.bounds.width / 2
    const cy = f0.bounds.height / 2
    const r = Math.min(cx, cy) * 0.7
    const { offsetX, offsetY, scale } = f0.content
    const at = (contentX: number, contentY: number) => ({
      x: Math.round(f0.bounds.x + offsetX + scale * contentX + b),
      y: Math.round(f0.bounds.y + offsetY + scale * contentY + b),
    })
    const [corner, trimEdge, face, sky, ink, fold] = await samplePng(page, bytes, [
      { x: 2, y: 2 }, // bleed area: page background
      { x: b, y: 500 }, // where the trim guide would be drawn
      at(cx - r * 0.6, cy + r * 0.05), // fill inside the face
      at(25, 25), // fill outside the face
      at(cx + r, cy), // on the thick ink circle
      { x: b + 2480 / 2, y: 4 }, // top bleed, center (no gutter fold on singles anyway)
    ])
    expect(corner).toEqual([255, 255, 255, 255])
    expect(trimEdge).toEqual([255, 255, 255, 255]) // no guides
    expect(face).toEqual([0xff, 0xd2, 0x3f, 255])
    expect(sky).toEqual([0x7e, 0xc8, 0xe3, 255])
    expect(Math.max(...ink.slice(0, 3))).toBeLessThan(60)
    expect(fold).toEqual([255, 255, 255, 255])
  })

  test('PNG of a spread is the whole spread with bleed all round', async ({ page }) => {
    await goToPage(page, 1)
    const { bytes, filename } = await exportVia(page, 'png')
    expect(filename).toBe('dev-comic-page-2.png')
    expect(pngInfo(bytes)).toMatchObject({ width: 2 * 2480 + 76, height: 3508 + 76 })
  })

  test('PDF: one page per single, two per spread; boxes; spread halves continuous', async ({ page }) => {
    // PNG of the spread for the continuity check
    await goToPage(page, 1)
    const spreadPng = (await exportVia(page, 'png')).bytes

    const { bytes, filename } = await exportVia(page, 'pdf')
    expect(filename).toBe('dev-comic-print.pdf')
    const pdf = await PDFDocument.load(bytes)
    const pages = pdf.getPages()
    expect(pages).toHaveLength(1 + 2) // single + spread split in two

    const single = pages[0]
    expect(box(single.getMediaBox())).toEqual(box({ x: 0, y: 0, width: pt(2556), height: pt(3584) }))
    expect(box(single.getBleedBox())).toEqual(box(single.getMediaBox()))
    expect(box(single.getTrimBox())).toEqual(box({ x: pt(38), y: pt(38), width: pt(2480), height: pt(3508) }))

    const [left, right] = pages.slice(1)
    for (const half of [left, right]) {
      expect(box(half.getMediaBox())).toEqual(box({ x: 0, y: 0, width: pt(2480 + 38), height: pt(3584) }))
      expect(box(half.getBleedBox())).toEqual(box(half.getMediaBox()))
    }
    // bleed on outer edges only: left page has bleed at x=0, none at the gutter (right edge)
    expect(box(left.getTrimBox())).toEqual(box({ x: pt(38), y: pt(38), width: pt(2480), height: pt(3508) }))
    expect(box(right.getTrimBox())).toEqual(box({ x: 0, y: pt(38), width: pt(2480), height: pt(3508) }))

    // Continuity: the two JPEG halves side by side == the spread PNG (within JPEG tolerance),
    // including a narrow band right at the fold.
    const [jl, jr] = [pageJpeg(left), pageJpeg(right)]
    const diff = await page.evaluate(
      async ({ l, r, png }) => {
        const decode = async (b64: string, mime: string) => createImageBitmap(await (await fetch(`data:${mime};base64,${b64}`)).blob())
        const [bl, br, bp] = await Promise.all([decode(l, 'image/jpeg'), decode(r, 'image/jpeg'), decode(png, 'image/png')])
        const W = bp.width
        const H = bp.height
        const joined = new OffscreenCanvas(W, H)
        const jc = joined.getContext('2d')!
        jc.drawImage(bl, 0, 0)
        jc.drawImage(br, bl.width, 0)
        const ref = new OffscreenCanvas(W, H)
        const rc = ref.getContext('2d')!
        rc.drawImage(bp, 0, 0)
        const mad = (x: number, y: number, w: number, h: number) => {
          const a = jc.getImageData(x, y, w, h).data
          const b = rc.getImageData(x, y, w, h).data
          let sum = 0
          let max = 0
          for (let i = 0; i < a.length; i += 4)
            for (let k = 0; k < 3; k++) {
              const d = Math.abs(a[i + k] - b[i + k])
              sum += d
              if (d > max) max = d
            }
          return { mean: sum / ((a.length / 4) * 3), max }
        }
        return { sizes: [bl.width, bl.height, br.width, br.height], all: mad(0, 0, W, H), seam: mad(bl.width - 16, 0, 32, H) }
      },
      { l: Buffer.from(jl).toString('base64'), r: Buffer.from(jr).toString('base64'), png: spreadPng.toString('base64') },
    )
    expect(diff.sizes).toEqual([2518, 3584, 2518, 3584])
    expect(diff.all.mean).toBeLessThan(1.5)
    expect(diff.seam.mean).toBeLessThan(2.5)
  })

  test('PDF progress can be cancelled', async ({ page }) => {
    await page.getByTestId('export-open').click()
    await page.getByTestId('export-pdf').click()
    await expect(page.getByTestId('export-progress')).toBeVisible()
    await page.getByTestId('export-cancel').click()
    await expect(page.getByTestId('export-pdf')).toBeVisible()
    await expect(page.getByTestId('export-download')).toHaveCount(0)
  })

  test('24-page PDF with full-page fills, ink and bubbles renders in time', async ({ page }) => {
    test.setTimeout(180_000)
    await page.evaluate(() => {
      const s = window.__comicStudio!
      const p = structuredClone(s.getProject()!)
      const uid = () => crypto.randomUUID()
      const { widthPx: w, heightPx: h, bleedPx: b } = p.pageConfig
      const template = p.pages[0]
      const colors = ['#FFD23F', '#7EC8E3', '#FF8C42', '#8E5CF6', '#4CD29A', '#FF5A5F']
      const line = (ax: number, ay: number, bx: number, by: number, size: 'fine' | 'medium' | 'thick') => {
        const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 3)
        return {
          id: uid(),
          color: '#000000',
          sizePreset: size,
          simulatedPressure: true,
          points: Array.from({ length: n + 1 }, (_, i) => ({ x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n, pressure: 0.5 })),
        }
      }
      p.pages = Array.from({ length: 24 }, (_, k) => {
        const frame = structuredClone(template.frames[0])
        frame.id = uid()
        frame.bounds = { x: -b, y: -b, width: w + 2 * b, height: h + 2 * b }
        frame.content = { offsetX: 0, offsetY: 0, scale: 1 }
        const strokes = []
        for (let i = 1; i < 6; i++) strokes.push(line(0, (i * (h + 2 * b)) / 6, w + 2 * b, (i * (h + 2 * b)) / 6 + 200, i % 2 ? 'medium' : 'thick'))
        for (let i = 1; i < 4; i++) strokes.push(line((i * (w + 2 * b)) / 4, 0, (i * (w + 2 * b)) / 4 - 150, h + 2 * b, 'fine'))
        frame.inkStrokes = strokes
        frame.fills = []
        for (let row = 0; row < 6; row++)
          for (let col = 0; col < 4; col++)
            frame.fills.push({ id: uid(), seed: { x: ((col + 0.5) * (w + 2 * b)) / 4, y: ((row + 0.5) * (h + 2 * b)) / 6 + 60 }, color: colors[(row + col + k) % colors.length] })
        return {
          ...structuredClone(template),
          id: uid(),
          frames: [frame],
          bubbles: [0, 1, 2].map((i) => ({
            id: uid(),
            variant: (['speech', 'thought', 'shout'] as const)[i],
            text: `Page ${k + 1}, bubble ${i + 1}: a few words of dialogue here`,
            sizePreset: 'normal' as const,
            width: 600,
            x: 500 + i * 700,
            y: 400 + i * 1000,
            anchorFrameId: null,
            tailTip: { x: 600 + i * 700, y: 900 + i * 1000 },
          })),
        }
      })
      s.project.setState({ project: p })
      s.editor.setState({ currentPageId: p.pages[0].id })
    })
    const { bytes, ms, workerMs } = await exportVia(page, 'pdf')
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(24)
    console.log(`24-page PDF export: ${ms} ms incl. UI; worker ${workerMs.total} ms (draw ${workerMs.render}, JPEG+embed ${workerMs.encode}); ${(bytes.length / 1024 / 1024).toFixed(1)} MB`)
    expect(ms).toBeLessThan(60_000)
  })
})
