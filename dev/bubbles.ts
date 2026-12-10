/**
 * Dev harness (not part of the build): `npx vite` → /comic_studio/dev/bubbles.html
 * Query params: ?scale=0.25 (page px → CSS px), ?handles=1 (draw hit-test handles + body boxes).
 * The same module also runs as a module worker that renders the gallery on an OffscreenCanvas with
 * loadFontsInWorker(), to check print-export parity (second canvas + layout hash comparison).
 */
import { bubbleHandles } from '../src/core/bubbles/hitTest'
import { resolveBubble } from '../src/core/bubbles/position'
import { createBubble, createFrame, createPage } from '../src/core/factories'
import type { BubbleElement, BubbleSizePreset, BubbleVariant, ComicPage, Point } from '../src/core/schema'
import { drawBubbles, getBubbleLayout } from '../src/render/drawBubble'
import { ensureFontsLoaded, loadFontsInWorker } from '../src/render/fonts'
import type { Ctx2D } from '../src/render/types'

const IS_WORKER = typeof document === 'undefined'
// The worker receives the page's query string as its name.
const params = new URLSearchParams(IS_WORKER ? self.name : location.search)
const SCALE = Number(params.get('scale') ?? 0.25)
const SHOW_HANDLES = params.get('handles') === '1'

const VARIANTS: BubbleVariant[] = ['speech', 'thought', 'shout', 'caption']
const SIZES: BubbleSizePreset[] = ['small', 'normal', 'big']
const TEXTS: Record<BubbleSizePreset, Record<BubbleVariant, string>> = {
  small: { speech: 'Hi!', thought: 'Hmm…', shout: 'Boom!', caption: 'Meanwhile…' },
  normal: {
    speech: 'I think the dragon went that way, over the mountains!',
    thought: 'If only I had brought my jetpack today.',
    shout: 'Watch out for the giant robot!',
    caption: 'Later that night, deep in the enchanted forest, something stirred.',
  },
  big: {
    speech: 'Wait!\nThe map says\n\nX marks the spot.',
    thought: 'Pizza?\nOr tacos?',
    shout: 'NOOOOOOOOOOOOOOOOOO!',
    caption: 'Chapter 2\nThe Return',
  },
}

const CELL_W = 1300
const CELL_H = 1000
let seq = 0
const id = (s: string) => `${s}-${seq++}`

function bubble(variant: BubbleVariant, size: BubbleSizePreset, center: Point, text: string, tailTip: Point | null): BubbleElement {
  const b = createBubble(variant, center, { text, tailTip })
  return { ...b, id: id(variant), sizePreset: size }
}

function buildPage(): { page: ComicPage; width: number; height: number } {
  const page = createPage('single')
  const tailDirs: Point[] = [
    { x: -1, y: 1 },
    { x: 1, y: 1 },
    { x: 0.2, y: 1 },
  ]
  // Gallery: rows = variants, cols = sizes
  VARIANTS.forEach((v, r) => {
    SIZES.forEach((s, c) => {
      const center = { x: CELL_W * c + CELL_W / 2, y: CELL_H * r + CELL_H / 2 - 100 }
      const d = tailDirs[c]
      const tail = { x: center.x + d.x * 380, y: center.y + d.y * 380 }
      page.bubbles.push(bubble(v, s, center, TEXTS[s][v], tail))
    })
  })
  // Tail directions: a ring of 8 small bubbles per variant, each tail pointing away from the ring center.
  const y0 = CELL_H * 4
  ;(['speech', 'thought', 'shout'] as const).forEach((v, r) => {
    const ring = { x: CELL_W / 2 + r * CELL_W, y: y0 + 650 }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      const c = { x: ring.x + Math.cos(a) * 330, y: ring.y + Math.sin(a) * 330 }
      page.bubbles.push(bubble(v, 'small', c, `${k + 1}`, { x: c.x + Math.cos(a) * 220, y: c.y + Math.sin(a) * 220 }))
    }
  })
  // Anchored frame demo: frame with scaled content; bubble anchored, tail in content coords.
  const fy = y0 + 1400
  const frame = createFrame({ x: 200, y: fy, width: 1500, height: 1000 })
  frame.id = 'frame-a'
  frame.content = { offsetX: 100, offsetY: 50, scale: 1.5 }
  page.frames.push(frame)
  page.bubbles.push({
    ...createBubble('speech', { x: 500, y: 250 }, { text: 'Anchored to frame (content ×1.5)', anchorFrameId: 'frame-a', tailTip: { x: 600, y: 500 } }),
    id: 'anchored-1',
  })
  page.bubbles.push({ ...createBubble('speech', { x: 2600, y: fy + 400 }, { text: '' , tailTip: { x: 2400, y: fy + 800 } }), id: 'empty-1' })
  page.bubbles.push({ ...createBubble('thought', { x: 3400, y: fy + 400 }, { text: '', tailTip: { x: 3600, y: fy + 800 } }), id: 'empty-2' })
  page.bubbles.push({ ...createBubble('speech', { x: 2900, y: fy + 850 }, { text: 'Tip inside → no tail', tailTip: { x: 2920, y: fy + 860 } }), id: 'notail' })
  return { page, width: CELL_W * 3, height: fy + 1100 }
}


