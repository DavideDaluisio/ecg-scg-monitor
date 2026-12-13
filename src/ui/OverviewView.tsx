import { useEffect, useRef, type PointerEvent } from 'react'
import type { ChannelId } from '../core/types.ts'
import { OverviewStrip } from '../plot/OverviewStrip.ts'
import { visibleWindowStart } from '../plot/plotPoints.ts'
import { addFrameCallback } from '../plot/renderLoop.ts'
import { overviewStart, reviewWindowStart } from '../plot/reviewWindow.ts'
import { getReviewSnapshot, reviewAt, type ReviewSnapshot } from '../state/review.ts'
import {
  BUFFER_SECONDS,
  getChannelBuffer,
  getPlotMarkers,
  getPlotMarkersVersion,
  getSessionEndSeconds,
  type ChannelBuffer,
} from '../state/session.ts'
import { useAppStore } from '../state/store.ts'

// A channel's buffer as the plots show it: the copy made at the pause, or the live ring buffer.
function shownBuffer(review: ReviewSnapshot | null, channel: ChannelId): ChannelBuffer | null {
  return review === null ? getChannelBuffer(channel) : (review.channels.get(channel) ?? null)
}

// Mounts the overview strip of the last 30 s once; the render loop redraws it like the plots. A press or a drag on
// it centers the visible window there (and pauses the display, if it is live). Keyboard users have the slider of
// the review bar, which does the same.
export function OverviewView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const hasData = useAppStore((s) => s.sessionChannels.length > 0)

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return

    // Canvas cannot read CSS variables, so the theme colors are read once here.
    const css = getComputedStyle(document.documentElement)
    const traceColors: Record<ChannelId, string> = {
      ecg: css.getPropertyValue('--ecg').trim(),
      scg: css.getPropertyValue('--scg').trim(),
    }
    const strip = new OverviewStrip(container, {
      marker: css.getPropertyValue('--marker').trim(),
      windowBox: css.getPropertyValue('--window-box').trim(),
    })

    const removeFrameCallback = addFrameCallback(() => {
      const { paused, windowSeconds, reviewOffsetS } = useAppStore.getState()
      // The same data and window as the plots: the paused copy, or the live ring buffers.
      const review = paused ? getReviewSnapshot() : null
      // The ECG shows the beats best; the SCG only when the session has no ECG.
      let channel: ChannelId = 'ecg'
      let channelBuffer = shownBuffer(review, 'ecg')
      if (channelBuffer === null) {
        channel = 'scg'
        channelBuffer = shownBuffer(review, 'scg')
      }
      if (channelBuffer === null) {
        strip.clear()
        return
      }

      const endS = review === null ? getSessionEndSeconds() : review.endS
      const windowStartS =
        review === null
          ? visibleWindowStart(endS, windowSeconds)
          : reviewWindowStart(endS, windowSeconds, reviewOffsetS, BUFFER_SECONDS)
      strip.draw(
        channelBuffer.buffer,
        channelBuffer.fs,
        overviewStart(endS, BUFFER_SECONDS),
        BUFFER_SECONDS,
        windowStartS,
        windowSeconds,
        getPlotMarkers(),
        getPlotMarkersVersion(),
        traceColors[channel],
        review === null,
      )
    })

    return () => {
      removeFrameCallback()
      strip.destroy()
    }
  }, [])

  function moveWindowTo(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width > 0) reviewAt((event.clientX - rect.left) / rect.width)
  }

  return (
    <div
      ref={containerRef}
      className={hasData ? 'overview' : 'overview empty'}
      data-testid="overview"
      // Pointer only (mouse, finger, pen): the slider under it is the same control for the keyboard.
      aria-hidden="true"
      onPointerDown={(event) => {
        if (!hasData) return
        // Keeps the drag on the strip even when the pointer leaves it.
        event.currentTarget.setPointerCapture(event.pointerId)
        moveWindowTo(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) moveWindowTo(event)
      }}
    />
  )
}
