// The strip under the plots: the last 30 s of one channel (ECG, or SCG when there is no ECG), the markers, and a box
// around the window the plots show. Clicking or dragging on it moves that window (src/ui/OverviewView.tsx).
// A plain canvas, no uPlot and no React: the shared render loop calls draw() like it does for LivePlot.
import type { RingBuffer } from '../core/ringBuffer.ts'
import { secondsToSampleIndex } from '../core/time.ts'
import { decimateMinMax } from './decimate.ts'
import type { PlotMarker } from './LivePlot.ts'
import { plotPointCount } from './plotPoints.ts'

// Live, the strip is redrawn when at least this much new signal arrived (≈ 10 times per second): it is a summary of
// 30 s, so redrawing it every frame would cost a full copy of the buffer for changes smaller than a pixel.
const LIVE_REDRAW_S = 0.1
const PADDING_PX = 4 // above and below the trace

export interface OverviewColors {
  marker: string
  windowBox: string // the box around the visible window
}

export class OverviewStrip {
  private readonly container: HTMLElement
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  // Off-screen copy of the trace and the markers. Moving the window box (scrolling while paused, zooming) only
  // pastes it back and draws the box, instead of copying and decimating 30 s of samples again.
  private readonly traceCanvas: HTMLCanvasElement
  private readonly traceCtx: CanvasRenderingContext2D
  private readonly resizeObserver: ResizeObserver
  private readonly colors: OverviewColors
  private widthPx = 0 // CSS pixels
  private heightPx = 0

  // Preallocated scratch arrays, recreated only when the span length (samples) or the width changes.
  private samples = new Float32Array(0)
  private xs = new Float64Array(0)
  private ys: (number | null)[] = []
  private buckets = 0

  // What the last frame showed: draw() does nothing when it would draw the same.
  private lastBuffer: RingBuffer | null = null
  private lastEndIndex = -1
  private lastWindowStartS = -1
  private lastWindowSeconds = -1
  private lastMarkersVersion = -1
  private needsRedraw = true

  constructor(container: HTMLElement, colors: OverviewColors) {
    this.container = container
    this.colors = colors
    this.canvas = document.createElement('canvas')
    const ctx = this.canvas.getContext('2d')
    if (ctx === null) throw new Error('Canvas 2D is not available')
    this.ctx = ctx
    this.traceCanvas = document.createElement('canvas') // never added to the page
    const traceCtx = this.traceCanvas.getContext('2d')
    if (traceCtx === null) throw new Error('Canvas 2D is not available')
    this.traceCtx = traceCtx
    container.appendChild(this.canvas)
    this.resize()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
  }

  /**
   * Draws `buffer` over [spanStartS, spanStartS + spanSeconds], the markers in that span and the box of the visible
   * window [windowStartS, windowStartS + windowSeconds]. `live`: the buffer is still being written (throttled
   * redraw); otherwise it is a paused copy or a stopped session, and only a moved window is redrawn.
   */
  draw(
    buffer: RingBuffer,
    fs: number,
    spanStartS: number,
    spanSeconds: number,
    windowStartS: number,
    windowSeconds: number,
    markers: readonly PlotMarker[],
    markersVersion: number,
    traceColor: string,
    live: boolean,
  ): void {
    const newSamples = buffer.endIndex - this.lastEndIndex
    let traceChanged =
      this.needsRedraw ||
      buffer !== this.lastBuffer || // new session, or the display was paused / resumed
      markersVersion !== this.lastMarkersVersion
    // Live, new samples redraw the trace at the throttled rate; a paused copy or a stopped session gets none.
    if (live) traceChanged ||= newSamples >= LIVE_REDRAW_S * fs
    else traceChanged ||= newSamples !== 0
    // Live, the box moves a little with every block: it follows at the trace's rate, except when zooming.
    const boxMoved = live
      ? windowSeconds !== this.lastWindowSeconds
      : windowStartS !== this.lastWindowStartS || windowSeconds !== this.lastWindowSeconds
    if (!traceChanged && !boxMoved) return

    this.needsRedraw = false
    this.lastBuffer = buffer
    // Only when the trace is redrawn: a zoom alone must not reset the count of samples the trace is missing.
    if (traceChanged) this.lastEndIndex = buffer.endIndex
    this.lastWindowStartS = windowStartS
    this.lastWindowSeconds = windowSeconds
    this.lastMarkersVersion = markersVersion

    if (this.widthPx === 0 || this.heightPx === 0) return
    if (traceChanged) {
      this.traceCtx.clearRect(0, 0, this.widthPx, this.heightPx)
      this.drawTrace(buffer, fs, spanStartS, spanSeconds, traceColor)
      this.drawMarkers(markers, spanStartS, spanSeconds)
    }
    // Both canvases have the same size in screen pixels: the copy is 1:1.
    this.ctx.clearRect(0, 0, this.widthPx, this.heightPx)
    this.ctx.drawImage(this.traceCanvas, 0, 0, this.widthPx, this.heightPx)
    this.drawWindowBox(windowStartS, windowSeconds, spanStartS, spanSeconds)
  }

