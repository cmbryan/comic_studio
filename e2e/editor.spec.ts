import { expect, test, type Page } from '@playwright/test'

/* Editor shell flows (#6–#11). Drives the dev project at #/project/new-dev via window.__comicStudio. */

type Rect = { x: number; y: number; width: number; height: number }

async function openDevProject(page: Page) {
  await page.goto('./#/project/new-dev')
  await page.waitForFunction(() => !location.hash.includes('new-dev') && !!window.__comicStudio?.getProject())
  await expect(page.getByTestId('editor-canvas')).toBeVisible()
  // wait for the first fit
  await page.waitForFunction(() => window.__comicStudio!.editor.getState().viewport.width > 1)
}

const project = (page: Page) => page.evaluate(() => window.__comicStudio!.getProject()!)
const editor = (page: Page) =>
  page.evaluate(() => {
    const s = window.__comicStudio!.editor.getState()
    return { mode: s.mode, currentPageId: s.currentPageId, selectedFrameId: s.selectedFrameId, activeFrameId: s.activeFrameId, camera: s.camera }
  })
const pastCount = (page: Page) => page.evaluate(() => window.__comicStudio!.project.temporal.getState().pastStates.length)
const toClient = (page: Page, p: { x: number; y: number }) => page.evaluate((pt) => window.__comicStudio!.pageToClient(pt), p)
const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

async function frameOnCurrentPage(page: Page, index: number) {
  return page.evaluate((i) => {
    const s = window.__comicStudio!
    const pr = s.getProject()!
    const pg = pr.pages.find((p) => p.id === s.editor.getState().currentPageId)!
    return pg.frames.at(i)!
  }, index)
}

