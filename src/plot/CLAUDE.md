# src/plot – real-time plotting

Performance is the main risk of this app: 2 channels × 3000 Hz × 10 s window = 60,000 samples per frame,
180,000 with the 30 s window (all copied and decimated to 2 points per pixel).

## Rules

- Samples **never go through React state**. React mounts the plot once; one `requestAnimationFrame` loop
  reads the ring buffers and calls `uplot.setData()` directly.
- **Min/max decimation per pixel**: for each horizontal pixel keep the min and max of the samples it covers
  (2 points per pixel). This keeps the QRS peaks visible, unlike plain downsampling.
- **No allocations per frame**: preallocate the arrays passed to uPlot and the scratch buffers, and reuse them.
- X axis = seconds (`sampleIndex / fs`), Y axis = mV (volts × 1000, display only).
- **Shared X window:** every panel shows the same `[start, start + W]` in seconds (`visibleWindowStart` in
  `plotPoints.ts`, from the newest instant of the session). Never compute the window from one channel's own index.
- What a panel draws is computed by the pure `computePlotPoints` (`plotPoints.ts`), also used by
  `tests/unit/alignment.test.ts`: keep the drawing logic there, not inside `LivePlot`, so the test checks what is drawn.
- The uPlot cursor is synced across panels (same `cursor.sync.key`); uPlot's drag-to-zoom and double-click reset stay
  off, because `draw()` sets the X range every frame. The readout is written to the DOM only when its text changes.
- **Gestures** (`plotGestures.ts`, on `LivePlot.plotArea`): drag = move in time (pauses a live display), wheel or
  pinch = zoom by one of `ZOOM_LEVELS_S`, double-click = back to live. They only change the window in the store
  (`src/state/review.ts`); the render loop draws it. Fixed zoom levels, so `LivePlot` reallocates its scratch arrays
  only when the level changes, never while dragging.
- **P, Q, R, S, T symbols** (ECG panel only) are drawn by a uPlot `draw` hook from the session's beats
  (`getEcgBeats()`, detected in `src/analysis/`): a dot on the wave's sample + its letter. Toggling them calls
  `redraw(false)`, so it works while paused; a paused plot draws the beats copied at the pause.
- **AO symbols** (SCG panel only) work the same way, from `getScgAoPoints()`: a dot on the AO sample + "AO" above it.
  Each panel has one kind of symbol, shown or hidden with `setSymbolsVisible()` (CSS color `--symbol`).
- Symbols are drawn only with ≥ 60 px per second of signal (`symbolsFit` in `plotPoints.ts`), so they vanish at
  30 s on a laptop or 10 s on a phone instead of piling up.
- Y axis autoscales on the visible window (min/max with ~10 % padding, smoothed so it does not jump each frame).
  In the paused review it snaps at once (`snapYRange`): nothing moves, so there is nothing to smooth.
- **Paused review:** acquisition continues, and the panels draw from the copy taken at the pause
  (`src/state/review.ts`: ring buffers, beats and AO points), at `reviewWindowStart()` (`reviewWindow.ts`).
  `draw()` returns early when nothing changed, so a paused frame stays still. The autoscale is reset when the
  session number changes (`getSessionNumber()`), not when the buffer object changes (the copy is a new object).
- **Overview strip** (`OverviewStrip.ts`): a plain canvas of the last 30 s with the markers and the visible window.
  Preallocated scratch arrays; live it redraws ~10×/s (≥ 0.1 s of new samples). The trace and markers are kept in
  an off-screen canvas, so moving or resizing the box (scrolling, zooming) only pastes it back and draws the box.
- Target: steady 60 fps on a mid-range laptop and Android phone. Ask the `perf-auditor` agent after changes here.
