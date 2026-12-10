import { expect, test, type Page } from '@playwright/test'

/*
 * Draw Mode flows (#12 pointer policy, #13 ink, #14 eraser, #15 tap gestures, #19/#20 fill).
 * Drives the dev project (#/project/new-dev) via window.__comicStudio. Touch / pen input is
 * simulated with synthetic PointerEvents dispatched on the editor canvas host.
 */

type Pt = { x: number; y: number }
type Rect = { x: number; y: number; width: number; height: number }

async function openDevProject(page: Page) {
  await page.goto('./#/project/new-dev')
  await page.waitForFunction(() => !location.hash.includes('new-dev') && !!window.__comicStudio?.getProject())
  await expect(page.getByTestId('editor-canvas')).toBeVisible()
  await page.waitForFunction(() => window.__comicStudio!.editor.getState().viewport.width > 1)
}

const project = (page: Page) => page.evaluate(() => window.__comicStudio!.getProject()!)
const pastCount = (page: Page) => page.evaluate(() => window.__comicStudio!.project.temporal.getState().pastStates.length)
const camera = (page: Page) => page.evaluate(() => window.__comicStudio!.editor.getState().camera)
const toClient = (page: Page, p: Pt) => page.evaluate((pt) => window.__comicStudio!.pageToClient(pt), p)

async function frame(page: Page, index: number) {
  return (await project(page)).pages[0].frames[index]
}

/** Page point of a frame content point. */
function contentToPage(f: { bounds: Rect; content: { offsetX: number; offsetY: number; scale: number } }, c: Pt): Pt {
  return { x: f.bounds.x + f.content.offsetX + f.content.scale * c.x, y: f.bounds.y + f.content.offsetY + f.content.scale * c.y }
}

/** Client point at fractions (u, v) of a frame's bounds. */
async function inFrame(page: Page, index: number, u: number, v: number): Promise<Pt> {
  const f = await frame(page, index)
  return toClient(page, { x: f.bounds.x + f.bounds.width * u, y: f.bounds.y + f.bounds.height * v })
}

async function enterDraw(page: Page, index: number) {
  const c = await inFrame(page, index, 0.5, 0.5)
  await page.mouse.dblclick(c.x, c.y)
  await expect(page.getByTestId('mode-indicator')).toHaveText('Draw')
  await page.waitForFunction(() => !window.__comicStudio!.editor.getState().cameraAnimating)
}

async function mouseStroke(page: Page, a: Pt, b: Pt, steps = 20) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps })
  await page.mouse.up()
}

interface SynthPointer {
  id: number
  type: 'touch' | 'pen'
  x: number
  y: number
  width?: number
  buttons?: number
  button?: number
  pressure?: number
}

