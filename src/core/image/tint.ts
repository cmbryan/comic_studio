/** Sketch tint (SPEC §5.6): cleaned gray sketch → tint-colored drawing on transparent paper. */

export interface Rgb {
  r: number
  g: number
  b: number
}

/** '#rgb' or '#rrggbb' → Rgb. */
export function parseHexColor(hex: string): Rgb {
  let h = hex.trim().replace(/^#/, '')
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Bad hex color: ${hex}`)
  const n = parseInt(h, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

/**
 * In place on RGBA pixels of a (gray) sketch: color = tint, alpha = (1 − luminance) × source alpha.
 * White paper becomes fully transparent; pencil becomes opaque tint.
 */
export function tintSketchRgba(rgba: Uint8ClampedArray, tint: Rgb): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const lum = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2] + 128) >> 8
    rgba[i + 3] = ((255 - lum) * rgba[i + 3] + 127) / 255
    rgba[i] = tint.r
    rgba[i + 1] = tint.g
    rgba[i + 2] = tint.b
  }
}