function drawGallery(ctx: Ctx2D, page: ComicPage): string {
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 1e5, 1e5)
  ctx.strokeStyle = '#ddd'
  ctx.lineWidth = 2
  for (let c = 0; c <= 3; c++) {
    ctx.beginPath()
    ctx.moveTo(c * CELL_W, 0)
    ctx.lineTo(c * CELL_W, CELL_H * 4)
    ctx.stroke()
  }
  for (let r = 0; r <= 4; r++) {
    ctx.beginPath()
    ctx.moveTo(0, r * CELL_H)
    ctx.lineTo(CELL_W * 3, r * CELL_H)
    ctx.stroke()
  }
  for (const f of page.frames) {
    ctx.fillStyle = '#e8f1ff'
    ctx.fillRect(f.bounds.x, f.bounds.y, f.bounds.width, f.bounds.height)
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 8
    ctx.strokeRect(f.bounds.x, f.bounds.y, f.bounds.width, f.bounds.height)
  }

  drawBubbles(ctx, page)

  if (SHOW_HANDLES) {
    for (const b of page.bubbles) {
      const layout = getBubbleLayout(ctx, b)
      const { center } = resolveBubble(page, b)
      const h = bubbleHandles(page, b, layout)
      ctx.strokeStyle = '#3ab4ff'
      ctx.lineWidth = 3
      ctx.strokeRect(center.x - layout.bodyWidth / 2, center.y - layout.bodyHeight / 2, layout.bodyWidth, layout.bodyHeight)
      ctx.strokeStyle = '#f0f'
      ctx.strokeRect(center.x - layout.textWidth / 2, center.y - layout.textHeight / 2, layout.textWidth, layout.textHeight)
      for (const p of [h.tail, h.width]) {
        if (!p) continue
        ctx.beginPath()
        ctx.arc(p.x, p.y, 20, 0, Math.PI * 2)
        ctx.fillStyle = '#3ab4ff'
        ctx.fill()
      }
    }
  }
  // Layout fingerprint: line breaks + rounded sizes of every bubble.
  return JSON.stringify(
    page.bubbles.map((b) => {
      const l = getBubbleLayout(ctx, b)
      return [l.lines.map((x) => x.text), Math.round(l.bodyWidth), Math.round(l.bodyHeight)]
    }),
  )
}

const FONT_CHECKS = ['700 40px "Comic Neue"', '400 40px "Bangers"']

async function workerMain(): Promise<void> {
  await loadFontsInWorker()
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
  const { page, width, height } = buildPage()
  const canvas = new OffscreenCanvas(Math.round(width * SCALE), Math.round(height * SCALE))
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0)
  const fingerprint = drawGallery(ctx, page)
  const bitmap = canvas.transferToImageBitmap()
  postMessage({ bitmap, fingerprint, fontsOk: FONT_CHECKS.every((f) => fonts.check(f)) }, { transfer: [bitmap] })
}

async function main(): Promise<void> {
  const status = document.getElementById('status')!
  if (params.get('css') === '1') {
    // App path: @font-face rules declared by CSS (as theme.css does) instead of the FontFace fallback.
    await Promise.all([import('@fontsource/comic-neue/700.css'), import('@fontsource/bangers/400.css')])
  }
  await ensureFontsLoaded()
  const { page, width, height } = buildPage()
  const canvas = document.getElementById('c') as HTMLCanvasElement
  const dpr = window.devicePixelRatio || 1
  canvas.style.width = `${width * SCALE}px`
  canvas.style.height = `${height * SCALE}px`
  canvas.width = Math.round(width * SCALE * dpr)
  canvas.height = Math.round(height * SCALE * dpr)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(SCALE * dpr, 0, 0, SCALE * dpr, 0, 0)
  const fingerprint = drawGallery(ctx, page)
  const fontsOk = FONT_CHECKS.every((f) => document.fonts.check(f))

  // Same gallery rendered in a worker on an OffscreenCanvas (print-export path).
  const worker = new Worker(new URL(import.meta.url), { type: 'module', name: location.search })
  const res = await new Promise<{ bitmap: ImageBitmap; fingerprint: string; fontsOk: boolean }>((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data)
    worker.onerror = (e) => reject(new Error(e.message))
  })
  worker.terminate()
  const wc = document.getElementById('w') as HTMLCanvasElement
  wc.width = res.bitmap.width
  wc.height = res.bitmap.height
  wc.style.width = `${width * SCALE}px`
  wc.getContext('2d')!.drawImage(res.bitmap, 0, 0)

  const same = res.fingerprint === fingerprint
  status.textContent = `${fontsOk ? 'fonts loaded ✓' : 'FONTS MISSING (fallback)'} · worker fonts ${res.fontsOk ? '✓' : '✗'} · worker layout ${same ? 'identical ✓' : 'DIFFERENT ✗'}`
  document.body.dataset.layout = fingerprint
  document.body.dataset.ready = fontsOk && res.fontsOk && same ? 'ok' : 'mismatch'
}

if (IS_WORKER) {
  workerMain().catch((err: unknown) => {
    throw err
  })
} else {
  main().catch((err: unknown) => {
    document.getElementById('status')!.textContent = `error: ${String(err)}`
    document.body.dataset.ready = 'error'
    throw err
  })
}
