import { describe, expect, it } from 'vitest'
import { SKETCH_TINT } from '../constants'
import { parseHexColor, tintSketchRgba } from './tint'

describe('parseHexColor', () => {
  it('parses long and short forms', () => {
    expect(parseHexColor('#1e90ff')).toEqual({ r: 0x1e, g: 0x90, b: 0xff })
    expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255 })
    expect(() => parseHexColor('nope')).toThrow()
  })
})

describe('tintSketchRgba', () => {
  it('white → transparent, black → opaque tint, gray → partial alpha', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255])
    const tint = parseHexColor(SKETCH_TINT)
    tintSketchRgba(px, tint)
    expect(px[3]).toBe(0)
    expect([...px.slice(4, 8)]).toEqual([tint.r, tint.g, tint.b, 255])
    expect(px[11]).toBe(127)
  })
})
