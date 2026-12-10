/**
 * Bubble fonts (SPEC §4.1): Comic Neue (speech/thought/caption) and Bangers (shout), bundled via
 * @fontsource. Must be loaded before any bubble is measured, on screen and in the export worker.
 */
import bangers400Url from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url'
import comicNeue700Url from '@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff2?url'
import { FONT_FAMILIES } from '../core/constants'
import { bubbleFontFaces } from '../core/bubbles/layout'

/** Font files (latin subset) for every face bubbles draw with. Key = `${weight} ${family}`. */
export const BUBBLE_FONT_URLS: Record<string, string> = {
  [`700 ${FONT_FAMILIES.body}`]: comicNeue700Url,
  [`400 ${FONT_FAMILIES.shout}`]: bangers400Url,
}

function faceUrl(family: string, weight: number): string {
  const url = BUBBLE_FONT_URLS[`${weight} ${family}`]
  if (!url) throw new Error(`No bundled font file for ${weight} ${family}`)
  return url
}

async function addFace(set: FontFaceSet, family: string, weight: number): Promise<void> {
  const face = new FontFace(family, `url(${JSON.stringify(faceUrl(family, weight))}) format("woff2")`, {
    weight: String(weight),
    style: 'normal',
  })
  await face.load()
  set.add(face)
}

let generation = 0
/** Increments whenever a font load completes; layout caches keyed on it stay correct. */
export function fontsGeneration(): number {
  return generation
}

let mainPromise: Promise<void> | undefined

/**
 * Main thread: load every bubble face via document.fonts (theme.css declares the @font-face rules);
 * if a face isn't declared (e.g. dev pages without theme.css), register it from the bundled file.
 * Cached; safe to call repeatedly.
 */
export function ensureFontsLoaded(): Promise<void> {
  mainPromise ??= (async () => {
    const fonts = document.fonts
    await Promise.all(
      bubbleFontFaces().map(async ({ family, weight, font }) => {
        const loaded = await fonts.load(font)
        if (loaded.length === 0 || !fonts.check(font)) await addFace(fonts, family, weight)
      }),
    )
    generation++
  })().catch((err: unknown) => {
    mainPromise = undefined
    throw err
  })
  return mainPromise
}

let workerPromise: Promise<void> | undefined

/** Worker (OffscreenCanvas print export): register the bundled faces on the worker's FontFaceSet. */
export function loadFontsInWorker(): Promise<void> {
  workerPromise ??= (async () => {
    const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
    await Promise.all(bubbleFontFaces().map(({ family, weight }) => addFace(fonts, family, weight)))
    generation++
  })().catch((err: unknown) => {
    workerPromise = undefined
    throw err
  })
  return workerPromise
}
