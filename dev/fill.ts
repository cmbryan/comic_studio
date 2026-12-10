/**
 * Dev-only visual harness for ink + fill (not part of the build).
 * http://localhost:5173/comic_studio/dev/fill.html
 */
import { boxWithGap, fillAt, lineStroke, polyStroke } from '../src/core/fill/testShapes'
import type { ComicFrame, InkPoint, InkStroke } from '../src/core/schema'
import { drawInkStrokes } from '../src/render/drawInk'
import { getFillRaster, onFillRasterUpdate } from '../src/render/fillCache'

const bounds = { x: 100, y: 100, width: 640, height: 480 }
const content = { offsetX: 20, offsetY: 10, scale: 1 }

function wobblyCircle(cx: number, cy: number, r: number): InkStroke {
  const points: InkPoint[] = []
  for (let k = 0; k <= 120; k++) {
    const t = (k / 120) * Math.PI * 2.05
    const rr = r + 6 * Math.sin(5 * t)
    points.push({ x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t), pressure: 0.5 })
  }
  return { id: 'circle', color: '#000000', sizePreset: 'thick', points, simulatedPressure: true }
}

const strokes: InkStroke[] = [
  ...boxWithGap({ x: 20, y: 20, width: 160, height: 160 }, 0), // closed
  ...boxWithGap({ x: 220, y: 20, width: 160, height: 160 }, 2), // 2px gap: holds
  ...boxWithGap({ x: 420, y: 20, width: 160, height: 160 }, 6), // 6px gap: leaks into background
  wobblyCircle(120, 330, 100),
  lineStroke({ x: 30, y: 300 }, { x: 210, y: 380 }, 'fine'),
  polyStroke([{ x: 300, y: 420 }, { x: 400, y: 240 }, { x: 500, y: 420 }, { x: 300, y: 420 }], 'medium'),
  polyStroke([{ x: 520, y: 260 }, { x: 600, y: 300 }, { x: 540, y: 330 }, { x: 610, y: 380 }], 'thick'),
]

const fills = [
  fillAt({ x: 100, y: 100 }, '#d62828'),
  fillAt({ x: 300, y: 100 }, '#1d70b8'),
  fillAt({ x: 500, y: 100 }, '#52b788'), // leaks: whole background green
  fillAt({ x: 100, y: 280 }, '#f9c74f'),
  fillAt({ x: 140, y: 400 }, '#c77dff'),
  fillAt({ x: 400, y: 380 }, '#f4a261'),
]

const baseFrame: ComicFrame = {
  id: 'f',
  bounds,
  border: { visible: true, color: '#000000', widthPx: 8 },
  content,
  sketch: { visible: false, opacity: 0.3, locked: false, transform: { x: 0, y: 0, scale: 1, rotationDeg: 0 } },
  fills,
  inkStrokes: strokes,
}

const views = [
  { canvas: document.getElementById('zoom') as HTMLCanvasElement, cssPerPage: 2, frame: { ...baseFrame, id: 'zoom' } },
  { canvas: document.getElementById('screen') as HTMLCanvasElement, cssPerPage: 0.4, frame: { ...baseFrame, id: 'screen' } },
]

let updates = 0
function draw(): void {
  const dpr = window.devicePixelRatio || 1
  for (const v of views) {
    const { canvas, cssPerPage, frame } = v
    const s = cssPerPage * dpr
    canvas.style.width = `${bounds.width * cssPerPage}px`
    canvas.style.height = `${bounds.height * cssPerPage}px`
    canvas.width = Math.round(bounds.width * s)
    canvas.height = Math.round(bounds.height * s)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(s, 0, 0, s, -bounds.x * s, -bounds.y * s) // page → device
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height)
    ctx.save()
    ctx.beginPath()
    ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height)
    ctx.clip()
    const r = getFillRaster(frame, s)
    if (r) ctx.drawImage(r.image, r.pageRect.x, r.pageRect.y, r.pageRect.width, r.pageRect.height)
    ctx.translate(bounds.x + content.offsetX, bounds.y + content.offsetY)
    ctx.scale(content.scale, content.scale)
    drawInkStrokes(ctx, frame.inkStrokes)
    ctx.restore()
  }
  document.getElementById('status')!.textContent = `raster updates: ${updates}`
}

onFillRasterUpdate(() => {
  updates++
  ;(window as unknown as { __fillUpdates: number }).__fillUpdates = updates
  draw()
})
draw()
