# Roadmap

Order requested by the supervisor: ECG first, then SCG, then both together. Status: `todo` / `wip` / `done`.

| #   | Milestone                          | Status | Done when                                                                                 |
| --- | ---------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| M0  | Scaffold                           | done   | GitHub Pages shows the app shell, CI green                                                |
| M1  | ECG live (replay)                  | done   | 24 s of file = 24 s on screen, smooth 60 fps, tests green, e2e smoke ok                   |
| M2  | SCG live                           | done   | SCG file scrolls like the ECG, parser tests green                                         |
| M3  | ECG + SCG together (paper Fig. 1F) | done   | synthetic R→AO delay read on the plot matches the configured one (±1 sample)              |
| M4  | Recording, markers, export         | done   | 5-min export re-read in Python with samples and markers at the right index                |
| M5  | BLE (BL653µ)                       | todo   | packetized-synthetic decoder tests green; with hardware: 10 min stable, < 1 % packet loss |

## M0 – Scaffold

- [x] Vite + React + TypeScript template, dependencies, npm scripts
- [x] `vite.config.ts` (`base: '/ecg-scg-monitor/'`, strip `dist/samples/local/`), Vitest and Playwright config
- [x] CLAUDE.md (root, `src/core`, `src/sources`, `src/plot`), skills, agents, hooks
- [x] Docs: architecture, data formats, BLE protocol draft, open questions, roadmap
- [x] `scripts/make-fixtures.mjs` + synthetic fixtures, `scripts/convert-xlsx.mjs`
- [x] Local recordings in `public/samples/local/` (git-ignored, neutral names)
- [x] App shell + e2e smoke test
- [x] CI (`ci.yml`) and Pages deploy (`deploy.yml`) workflows
- [x] Create the GitHub repo, push, enable Pages (Settings → Pages → Source: GitHub Actions)

## M1 – ECG live (replay)

- [x] `src/core`: `types.ts`, `time.ts`, `ringBuffer.ts` (+ tests, incl. wrap-around)
- [x] `src/io/lvm.ts` parser (+ tests on `tests/fixtures/ecg_synthetic.lvm`: 6,000 samples, fs 3000, `Samples` quirk)
- [x] `ReplaySource` with drift-compensated pacing and looping (+ fake-timer tests)
- [x] `src/plot`: uPlot panel, min/max decimation (+ tests), render loop, autoscale Y, mV axis
- [x] UI: recording picker (local samples or open file from disk), Start/Stop, Pause display, status badge, window 5/10 s
- [x] e2e: start replay of the synthetic file, canvas visible, status `running`
- [x] Screenshot + weekly update for the meeting

## M2 – SCG live

- [x] `src/io/csv.ts` + lazy `src/io/xlsx.ts` (+ tests on `scg_synthetic.csv`)
- [x] Generic channel panel component, SCG panel
- [x] Public synthetic SCG demo (`scg_synthetic_demo.csv`), "Open ECG file…" / "Open SCG file…", e2e

## M3 – ECG + SCG together

- [x] `SyntheticSource` (PQRST + SCG AO/AC, seeded, configurable HR, R→AO delay and fs per channel) + settings form
- [x] Dual replay (two non-simultaneous files started together, labeled "not simultaneous" in the UI)
- [x] Two stacked panels, shared X axis in seconds, synchronized pause
- [x] Cursor synchronized across the panels, with the time and value of the point under it
- [x] `tests/unit/alignment.test.ts`: R→AO read on the plotted points = configured ±1 sample (4 HR/delay/fs sets)
- [x] Multi-channel `.lvm` (column chosen by spreadsheet letter, in the manifest or from disk) + first simultaneous
      real recording (`ecg_subject02` = column B, `scg_subject02` = column D)

## M4 – Recording, markers, export

- [x] IndexedDB recorder (raw 1-s chunks, Record / Stop recording), saved-session list, delete
- [x] Marker button (preset labels + free text, only while recording), vertical lines on the plot
- [x] CSV export (one file per channel if fs differ, lossless values) + `scripts/check_export.py`
- [x] CSV export v2: readable header with local times and a column legend, `time_s` from 0 at Record, UTF-8 BOM
- [x] Markers v2: one button per type (presets + user-created types, remembered in the browser), free name field,
      list of the recording's markers, rename while recording and from the saved sessions
- [x] Excel export (`.xlsx`): Info, Markers and data sheets, bold frozen header, marker rows in yellow, split into
      sheets of whole minutes beyond Excel's row limit, lossless values (replaces the `;` CSV flavor)
- [x] `tests/unit/recordingPipeline.test.ts`, `xlsxExport.test.ts` + e2e (record → markers → rename → Excel and CSV
      export → delete)
- [x] 5-min exports (ECG 3000 + SCG 3000 Hz, ECG 500 + SCG 3000 Hz) re-read in Python: samples and markers OK

