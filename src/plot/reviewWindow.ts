// Where the visible window is while the display is paused ("review"): the user scrolls back through the samples the
// ring buffers still hold, the last `bufferSeconds` of the session. Pure functions, tested in reviewWindow.test.ts.
//
// The position is an offset: how many seconds the right edge of the window is before the end of the data (`endS`).
// Offset 0 is the same window as the live display (visibleWindowStart in plotPoints.ts).

/**
 * Start (s) of the span drawn by the overview strip: the last `bufferSeconds` of the session. During the first
 * `bufferSeconds` the span is [0, bufferSeconds] and fills from the left, like the live plots.
 */
export function overviewStart(endS: number, bufferSeconds: number): number {
  return Math.max(0, endS - bufferSeconds)
}

/** How far back (s) the window can go: 0 when the window already shows everything the buffers hold. */
export function maxReviewOffset(
  endS: number,
  windowSeconds: number,
  bufferSeconds: number,
): number {
  const heldS = Math.min(Math.max(endS, 0), bufferSeconds) // the whole session if it is shorter than the buffer
  return Math.max(0, heldS - windowSeconds)
}

/** Keeps an offset between 0 (live edge) and the oldest window the buffers still hold. */
export function clampReviewOffset(
  offsetS: number,
  endS: number,
  windowSeconds: number,
  bufferSeconds: number,
): number {
  return Math.min(Math.max(offsetS, 0), maxReviewOffset(endS, windowSeconds, bufferSeconds))
}

/** Start (s) of the visible window whose right edge is `offsetS` seconds before the end of the data. */
export function reviewWindowStart(
  endS: number,
  windowSeconds: number,
  offsetS: number,
  bufferSeconds: number,
): number {
  const offset = clampReviewOffset(offsetS, endS, windowSeconds, bufferSeconds)
  return Math.max(0, endS - offset - windowSeconds)
}

/**
 * The offset that centers the window on a point of the overview strip. `fraction` is the position of that point
 * across the strip (0 = left edge, 1 = right edge).
 */
export function offsetCenteredAt(
  fraction: number,
  endS: number,
  windowSeconds: number,
  bufferSeconds: number,
): number {
  const clickedS =
    overviewStart(endS, bufferSeconds) + Math.min(Math.max(fraction, 0), 1) * bufferSeconds
  return clampReviewOffset(endS - clickedS - windowSeconds / 2, endS, windowSeconds, bufferSeconds)
}

/**
 * The zoom level `steps` levels away from `currentS` (negative = shorter window = zoom in), stopping at the first and
 * last level. `levels` is sorted from the shortest window. A `currentS` that is not a level starts from the nearest.
 */
export function nextZoomLevel(levels: readonly number[], currentS: number, steps: number): number {
  let nearest = 0
  for (let i = 1; i < levels.length; i++) {
    if (Math.abs(levels[i] - currentS) < Math.abs(levels[nearest] - currentS)) nearest = i
  }
  const index = Math.min(Math.max(nearest + steps, 0), levels.length - 1)
  return levels[index]
}

/**
 * The offset that keeps the instant under the mouse in place when the window changes from `oldWindowS` to
 * `newWindowS`. `fraction` is where the mouse is across the plot (0 = left edge, 1 = right edge).
 */
export function offsetZoomedAt(
  fraction: number,
  endS: number,
  offsetS: number,
  oldWindowS: number,
  newWindowS: number,
  bufferSeconds: number,
): number {
  const f = Math.min(Math.max(fraction, 0), 1)
  const pointedS = reviewWindowStart(endS, oldWindowS, offsetS, bufferSeconds) + f * oldWindowS
  const newStartS = pointedS - f * newWindowS
  return clampReviewOffset(endS - newStartS - newWindowS, endS, newWindowS, bufferSeconds)
}

/**
 * The offset after dragging the plot by `dragFraction` plot widths, from a drag that started at `startOffsetS`.
 * Dragging to the right (positive) pulls older samples into view, like moving a sheet of paper.
 */
export function offsetAfterDrag(
  startOffsetS: number,
  dragFraction: number,
  windowSeconds: number,
  endS: number,
  bufferSeconds: number,
): number {
  return clampReviewOffset(
    startOffsetS + dragFraction * windowSeconds,
    endS,
    windowSeconds,
    bufferSeconds,
  )
}
