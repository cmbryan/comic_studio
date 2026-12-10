/** Tiny dev perf recorder: JS ms per pointer batch (read via window.__comicStudio.perf). */
export interface BatchStats {
  batches: number
  avgMs: number
  p95Ms: number
  maxMs: number
  /** Points in the stroke at the slowest batch. */
  pointsAtMax: number
}

export interface BatchTimer {
  record(ms: number, points: number): void
  stats(): BatchStats
  reset(): void
}

const CAPACITY = 2000

export function createBatchTimer(): BatchTimer {
  let samples: number[] = []
  let max = 0
  let pointsAtMax = 0
  return {
    record(ms, points) {
      if (samples.length >= CAPACITY) samples.shift()
      samples.push(ms)
      if (ms > max) {
        max = ms
        pointsAtMax = points
      }
    },
    stats() {
      const n = samples.length
      if (!n) return { batches: 0, avgMs: 0, p95Ms: 0, maxMs: 0, pointsAtMax: 0 }
      const sorted = samples.slice().sort((a, b) => a - b)
      return {
        batches: n,
        avgMs: samples.reduce((a, b) => a + b, 0) / n,
        p95Ms: sorted[Math.min(n - 1, Math.floor(n * 0.95))],
        maxMs: max,
        pointsAtMax,
      }
    },
    reset() {
      samples = []
      max = 0
      pointsAtMax = 0
    },
  }
}
