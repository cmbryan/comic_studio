/**
 * Sketch import dialog (#16) against the dev harness (dev/sketch.html). Needs the Vite dev server:
 *   npx playwright test -c playwright.dev.config.ts
 * Skipped under the default (preview/build) config, which does not serve dev/.
 */
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'sketches')
const ARTIFACTS = process.env.SKETCH_ARTIFACTS

/** Set by dev/sketch.tsx */
declare global {
  interface Window {
    __sketchResult?: { widthPx: number; heightPx: number; url: string; size: number; type: string } | 'cancelled'
  }
}

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'dev-harness', 'needs the Vite dev server: playwright.dev.config.ts')
})

async function artifact(name: string, info: ReturnType<typeof test.info>): Promise<string> {
  const file = ARTIFACTS ? path.join(ARTIFACTS, name) : info.outputPath(name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return file
}

/** The harness result blob as bytes. */
async function resultBytes(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const r = window.__sketchResult
    if (!r || r === 'cancelled') throw new Error('no result')
    const buf = new Uint8Array(await (await fetch(r.url)).arrayBuffer())
    let s = ''
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    return btoa(s)
  })
  return Buffer.from(b64, 'base64')
}

/** Insert an EXIF APP1 segment with the given orientation right after SOI. */
function withExifOrientation(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0])
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff])
  const len = payload.length + 2
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, len >> 8, len & 0xff]), payload, jpeg.subarray(2)])
}

async function openWith(page: Page, frame: { w: number; h: number }, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto(`dev/sketch.html?w=${frame.w}&h=${frame.h}`)
  await expect(page.getByRole('heading', { name: 'Add a sketch' })).toBeVisible()
  await page.getByTestId('sketch-file-input').setInputFiles(typeof file === 'string' ? path.join(FIXTURES, file) : file)
  await expect(page.getByTestId('region-selection')).toBeVisible()
}

async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).boundingBox()
  if (!b) throw new Error(`${testId} not visible`)
  return b
}

async function dragBy(page: Page, testId: string, dx: number, dy: number) {
  const b = await box(page, testId)
  const x = b.x + b.width / 2
  const y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}

const FLOWS = [
  { file: 'pilot-dragon.jpg', frame: { w: 1100, h: 1600 } },
  { file: 'space-wizard.jpg', frame: { w: 2400, h: 1500 } },
  { file: 'robot-knight-4panel.jpg', frame: { w: 2400, h: 1000 } },
]

for (const { file, frame } of FLOWS) {
  test(`full flow: ${file} into ${frame.w}×${frame.h} frame`, async ({ page }, info) => {
    const stem = file.replace('.jpg', '')
    await openWith(page, frame, file)

    // Default: largest frame-aspect rect, centered on the scan
    const scan = await page.locator('.region-scan').boundingBox()
    let sel = await box(page, 'region-selection')
    expect(sel.width / sel.height).toBeCloseTo(frame.w / frame.h, 1)
    expect(Math.abs(sel.x + sel.width / 2 - (scan!.x + scan!.width / 2))).toBeLessThan(3)
    expect(Math.abs(sel.y + sel.height / 2 - (scan!.y + scan!.height / 2))).toBeLessThan(3)

    // Resize from a corner (aspect stays locked), then move
    await dragBy(page, 'handle-se', -120, -40)
    sel = await box(page, 'region-selection')
    expect(sel.width / sel.height).toBeCloseTo(frame.w / frame.h, 1)
    const before = sel
    await dragBy(page, 'region-selection', 30, 20)
    sel = await box(page, 'region-selection')
    expect(sel.width).toBeCloseTo(before.width, 0)
    expect(sel.x).toBeGreaterThan(before.x)

    await page.screenshot({ path: await artifact(`${stem}-1-region.png`, info) })

    await page.getByRole('button', { name: 'Clean up' }).click()
    await expect(page.getByTestId('sketch-preview')).toBeVisible({ timeout: 30_000 })
    await page.screenshot({ path: await artifact(`${stem}-2-preview.png`, info) })

    // Back to region keeps the selection; clean again
    await page.getByRole('button', { name: 'Back' }).click()
    const again = await box(page, 'region-selection')
    expect(again.x).toBeCloseTo(sel.x, 0)
    await page.getByRole('button', { name: 'Clean up' }).click()
    await page.getByRole('button', { name: 'Use sketch' }).click()

    const r = await page.evaluate(() => window.__sketchResult)
    if (!r || r === 'cancelled') throw new Error('no result')
    expect(r.type).toBe('image/jpeg')
    // Locked aspect: output has the frame aspect, never more than 2× the frame, never upscaled
    expect(r.widthPx / r.heightPx).toBeCloseTo(frame.w / frame.h, 1)
    expect(r.widthPx).toBeLessThanOrEqual(2 * frame.w)
    fs.writeFileSync(await artifact(`${stem}-3-cleaned.jpg`, info), await resultBytes(page))
  })
}