  /** Empties the strip (no session yet). */
  clear(): void {
    if (this.lastBuffer === null && !this.needsRedraw) return
    this.ctx.clearRect(0, 0, this.widthPx, this.heightPx)
    this.lastBuffer = null
    this.needsRedraw = true
  }

  destroy(): void {
    this.resizeObserver.disconnect()
    this.canvas.remove()
  }

  private resize(): void {
    this.widthPx = this.container.clientWidth
    this.heightPx = this.container.clientHeight
    const ratio = window.devicePixelRatio || 1
    for (const canvas of [this.canvas, this.traceCanvas]) {
      canvas.width = Math.round(this.widthPx * ratio)
      canvas.height = Math.round(this.heightPx * ratio)
    }
    this.canvas.style.width = `${this.widthPx}px`
    this.canvas.style.height = `${this.heightPx}px`
    // Draw in CSS pixels; the canvases scale to the screen's pixels.
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.traceCtx.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.needsRedraw = true
  }

  // Min/max of the samples under each pixel (decimate.ts), like the plots, so the QRS peaks stay visible.
  private drawTrace(
    buffer: RingBuffer,
    fs: number,
    spanStartS: number,
    spanSeconds: number,
    traceColor: string,
  ): void {
    const spanSamples = Math.round(spanSeconds * fs)
    const buckets = Math.max(1, Math.round(this.widthPx))
    if (spanSamples !== this.samples.length || buckets !== this.buckets) {
      this.samples = new Float32Array(spanSamples)
      this.buckets = buckets
      const points = plotPointCount(spanSamples, buckets)
      this.xs = new Float64Array(points)
      this.ys = new Array<number | null>(points).fill(null)
    }
    const startIndex = secondsToSampleIndex(spanStartS, fs)
    buffer.copyRange(startIndex, this.samples) // not received yet (start of a session) or too old: NaN
    const count = decimateMinMax(this.samples, startIndex, fs, buckets, 1, this.xs, this.ys)

    let min = NaN
    let max = NaN
    for (let i = 0; i < count; i++) {
      const y = this.ys[i]
      if (y === null) continue
      if (!(y >= min)) min = y // also true when min is still NaN
      if (!(y <= max)) max = y
    }
    if (Number.isNaN(min)) return // nothing received yet
    const span = max - min || 1 // a flat line is drawn in the middle
    const plotHeight = this.heightPx - 2 * PADDING_PX

    const ctx = this.traceCtx
    ctx.strokeStyle = traceColor
    ctx.globalAlpha = 0.7
    ctx.lineWidth = 1
    ctx.beginPath()
    let penDown = false // false after a gap (NaN): the next point starts a new line
    for (let i = 0; i < count; i++) {
      const y = this.ys[i]
      if (y === null) {
        penDown = false
        continue
      }
      const px = ((this.xs[i] - spanStartS) / spanSeconds) * this.widthPx
      const py = PADDING_PX + (1 - (y - min) / span) * plotHeight
      if (penDown) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
      penDown = true
    }
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  private drawMarkers(
    markers: readonly PlotMarker[],
    spanStartS: number,
    spanSeconds: number,
  ): void {
    const ctx = this.traceCtx
    ctx.strokeStyle = this.colors.marker
    ctx.lineWidth = 2
    ctx.beginPath()
    for (const marker of markers) {
      if (marker.timeS < spanStartS || marker.timeS > spanStartS + spanSeconds) continue
      const x = Math.round(((marker.timeS - spanStartS) / spanSeconds) * this.widthPx)
      ctx.moveTo(x, 0)
      ctx.lineTo(x, this.heightPx)
    }
    ctx.stroke()
  }

  private drawWindowBox(
    windowStartS: number,
    windowSeconds: number,
    spanStartS: number,
    spanSeconds: number,
  ): void {
    const left = ((windowStartS - spanStartS) / spanSeconds) * this.widthPx
    const width = (windowSeconds / spanSeconds) * this.widthPx
    const ctx = this.ctx
    ctx.fillStyle = this.colors.windowBox
    ctx.globalAlpha = 0.14
    ctx.fillRect(left, 0, width, this.heightPx)
    ctx.globalAlpha = 1
    ctx.strokeStyle = this.colors.windowBox
    ctx.lineWidth = 1.5
    // Inside the strip, so the box stays visible when it touches an edge.
    ctx.strokeRect(
      Math.max(left, 0.75),
      0.75,
      Math.min(width, this.widthPx - 1.5),
      this.heightPx - 1.5,
    )
  }
}