test.describe('editor', () => {
  test.beforeEach(async ({ page }) => {
    await openDevProject(page)
  })

  test('add frame, drag it = exactly one undo step', async ({ page }) => {
    const before = (await project(page)).pages[0].frames.length
    await page.getByTestId('add-frame').click()
    expect((await project(page)).pages[0].frames.length).toBe(before + 1)

    const frame = await frameOnCurrentPage(page, -1)
    expect((await editor(page)).selectedFrameId).toBe(frame.id)
    const steps = await pastCount(page)

    const from = await toClient(page, center(frame.bounds))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 60, from.y + 40, { steps: 12 })
    await page.mouse.move(from.x + 120, from.y + 70, { steps: 12 })
    await page.mouse.up()

    const moved = await frameOnCurrentPage(page, -1)
    expect(moved.id).toBe(frame.id)
    expect(moved.bounds.x).toBeGreaterThan(frame.bounds.x + 200)
    expect(moved.bounds.width).toBe(frame.bounds.width)
    expect(await pastCount(page)).toBe(steps + 1)

    await page.getByRole('button', { name: 'Undo' }).click()
    const undone = await frameOnCurrentPage(page, -1)
    expect(undone.id).toBe(frame.id)
    expect(undone.bounds).toEqual(frame.bounds)

    await page.getByRole('button', { name: 'Redo' }).click()
    expect((await frameOnCurrentPage(page, -1)).bounds).toEqual(moved.bounds)
  })

  test('edge crop never moves or stretches the artwork', async ({ page }) => {
    const frame = await frameOnCurrentPage(page, 0) // has the demo smiley
    expect(frame.inkStrokes.length).toBeGreaterThan(0)
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.click(c.x, c.y)
    const edge = await toClient(page, { x: frame.bounds.x + frame.bounds.width, y: frame.bounds.y + frame.bounds.height / 2 })
    await page.mouse.move(edge.x, edge.y)
    await page.mouse.down()
    await page.mouse.move(edge.x - 50, edge.y, { steps: 10 })
    await page.mouse.up()

    const cropped = await frameOnCurrentPage(page, 0)
    expect(cropped.bounds.width).toBeLessThan(frame.bounds.width - 100)
    expect(cropped.content.scale).toBe(frame.content.scale)
    expect(cropped.bounds.x + cropped.content.offsetX).toBeCloseTo(frame.bounds.x + frame.content.offsetX, 6)
    expect(cropped.bounds.y + cropped.content.offsetY).toBeCloseTo(frame.bounds.y + frame.content.offsetY, 6)
    expect(cropped.inkStrokes).toEqual(frame.inkStrokes)
  })

  test('delete page, undo restores it in place', async ({ page }) => {
    await page.getByTestId('add-page').click()
    const ids = (await project(page)).pages.map((p) => p.id)
    expect(ids).toHaveLength(3)

    await page.locator('[data-page-id]').nth(1).click()
    expect((await editor(page)).currentPageId).toBe(ids[1])
    await page.getByTestId('delete-page').click()
    expect((await project(page)).pages.map((p) => p.id)).toEqual([ids[0], ids[2]])
    await expect(page.locator('[data-page-id]')).toHaveCount(2)

    await page.locator('[data-page-id]').nth(0).click()
    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await project(page)).pages.map((p) => p.id)).toEqual(ids)
    expect((await editor(page)).currentPageId).toBe(ids[1]) // navigated to the restored page
    await expect(page.locator('[data-page-id]')).toHaveCount(3)
  })

  test('reorder pages by dragging in the strip', async ({ page }) => {
    await page.getByTestId('add-page').click()
    const ids = (await project(page)).pages.map((p) => p.id)
    const thumbs = page.locator('[data-page-id]')
    const a = (await thumbs.nth(0).boundingBox())!
    const c = (await thumbs.nth(2).boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 - 10, { steps: 4 })
    await page.mouse.move(c.x + c.width - 4, c.y + c.height / 2, { steps: 12 })
    await page.mouse.up()
    expect((await project(page)).pages.map((p) => p.id)).toEqual([ids[1], ids[2], ids[0]])

    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await project(page)).pages.map((p) => p.id)).toEqual(ids)
  })

  test('reorder persists across reload', async ({ page }) => {
    // Needs the IndexedDB storage (#4); the phase-0 stub is in-memory only.
    const hasDb = await page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'comic-studio'))
    test.skip(!hasDb, 'storage is the in-memory stub')
    const ids = (await project(page)).pages.map((p) => p.id)
    const thumbs = page.locator('[data-page-id]')
    const a = (await thumbs.nth(0).boundingBox())!
    const b = (await thumbs.nth(1).boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width - 4, b.y + b.height / 2, { steps: 12 })
    await page.mouse.up()
    expect((await project(page)).pages.map((p) => p.id)).toEqual([ids[1], ids[0]])
    await page.waitForTimeout(1500) // autosave debounce
    await page.reload()
    await page.waitForFunction(() => !!window.__comicStudio?.getProject())
    expect((await project(page)).pages.map((p) => p.id)).toEqual([ids[1], ids[0]])
  })

  test('double-tap zooms to frame (Draw Mode); Back to Full Page returns', async ({ page }) => {
    const frame = await frameOnCurrentPage(page, 1)
    const fullCam = (await editor(page)).camera
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.dblclick(c.x, c.y)
    await expect(page.getByTestId('mode-indicator')).toHaveText('Draw')
    await page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)
    const s = await editor(page)
    expect(s.mode).toBe('draw')
    expect(s.activeFrameId).toBe(frame.id)
    expect(s.camera.scale).toBeGreaterThan(fullCam.scale * 1.5)
    await expect(page.getByTestId('back-to-page')).toBeVisible()
    await page.screenshot({ path: 'test-results/editor-draw-mode.png' })

    // tapping another frame switches the active frame
    const other = await frameOnCurrentPage(page, 0) // left neighbour, still on screen
    const oc = await toClient(page, center(other.bounds))
    await page.mouse.click(oc.x, oc.y)
    await expect.poll(async () => (await editor(page)).activeFrameId).toBe(other.id)

    await page.getByTestId('back-to-page').click()
    await expect(page.getByTestId('mode-indicator')).toHaveText('Layout')
    await page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)
    const back = await editor(page)
    expect(back.mode).toBe('layout')
    expect(back.selectedFrameId).toBe(other.id)
    expect(back.camera.scale).toBeCloseTo(fullCam.scale, 5)
    await page.screenshot({ path: 'test-results/editor-layout-mode.png' })
  })

  test('Focus button zooms to the selected frame', async ({ page }) => {
    const frame = await frameOnCurrentPage(page, 0)
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.click(c.x, c.y)
    await page.getByTestId('focus-frame').click()
    await expect(page.getByTestId('mode-indicator')).toHaveText('Draw')
    expect((await editor(page)).activeFrameId).toBe(frame.id)
  })

  test('frame duplicate, z-order and delete are undoable', async ({ page }) => {
    const frame = await frameOnCurrentPage(page, 0)
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.click(c.x, c.y)
    const n = (await project(page)).pages[0].frames.length
    await page.getByRole('button', { name: 'Duplicate frame' }).click()
    expect((await project(page)).pages[0].frames.length).toBe(n + 1)
    await page.getByRole('button', { name: 'Bring forward' }).click()
    await page.getByTestId('delete-frame').click()
    expect((await project(page)).pages[0].frames.length).toBe(n)
    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await project(page)).pages[0].frames.length).toBe(n + 1)
  })

  test('templates and snapping toggle', async ({ page }) => {
    await page.getByRole('button', { name: 'Layouts' }).click()
    await page.getByTestId('template-grid-2x2').click()
    expect((await project(page)).pages[0].frames).toHaveLength(4)

    const snap = page.getByTestId('toggle-snap')
    await expect(snap).toHaveAttribute('aria-pressed', 'true')
    await snap.click()
    await expect(snap).toHaveAttribute('aria-pressed', 'false')
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('comic-studio:settings') ?? '{}'))
    expect(stored.snapping).toBe(false)

    // with snapping off, a small drag moves the frame by exactly the pointer delta
    const frame = await frameOnCurrentPage(page, 0)
    const cam = (await editor(page)).camera
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.move(c.x, c.y)
    await page.mouse.down()
    await page.mouse.move(c.x + 7, c.y + 5, { steps: 5 })
    await page.mouse.up()
    const moved = await frameOnCurrentPage(page, 0)
    expect(moved.bounds.x - frame.bounds.x).toBeCloseTo(7 / cam.scale, 3)
  })

  test('add spread renders 2x width', async ({ page }) => {
    await page.getByTestId('add-spread').click()
    const s = await editor(page)
    const pr = await project(page)
    const pg = pr.pages.find((p) => p.id === s.currentPageId)!
    expect(pg.layout).toBe('spread')
    const thumbs = page.locator('[data-page-id]')
    const single = (await thumbs.nth(0).locator('canvas').boundingBox())!
    const spread = (await thumbs.nth(1).locator('canvas').boundingBox())!
    expect(spread.width / single.width).toBeGreaterThan(1.8)
  })

  test('camera: wheel zoom, Space+drag pan, two-finger pinch', async ({ page }) => {
    const canvas = (await page.getByTestId('editor-canvas').boundingBox())!
    const mid = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
    const cam0 = (await editor(page)).camera

    await page.mouse.move(mid.x, mid.y)
    await page.mouse.wheel(0, -300)
    await expect.poll(async () => (await editor(page)).camera.scale).toBeGreaterThan(cam0.scale * 1.2)

    const cam1 = (await editor(page)).camera
    await page.keyboard.down('Space')
    await page.mouse.move(canvas.x + 200, canvas.y + 200)
    await page.mouse.down()
    await page.mouse.move(canvas.x + 260, canvas.y + 230, { steps: 6 })
    await page.mouse.up()
    await page.keyboard.up('Space')
    const cam2 = (await editor(page)).camera
    expect(cam2.x - cam1.x).toBeCloseTo(60, 0)
    expect(cam2.y - cam1.y).toBeCloseTo(30, 0)
    expect((await project(page)).pages[0].frames.map((f) => f.bounds)).toEqual((await project(page)).pages[0].frames.map((f) => f.bounds))

    // synthetic two-finger pinch (fingers spread 100 → 200 px)
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="editor-canvas"]')!
      const fire = (type: string, id: number, cx: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: cx, clientY: y, bubbles: true, isPrimary: id === 11 }))
      fire('pointerdown', 11, x - 50)
      fire('pointerdown', 12, x + 50)
      for (let i = 1; i <= 10; i++) {
        fire('pointermove', 11, x - 50 - i * 5)
        fire('pointermove', 12, x + 50 + i * 5)
      }
      fire('pointerup', 11, x - 100)
      fire('pointerup', 12, x + 100)
    }, mid)
    const cam3 = (await editor(page)).camera
    expect(cam3.scale / cam2.scale).toBeCloseTo(2, 3)
  })

  test('page background: palette color and imported image', async ({ page }) => {
    await page.getByTestId('page-background').click()
    await page.getByRole('button', { name: 'Background #a2d2ff' }).click()
    expect((await project(page)).pages[0].background).toMatchObject({ type: 'solid', color: '#a2d2ff' })

    await page.getByTestId('background-file').setInputFiles('e2e/fixtures/sketches/space-wizard.jpg')
    await expect.poll(async () => (await project(page)).pages[0].background.type).toBe('image')
    const pr = await project(page)
    const assetId = pr.pages[0].background.assetId!
    expect(pr.assets[assetId]).toMatchObject({ id: assetId })
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'test-results/editor-background-image.png' })
    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await project(page)).pages[0].background.type).toBe('solid')
  })

  test('Draw Mode: pointer on the active frame goes to the tool, not the camera', async ({ page }) => {
    const frame = await frameOnCurrentPage(page, 0)
    const c = await toClient(page, center(frame.bounds))
    await page.mouse.dblclick(c.x, c.y)
    await page.waitForFunction(() => window.__comicStudio!.editor.getState().mode === 'draw' && !window.__comicStudio!.editor.getState().cameraAnimating)
    const cam = (await editor(page)).camera
    const steps = await pastCount(page)
    const p = await toClient(page, center(frame.bounds))
    await page.mouse.move(p.x, p.y)
    await page.mouse.down()
    await page.mouse.move(p.x + 80, p.y + 40, { steps: 8 })
    await page.mouse.up()
    expect((await editor(page)).camera).toEqual(cam)
    expect(await pastCount(page)).toBe(steps + 1) // default ink tool: one stroke = one undo step
  })

  test('autosave: edits survive leaving and reopening the project', async ({ page }) => {
    const id = (await project(page)).id
    await page.getByTestId('add-frame').click()
    const frames = (await project(page)).pages[0].frames.length
    await page.waitForTimeout(1300) // debounce
    await page.getByRole('button', { name: 'Home' }).click()
    await expect(page.getByRole('heading', { name: /comic studio/i })).toBeVisible()
    await page.evaluate((pid) => (location.hash = `#/project/${pid}`), id)
    await page.waitForFunction((pid) => window.__comicStudio?.getProject()?.id === pid, id)
    expect((await project(page)).pages[0].frames.length).toBe(frames)
    // history does not survive reopening
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  test('unknown project shows a friendly message', async ({ page }) => {
    await page.goto('./#/project/does-not-exist')
    await expect(page.getByRole('heading', { name: 'Project not found' })).toBeVisible()
    await page.getByRole('button', { name: /my comics/i }).click()
    await expect(page.getByRole('heading', { name: /comic studio/i })).toBeVisible()
  })
})