/** Dispatch synthetic pointer events on the canvas host (in order, same task). */
function dispatch(page: Page, events: Array<{ type: 'pointerdown' | 'pointermove' | 'pointerup'; p: SynthPointer }>) {
  return page.evaluate((evs) => {
    const el = document.querySelector('[data-testid="editor-canvas"]')!
    for (const { type, p } of evs) {
      el.dispatchEvent(
        new PointerEvent(type, {
          pointerId: p.id,
          pointerType: p.type,
          clientX: p.x,
          clientY: p.y,
          width: p.width ?? (p.type === 'touch' ? 20 : 1),
          height: p.width ?? (p.type === 'touch' ? 20 : 1),
          pressure: p.pressure ?? (type === 'pointerup' ? 0 : 0.5),
          button: type === 'pointermove' ? -1 : (p.button ?? 0),
          buttons: type === 'pointerup' ? 0 : (p.buttons ?? 1),
          isPrimary: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    }
  }, events)
}

const down = (p: SynthPointer) => ({ type: 'pointerdown' as const, p })
const move = (p: SynthPointer) => ({ type: 'pointermove' as const, p })
const up = (p: SynthPointer) => ({ type: 'pointerup' as const, p })

/** Synthetic 2- or 3-finger tap at screen points (fingers land together, lift ~60ms later). */
async function fingerTap(page: Page, pts: Pt[]) {
  const ps = pts.map((pt, i) => ({ id: 100 + i, type: 'touch' as const, ...pt }))
  await dispatch(page, ps.map(down))
  await page.waitForTimeout(60)
  await dispatch(page, ps.map(up))
}

/** Scene canvas pixel at a client point. */
function pixelAt(page: Page, client: Pt) {
  return page.evaluate((pt) => {
    const canvas = document.querySelector('[data-testid="editor-canvas"] canvas') as HTMLCanvasElement
    const r = canvas.getBoundingClientRect()
    const k = canvas.width / r.width
    const d = canvas.getContext('2d')!.getImageData(Math.round((pt.x - r.left) * k), Math.round((pt.y - r.top) * k), 1, 1).data
    return [d[0], d[1], d[2]]
  }, client)
}

/** Click at `pt` and return ms from pointerup until the scene pixel there is no longer white. */
async function tapAndTimeFill(page: Page, pt: Pt): Promise<number> {
  await page.evaluate((pt) => {
    const el = document.querySelector('[data-testid="editor-canvas"]')!
    const canvas = el.querySelector('canvas') as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    const r = canvas.getBoundingClientRect()
    const k = canvas.width / r.width
    const w = window as unknown as { __fillMs: Promise<number> }
    w.__fillMs = new Promise((resolve) => {
      el.addEventListener(
        'pointerup',
        () => {
          const t0 = performance.now()
          const loop = () => {
            const d = ctx.getImageData(Math.round((pt.x - r.left) * k), Math.round((pt.y - r.top) * k), 1, 1).data
            if (!(d[0] > 245 && d[1] > 245 && d[2] > 245)) resolve(performance.now() - t0)
            else if (performance.now() - t0 > 5000) resolve(-1)
            else requestAnimationFrame(loop)
          }
          requestAnimationFrame(loop)
        },
        { once: true },
      )
    })
  }, pt)
  await page.mouse.click(pt.x, pt.y)
  return page.evaluate(() => (window as unknown as { __fillMs: Promise<number> }).__fillMs)
}

const near = (a: number[], b: number[], tol = 12) => a.every((v, i) => Math.abs(v - b[i]) <= tol)
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

test.describe('draw mode', () => {
  test.beforeEach(async ({ page }) => {
    await openDevProject(page)
  })

  test('ink: mouse stroke commits one stroke in content coords; undo removes it', async ({ page }) => {
    await enterDraw(page, 1)
    const f = await frame(page, 1)
    const steps = await pastCount(page)
    const pa = { x: f.bounds.x + f.bounds.width * 0.2, y: f.bounds.y + f.bounds.height * 0.3 }
    const pb = { x: f.bounds.x + f.bounds.width * 0.8, y: f.bounds.y + f.bounds.height * 0.6 }
    await page.evaluate(() => window.__comicStudio!.perf.reset())
    await mouseStroke(page, await toClient(page, pa), await toClient(page, pb), 120)

    const after = await frame(page, 1)
    expect(after.inkStrokes).toHaveLength(f.inkStrokes.length + 1)
    expect(await pastCount(page)).toBe(steps + 1)
    const s = after.inkStrokes.at(-1)!
    expect(s.simulatedPressure).toBe(true)
    expect(s.sizePreset).toBe('medium')
    expect(s.color).toBe('#000000')
    const cam = await camera(page)
    const tol = 1.5 / cam.scale / f.content.scale
    const ca = { x: (pa.x - f.bounds.x - f.content.offsetX) / f.content.scale, y: (pa.y - f.bounds.y - f.content.offsetY) / f.content.scale }
    const cb = { x: (pb.x - f.bounds.x - f.content.offsetX) / f.content.scale, y: (pb.y - f.bounds.y - f.content.offsetY) / f.content.scale }
    expect(Math.abs(s.points[0].x - ca.x)).toBeLessThan(tol)
    expect(Math.abs(s.points[0].y - ca.y)).toBeLessThan(tol)
    expect(Math.abs(s.points.at(-1)!.x - cb.x)).toBeLessThan(tol)
    expect(Math.abs(s.points.at(-1)!.y - cb.y)).toBeLessThan(tol)
    expect(s.points.length).toBeGreaterThan(20)

    const perf = await page.evaluate(() => window.__comicStudio!.perf.ink())
    console.log(`ink JS per pointer batch: avg ${perf.avgMs.toFixed(2)}ms p95 ${perf.p95Ms.toFixed(2)}ms max ${perf.maxMs.toFixed(2)}ms (${perf.batches} batches, ${perf.pointsAtMax} pts)`)
    expect(perf.batches).toBeGreaterThan(50)
    expect(perf.p95Ms).toBeLessThan(16)

    // the preview is cleared once the scene shows the committed stroke
    await page.waitForTimeout(100)
    const previewEmpty = await page.evaluate(() => {
      const c = document.querySelectorAll('[data-testid="editor-canvas"] canvas')[1] as HTMLCanvasElement
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return false
      return true
    })
    expect(previewEmpty).toBe(true)

    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await frame(page, 1)).inkStrokes).toHaveLength(f.inkStrokes.length)
  })

  test('ink perf: long scribble stays under 16ms JS per pointer batch', async ({ page }) => {
    test.setTimeout(120_000) // 800 real mouse moves are slow on shared CI runners
    await enterDraw(page, 1)
    await page.getByTestId('ink-size-thick').click()
    await page.evaluate(() => window.__comicStudio!.perf.reset())
    // Camera is static during the stroke: map frame (u,v) → client once (affine), so the loop
    // is only mouse moves (per-point page.evaluate round-trips time out on slow CI runners).
    const tl = await inFrame(page, 1, 0, 0)
    const br = await inFrame(page, 1, 1, 1)
    const at = (u: number, v: number) => ({ x: tl.x + (br.x - tl.x) * u, y: tl.y + (br.y - tl.y) * v })
    const a = at(0.1, 0.2)
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    for (let i = 1; i <= 800; i++) {
      const u = 0.1 + 0.8 * ((i % 100) / 100)
      const v = 0.2 + 0.6 * (i / 800) + 0.05 * Math.sin(i / 5)
      const p = at(u, v)
      await page.mouse.move(p.x, p.y)
    }
    await page.mouse.up()
    const perf = await page.evaluate(() => window.__comicStudio!.perf.ink())
    console.log(`ink long stroke: avg ${perf.avgMs.toFixed(2)}ms p95 ${perf.p95Ms.toFixed(2)}ms max ${perf.maxMs.toFixed(2)}ms (${perf.batches} batches, ${perf.pointsAtMax} pts at max)`)
    expect(perf.p95Ms).toBeLessThan(16)
    await page.screenshot({ path: 'test-results/draw-scribble.png' })
  })

  test('ink size + color options apply to new strokes', async ({ page }) => {
    await enterDraw(page, 1)
    await page.getByTestId('ink-size-thick').click()
    await page.getByTestId('ink-color-button').click()
    await page.getByRole('button', { name: 'Ink blue' }).click()
    await mouseStroke(page, await inFrame(page, 1, 0.3, 0.5), await inFrame(page, 1, 0.7, 0.5))
    const s = (await frame(page, 1)).inkStrokes.at(-1)!
    expect(s.sizePreset).toBe('thick')
    expect(s.color).toBe('#2e86de')
  })

  test('eraser: one drag over two strokes = one undo step; undo restores both', async ({ page }) => {
    await enterDraw(page, 1)
    await mouseStroke(page, await inFrame(page, 1, 0.2, 0.3), await inFrame(page, 1, 0.8, 0.3))
    await mouseStroke(page, await inFrame(page, 1, 0.2, 0.6), await inFrame(page, 1, 0.8, 0.6))
    const drawn = await frame(page, 1)
    expect(drawn.inkStrokes).toHaveLength(2)
    const steps = await pastCount(page)

    await page.getByTestId('tool-eraser').click()
    await mouseStroke(page, await inFrame(page, 1, 0.5, 0.15), await inFrame(page, 1, 0.5, 0.75), 25)
    expect((await frame(page, 1)).inkStrokes).toHaveLength(0)
    expect(await pastCount(page)).toBe(steps + 1)

    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await frame(page, 1)).inkStrokes.map((s) => s.id)).toEqual(drawn.inkStrokes.map((s) => s.id))
  })

  test('bucket fills the closed shape (raster on screen), ink edits re-flow, fill eraser + undo', async ({ page }) => {
    await enterDraw(page, 0)
    const f = await frame(page, 0)
    const color = await page.evaluate(() => window.__comicStudio!.editor.getState().toolOptions.fillColor)
    // smiley (devProject): face circle centered in the frame; the center is inside, off the ink
    const cx = f.bounds.width / 2
    const cy = f.bounds.height / 2
    const r = Math.min(cx, cy) * 0.7
    const inside = await toClient(page, contentToPage(f, { x: cx, y: cy }))
    const outside = await toClient(page, contentToPage(f, { x: cx, y: cy - r - (cy - r) / 2 }))
    expect(near(await pixelAt(page, inside), [255, 255, 255])).toBe(true)

    await page.getByTestId('tool-bucket').click()
    const fillMs = await tapAndTimeFill(page, inside)
    console.log(`fill tap → colored pixel on screen: ${fillMs.toFixed(0)}ms (frame ${f.bounds.width}×${f.bounds.height} page px)`)
    expect(fillMs).toBeGreaterThan(0)
    expect(fillMs).toBeLessThan(1000)

    const filled = await frame(page, 0)
    expect(filled.fills).toHaveLength(1)
    expect(filled.fills[0].color).toBe(color)
    expect(Math.abs(filled.fills[0].seed.x - cx)).toBeLessThan(2)
    expect(near(await pixelAt(page, inside), hex(color))).toBe(true)
    expect(near(await pixelAt(page, outside), [255, 255, 255])).toBe(true)
    expect(await page.evaluate(() => window.__comicStudio!.editor.getState().toolOptions.recentFillColors)).toEqual([color])
    await page.screenshot({ path: 'test-results/draw-fill-ink.png' })

    // erasing the face outline lets the fill re-flow over the whole frame; undo seals it again
    await page.getByTestId('tool-eraser').click()
    const edge = await toClient(page, contentToPage(f, { x: cx, y: cy - r }))
    await page.mouse.click(edge.x, edge.y)
    expect((await frame(page, 0)).inkStrokes).toHaveLength(f.inkStrokes.length - 1)
    await expect.poll(async () => near(await pixelAt(page, outside), hex(color))).toBe(true)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => near(await pixelAt(page, outside), [255, 255, 255])).toBe(true)

    // fill eraser removes the fill; undo restores it
    await page.getByTestId('tool-bucket').click()
    await page.getByTestId('fill-mode-erase').click()
    await page.mouse.click(inside.x, inside.y)
    expect((await frame(page, 0)).fills).toHaveLength(0)
    await expect.poll(async () => near(await pixelAt(page, inside), [255, 255, 255])).toBe(true)
    const eraseMs = await page.evaluate(() => window.__comicStudio!.perf.fillEraser().maxMs)
    console.log(`fill eraser region query (main thread): ${eraseMs.toFixed(1)}ms`)
    await page.getByRole('button', { name: 'Undo' }).click()
    expect((await frame(page, 0)).fills).toHaveLength(1)
    await expect.poll(async () => near(await pixelAt(page, inside), hex(color))).toBe(true)
  })

  test('fill tap on a full-page frame shows color fast', async ({ page }) => {
    await page.getByRole('button', { name: 'Layouts' }).click()
    await page.getByTestId('template-one').click()
    await page.keyboard.press('Escape')
    expect((await project(page)).pages[0].frames).toHaveLength(1)
    await enterDraw(page, 0)
    const f = await frame(page, 0)
    // the smiley keeps its content coords (center of the old 2+1 frame); its first stroke is the face circle
    const face = f.inkStrokes[0].points
    const center = { x: face.reduce((a, p) => a + p.x, 0) / face.length, y: face.reduce((a, p) => a + p.y, 0) / face.length }
    await page.getByTestId('tool-bucket').click()
    const results: number[] = []
    // inside the smiley, then the big area around it (largest region of the frame)
    for (const c of [center, { x: 40, y: 40 }]) results.push(await tapAndTimeFill(page, await toClient(page, contentToPage(f, c))))
    console.log(`full-page frame (${f.bounds.width}×${f.bounds.height}) fill tap → color: ${results.map((m) => m.toFixed(0) + 'ms').join(', ')}`)
    expect(results.every((m) => m > 0 && m < 1000)).toBe(true)
  })

  test('fill palette: pick a curated color, custom "More" picker, recent row', async ({ page }) => {
    await enterDraw(page, 1)
    await page.getByTestId('tool-bucket').click()
    await page.getByTestId('fill-color-button').click()
    await expect(page.getByTestId('fill-palette').locator('[data-color]')).toHaveCount(24)
    await page.getByTestId('fill-palette').locator('[data-color="#4cc9f0"]').click()
    expect(await page.evaluate(() => window.__comicStudio!.editor.getState().toolOptions.fillColor)).toBe('#4cc9f0')
    await page.getByTestId('fill-color-button').click()
    await page.getByTestId('fill-more').click()
    await page.screenshot({ path: 'test-results/draw-fill-palette.png' })
    await page.getByTestId('fill-custom').fill('#123456')
    expect(await page.evaluate(() => window.__comicStudio!.editor.getState().toolOptions.fillColor)).toBe('#123456')
  })

  test('finger mode: a touch stroke draws; a pinch started within 80ms commits nothing; palms are ignored', async ({ page }) => {
    await enterDraw(page, 1)
    const a = await inFrame(page, 1, 0.3, 0.4)
    const b = await inFrame(page, 1, 0.6, 0.5)
    const n0 = (await frame(page, 1)).inkStrokes.length

    // single finger draws (simulated pressure)
    const t = { id: 1, type: 'touch' as const, ...a }
    await dispatch(page, [down(t), ...Array.from({ length: 10 }, (_, i) => move({ ...t, x: a.x + (b.x - a.x) * (i / 9), y: a.y + (b.y - a.y) * (i / 9) })), up({ ...t, ...b })])
    const one = await frame(page, 1)
    expect(one.inkStrokes).toHaveLength(n0 + 1)
    expect(one.inkStrokes.at(-1)!.simulatedPressure).toBe(true)

    // pinch: second finger lands right away → stroke cancelled, camera zooms, nothing committed
    const steps = await pastCount(page)
    const cam0 = await camera(page)
    const f1 = { id: 11, type: 'touch' as const, x: a.x, y: a.y }
    const f2 = { id: 12, type: 'touch' as const, x: a.x + 100, y: a.y }
    await dispatch(page, [down(f1), move({ ...f1, x: a.x + 3 }), down(f2)])
    for (let i = 1; i <= 8; i++) await dispatch(page, [move({ ...f1, x: a.x - i * 10 }), move({ ...f2, x: a.x + 100 + i * 10 })])
    await dispatch(page, [up({ ...f1, x: a.x - 80 }), up({ ...f2, x: a.x + 180 })])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(n0 + 1)
    expect(await pastCount(page)).toBe(steps)
    expect((await camera(page)).scale).toBeGreaterThan(cam0.scale * 1.3)
    const previewClear = await page.evaluate(() => {
      const c = document.querySelectorAll('[data-testid="editor-canvas"] canvas')[1] as HTMLCanvasElement
      return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.every((v, i) => i % 4 !== 3 || v === 0)
    })
    expect(previewClear).toBe(true)

    // palm: big contact draws nothing
    const c = await inFrame(page, 1, 0.5, 0.5)
    const palm = { id: 21, type: 'touch' as const, ...c, width: 90 }
    await dispatch(page, [down(palm), move({ ...palm, x: c.x + 40 }), move({ ...palm, x: c.x + 80 }), up({ ...palm, x: c.x + 80 })])
    expect(await pastCount(page)).toBe(steps)
  })

  test('tap gestures: 2-finger tap = undo, 3-finger tap = redo; toggle off in settings', async ({ page }) => {
    await enterDraw(page, 1)
    await mouseStroke(page, await inFrame(page, 1, 0.3, 0.3), await inFrame(page, 1, 0.7, 0.4))
    const n = (await frame(page, 1)).inkStrokes.length
    const cam0 = await camera(page)
    const p1 = await inFrame(page, 1, 0.4, 0.6)
    const p2 = { x: p1.x + 90, y: p1.y + 10 }
    const p3 = { x: p1.x + 180, y: p1.y }

    await fingerTap(page, [p1, p2])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(n - 1)
    expect(await camera(page)).toEqual(cam0)
    await fingerTap(page, [p1, p2, p3])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(n)

    // a slow two-finger press is not a tap
    const s1 = { id: 31, type: 'touch' as const, ...p1 }
    const s2 = { id: 32, type: 'touch' as const, ...p2 }
    await dispatch(page, [down(s1), down(s2)])
    await page.waitForTimeout(350)
    await dispatch(page, [up(s1), up(s2)])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(n)

    await page.getByTestId('open-settings').click()
    await expect(page.getByTestId('settings-sheet')).toBeVisible()
    await page.getByTestId('setting-tap-gestures').click()
    await page.screenshot({ path: 'test-results/draw-settings.png' })
    await page.getByTestId('settings-done').click()
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('comic-studio:settings') ?? '{}').tapGestures)).toBe(false)
    await fingerTap(page, [p1, p2])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(n)
  })

  test('pen only: pen draws with real pressure, finger pans, eraser end erases', async ({ page }) => {
    await enterDraw(page, 1)
    const a = await inFrame(page, 1, 0.3, 0.5)
    const steps = await pastCount(page)

    // first pen event switches Pen Only on (auto) and persists "pen seen"
    const pen = { id: 41, type: 'pen' as const, ...a, pressure: 0.8 }
    await dispatch(page, [down(pen), ...Array.from({ length: 8 }, (_, i) => move({ ...pen, x: a.x + i * 15 })), up({ ...pen, x: a.x + 120 })])
    const s = (await frame(page, 1)).inkStrokes.at(-1)!
    expect(s.simulatedPressure).toBe(false)
    expect(s.points[0].pressure).toBeCloseTo(0.8, 5)
    expect(await page.evaluate(() => localStorage.getItem('comic-studio:pen-seen'))).toBe('1')
    expect(await pastCount(page)).toBe(steps + 1)

    // one finger now pans instead of drawing
    const cam0 = await camera(page)
    const fin = { id: 42, type: 'touch' as const, x: a.x, y: a.y + 40 }
    await dispatch(page, [down(fin), ...Array.from({ length: 6 }, (_, i) => move({ ...fin, x: fin.x + (i + 1) * 10 })), up({ ...fin, x: fin.x + 60 })])
    expect(await pastCount(page)).toBe(steps + 1)
    expect((await camera(page)).x).toBeCloseTo(cam0.x + 60, 0)

    // pen eraser end (buttons 32) erases with the ink tool still selected
    const b = { x: a.x + 60 + 60, y: a.y - 30 } // after the pan the stroke moved +60px
    const er = { id: 43, type: 'pen' as const, ...b, button: 5, buttons: 32 }
    await dispatch(page, [down(er), ...Array.from({ length: 6 }, (_, i) => move({ ...er, y: b.y + (i + 1) * 10 })), up({ ...er, y: b.y + 60 })])
    expect((await frame(page, 1)).inkStrokes).toHaveLength(0)
    expect(await page.evaluate(() => window.__comicStudio!.editor.getState().tool)).toBe('ink')
  })
})
