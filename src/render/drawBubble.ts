/**
 * CONTRACT (owner: bubbles agent). Draw all bubbles of a page in PAGE coords (caller applied the
 * page→device transform; no clip). Resolves anchored bubbles via the page's frames. Fonts must be
 * loaded first (see render/fonts.ts). Phase-0 stub: draws nothing.
 */
import type { ComicPage } from '../core/schema'
import type { Ctx2D } from './types'

export function drawBubbles(_ctx: Ctx2D, _page: ComicPage): void {}
