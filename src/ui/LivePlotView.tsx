import { useEffect, useRef } from 'react'
import type { PqrstBeat, WavePoint } from '../analysis/pqrstPoints.ts'
import type { ChannelId } from '../core/types.ts'
import { LivePlot } from '../plot/LivePlot.ts'
import { attachPlotGestures } from '../plot/plotGestures.ts'
import { visibleWindowStart } from '../plot/plotPoints.ts'
import { addFrameCallback } from '../plot/renderLoop.ts'
import { reviewWindowStart } from '../plot/reviewWindow.ts'
import { dragTo, getReviewSnapshot, resumeDisplay, startDrag, zoomAt } from '../state/review.ts'
import {
  BUFFER_SECONDS,
  getChannelBuffer,
  getEcgBeats,
  getPlotMarkers,
  getPlotMarkersVersion,
  getScgAoPoints,
  getSessionEndSeconds,
  getSessionNumber,
} from '../state/session.ts'
import { useAppStore } from '../state/store.ts'

type Props = {
  channel: ChannelId
}

// The P, Q, R, S, T symbols are drawn on the ECG panel only, the AO symbols on the SCG panel only.
const NO_BEATS: readonly PqrstBeat[] = []
const NO_AO_POINTS: readonly WavePoint[] = []

// Mounts the uPlot chart once per channel and unit (a session in another unit gets a new chart, with the new axis
// label). From then on the render loop draws it directly, without React re-renders.
export function LivePlotView({ channel }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const unit = useAppStore((s) => s.channelUnits[channel])

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return

    // Canvas cannot read CSS variables, so the theme colors are read once here.
    const css = getComputedStyle(document.documentElement)
    const plot = new LivePlot(container, {
      color: css.getPropertyValue(`--${channel}`).trim(),
      axisColor: css.getPropertyValue('--muted').trim(),
      gridColor: css.getPropertyValue('--border').trim(),
      markerColor: css.getPropertyValue('--marker').trim(),
      symbolColor: css.getPropertyValue('--symbol').trim(),
      unit,
    })

    // Drag = back and forward in time (pauses a live display), wheel or pinch = zoom, double-click = back to live.
    // Both panels share the same window in the store, so a gesture on one moves the other too.
    const detachGestures = attachPlotGestures(plot.plotArea, {
      onDragStart: startDrag,
      onDrag: dragTo,
      onZoom: zoomAt,
      onDoubleClick: resumeDisplay,
    })

    const removeFrameCallback = addFrameCallback(() => {
      // getState() reads the store without subscribing, so this does not re-render anything.
      const { paused, windowSeconds, reviewOffsetS, showPqrst, showAo } = useAppStore.getState()
      plot.setSymbolsVisible(channel === 'ecg' ? showPqrst : showAo)
      // Pause freezes the display only: acquisition goes on in the ring buffers, while the plots show the copy made
      // at the pause, at the position the user scrolled to. Every panel reads the same flag and the same position in
      // the same frame, so they freeze and scroll together.
      const review = paused ? getReviewSnapshot() : null
      const channelBuffer =
        review === null ? getChannelBuffer(channel) : (review.channels.get(channel) ?? null)
      if (channelBuffer === null) return
      plot.setReviewMode(review !== null)

      // Every panel shows the same time window, so ECG and SCG line up in seconds (shared X axis).
      let windowStartS = 0
      let beats: readonly PqrstBeat[] = NO_BEATS
      let aoPoints: readonly WavePoint[] = NO_AO_POINTS
      if (review === null) {
        windowStartS = visibleWindowStart(getSessionEndSeconds(), windowSeconds)
        if (channel === 'ecg') beats = getEcgBeats()
        if (channel === 'scg') aoPoints = getScgAoPoints()
      } else {
        windowStartS = reviewWindowStart(review.endS, windowSeconds, reviewOffsetS, BUFFER_SECONDS)
        if (channel === 'ecg') beats = review.beats
        if (channel === 'scg') aoPoints = review.aoPoints
      }
      plot.draw(
        getSessionNumber(),
        channelBuffer.buffer,
        channelBuffer.fs,
        windowStartS,
        windowSeconds,
        getPlotMarkers(),
        getPlotMarkersVersion(),
        beats,
        aoPoints,
      )
    })

    return () => {
      detachGestures()
      removeFrameCallback()
      plot.destroy()
    }
  }, [channel, unit])

  return <div className="plot-area plot-live" ref={containerRef} data-testid={`plot-${channel}`} />
}
