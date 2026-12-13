// Parser for the CSV files written by Shimmer's software (a Shimmer3 ECG patch), as in the open Zenodo VHD dataset
// (Yang et al. 2021, https://zenodo.org/records/5279448). Format and supported files: docs/data-formats.md,
// "Shimmer CSV".
//
// Layout: an optional `"sep=,"` line (Excel's hint), a line of column names, a line of units, then one row per
// sample with a trailing delimiter. Column A is the time in ms. The signals are the ECG leads (mV) and the
// accelerometer axes (m/s², the SCG); status, gyroscope and the unused Vx-RL lead are not offered.
import type { SignalUnit } from '../core/units.ts'
import { columnLetter } from './lvm.ts'
import type { ParsedSignal, SignalColumn } from './parsedSignal.ts'
import { sampleRateFromTimes } from './sampleRate.ts'

// The header is in the first ~1 kB: only this much of a (up to 60 MB) file is split to read it.
const HEAD_CHARS = 8192
const SEP_LINE = /^"?sep=(.)"?$/ // e.g. "sep=," or "sep=<tab>"
// Unit of the time column. The dataset labels the Shimmer clock "Ticks", but its calibrated (_CAL) value is in ms
// too (checked: 3.90625 ms between samples = 1/256 Hz).
const TIME_UNITS = ['ms', 'Ticks']
// Units of the signal columns in the file, and the unit the app keeps them in. ECG leads are converted to volts
// like every other ECG of the app; the accelerometer stays in m/s² (there is no volt equivalent).
const SIGNAL_UNITS = new Map<string, { unit: SignalUnit; scale: number }>([
  ['mV', { unit: 'V', scale: 0.001 }],
  ['m/(s^2)', { unit: 'm/s2', scale: 1 }],
])
// ECG lead exported by the Shimmer but not connected in the dataset (constant value): never a useful signal.
const UNUSED_LEAD = 'Vx-RL'
// A time step longer than this many usual steps means samples were lost (e.g. over Bluetooth).
const GAP_FACTOR = 1.5

interface ShimmerHeader {
  delimiter: string
  names: string[]
  units: string[]
  firstDataLine: number // 0-based index of the first data row
}

/** True when the text starts like a Shimmer CSV (many columns and a units row), not like a "time,value" CSV. */
export function isShimmerCsv(text: string): boolean {
  return readHeader(text) !== null
}

/**
 * The ECG and accelerometer columns of a Shimmer CSV, read from its header only (the UI passes just the first
 * kilobytes of the file). Empty when the text is not a Shimmer CSV.
 */
export function listShimmerColumns(text: string): SignalColumn[] {
  const header = readHeader(text)
  return header === null ? [] : signalColumns(header)
}

/**
 * Reads one column. `column` is its spreadsheet letter (e.g. "G"): a Shimmer CSV always has several signals, so
 * there is no default. Lost samples (a gap in the time column) become NaN, so the time axis stays true.
 */
export function parseShimmerCsv(text: string, column: string | null): ParsedSignal {
  const header = readHeader(text)
  if (header === null) {
    throw new Error('Not a Shimmer CSV file: expected a line of column names and a line of units')
  }
  const chosen = chooseColumn(signalColumns(header), column)
  const { scale, unit } = SIGNAL_UNITS.get(header.units[chosen.index].trim())!
  const lines = text.split(/\r?\n/)

  // First pass: read the time (ms) and the value of every row, as written in the file.
  const times: number[] = []
  const values: number[] = []
  const lineNumbers: number[] = [] // for the error messages
  for (let i = header.firstDataLine; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '') continue
    const cells = line.split(header.delimiter)
    const time = toNumber(cells[0])
    const valueText = cells[chosen.index] ?? ''
    // An empty cell is a missing sample; any other text is an error rather than a guess.
    const value = valueText.trim() === '' ? NaN : toNumber(valueText)
    if (Number.isNaN(time) || (valueText.trim() !== '' && Number.isNaN(value))) {
      throw new Error(
        `Shimmer CSV line ${i + 1}: expected a time in column A and a number in column ${chosen.letter}, ` +
          `got "${line.slice(0, 120)}"`,
      )
    }
    times.push(time)
    values.push(value)
    lineNumbers.push(i + 1)
  }
  if (times.length < 2) {
    throw new Error(`Need at least 2 samples, found ${times.length}`)
  }

  // The usual step is the median one: gaps and a drifting clock do not move it.
  const step = medianStep(times)
  if (!(step > 0)) {
    // Shown as written in the file (e.g. "1.57356E+12"), so the user recognises it in Excel.
    const firstTimeText = lines[lineNumbers[0] - 1].split(header.delimiter)[0].trim()
    throw new Error(
      `The time column does not increase (most rows repeat the time of the row before, e.g. "${firstTimeText}"): ` +
        'Excel probably rounded it when the file was saved, so the sampling rate cannot be computed. ' +
        'This file is not supported.',
    )
  }
  let lost = 0
  for (let n = 1; n < times.length; n++) {
    const delta = times[n] - times[n - 1]
    if (!(delta > 0)) {
      throw new Error(
        `Shimmer CSV line ${lineNumbers[n]}: the time does not increase (${delta} ms)`,
      )
    }
    if (delta > GAP_FACTOR * step) lost += Math.round(delta / step) - 1
  }

  // fs over the whole recording, lost samples included: one step's time is rounded to 0.01 ms in some files
  // (1000 / 1.95 ms = 513 Hz instead of 512), the whole span is not.
  const fs = sampleRateFromTimes(
    times.length + lost,
    times[0] / 1000,
    times[times.length - 1] / 1000,
  )

  // Second pass: the position of every row on a regular clock at fs (the next sample, or after the lost ones),
  // then the samples, NaN where samples were lost. A gap is measured in samples of the final fs, not of the
  // (rounded) median step, so a long gap lands on the right sample.
  const positions = new Array<number>(times.length)
  positions[0] = 0
  for (let n = 1; n < times.length; n++) {
    const delta = times[n] - times[n - 1]
    positions[n] =
      positions[n - 1] + (delta > GAP_FACTOR * step ? Math.round((delta * fs) / 1000) : 1)
  }
  const samples = new Float32Array(positions[times.length - 1] + 1).fill(NaN)
  for (let n = 0; n < times.length; n++) samples[positions[n]] = values[n] * scale
  return { fs, unit, samples }
}

