import { expect, test, type Page } from '@playwright/test'

/* Bubble interaction (#22). Drives the dev project at #/project/new-dev via window.__comicStudio. */

type Pt = { x: number; y: number }
type Rect = Pt & { width: number; height: number }

async function openDevProject(page: Page) {
  await page.goto('./#/project/new-dev')
  await page.waitForFunction(() => !location.hash.includes('new-dev') && !!window.__comicStudio?.getProject())
  await expect(page.getByTestId('editor-canvas')).toBeVisible()
  await page.waitForFunction(() => window.__comicStudio!.editor.getState().viewport.width > 1)
  await page.evaluate(() => document.fonts.ready)
}

const pastCount = (page: Page) => page.evaluate(() => window.__comicStudio!.project.temporal.getState().pastStates.length)
const toClient = (page: Page, p: Pt) => page.evaluate((pt) => window.__comicStudio!.pageToClient(pt), p)
const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
const settled = (page: Page) => page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)

const bubbles = (page: Page) =>
  page.evaluate(() => {
    const s = window.__comicStudio!
    return s.getProject()!.pages.find((p) => p.id === s.editor.getState().currentPageId)!.bubbles
  })
const frames = (page: Page) =>
  page.evaluate(() => {
    const s = window.__comicStudio!
    return s.getProject()!.pages.find((p) => p.id === s.editor.getState().currentPageId)!.frames
  })
const geometry = (page: Page, id: string) => page.evaluate((bid) => window.__comicStudioBubbles!.geometry(bid)!, id)
const selectedBubble = (page: Page) => page.evaluate(() => window.__comicStudio!.editor.getState().selectedBubbleId)

function expectNear(a: Pt, b: Pt, tol = 1) {
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(tol)
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(tol)
}

async function drag(page: Page, from: Pt, to: Pt) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 })
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

/** Drag in page coords (the camera doesn't move during a drag). */
async function dragPage(page: Page, from: Pt, to: Pt) {
  await drag(page, await toClient(page, from), await toClient(page, to))
}

async function addBubble(page: Page, variant: string, text: string): Promise<string> {
  await page.getByTestId('add-bubble').click()
  await page.getByTestId(`add-bubble-${variant}`).click()
  const box = page.getByTestId('bubble-text')
  await expect(box).toBeFocused()
  await page.keyboard.type(text)
  await page.getByTestId('bubble-text-done').click()
  await expect(box).toBeHidden()
  await settled(page)
  return (await bubbles(page)).at(-1)!.id
}

