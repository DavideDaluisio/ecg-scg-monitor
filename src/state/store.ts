// UI state (zustand). Samples never go through here: they flow source → ring buffer → plot (src/state/session.ts).
import { create } from 'zustand'
import type { ChannelId, SourceStatus } from '../core/types.ts'
import type { SignalUnit } from '../core/units.ts'
import type { SignalColumn } from '../io/parsedSignal.ts'
import { areSimultaneous, type RecordingEntry } from '../io/manifest.ts'
import { addCustomMarkerType, removeCustomMarkerType } from '../recording/markers.ts'
import type { SavedSession } from '../recording/types.ts'
import { loadCustomMarkerTypes, saveCustomMarkerTypes } from './customMarkerTypes.ts'

/** Length (s) of the visible window: one of ZOOM_LEVELS_S. */
export type WindowSeconds = number
/**
 * The zoom levels of the mouse wheel and the pinch on the plots, from 0.5 s (one QRS fills the plot) to 30 s
 * (everything the ring buffers hold). One step changes the window by 2× at most. Fixed levels, not a continuous
 * zoom: the plots reallocate their scratch arrays only when the level changes, never while dragging.
 */
export const ZOOM_LEVELS_S: readonly WindowSeconds[] = [0.5, 1, 2, 3, 5, 7, 10, 15, 20, 30]
/** The shortcuts of the top bar (all of them are zoom levels). */
export const WINDOW_CHOICES: readonly WindowSeconds[] = [2, 5, 10, 30]

/** Where the samples come from: recorded files (one per channel) or the synthetic generator. */
export type SourceKind = 'replay' | 'synthetic'

/** Value of a channel's recording picker when the user opened a file from disk for that channel. */
export const DISK_FILE = 'disk-file'
/** Value of a channel's recording picker when that channel plays nothing. */
export const NO_RECORDING = ''

const CHANNELS: ChannelId[] = ['ecg', 'scg']

/** Settings of the synthetic source, as typed in the form (the delay in ms, like on the plot). */
export interface SyntheticSettings {
  heartRateBpm: number
  rToAoMs: number
  ecgFs: number
  scgFs: number
  noise: boolean
}

/** What one channel replays: a recording listed in a manifest or a file opened from disk. */
export type ReplayInput =
  | { kind: 'entry'; channel: ChannelId; entry: RecordingEntry }
  | { kind: 'file'; channel: ChannelId; file: File; column: string | null }

/** A marker as listed in the UI (recording in progress or saved session). */
export interface MarkerRow {
  label: string
  sampleIndex: number // on the reference channel, the number in the export
  timeS: number // seconds since Record: the "Time (s)" / "time_s" of the export
}

interface AppState {
  recordings: RecordingEntry[]
  sourceKind: SourceKind
  // Per channel: a RecordingEntry id, DISK_FILE or NO_RECORDING.
  replayChoices: Record<ChannelId, string>
  // The last file opened from disk for each channel (by the "Open ECG/SCG file…" button).
  diskFiles: Record<ChannelId, File | null>
  // Signal columns of that file when it is a multi-channel .lvm (empty otherwise), and the one chosen (a letter,
  // null until the user picks one: there is no guessed default).
  diskColumns: Record<ChannelId, SignalColumn[]>
  diskColumnChoices: Record<ChannelId, string | null>
  syntheticSettings: SyntheticSettings
  status: SourceStatus
  sourceInfo: string // e.g. "ecg_subject01 · 3000 Hz · 72,000 samples (24.0 s)"
  // Channels of the current or last session: their panels show a plot. Kept after Stop, so the last frame stays.
  sessionChannels: ChannelId[]
  // Unit of each channel's samples in that session (the panel title and the plot axis depend on it).
  channelUnits: Record<ChannelId, SignalUnit>
  // True when the session plays an ECG and an SCG file that were not recorded at the same time.
  notSimultaneous: boolean
  // Display only: acquisition and recording keep running. While paused the plots show a copy of the ring buffers
  // (src/state/review.ts), and the user can scroll back through it.
  paused: boolean
  reviewEndS: number // end (s) of the data in that copy; 0 while live
  reviewOffsetS: number // seconds between the right edge of the visible window and reviewEndS; 0 = latest
  windowSeconds: WindowSeconds
  showPqrst: boolean // the P, Q, R, S, T symbols on the ECG panel (display only)
  showAo: boolean // the AO symbols on the SCG panel (display only)
  // Name of the saved session being recorded, null when not recording.
  recordingName: string | null
  // Markers of the recording in progress, in the order they were added (empty when not recording).
  recordingMarkers: MarkerRow[]
  // Marker types created by the user, shown as buttons after the presets (remembered in this browser).
  customMarkerTypes: string[]
  savedSessions: SavedSession[] // newest first
  storageError: string // recording, export or delete failed

