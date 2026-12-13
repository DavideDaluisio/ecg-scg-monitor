// Mouse, trackpad and touch gestures on a plot: drag to move back and forward in time, wheel or pinch to zoom,
// double-click to go back to live. No React and no app state here: the handlers (src/ui/LivePlotView.tsx) decide
// what each gesture does (src/state/review.ts). These run on user events only, never in the render loop.

export interface PlotGestureHandlers {
  /** A drag starts (the pointer moved past the threshold, or a horizontal trackpad swipe began). */
  onDragStart: () => void
  /** Total horizontal move since the drag started, in plot widths (to the right = positive). */
  onDrag: (dragFraction: number) => void
  /** Zoom by `steps` levels (negative = in) around `fraction` across the plot (0 = left edge, 1 = right edge). */
  onZoom: (steps: number, fraction: number) => void
  onDoubleClick: () => void
}

// A press that moves less than this is a click: it must not pause the display.
const DRAG_THRESHOLD_PX = 3
// Chrome sends ~100 px of wheel delta per notch of a mouse wheel; a trackpad sends many small deltas that add up.
const WHEEL_PX_PER_STEP = 100
// A trackpad pinch arrives as a wheel event with ctrlKey and smaller deltas.
const PINCH_WHEEL_PX_PER_STEP = 25
// Wheel deltas in lines or pages (Firefox) converted to pixels.
const WHEEL_LINE_PX = 40
const WHEEL_PAGE_PX = 800
// A horizontal trackpad swipe that pauses longer than this starts a new drag.
const SWIPE_GAP_MS = 200
// Two fingers moving apart (or together) by this factor = one zoom step.
const PINCH_RATIO_PER_STEP = 1.25

/** Listens for the gestures on `element` (the plot area). Returns the function that removes the listeners. */
export function attachPlotGestures(
  element: HTMLElement,
  handlers: PlotGestureHandlers,
): () => void {
  // Pointers pressed on the plot (a mouse: one; touch: one per finger) and where they are now.
  const pointers = new Map<number, { x: number; y: number }>()
  let dragStartX = 0
  let dragging = false
  let pinchStartDistance = 0
  let pinchSteps = 0 // zoom steps already sent during this pinch
  let wheelDelta = 0 // vertical wheel delta not yet turned into a zoom step
  let swipeDelta = 0 // horizontal wheel delta since the current swipe started
  let lastSwipeTime = -Infinity

  function plotWidth(): number {
    return element.getBoundingClientRect().width || 1
  }

  function fractionAt(clientX: number): number {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0) return 0.5
    return Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1)
  }

  function endDrag(): void {
    dragging = false
    element.classList.remove('dragging')
  }

  // Distance between the two pointers of a pinch, and the point halfway between them.
  function pinchGeometry(): { distance: number; middleX: number } {
    let first: { x: number; y: number } | null = null
    let second: { x: number; y: number } | null = null
    for (const pointer of pointers.values()) {
      if (first === null) first = pointer
      else if (second === null) second = pointer
    }
    if (first === null || second === null) return { distance: 0, middleX: 0 }
    return {
      distance: Math.hypot(first.x - second.x, first.y - second.y),
      middleX: (first.x + second.x) / 2,
    }
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return // left button only
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    element.setPointerCapture(event.pointerId) // keep getting moves when the pointer leaves the plot
    if (pointers.size === 1) {
      dragStartX = event.clientX
      dragging = false
    } else if (pointers.size === 2) {
      // A second finger: the drag becomes a pinch.
      endDrag()
      pinchStartDistance = pinchGeometry().distance
      pinchSteps = 0
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const pointer = pointers.get(event.pointerId)
    if (pointer === undefined) return // a mouse moving without a button pressed
    pointer.x = event.clientX
    pointer.y = event.clientY

    if (pointers.size === 2) {
      const { distance, middleX } = pinchGeometry()
      if (pinchStartDistance <= 0 || distance <= 0) return
      // Fingers apart = zoom in = a shorter window = negative steps.
      const steps = -Math.trunc(
        Math.log(distance / pinchStartDistance) / Math.log(PINCH_RATIO_PER_STEP),
      )
      if (steps !== pinchSteps) {
        handlers.onZoom(steps - pinchSteps, fractionAt(middleX))
        pinchSteps = steps
      }
      return
    }
    if (pointers.size !== 1) return

    const dx = event.clientX - dragStartX
    if (!dragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX) return
      dragging = true
      element.classList.add('dragging')
      handlers.onDragStart()
    }
    handlers.onDrag(dx / plotWidth())
  }

  function onPointerUp(event: PointerEvent): void {
    if (!pointers.delete(event.pointerId)) return
    if (pointers.size === 0) {
      endDrag()
    } else if (pointers.size === 1) {
      // One finger of a pinch left: a drag with the other one starts from where it is now, without a jump.
      for (const pointer of pointers.values()) dragStartX = pointer.x
      endDrag()
    }
  }

  function onWheel(event: WheelEvent): void {
    // Over the plot the wheel zooms (or moves in time) instead of scrolling the page.
    event.preventDefault()
    let scale = 1
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) scale = WHEEL_LINE_PX
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) scale = WHEEL_PAGE_PX
    const dx = event.deltaX * scale
    const dy = event.deltaY * scale

    if (Math.abs(dx) > Math.abs(dy)) {
      // Horizontal trackpad swipe (or Shift + wheel): moves in time like a drag. Scrolling to the right shows newer
      // samples, the opposite of dragging the plot to the right.
      if (event.timeStamp - lastSwipeTime > SWIPE_GAP_MS) {
        swipeDelta = 0
        handlers.onDragStart()
      }
      lastSwipeTime = event.timeStamp
      swipeDelta += dx
      handlers.onDrag(-swipeDelta / plotWidth())
      return
    }

    wheelDelta += dy
    const pxPerStep = event.ctrlKey ? PINCH_WHEEL_PX_PER_STEP : WHEEL_PX_PER_STEP
    const steps = Math.trunc(wheelDelta / pxPerStep)
    if (steps === 0) return
    wheelDelta -= steps * pxPerStep
    // Wheel down (positive) = zoom out = a longer window.
    handlers.onZoom(steps, fractionAt(event.clientX))
  }

  function onDoubleClick(): void {
    handlers.onDoubleClick()
  }

  element.addEventListener('pointerdown', onPointerDown)
  element.addEventListener('pointermove', onPointerMove)
  element.addEventListener('pointerup', onPointerUp)
  element.addEventListener('pointercancel', onPointerUp) // e.g. the phone took the touch to scroll the page
  element.addEventListener('wheel', onWheel, { passive: false }) // passive: false, or preventDefault is ignored
  element.addEventListener('dblclick', onDoubleClick)

  return () => {
    element.removeEventListener('pointerdown', onPointerDown)
    element.removeEventListener('pointermove', onPointerMove)
    element.removeEventListener('pointerup', onPointerUp)
    element.removeEventListener('pointercancel', onPointerUp)
    element.removeEventListener('wheel', onWheel)
    element.removeEventListener('dblclick', onDoubleClick)
    element.classList.remove('dragging')
  }
}
