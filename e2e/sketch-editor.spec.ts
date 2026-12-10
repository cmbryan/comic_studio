import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

/* Sketch in the editor (#16/#17): Add Sketch → import → place (pan / pinch / twist) → Lock → hide/show → persists. */

type Rect = { x: number; y: number; width: number; height: number }
type Transform = { x: number; y: number; scale: number; rotationDeg: number }

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'sketches', 'pilot-dragon.jpg')

async function openDevProject(page: Page) {
  await page.goto('./#/project/new-dev')
  await page.waitForFunction(() => !location.hash.includes('new-dev') && !!window.__comicStudio?.getProject())
  await expect(page.getByTestId('editor-canvas')).toBeVisible()
  await page.waitForFunction(() => window.__comicStudio!.editor.getState().viewport.width > 1)
}

const pastCount = (page: Page) => page.evaluate(() => window.__comicStudio!.project.temporal.getState().pastStates.length)
const toClient = (page: Page, p: { x: number; y: number }) => page.evaluate((pt) => window.__comicStudio!.pageToClient(pt), p)
const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

async function frameById(page: Page, id: string) {
  return page.evaluate((frameId) => {
    for (const pg of window.__comicStudio!.getProject()!.pages) {
      const f = pg.frames.find((x) => x.id === frameId)
      if (f) return f
    }
    throw new Error('frame not found')
  }, id)
}
const sketchOf = async (page: Page, id: string) => (await frameById(page, id)).sketch
const transformOf = async (page: Page, id: string): Promise<Transform> => (await sketchOf(page, id)).transform

async function waitCameraIdle(page: Page) {
  await page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)
}

/** Select frame `index` of page 1 in Layout Mode, Add Sketch with the pilot-dragon scan, accept defaults. */
async function addSketchFromLayout(page: Page, index: number): Promise<string> {
  const frame = await page.evaluate((i) => window.__comicStudio!.getProject()!.pages[0].frames[i], index)
  const c = await toClient(page, center(frame.bounds))
  await page.mouse.click(c.x, c.y)
  await expect(page.getByTestId('add-sketch')).toHaveText('Add Sketch')
  await page.screenshot({ path: test.info().outputPath('layout-framebar.png') })
  await page.getByTestId('add-sketch').click()
  await expect(page.getByRole('heading', { name: 'Add a sketch' })).toBeVisible()
  await page.getByTestId('sketch-file-input').setInputFiles(FIXTURE)
  await expect(page.getByTestId('region-selection')).toBeVisible()
  await page.getByRole('button', { name: 'Clean up' }).click()
  const use = page.getByRole('button', { name: 'Use sketch' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await use.click()
  await expect(page.getByRole('heading', { name: 'Add a sketch' })).toBeHidden()
  await page.waitForFunction((id) => window.__comicStudio!.getProject()!.pages[0].frames.find((f) => f.id === id)?.sketch.assetId, frame.id)
  await waitCameraIdle(page)
  return frame.id
}

/** Count bluish (sketch-tinted) pixels of the scene canvas inside a page rect (inset 10%: no chrome). */
function tintedPixels(page: Page, r: Rect): Promise<number> {
  const inset = { x: r.x + r.width * 0.1, y: r.y + r.height * 0.1, width: r.width * 0.8, height: r.height * 0.8 }
  return page.evaluate((rect) => {
    const s = window.__comicStudio!
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="editor-canvas"] canvas')!
    const host = canvas.getBoundingClientRect()
    const a = s.pageToClient({ x: rect.x, y: rect.y })
    const b = s.pageToClient({ x: rect.x + rect.width, y: rect.y + rect.height })
    const k = canvas.width / host.width
    const x0 = Math.max(0, Math.round((a.x - host.left) * k))
    const y0 = Math.max(0, Math.round((a.y - host.top) * k))
    const w = Math.min(canvas.width - x0, Math.round((b.x - a.x) * k))
    const h = Math.min(canvas.height - y0, Math.round((b.y - a.y) * k))
    const d = canvas.getContext('2d')!.getImageData(x0, y0, w, h).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] - d[i] > 25) n++
    return n
  }, inset)
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 })
  await page.mouse.up()
}