  setRecordings: (recordings: RecordingEntry[]) => void
  setSourceKind: (kind: SourceKind) => void
  setReplayChoice: (channel: ChannelId, choice: string) => void
  setDiskFile: (channel: ChannelId, file: File, columns: SignalColumn[]) => void
  setDiskColumnChoice: (channel: ChannelId, column: string | null) => void
  setSyntheticSettings: (changes: Partial<SyntheticSettings>) => void
  setStatus: (status: SourceStatus) => void
  setSourceInfo: (info: string) => void
  setSessionChannels: (channels: ChannelId[]) => void
  setChannelUnits: (units: Record<ChannelId, SignalUnit>) => void
  setNotSimultaneous: (notSimultaneous: boolean) => void
  // Pauses (with the end of the copied data) or resumes the display; both start again at the latest window.
  setReview: (paused: boolean, endS: number) => void
  setReviewOffsetS: (offsetS: number) => void
  setWindowSeconds: (seconds: WindowSeconds) => void
  setShowPqrst: (show: boolean) => void
  setShowAo: (show: boolean) => void
  setRecordingName: (name: string | null) => void
  setRecordingMarkers: (markers: MarkerRow[]) => void
  addCustomMarkerType: (label: string) => void
  removeCustomMarkerType: (label: string) => void
  setSavedSessions: (sessions: SavedSession[]) => void
  setStorageError: (message: string) => void
}