test('free rectangle: new drag, kept as drawn', async ({ page }) => {
  await openWith(page, { w: 2400, h: 1500 }, 'pilot-dragon.jpg')
  await page.getByTestId('lock-aspect').click()
  await expect(page.getByTestId('lock-aspect')).toHaveAttribute('aria-pressed', 'false')
  const scan = (await page.locator('.region-scan').boundingBox())!
  // Draw a tall free rect starting outside the current selection (top band of the portrait scan)
  await page.mouse.move(scan.x + 40, scan.y + 20)
  await page.mouse.down()
  await page.mouse.move(scan.x + 200, scan.y + 300, { steps: 6 })
  await page.mouse.up()
  const sel = await box(page, 'region-selection')
  expect(sel.width).toBeCloseTo(160, -1)
  expect(sel.height).toBeCloseTo(280, -1)
  // A tap outside keeps the selection
  await page.mouse.click(scan.x + scan.width - 10, scan.y + scan.height - 10)
  expect((await box(page, 'region-selection')).height).toBeCloseTo(280, -1)
  await page.getByRole('button', { name: 'Clean up' }).click()
  await page.getByRole('button', { name: 'Use sketch' }).click()
  const r = await page.evaluate(() => window.__sketchResult)
  if (!r || r === 'cancelled') throw new Error('no result')
  expect(r.widthPx / r.heightPx).toBeCloseTo(160 / 280, 1)
  // Re-locking conforms to the frame aspect
})

test('re-locking conforms the selection to the frame aspect', async ({ page }) => {
  await openWith(page, { w: 1000, h: 1000 }, 'space-wizard.jpg')
  await page.getByTestId('lock-aspect').click()
  await page.getByRole('button', { name: 'Select all' }).click()
  let sel = await box(page, 'region-selection')
  expect(sel.width / sel.height).toBeCloseTo(1248 / 832, 1)
  await page.getByTestId('lock-aspect').click()
  sel = await box(page, 'region-selection')
  expect(sel.width / sel.height).toBeCloseTo(1, 1)
})

test('EXIF orientation is applied', async ({ page }) => {
  const buffer = withExifOrientation(fs.readFileSync(path.join(FIXTURES, 'space-wizard.jpg')), 6)
  await openWith(page, { w: 1000, h: 1000 }, { name: 'rotated.jpg', mimeType: 'image/jpeg', buffer })
  const scan = (await page.locator('.region-scan').boundingBox())!
  expect(scan.height / scan.width).toBeCloseTo(1248 / 832, 1) // landscape file shown portrait
  await page.getByTestId('lock-aspect').click()
  await page.getByRole('button', { name: 'Select all' }).click()
  await page.getByRole('button', { name: 'Clean up' }).click()
  await page.getByRole('button', { name: 'Use sketch' }).click()
  const r = await page.evaluate(() => window.__sketchResult)
  if (!r || r === 'cancelled') throw new Error('no result')
  expect([r.widthPx, r.heightPx]).toEqual([832, 1248])
})

