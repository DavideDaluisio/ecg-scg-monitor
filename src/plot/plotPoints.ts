// What one panel draws in a frame, as pure functions (no uPlot, no DOM). LivePlot uses them, and so does the
// alignment test (tests/unit/alignment.test.ts), which therefore measures exactly the points that are drawn.
import type { RingBuffer } from '../core/ringBuffer.ts'
import { secondsToSampleIndex } from '../core/time.ts'
import { decimateMinMax } from './decimate.ts'

/**
 * Start (s) of the visible window, the same for every panel (shared X axis).
 * `endS` is the newest instant of the session: at the start the trace fills 0…W, then it scrolls.
 */
export function visibleWindowStart(endS: number, windowSeconds: number): number {
  return Math.max(0, endS - windowSeconds)
}

// Below this zoom the letters of one beat (P is ~0.2 s before R, T ~0.3 s after it) pile up on each other.
// 60 px/s: a 10 s window on a laptop (~1000 px) shows them; 30 s on a laptop or 10 s on a phone (~220 px) does not.
export const SYMBOLS_MIN_PX_PER_S = 60

/**
 * True when the P, Q, R, S, T and AO symbols have room on the plot: the zoom (plot pixels per second of signal)
 * counts, not the window alone, because the same 10 s are 1000 px on a laptop and 220 px on a phone.
 */
export function symbolsFit(plotWidthPx: number, windowSeconds: number): boolean {
  if (windowSeconds <= 0) return false
  return plotWidthPx / windowSeconds >= SYMBOLS_MIN_PX_PER_S
}

/** Number of points drawn for a window: every sample if they fit, otherwise 2 per pixel (min and max). */
export function plotPointCount(windowSamples: number, buckets: number): number {
  return windowSamples <= 2 * buckets ? windowSamples : 2 * buckets
}

/**
 * Fills xs (seconds) and ys (display unit, null = gap) with the window that starts at `windowStartS`.
 * `displayScale` converts a sample to the display unit (1000 for volts shown in mV, see src/core/units.ts).
 * `window` is the caller's scratch array: its length is the number of samples in the window (W × fs).
 * Returns the number of points written (= plotPointCount(window.length, buckets)).
 */
export function computePlotPoints(
  buffer: RingBuffer,
  fs: number,
  windowStartS: number,
  window: Float32Array,
  buckets: number,
  xs: Float64Array,
  ys: (number | null)[],
  displayScale: number,
): number {
  // Each channel converts the shared start time to its own sample index (channels may have different fs).
  const startIndex = secondsToSampleIndex(windowStartS, fs)
  buffer.copyRange(startIndex, window) // samples not received yet become NaN (drawn as a gap)
  return decimateMinMax(window, startIndex, fs, buckets, displayScale, xs, ys)
}
