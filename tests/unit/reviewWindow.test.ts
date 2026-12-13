import { describe, expect, it } from 'vitest'
import { visibleWindowStart } from '../../src/plot/plotPoints.ts'
import {
  clampReviewOffset,
  maxReviewOffset,
  nextZoomLevel,
  offsetAfterDrag,
  offsetCenteredAt,
  offsetZoomedAt,
  overviewStart,
  reviewWindowStart,
} from '../../src/plot/reviewWindow.ts'

const BUFFER_S = 30

describe('maxReviewOffset', () => {
  it('is what the buffer holds minus the window', () => {
    expect(maxReviewOffset(100, 10, BUFFER_S)).toBe(20)
    expect(maxReviewOffset(100, 2, BUFFER_S)).toBe(28)
  })

  it('is 0 when the window already shows everything held', () => {
    expect(maxReviewOffset(100, 30, BUFFER_S)).toBe(0)
    expect(maxReviewOffset(5, 10, BUFFER_S)).toBe(0) // the session is shorter than the window
  })

  it('counts only the seconds recorded so far in a young session', () => {
    expect(maxReviewOffset(12, 10, BUFFER_S)).toBe(2)
  })
})

describe('reviewWindowStart', () => {
  it('at offset 0 is the live window', () => {
    expect(reviewWindowStart(100, 10, 0, BUFFER_S)).toBe(visibleWindowStart(100, 10))
    expect(reviewWindowStart(4, 10, 0, BUFFER_S)).toBe(visibleWindowStart(4, 10))
  })

  it('moves the window back by the offset', () => {
    expect(reviewWindowStart(184.6, 10, 6.4, BUFFER_S)).toBeCloseTo(168.2, 9)
  })

  it('never goes before the oldest sample held, nor after the end', () => {
    expect(reviewWindowStart(100, 10, 50, BUFFER_S)).toBe(70) // offset clamped to 20
    expect(reviewWindowStart(100, 10, -3, BUFFER_S)).toBe(90) // offset clamped to 0
    expect(reviewWindowStart(12, 10, 5, BUFFER_S)).toBe(0) // offset clamped to 2
  })
})

describe('clampReviewOffset', () => {
  it('keeps the offset when a shorter window still fits, and shortens it otherwise', () => {
    expect(clampReviewOffset(15, 100, 5, BUFFER_S)).toBe(15)
    expect(clampReviewOffset(15, 100, 30, BUFFER_S)).toBe(0)
  })
})

describe('overviewStart and offsetCenteredAt', () => {
  it('the overview shows the last 30 s, or 0…30 s at the start of a session', () => {
    expect(overviewStart(100, BUFFER_S)).toBe(70)
    expect(overviewStart(12, BUFFER_S)).toBe(0)
  })

  it('centers the window on the clicked point', () => {
    // Overview 70…100 s: the middle is 85 s, a 10-s window centered there ends at 90 s, 10 s before the end.
    expect(offsetCenteredAt(0.5, 100, 10, BUFFER_S)).toBe(10)
  })

  it('stops at both ends of what the buffer holds', () => {
    expect(offsetCenteredAt(0, 100, 10, BUFFER_S)).toBe(20)
    expect(offsetCenteredAt(1, 100, 10, BUFFER_S)).toBe(0)
    expect(offsetCenteredAt(-1, 100, 10, BUFFER_S)).toBe(20)
    // Young session: the right part of the overview is still empty, so the window stays at the live edge.
    expect(offsetCenteredAt(0.9, 12, 10, BUFFER_S)).toBe(0)
    expect(offsetCenteredAt(0.1, 12, 10, BUFFER_S)).toBe(2)
  })
})

describe('nextZoomLevel', () => {
  const LEVELS = [0.5, 1, 2, 5, 10, 30]

  it('moves one level in (shorter window) or out per step', () => {
    expect(nextZoomLevel(LEVELS, 10, -1)).toBe(5)
    expect(nextZoomLevel(LEVELS, 10, 1)).toBe(30)
    expect(nextZoomLevel(LEVELS, 2, -2)).toBe(0.5)
  })

  it('stops at the shortest and the longest window', () => {
    expect(nextZoomLevel(LEVELS, 0.5, -1)).toBe(0.5)
    expect(nextZoomLevel(LEVELS, 30, 3)).toBe(30)
  })

  it('starts from the nearest level when the current window is not one', () => {
    expect(nextZoomLevel(LEVELS, 4, 0)).toBe(5)
    expect(nextZoomLevel(LEVELS, 4, -1)).toBe(2)
  })
})

describe('offsetZoomedAt (zoom around the mouse)', () => {
  // Paused at 100 s, looking at 80–90 s (offset 10 s, 10 s window).
  const END_S = 100

  it('keeps the instant under the mouse at the same place across the plot', () => {
    // The mouse at 30 % of the plot points at 83 s. In a 5 s window, 83 s stays at 30 %: start 81.5 s.
    const offset = offsetZoomedAt(0.3, END_S, 10, 10, 5, BUFFER_S)
    const startS = reviewWindowStart(END_S, 5, offset, BUFFER_S)
    expect(startS).toBeCloseTo(81.5, 9)
    expect(startS + 0.3 * 5).toBeCloseTo(83, 9)
  })

  it('at the right edge of a window that ends with the data, stays at the end', () => {
    expect(offsetZoomedAt(1, END_S, 0, 10, 2, BUFFER_S)).toBeCloseTo(0, 9)
  })

  it('zooming out stays within the copy', () => {
    // Looking at the oldest 2 s (70–72 s) with the mouse on the left: a 30 s window can only show 70–100 s.
    const offset = offsetZoomedAt(0, END_S, 28, 2, 30, BUFFER_S)
    expect(offset).toBe(0)
  })
})

describe('offsetAfterDrag (drag the plot)', () => {
  it('dragging to the right by half the plot shows half a window further back', () => {
    expect(offsetAfterDrag(0, 0.5, 10, 100, BUFFER_S)).toBeCloseTo(5, 9)
  })

  it('dragging to the left comes back toward the end, and stops there', () => {
    expect(offsetAfterDrag(6, -0.4, 10, 100, BUFFER_S)).toBeCloseTo(2, 9)
    expect(offsetAfterDrag(6, -2, 10, 100, BUFFER_S)).toBe(0)
  })

  it('stops at the oldest window the copy holds', () => {
    // 100 s paused, 30 s held, 10 s window: at most 20 s back.
    expect(offsetAfterDrag(15, 3, 10, 100, BUFFER_S)).toBe(20)
  })
})