export const useAppStore = create<AppState>()((set) => ({
  recordings: [],
  sourceKind: 'replay',
  replayChoices: { ecg: NO_RECORDING, scg: NO_RECORDING },
  diskFiles: { ecg: null, scg: null },
  diskColumns: { ecg: [], scg: [] },
  diskColumnChoices: { ecg: null, scg: null },
  syntheticSettings: { heartRateBpm: 72, rToAoMs: 80, ecgFs: 3000, scgFs: 3000, noise: false },
  status: { state: 'idle' },
  sourceInfo: '',
  sessionChannels: [],
  channelUnits: { ecg: 'V', scg: 'V' },
  notSimultaneous: false,
  paused: false,
  reviewEndS: 0,
  reviewOffsetS: 0,
  windowSeconds: 10,
  showPqrst: true,
  showAo: true,
  recordingName: null,
  recordingMarkers: [],
  customMarkerTypes: loadCustomMarkerTypes(),
  savedSessions: [],
  storageError: '',

  setRecordings: (recordings) =>
    set((state) => ({
      recordings,
      replayChoices: {
        ecg: keepOrDefaultChoice(state.replayChoices.ecg, 'ecg', recordings),
        scg: keepOrDefaultChoice(state.replayChoices.scg, 'scg', recordings),
      },
    })),
  setSourceKind: (sourceKind) => set({ sourceKind }),
  setReplayChoice: (channel, choice) =>
    set((state) => ({ replayChoices: { ...state.replayChoices, [channel]: choice } })),
  setDiskFile: (channel, file, columns) =>
    set((state) => ({
      diskFiles: { ...state.diskFiles, [channel]: file },
      diskColumns: { ...state.diskColumns, [channel]: columns },
      diskColumnChoices: { ...state.diskColumnChoices, [channel]: null }, // a new file: choose again
      replayChoices: { ...state.replayChoices, [channel]: DISK_FILE },
    })),
  setDiskColumnChoice: (channel, column) =>
    set((state) => ({ diskColumnChoices: { ...state.diskColumnChoices, [channel]: column } })),
  setSyntheticSettings: (changes) =>
    set((state) => ({ syntheticSettings: { ...state.syntheticSettings, ...changes } })),
  setStatus: (status) => set({ status }),
  setSourceInfo: (sourceInfo) => set({ sourceInfo }),
  setSessionChannels: (sessionChannels) => set({ sessionChannels }),
  setChannelUnits: (channelUnits) => set({ channelUnits }),
  setNotSimultaneous: (notSimultaneous) => set({ notSimultaneous }),
  setReview: (paused, endS) => set({ paused, reviewEndS: paused ? endS : 0, reviewOffsetS: 0 }),
  setReviewOffsetS: (reviewOffsetS) => set({ reviewOffsetS }),
  setWindowSeconds: (windowSeconds) => set({ windowSeconds }),
  setShowPqrst: (showPqrst) => set({ showPqrst }),
  setShowAo: (showAo) => set({ showAo }),
  setRecordingName: (recordingName) => set({ recordingName }),
  setRecordingMarkers: (recordingMarkers) => set({ recordingMarkers }),
  addCustomMarkerType: (label) =>
    set((state) => {
      const customMarkerTypes = addCustomMarkerType(state.customMarkerTypes, label)
      saveCustomMarkerTypes(customMarkerTypes)
      return { customMarkerTypes }
    }),
  removeCustomMarkerType: (label) =>
    set((state) => {
      const customMarkerTypes = removeCustomMarkerType(state.customMarkerTypes, label)
      saveCustomMarkerTypes(customMarkerTypes)
      return { customMarkerTypes }
    }),
  setSavedSessions: (savedSessions) => set({ savedSessions }),
  setStorageError: (storageError) => set({ storageError }),
}))

// Keeps a channel's choice if it still exists, otherwise picks the first recording of that channel (or none).
// So by default the first ECG and the first SCG recording play together.
function keepOrDefaultChoice(
  choice: string,
  channel: ChannelId,
  recordings: RecordingEntry[],
): string {
  if (choice === DISK_FILE) return choice
  if (recordings.some((r) => r.id === choice && r.channel === channel)) return choice
  return recordings.find((r) => r.channel === channel)?.id ?? NO_RECORDING
}

/** The channels to replay, from the pickers. Empty when every channel is set to "None". */
export function getReplayInputs(
  state: Pick<AppState, 'recordings' | 'replayChoices' | 'diskFiles' | 'diskColumnChoices'>,
): ReplayInput[] {
  const inputs: ReplayInput[] = []
  for (const channel of CHANNELS) {
    const choice = state.replayChoices[channel]
    const file = state.diskFiles[channel]
    if (choice === DISK_FILE) {
      const column = state.diskColumnChoices[channel]
      if (file !== null) inputs.push({ kind: 'file', channel, file, column })
      continue
    }
    const entry = state.recordings.find((r) => r.id === choice && r.channel === channel)
    if (entry) inputs.push({ kind: 'entry', channel, entry })
  }
  return inputs
}

// Two manifest recordings are simultaneous only if the manifest says so. Two files from disk are only when they
// are two columns of the same multi-channel file; otherwise nothing tells us when a file was recorded.
export function areReplayInputsSimultaneous(inputs: ReplayInput[]): boolean {
  const [a, b] = inputs
  if (a === undefined || b === undefined) return true // fewer than two channels: nothing to compare
  if (a.kind === 'entry' && b.kind === 'entry') return areSimultaneous(a.entry, b.entry)
  if (a.kind === 'file' && b.kind === 'file') {
    return isSameFile(a.file, b.file) && a.column !== b.column
  }
  return false
}

// The two "Open … file" buttons give two different File objects for the same file on disk.
function isSameFile(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
}
