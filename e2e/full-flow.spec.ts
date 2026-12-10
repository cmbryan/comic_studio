import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'

/**
 * The whole SPEC §1 workflow through the real UI, as a young creator would do it:
 * new comic → panel layout → scan sketch into a frame → ink over it → bucket fill → speech bubble
 * → back to page → export PNG + PDF → reload (persisted) → home shows the comic.
 */

const SCAN = path.join(import.meta.dirname, 'fixtures', 'sketches', 'space-wizard.jpg')
type Pt = { x: number; y: number }
type Rect = Pt & { width: number; height: number }

const project = (page: Page) => page.evaluate(() => window.__comicStudio!.getProject()!)
const toClient = (page: Page, p: Pt) => page.evaluate((pt) => window.__comicStudio!.pageToClient(pt), p)
const waitCameraIdle = (page: Page) => page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)

/** Draw a closed loop (ellipse) inside `r` (page coords) with the mouse. */
async function drawLoop(page: Page, r: Rect) {
  const cx = r.x + r.width / 2
  const cy = r.y + r.height / 2
  const pts: Pt[] = []
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2
    pts.push({ x: cx + Math.cos(a) * r.width * 0.5, y: cy + Math.sin(a) * r.height * 0.5 })
  }
  pts.push(pts[1]) // overlap the start so the outline is closed
  const client = await Promise.all(pts.map((p) => toClient(page, p)))
  await page.mouse.move(client[0].x, client[0].y)
  await page.mouse.down()
  for (const c of client.slice(1)) await page.mouse.move(c.x, c.y, { steps: 2 })
  await page.mouse.up()
}

test('full comic workflow: sketch → ink → fill → bubble → export → persists', async ({ page }) => {
  test.setTimeout(120_000)
  const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })

  // 1. New comic from the home screen
  await page.goto('./')
  await page.getByRole('button', { name: /new comic|start my first comic/i }).first().click()
  const dialog = page.getByRole('dialog', { name: 'New comic' })
  await dialog.getByLabel('Name').fill('Space Wizard')
  await dialog.getByText('A4', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Create comic' }).click()
  await page.waitForFunction(() => !!window.__comicStudio?.getProject())
  await page.waitForFunction(() => window.__comicStudio!.editor.getState().viewport.width > 1)

  // 2. Panel layout: 2 + 1
  await page.getByRole('button', { name: 'Layouts' }).click()
  await page.getByTestId('template-two-plus-one').click()
  let p = await project(page)
  expect(p.pages[0].frames).toHaveLength(3)
  const bottom = p.pages[0].frames.reduce((a, b) => (b.bounds.y > a.bounds.y ? b : a))
  await shot('01-layout')

  // 3. Scan the sketch into the wide bottom frame, then lock it
  const fc = await toClient(page, { x: bottom.bounds.x + bottom.bounds.width / 2, y: bottom.bounds.y + bottom.bounds.height / 2 })
  await page.mouse.click(fc.x, fc.y)
  await page.getByTestId('add-sketch').click()
  await page.getByTestId('sketch-file-input').setInputFiles(SCAN)
  await expect(page.getByTestId('region-selection')).toBeVisible()
  await shot('02-region-select')
  await page.getByRole('button', { name: 'Clean up' }).click()
  const use = page.getByRole('button', { name: 'Use sketch' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await shot('03-cleaned-preview')
  await use.click()
  await waitCameraIdle(page)
  await expect(page.getByTestId('mode-indicator')).toHaveText(/draw/i)
  await page.getByTestId('sketch-lock').click()
  p = await project(page)
  let frame = p.pages[0].frames.find((f) => f.id === bottom.id)!
  expect(frame.sketch.assetId).toBeTruthy()
  expect(frame.sketch.locked).toBe(true)
  await shot('04-sketch-placed')

  // 4. Ink a closed loop over the sketch
  await page.getByTestId('tool-ink').click()
  const loop: Rect = {
    x: frame.bounds.x + frame.bounds.width * 0.15,
    y: frame.bounds.y + frame.bounds.height * 0.2,
    width: frame.bounds.width * 0.3,
    height: frame.bounds.height * 0.6,
  }
  await drawLoop(page, loop)
  p = await project(page)
  frame = p.pages[0].frames.find((f) => f.id === bottom.id)!
  expect(frame.inkStrokes).toHaveLength(1)

  // 5. Bucket fill inside the loop
  await page.getByTestId('tool-bucket').click()
  const inside = await toClient(page, { x: loop.x + loop.width / 2, y: loop.y + loop.height / 2 })
  await page.mouse.click(inside.x, inside.y)
  p = await project(page)
  frame = p.pages[0].frames.find((f) => f.id === bottom.id)!
  expect(frame.fills).toHaveLength(1)
  await page.waitForTimeout(500) // fill raster from the worker
  await shot('05-ink-and-fill')

  // 6. Speech bubble with text
  await page.getByTestId('add-bubble').first().click()
  await page.getByTestId('add-bubble-speech').click()
  await page.getByTestId('bubble-text').fill('By the seven moons… SPARKLE!')
  await page.getByTestId('bubble-text-done').click()
  p = await project(page)
  expect(p.pages[0].bubbles).toHaveLength(1)
  expect(p.pages[0].bubbles[0].text).toBe('By the seven moons… SPARKLE!')
  expect(p.pages[0].bubbles[0].anchorFrameId).toBe(bottom.id)

  // 7. Back to the full page
  await page.getByTestId('back-to-page').click()
  await waitCameraIdle(page)
  await expect(page.getByTestId('mode-indicator')).toHaveText(/layout/i)
  await shot('06-full-page')

  // 8. Export PNG (current page) and PDF (whole comic)
  await page.getByTestId('export-open').click()
  await page.getByTestId('export-png').click()
  await expect(page.getByTestId('export-ready')).toBeVisible({ timeout: 60_000 })
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-download').click()])
  await png.saveAs(test.info().outputPath('07-export.png'))
  await page.keyboard.press('Escape')

  await page.getByTestId('export-open').click()
  await page.getByTestId('export-pdf').click()
  await expect(page.getByTestId('export-ready')).toBeVisible({ timeout: 60_000 })
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-download').click()])
  const pdfPath = test.info().outputPath('08-export.pdf')
  await pdf.saveAs(pdfPath)
  const doc = await PDFDocument.load(await (await import('node:fs/promises')).readFile(pdfPath))
  expect(doc.getPageCount()).toBe(1)
  await page.keyboard.press('Escape')

  // 9. Reload: everything persisted (IndexedDB)
  await page.waitForTimeout(1500) // autosave debounce
  await page.reload()
  await page.waitForFunction(() => !!window.__comicStudio?.getProject())
  p = await project(page)
  frame = p.pages[0].frames.find((f) => f.id === bottom.id)!
  expect(frame.sketch.assetId).toBeTruthy()
  expect(frame.inkStrokes).toHaveLength(1)
  expect(frame.fills).toHaveLength(1)
  expect(p.pages[0].bubbles[0].text).toBe('By the seven moons… SPARKLE!')

  // 10. Home lists the comic
  await page.getByRole('button', { name: 'Home' }).click()
  await expect(page.getByRole('button', { name: 'Open Space Wizard' })).toBeVisible()
  await page.waitForTimeout(500)
  await shot('09-home')
})
