/** Registers the Draw Mode tools (imported for side effects by PointerRouter). */
import { inkBatchTimer } from './ink'
import { fillEraserTimer } from './bucket'
import './eraser'

/** Dev perf numbers (exposed on window.__comicStudio.perf). */
export const drawToolPerf = {
  ink: () => inkBatchTimer.stats(),
  fillEraser: () => fillEraserTimer.stats(),
  reset: () => {
    inkBatchTimer.reset()
    fillEraserTimer.reset()
  },
}