test.describe('bubbles', () => {
  test.beforeEach(async ({ page }) => {
    await openDevProject(page)
  })

  test('add + type + Done = one undo step; double-tap edits; Escape cancels; empty bubbles vanish', async ({ page }) => {
    const steps = await pastCount(page)
    await page.getByTestId('add-bubble').click()
    await page.getByTestId('add-bubble-speech').click()
    const box = page.getByTestId('bubble-text')
    await expect(box).toBeFocused()
    await page.keyboard.type('Hello there, robot friend!')
    await settled(page)
    await page.screenshot({ path: test.info().outputPath('bubble-editing.png') })
    await page.getByTestId('bubble-text-done').click()
    await expect(box).toBeHidden()
    await settled(page)

    const [b] = await bubbles(page)
    expect(b).toMatchObject({ variant: 'speech', text: 'Hello there, robot friend!' })
    expect(b.tailTip).not.toBeNull()
    expect(await pastCount(page)).toBe(steps + 1)
    expect(await selectedBubble(page)).toBe(b.id)
    await expect(page.getByTestId('bubble-bar')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('bubble-selected.png') })

    // double-tap → editor with the text; Escape → unchanged, no history
    const c = await toClient(page, (await geometry(page, b.id)).center)
    await page.mouse.dblclick(c.x, c.y)
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('Hello there, robot friend!')
    await page.keyboard.press('End')
    await page.keyboard.type(' Bye')
    await page.keyboard.press('Escape')
    await expect(box).toBeHidden()
    expect((await bubbles(page))[0].text).toBe('Hello there, robot friend!')
    expect(await pastCount(page)).toBe(steps + 1)

    // edit via the bar, commit = one step; undo restores
    await settled(page)
    await page.getByTestId('edit-bubble-text').click()
    await expect(box).toBeFocused()
    await page.keyboard.press('Control+A')
    await page.keyboard.type('Changed!')
    await page.getByTestId('bubble-text-done').click()
    expect((await bubbles(page))[0].text).toBe('Changed!')
    expect(await pastCount(page)).toBe(steps + 2)
    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await bubbles(page))[0].text).toBe('Hello there, robot friend!')

    // new bubble left empty / cancelled: gone, no history
    const before = await pastCount(page)
    await page.getByTestId('add-bubble').click()
    await page.getByTestId('add-bubble-thought').click()
    await expect(box).toBeFocused()
    await page.getByTestId('bubble-text-done').click()
    await page.getByTestId('add-bubble').click()
    await page.getByTestId('add-bubble-caption').click()
    await page.keyboard.type('Meanwhile')
    await page.keyboard.press('Escape')
    expect(await bubbles(page)).toHaveLength(1)
    expect(await pastCount(page)).toBe(before)
  })

  test('drag anchors / unanchors; frame move and corner scale; width + tail handles; undo each step', async ({ page }) => {
    const id = await addBubble(page, 'speech', 'Look out!')
    const steps0 = await pastCount(page)
    const target = (await frames(page))[1] // empty top-right frame

    // 1. drag body into the frame → anchored
    await dragPage(page, (await geometry(page, id)).center, center(target.bounds))
    let b = (await bubbles(page))[0]
    expect(b.anchorFrameId).toBe(target.id)
    expect(await pastCount(page)).toBe(steps0 + 1)
    const anchoredCenter = (await geometry(page, id)).center
    const anchoredTail = (await geometry(page, id)).tail!

    // 2. move the frame (grab it away from the bubble) → bubble follows
    const grab = { x: target.bounds.x + 60, y: target.bounds.y + 60 }
    await dragPage(page, grab, { x: grab.x + 200, y: grab.y + 150 })
    const movedFrame = (await frames(page))[1]
    const dx = movedFrame.bounds.x - target.bounds.x
    const dy = movedFrame.bounds.y - target.bounds.y
    expect(Math.abs(dx)).toBeGreaterThan(100)
    let g = await geometry(page, id)
    expect(g.center.x).toBeCloseTo(anchoredCenter.x + dx, 3)
    expect(g.center.y).toBeCloseTo(anchoredCenter.y + dy, 3)
    expect(g.tail!.x).toBeCloseTo(anchoredTail.x + dx, 3)
    expect(await pastCount(page)).toBe(steps0 + 2)

    // 3. corner-scale the frame → bubble size unchanged
    const sizeBefore = (await geometry(page, id)).body
    const se = { x: movedFrame.bounds.x + movedFrame.bounds.width, y: movedFrame.bounds.y + movedFrame.bounds.height }
    const seClient = await toClient(page, se)
    await drag(page, seClient, { x: seClient.x - 30, y: seClient.y - 30 })
    const scaledFrame = (await frames(page))[1]
    expect(scaledFrame.content.scale).toBeLessThan(movedFrame.content.scale)
    b = (await bubbles(page))[0]
    expect(b.anchorFrameId).toBe(target.id)
    expect(b.width).toBe(480)
    expect(b.sizePreset).toBe('normal')
    g = await geometry(page, id)
    expect(g.body.width).toBeCloseTo(sizeBefore.width, 3)
    expect(g.body.height).toBeCloseTo(sizeBefore.height, 3)
    expect(await pastCount(page)).toBe(steps0 + 3)

    // 4. drag the bubble outside all frames (right page margin) → unanchored
    const project = await page.evaluate(() => window.__comicStudio!.getProject()!.pageConfig)
    const margin = { x: project.widthPx - 25, y: project.heightPx / 2 }
    await dragPage(page, g.center, margin)
    b = (await bubbles(page))[0]
    expect(b.anchorFrameId).toBeNull()
    expect(b.x).toBeCloseTo(margin.x, 0)
    expect(await pastCount(page)).toBe(steps0 + 4)

    // 5. width handle → wider wrap width
    await settled(page)
    expect(await selectedBubble(page)).toBe(id)
    g = await geometry(page, id)
    const wFrom = await toClient(page, g.widthHandle)
    await drag(page, wFrom, { x: wFrom.x + 60, y: wFrom.y })
    const widened = (await bubbles(page))[0]
    expect(widened.width).not.toBe(480)
    expect(widened.x).toBe(b.x) // the handle doesn't move the bubble
    expect(await pastCount(page)).toBe(steps0 + 5)

    // 6. tail handle → tail tip follows the pointer
    g = await geometry(page, id)
    const tFrom = await toClient(page, g.tail!)
    await drag(page, tFrom, { x: tFrom.x - 40, y: tFrom.y + 30 })
    const aimed = await geometry(page, id)
    expect(aimed.tail!.x).toBeLessThan(g.tail!.x - 50)
    expect(aimed.center).toEqual(g.center)
    expect(await pastCount(page)).toBe(steps0 + 6)
    await page.screenshot({ path: test.info().outputPath('bubble-handles.png') })

    // undo walks back one step at a time
    const undo = () => page.getByRole('button', { name: 'Undo' }).click()
    await undo()
    expect((await geometry(page, id)).tail).toEqual(g.tail)
    await undo()
    expect((await bubbles(page))[0].width).toBe(480)
    await undo()
    expect((await bubbles(page))[0].anchorFrameId).toBe(target.id)
    await undo()
    expect((await frames(page))[1].content.scale).toBe(movedFrame.content.scale)
    await undo()
    expect((await frames(page))[1].bounds).toEqual(target.bounds)
    expect((await geometry(page, id)).center).toEqual(anchoredCenter)
    await undo()
    expect((await bubbles(page))[0].anchorFrameId).toBeNull()
    await undo()
    expect(await bubbles(page)).toHaveLength(0)
  })

  test('Draw Mode: add into active frame; strokes starting on an unselected bubble still draw; tap selects then drag moves', async ({ page }) => {
    const target = (await frames(page))[1]
    const c = await toClient(page, center(target.bounds))
    await page.mouse.dblclick(c.x, c.y)
    await expect(page.locator('[data-mode="draw"]')).toBeVisible()
    await settled(page)

    const id = await addBubble(page, 'shout', 'Boom')
    expect((await bubbles(page))[0].anchorFrameId).toBe(target.id)
    expectNear((await geometry(page, id)).center, center(target.bounds))

    // tap empty canvas inside the frame → deselect; double-tap there does nothing
    // lower-left of the frame: clear of the bubble (center), its tail and the bubble bar (top)
    const empty = await toClient(page, { x: target.bounds.x + 60, y: target.bounds.y + target.bounds.height * 0.8 })
    await page.mouse.click(empty.x, empty.y)
    expect(await selectedBubble(page)).toBeNull()
    await page.mouse.dblclick(empty.x, empty.y)
    await expect(page.locator('[data-mode="draw"]')).toBeVisible()
    await expect(page.getByTestId('bubble-text')).toBeHidden()

    // drag starting on the unselected bubble → the tool draws, bubble stays
    const steps = await pastCount(page)
    const from = await toClient(page, (await geometry(page, id)).center)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 80, from.y + 60, { steps: 10 })
    const previewInk = await page.evaluate(() => {
      const cv = document.querySelectorAll<HTMLCanvasElement>('[data-testid="editor-canvas"] canvas')[1]
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true
      return false
    })
    await page.mouse.up()
    expect(previewInk).toBe(true)
    expectNear((await geometry(page, id)).center, center(target.bounds))
    expect(await pastCount(page)).toBe(steps + 1) // the ink stroke (one undo step); bubble untouched

    // tap selects, then a drag moves it
    await page.mouse.click(from.x, from.y)
    expect(await selectedBubble(page)).toBe(id)
    await drag(page, from, { x: from.x - 50, y: from.y + 40 })
    expect((await geometry(page, id)).center.x).toBeLessThan(center(target.bounds).x - 20)
    expect(await pastCount(page)).toBe(steps + 2)
    await page.screenshot({ path: test.info().outputPath('bubble-draw-mode.png') })
  })
})