test('touch: drag a corner handle with a finger', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  await page.setViewportSize({ width: 800, height: 1280 }) // portrait tablet
  await openWith(page, { w: 2400, h: 1500 }, 'space-wizard.jpg')
  const cdp = await ctx.newCDPSession(page)
  const before = await box(page, 'region-selection')
  const h = await box(page, 'handle-nw')
  const start = { x: h.x + h.width / 2, y: h.y + h.height / 2 }
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4 }] })
  await touch('touchStart', start.x, start.y)
  for (let i = 1; i <= 6; i++) await touch('touchMove', start.x + i * 25, start.y + i * 25)
  await touch('touchEnd', 0, 0)
  const after = await box(page, 'region-selection')
  expect(after.width).toBeLessThan(before.width - 100)
  expect(after.x + after.width).toBeCloseTo(before.x + before.width, 0) // opposite corner fixed
  expect(after.width / after.height).toBeCloseTo(2400 / 1500, 1)
  await page.screenshot({ path: await artifact('touch-portrait-region.png', test.info()) })
  await ctx.close()
})

/** Memory/speed with a huge phone photo: SKETCH_BIG=/path/to/40mp.jpg */
test('big scan (opt-in via SKETCH_BIG)', async ({ page }, info) => {
  const big = process.env.SKETCH_BIG
  test.skip(!big, 'set SKETCH_BIG to a large JPEG')
  test.setTimeout(120_000)
  for (const frame of [{ w: 1100, h: 800 }, { w: 2480, h: 3508 }]) {
    await page.goto(`dev/sketch.html?w=${frame.w}&h=${frame.h}`)
    let t = Date.now()
    await page.getByTestId('sketch-file-input').setInputFiles(big!)
    await expect(page.getByTestId('region-selection')).toBeVisible({ timeout: 60_000 })
    const decodeMs = Date.now() - t
    t = Date.now()
    await page.getByRole('button', { name: 'Clean up' }).click()
    await expect(page.getByTestId('sketch-preview')).toBeVisible({ timeout: 60_000 })
    const cleanMs = Date.now() - t
    await page.getByRole('button', { name: 'Use sketch' }).click()
    const r = await page.evaluate(() => window.__sketchResult)
    if (!r || r === 'cancelled') throw new Error('no result')
    const msg = `frame ${frame.w}x${frame.h}: decode ${decodeMs}ms, clean ${cleanMs}ms → ${r.widthPx}x${r.heightPx} ${(r.size / 1e6).toFixed(2)}MB`
    console.log(msg)
    info.annotations.push({ type: 'big', description: msg })
    expect(Math.min(r.widthPx / frame.w, r.heightPx / frame.h)).toBeLessThanOrEqual(2.001)
  }
})

test('non-image file shows a friendly error; cancel reports back', async ({ page }, info) => {
  await page.goto('dev/sketch.html')
  await page.screenshot({ path: await artifact('choose.png', info) })
  await page.getByTestId('sketch-file-input').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
  await expect(page.getByRole('alert')).toContainText("doesn't look like a picture")
  await page.screenshot({ path: await artifact('choose-error.png', info) })
  await page.getByRole('button', { name: 'Cancel' }).click()
  expect(await page.evaluate(() => window.__sketchResult)).toBe('cancelled')
})

/**
 * AC (#16): "Gray scanned paper becomes white; pencil clearly visible". Whole scan, no downscale, then
 * compare against the original: paper = near the local bright envelope and ≥5px from any pencil mark;
 * line = clearly darker than the local envelope.
 */