## Extra – PQRST markers on the ECG (requested)

Display only: nothing changes in recordings or exports.

- [x] `src/analysis/`: streaming QRS detector (simplified Pan–Tompkins) + P, Q, R, S, T search on the raw samples
      (+ tests on synthetic ECGs: every beat found, R ±1 sample, P/Q/S/T ±5 ms)
- [x] Dot + letter on each wave of the ECG panel, "Show PQRST" checkbox in the ECG panel header (works on a paused
      plot) + e2e
- [x] Checked on the local lab recordings (`ecg_subject01`, `ecg_subject02`)
- [ ] Q10: confirm that the QRS of the patch's ECG lead is positive

## Extra – AO peak on the SCG (requested)

Display only, and only when the session's ECG and SCG are simultaneous (the AO is searched after each R peak).

- [x] `src/analysis/`: `findAo` (highest raw SCG sample in [R + 40 ms, R + min(250 ms, 0.45 × RR)], 10 %-of-range
      prominence rule) + `AoTracker` fed with the R peaks of the `PqrstTracker` (+ tests: AO ±1 sample on synthetic
      SCGs, ECG and SCG at different fs)
- [x] Dot + "AO" on the SCG panel, "Show AO" checkbox in the SCG panel header (disabled without a simultaneous ECG) + e2e
- [x] Checked on the local simultaneous recording `ecg_scg_subject02` (AO ≈ 125 ms after R on ≈ 90 % of the beats)
- [ ] Q11: confirm that AO is a positive peak on the patch's SCG axis

## Extra – Open Zenodo VHD dataset (requested)

Shimmer CSVs of Yang et al. 2021 (https://zenodo.org/records/5279448), opened from disk. Format: `docs/data-formats.md`.

- [x] `src/io/shimmerCsv.ts`: 3 layouts, ECG leads mV → V, accelerometer kept in m/s², fs over the whole file, lost
      samples → NaN, Excel-rounded time column (UP-24…30) refused with a clear message (+ tests, synthetic fixture)
- [x] One unit per channel (`ChannelInfo.unit`: V or m/s²) through plot, recorder and exports (`scg_m_s2`)
- [x] Column picker for Shimmer CSVs (ECG leads for the ECG, accelerometer axes for the SCG)
- [x] QRS detector bridges NaN gaps up to 0.1 s (display only), so beats around the frequent short gaps stay marked
- [x] Checked in the running app on CP-01 and UP-01 (local copies in `public/samples/local/zenodo_vhd/`): real-time
      pacing, PQRST and AO symbols, m/s² axis, UP-24 error message, export checked with `scripts/check_export.py`;
      e2e test on the synthetic Shimmer fixture

## Extra – Paused review (requested)

While paused, scroll back and zoom in the last 30 s; the source and the recording keep running.

- [x] Copy of the ring buffers, beats and AO points at the pause (`src/state/review.ts`, `RingBuffer.copy()`): the
      paused samples are not overwritten while the source runs on
- [x] Gestures on the plots (`src/plot/plotGestures.ts`): drag to move in time (pauses a live display), wheel or
      pinch to zoom around the mouse, double-click for live; horizontal trackpad swipe; touch with `pan-y`
- [x] Zoom levels 0.5 … 30 s (`ZOOM_LEVELS_S`), shortcuts 2 / 5 / 10 / 30 s in the top bar; Y snaps in review
- [x] `ReviewBar` under the plots: overview of the last 30 s (markers, box on the visible window) and the Live / Paused
      line with "Back to live"; a click on the overview pauses there
- [x] Symbols only with ≥ 60 px per second of signal (`symbolsFit`), so they do not pile up at 30 s or on a phone
- [x] Faster `RingBuffer.copyRange` (no `%` per sample) and an off-screen cache of the overview trace (perf-auditor)
- [x] Unit tests (`reviewWindow` incl. zoom and drag math, `review`, `RingBuffer.copy` / `copyRange`, `snapYRange`,
      `symbolsFit`) + e2e (drag, wheel zoom, double-click, overview click); touch drag and pinch checked at 390 × 844

## M5 – BLE

- [ ] Protocol agreed with Arsh (`docs/ble-protocol.md` v1)
- [ ] `src/ble/CLAUDE.md`, skill `ble-protocol`, agent `ble-integration-reviewer`
- [ ] Decoder + test encoder + packetized synthetic mode
- [ ] `BleSource`: connect, notify, lost packets → NaN, reconnect, link-quality indicator
- [ ] Recorder: a long gap (BLE dropout) skips whole NaN chunks instead of writing them sample by sample, with a
      sanity limit on index jumps (like `RingBuffer.writeNaN`)
- [ ] Hardware test with the BL653µ dev kit
