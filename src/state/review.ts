// The paused display ("review"). Acquisition and recording go on while the display is paused, so the live ring
// buffers keep overwriting their oldest samples. Pausing therefore copies the buffers and the detected waves once
// (≈ 360 KB per channel at 3 kHz, at the click, never per frame): the user can scroll back through the last 30 s
// and zoom, and the data never changes under the plot. Resume drops the copy and the plots follow the live buffers.
import type { PqrstBeat, WavePoint } from '../analysis/pqrstPoints.ts'
import type { ChannelId } from '../core/types.ts'
import {
  clampReviewOffset,
  nextZoomLevel,
  offsetAfterDrag,
  offsetCenteredAt,
  offsetZoomedAt,
} from '../plot/reviewWindow.ts'
import {
  BUFFER_SECONDS,
  getChannelBuffer,
  getEcgBeats,
  getScgAoPoints,
  getSessionEndSeconds,
  type ChannelBuffer,
} from './session.ts'
import { useAppStore, ZOOM_LEVELS_S, type WindowSeconds } from './store.ts'

const CHANNELS: ChannelId[] = ['ecg', 'scg']

/** What the plots draw while the display is paused: copies, frozen at the moment of the pause. */
export interface ReviewSnapshot {
  channels: ReadonlyMap<ChannelId, ChannelBuffer>
  endS: number // newest instant of the copied data (the right end of the overview strip)
  beats: readonly PqrstBeat[] // P, Q, R, S, T of the ECG
  aoPoints: readonly WavePoint[] // AO of the SCG
}

let snapshot: ReviewSnapshot | null = null

/**
 * Copies the ring buffers and the wave arrays. The arrays are copied too, because the trackers drop their oldest
 * beats with shift(), which would also remove symbols from the paused plot.
 */
export function takeReviewSnapshot(
  channels: Iterable<[ChannelId, ChannelBuffer]>,
  endS: number,
  beats: readonly PqrstBeat[],
  aoPoints: readonly WavePoint[],
): ReviewSnapshot {
  const copies = new Map<ChannelId, ChannelBuffer>()
  for (const [id, { buffer, fs }] of channels) copies.set(id, { buffer: buffer.copy(), fs })
  return { channels: copies, endS, beats: beats.slice(), aoPoints: aoPoints.slice() }
}

/** The copy shown while the display is paused; null while it is live. */
export function getReviewSnapshot(): ReviewSnapshot | null {
  return snapshot
}

/** Freezes the display on a copy of the last 30 s. Nothing happens if it is already paused. */
export function pauseDisplay(): void {
  if (useAppStore.getState().paused) return
  const channels: [ChannelId, ChannelBuffer][] = []
  for (const id of CHANNELS) {
    const channelBuffer = getChannelBuffer(id)
    if (channelBuffer !== null) channels.push([id, channelBuffer])
  }
  snapshot = takeReviewSnapshot(channels, getSessionEndSeconds(), getEcgBeats(), getScgAoPoints())
  useAppStore.getState().setReview(true, snapshot.endS)
}

/** Back to live: the plots follow the ring buffers again (Resume, Back to live, Start, Stop). */
export function resumeDisplay(): void {
  snapshot = null
  useAppStore.getState().setReview(false, 0)
}

/** Shows the window whose right edge is `offsetS` seconds before the end of the copy. Pauses first if live. */
export function scrollReviewTo(offsetS: number): void {
  pauseDisplay()
  const { reviewEndS, windowSeconds, setReviewOffsetS } = useAppStore.getState()
  setReviewOffsetS(clampReviewOffset(offsetS, reviewEndS, windowSeconds, BUFFER_SECONDS))
}

// Offset when the current drag on a plot started. The drag moves the window relative to it, so the plot follows the
// pointer exactly and small rounding errors never pile up.
let dragStartOffsetS = 0

/** A drag on a plot starts (src/plot/plotGestures.ts). Pauses first if live: a drag looks back in time. */
export function startDrag(): void {
  pauseDisplay()
  dragStartOffsetS = useAppStore.getState().reviewOffsetS
}

/** The plot was dragged by `dragFraction` plot widths since startDrag(): to the right = back in time. */
export function dragTo(dragFraction: number): void {
  const { reviewEndS, windowSeconds, setReviewOffsetS } = useAppStore.getState()
  setReviewOffsetS(
    offsetAfterDrag(dragStartOffsetS, dragFraction, windowSeconds, reviewEndS, BUFFER_SECONDS),
  )
}

/**
 * Zooms `steps` levels in (negative) or out (positive) with the mouse at `fraction` across the plot (0 = left edge,
 * 1 = right edge). Live, the newest samples stay on screen; paused, the instant under the mouse stays where it is.
 */
export function zoomAt(steps: number, fraction: number): void {
  const store = useAppStore.getState()
  const newWindowS = nextZoomLevel(ZOOM_LEVELS_S, store.windowSeconds, steps)
  if (newWindowS === store.windowSeconds) return
  if (!store.paused) {
    store.setWindowSeconds(newWindowS)
    return
  }
  const offsetS = offsetZoomedAt(
    fraction,
    store.reviewEndS,
    store.reviewOffsetS,
    store.windowSeconds,
    newWindowS,
    BUFFER_SECONDS,
  )
  store.setWindowSeconds(newWindowS)
  store.setReviewOffsetS(offsetS)
}

/** Centers the window on a point of the overview strip (0 = left edge, 1 = right edge). Pauses first if live. */
export function reviewAt(fraction: number): void {
  pauseDisplay()
  const { reviewEndS, windowSeconds } = useAppStore.getState()
  scrollReviewTo(offsetCenteredAt(fraction, reviewEndS, windowSeconds, BUFFER_SECONDS))
}

/**
 * Changes the window length (the shortcut buttons of the top bar). Live, the window stays at the newest samples. Paused, it keeps the same center, so
 * zooming in shows the moment the user was looking at.
 */
export function chooseWindow(seconds: WindowSeconds): void {
  const store = useAppStore.getState()
  const centerShift = (store.windowSeconds - seconds) / 2
  store.setWindowSeconds(seconds)
  if (store.paused) scrollReviewTo(store.reviewOffsetS + centerShift)
}