for (const file of ['pilot-dragon.jpg', 'space-wizard.jpg', 'robot-knight-4panel.jpg']) {
  test(`AC clean-up numbers: ${file}`, async ({ page }, info) => {
    await openWith(page, { w: 600, h: 600 }, file)
    await page.getByTestId('lock-aspect').click()
    await page.getByRole('button', { name: 'Select all' }).click()
    await page.getByRole('button', { name: 'Clean up' }).click()
    await page.getByRole('button', { name: 'Use sketch' }).click()
    const m = await page.evaluate(async (src) => {
      const r = window.__sketchResult
      if (!r || r === 'cancelled') throw new Error('no result')
      const grayOf = async (url: string) => {
        const bmp = await createImageBitmap(await (await fetch(url)).blob())
        const c = new OffscreenCanvas(bmp.width, bmp.height)
        const ctx = c.getContext('2d')!
        ctx.drawImage(bmp, 0, 0)
        const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
        const g = new Float32Array(bmp.width * bmp.height)
        for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]
        return { g, w: bmp.width, h: bmp.height }
      }
      const orig = await grayOf(src)
      const out = await grayOf(r.url)
      if (orig.w !== out.w || orig.h !== out.h) throw new Error(`size mismatch ${orig.w}x${orig.h} vs ${out.w}x${out.h}`)
      const { w, h } = orig
      // separable box blur / max filter / boolean dilation helpers
      const sep = (src: Float32Array, r: number, op: 'mean' | 'max') => {
        const tmp = new Float32Array(src.length)
        const dst = new Float32Array(src.length)
        const pass = (a: Float32Array, b: Float32Array, horiz: boolean) => {
          const n = horiz ? w : h
          const m = horiz ? h : w
          for (let j = 0; j < m; j++) {
            for (let i = 0; i < n; i++) {
              let acc = op === 'max' ? 0 : 0
              let k = 0
              for (let t = Math.max(0, i - r); t <= Math.min(n - 1, i + r); t++) {
                const v = horiz ? a[j * w + t] : a[t * w + j]
                if (op === 'max') acc = Math.max(acc, v)
                else acc += v
                k++
              }
              b[horiz ? j * w + i : i * w + j] = op === 'max' ? acc : acc / k
            }
          }
        }
        pass(src, tmp, true)
        pass(tmp, dst, false)
        return dst
      }
      const blurred = sep(orig.g, 1, 'mean')
      const envelope = sep(blurred, 20, 'max')
      // line: ≥35% darker than the local paper (paper-tone independent); mark: any visible pencil
      const line = new Float32Array(w * h)
      const mark = new Float32Array(w * h)
      for (let i = 0; i < w * h; i++) {
        if (blurred[i] < envelope[i] * 0.65) line[i] = 1
        if (blurred[i] < envelope[i] - 30) mark[i] = 1
      }
      const nearMark = sep(mark, 5, 'max')
      let paper = 0
      let paperWhite = 0
      const lines: number[] = []
      for (let i = 0; i < w * h; i++) {
        if (line[i]) lines.push(out.g[i])
        else if (!nearMark[i] && blurred[i] >= envelope[i] - 20) {
          paper++
          if (out.g[i] >= 245) paperWhite++
        }
      }
      lines.sort((a, b) => a - b)
      const frac = (t: number) => lines.filter((v) => v <= t).length / lines.length
      return {
        size: [w, h],
        paperPixels: paper,
        paperWhite: paperWhite / paper,
        linePixels: lines.length,
        lineMedian: lines[lines.length >> 1],
        lineDark160: frac(160),
      }
    }, `/comic_studio/e2e/fixtures/sketches/${file}`)
    fs.writeFileSync(await artifact(`${file.replace('.jpg', '')}-whole-cleaned.jpg`, info), await resultBytes(page))
    info.annotations.push({ type: 'metrics', description: JSON.stringify(m) })
    console.log(file, JSON.stringify(m))
    expect(m.paperWhite).toBeGreaterThanOrEqual(0.9)
    expect(m.lineMedian).toBeLessThanOrEqual(110)
    expect(m.lineDark160).toBeGreaterThanOrEqual(0.9)
  })
}
