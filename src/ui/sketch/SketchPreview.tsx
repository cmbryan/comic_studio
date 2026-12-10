/** The cleaned sketch inside a frame-shaped white panel, drawn exactly as the editor will (drawSketch). */
import { useEffect, useMemo, useRef } from 'react'
import { DEFAULT_BACKGROUND_COLOR } from '../../core/constants'
import { createFrame } from '../../core/factories'
import { defaultSketchTransform, drawSketch } from '../../render/drawSketch'
import { useElementSize } from './useElementSize'

export interface SketchPreviewProps {
  sketch: ImageBitmap
  frameWidthPx: number
  frameHeightPx: number
}

const PAD = 24

export function SketchPreview({ sketch, frameWidthPx, frameHeightPx }: SketchPreviewProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stage = useElementSize(stageRef)
  const s = Math.max(0, Math.min((stage.width - 2 * PAD) / frameWidthPx, (stage.height - 2 * PAD) / frameHeightPx))
  const boxW = Math.floor(frameWidthPx * s)
  const boxH = Math.floor(frameHeightPx * s)

  const frame = useMemo(() => {
    const f = createFrame({ x: 0, y: 0, width: frameWidthPx, height: frameHeightPx })
    f.sketch.transform = defaultSketchTransform(f, sketch.width, sketch.height)
    return f
  }, [sketch, frameWidthPx, frameHeightPx])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || boxW <= 0 || boxH <= 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(boxW * dpr)
    canvas.height = Math.round(boxH * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = DEFAULT_BACKGROUND_COLOR
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.scale(canvas.width / frameWidthPx, canvas.height / frameHeightPx)
    ctx.beginPath()
    ctx.rect(0, 0, frameWidthPx, frameHeightPx)
    ctx.clip()
    drawSketch(ctx, frame, sketch)
    ctx.restore()
  }, [frame, sketch, boxW, boxH, frameWidthPx, frameHeightPx])

  return (
    <div ref={stageRef} className="preview-stage">
      <canvas ref={canvasRef} className="preview-frame" data-testid="sketch-preview" style={{ width: boxW, height: boxH }} />
    </div>
  )
}