// Reads the "sep=" line (if any), the names and the units. Null when the text does not look like a Shimmer CSV.
function readHeader(text: string): ShimmerHeader | null {
  // Excel may add an invisible byte-order mark (BOM) at the start; Windows uses CRLF line endings.
  const lines = text.slice(0, HEAD_CHARS).replace(/^﻿/, '').split(/\r?\n/, 3)
  const sep = SEP_LINE.exec(lines[0] ?? '')
  const namesLine = sep === null ? 0 : 1
  const namesText = lines[namesLine]
  const unitsText = lines[namesLine + 1]
  if (namesText === undefined || unitsText === undefined) return null

  let delimiter = ','
  if (sep !== null) delimiter = sep[1]
  else if (namesText.includes('\t')) delimiter = '\t'
  const names = namesText.split(delimiter)
  const units = unitsText.split(delimiter)
  const namedColumns = names.filter((name) => name.trim() !== '').length
  if (namedColumns < 3 || !TIME_UNITS.includes(units[0].trim())) return null
  return { delimiter, names, units, firstDataLine: namesLine + 2 }
}

function signalColumns(header: ShimmerHeader): SignalColumn[] {
  const columns: SignalColumn[] = []
  header.names.forEach((name, index) => {
    const signalUnit = SIGNAL_UNITS.get(header.units[index]?.trim() ?? '')
    if (signalUnit === undefined || name.includes(UNUSED_LEAD)) return
    columns.push({
      letter: columnLetter(index),
      name: shortName(name),
      index,
      unit: signalUnit.unit,
    })
  })
  return columns
}

// "Shimmer_D0CD_ECG_LA-RA_24BIT_CAL" → "ECG LA-RA", "ECG_Accel_LN_Z_CAL" → "Accel Z". Other names stay as they are.
function shortName(name: string): string {
  const lead = /ECG_(LA-RA|LL-LA|LL-RA)_/.exec(name)
  if (lead !== null) return `ECG ${lead[1]}`
  const axis = /Accel_(?:\w+_)?([XYZ])_CAL$/.exec(name.trim())
  if (axis !== null) return `Accel ${axis[1]}`
  return name.trim()
}

function chooseColumn(columns: SignalColumn[], column: string | null): SignalColumn {
  const list = columns.map((c) => `${c.letter} ${c.name}`).join(', ')
  if (columns.length === 0)
    throw new Error('This Shimmer CSV file has no ECG or accelerometer column')
  if (column === null) {
    throw new Error(
      `This Shimmer CSV file has ${columns.length} signals (${list}): choose a column`,
    )
  }
  const chosen = columns.find((c) => c.letter === column)
  if (chosen === undefined) {
    throw new Error(`Column ${column} is not a signal of this Shimmer CSV file (signals: ${list})`)
  }
  return chosen
}

// The median time step (ms). A copy is sorted: Float64Array sorts numbers numerically.
function medianStep(times: number[]): number {
  const steps = new Float64Array(times.length - 1)
  for (let n = 1; n < times.length; n++) steps[n - 1] = times[n] - times[n - 1]
  steps.sort()
  return steps[Math.floor(steps.length / 2)]
}

// Number('') is 0, so empty cells must be rejected explicitly.
function toNumber(cell: string | undefined): number {
  if (cell === undefined || cell.trim() === '') return NaN
  return Number(cell)
}