test.describe('sketch in the editor', () => {
  test.beforeEach(async ({ page }) => {
    await openDevProject(page)
  })

  test('add → place → lock → hide/show → persists', async ({ page }, info) => {
    const before = await pastCount(page)
    const frameId = await addSketchFromLayout(page, 1)

    // One undo step for asset + sketch; Draw Mode on that frame, unlocked = placement mode
    const project = await page.evaluate(() => window.__comicStudio!.getProject()!)
    const sketch = (await sketchOf(page, frameId))
    expect(project.assets[sketch.assetId!]).toMatchObject({ mime: 'image/jpeg' })
    expect(sketch).toMatchObject({ visible: true, locked: false, opacity: 0.3 })
    expect(await pastCount(page)).toBe(before + 1)
    const ed = await page.evaluate(() => window.__comicStudio!.editor.getState())
    expect(ed.mode).toBe('draw')
    expect(ed.activeFrameId).toBe(frameId)
    await expect(page.getByTestId('sketch-placebar')).toBeVisible()

    const frame = await frameById(page, frameId)
    await expect.poll(() => tintedPixels(page, frame.bounds), { timeout: 10_000 }).toBeGreaterThan(500)

    // Drag pans the sketch: one undo step
    const t0 = await transformOf(page, frameId)
    const steps = await pastCount(page)
    const c = await toClient(page, center(frame.bounds))
    await drag(page, c, 80, 50)
    const t1 = await transformOf(page, frameId)
    expect(t1.x).toBeGreaterThan(t0.x)
    expect(t1.y).toBeGreaterThan(t0.y)
    expect(t1.scale).toBe(t0.scale)
    expect(await pastCount(page)).toBe(steps + 1)
    expect((await frameById(page, frameId)).inkStrokes).toHaveLength(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    expect(await transformOf(page, frameId)).toEqual(t0)
    await page.getByRole('button', { name: 'Redo' }).click()
    expect(await transformOf(page, frameId)).toEqual(t1)

    // On-screen controls (mouse users)
    await page.getByRole('button', { name: 'Turn right' }).click()
    expect((await transformOf(page, frameId)).rotationDeg).toBe(15)
    await page.getByRole('button', { name: 'Bigger' }).click()
    expect((await transformOf(page, frameId)).scale).toBeGreaterThan(t1.scale)
    await page.getByRole('button', { name: 'Fit', exact: false }).click()
    expect(await transformOf(page, frameId)).toEqual(t0)
    await drag(page, c, -60, 30)
    const placed = await transformOf(page, frameId)

    await page.screenshot({ path: info.outputPath('sketch-placing.png') })

    // Lock: drags no longer move the sketch
    await page.getByTestId('sketch-lock').click()
    expect((await sketchOf(page, frameId)).locked).toBe(true)
    await expect(page.getByTestId('sketch-placebar')).toBeHidden()
    await drag(page, c, 90, 60)
    expect(await transformOf(page, frameId)).toEqual(placed)

    // Hide / show
    await page.getByTestId('sketch-menu').click()
    await page.screenshot({ path: info.outputPath('sketch-panel.png') })
    await page.getByTestId('sketch-visibility').click()
    expect((await sketchOf(page, frameId)).visible).toBe(false)
    await expect.poll(() => tintedPixels(page, frame.bounds)).toBeLessThan(50)
    await page.getByTestId('sketch-visibility').click()
    expect((await sketchOf(page, frameId)).visible).toBe(true)
    await page.keyboard.press('Escape')

    // Persists across reload and renders
    await page.waitForTimeout(1500) // autosave debounce
    await page.reload()
    await page.waitForFunction(() => !!window.__comicStudio?.getProject())
    const after = await sketchOf(page, frameId)
    expect(after).toMatchObject({ assetId: sketch.assetId, visible: true, locked: true, transform: placed })
    await page.evaluate(async (id) => {
      const s = window.__comicStudio!
      s.editor.setState({ selectedFrameId: id })
    }, frameId)
    await page.getByTestId('focus-frame').click()
    await waitCameraIdle(page)
    await expect.poll(() => tintedPixels(page, frame.bounds), { timeout: 10_000 }).toBeGreaterThan(500)
    await page.screenshot({ path: info.outputPath('sketch-draw-mode.png') })
  })

  test('two-finger pinch + twist scales and rotates (one undo step); unlock re-places; replace', async ({ page }) => {
    const frameId = await addSketchFromLayout(page, 2)
    const frame = await frameById(page, frameId)
    const t0 = await transformOf(page, frameId)
    const steps = await pastCount(page)
    const mid = await toClient(page, center(frame.bounds))
    const cam0 = await page.evaluate(() => window.__comicStudio!.editor.getState().camera)

    // fingers 100px apart → 200px apart, turned by 90°
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="editor-canvas"]')!
      const fire = (type: string, id: number, cx: number, cy: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, isPrimary: id === 21 }))
      fire('pointerdown', 21, x - 50, y)
      fire('pointerdown', 22, x + 50, y)
      for (let i = 1; i <= 10; i++) {
        const a = (Math.PI / 2) * (i / 10)
        const r = 50 + 5 * i
        fire('pointermove', 21, x - r * Math.cos(a), y - r * Math.sin(a))
        fire('pointermove', 22, x + r * Math.cos(a), y + r * Math.sin(a))
      }
      fire('pointerup', 21, x, y - 100)
      fire('pointerup', 22, x, y + 100)
    }, mid)
    const t1 = await transformOf(page, frameId)
    expect(t1.scale / t0.scale).toBeCloseTo(2, 2)
    expect(t1.rotationDeg).toBeCloseTo(90, 0)
    expect(await pastCount(page)).toBe(steps + 1)

    // The pinch placed the sketch; the camera did not zoom
    expect(await page.evaluate(() => window.__comicStudio!.editor.getState().camera)).toEqual(cam0)

    // Lock, then unlock via the panel ("Move it") to re-place
    await page.getByTestId('sketch-lock').click()
    await page.getByTestId('sketch-menu').click()
    await page.getByTestId('sketch-unlock').click()
    expect((await sketchOf(page, frameId)).locked).toBe(false)
    await expect(page.getByTestId('sketch-placebar')).toBeVisible()

    // Replace (one sketch per frame): new import resets placement
    const firstAsset = (await sketchOf(page, frameId)).assetId
    await page.getByTestId('sketch-menu').click()
    await page.getByTestId('sketch-replace').click()
    await page.getByTestId('sketch-file-input').setInputFiles(path.join(import.meta.dirname, 'fixtures', 'sketches', 'space-wizard.jpg'))
    await page.getByRole('button', { name: 'Clean up' }).click()
    await expect(page.getByRole('button', { name: 'Use sketch' })).toBeEnabled({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Use sketch' }).click()
    await page.waitForFunction(
      ({ id, old }) => {
        const f = window.__comicStudio!.getProject()!.pages[0].frames.find((x) => x.id === id)!
        return f.sketch.assetId && f.sketch.assetId !== old
      },
      { id: frameId, old: firstAsset },
    )
    const assets = await page.evaluate(() => Object.keys(window.__comicStudio!.getProject()!.assets))
    expect(assets).not.toContain(firstAsset)
    expect((await transformOf(page, frameId)).rotationDeg).toBe(0)

    // Remove
    await page.getByTestId('sketch-menu').click()
    await page.getByTestId('sketch-remove').click()
    expect((await sketchOf(page, frameId)).assetId).toBeUndefined()
    await expect(page.getByTestId('add-sketch')).toBeVisible()
  })
})
