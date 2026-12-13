// The Shimmer CSV parser on synthetic files with the layouts of the Zenodo VHD dataset (docs/data-formats.md).
// The fixture (made by scripts/make-fixtures.mjs) has the CP-xx layout; the other layouts are built inline.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseRecording } from '../../src/io/parseRecording.ts'
import { isShimmerCsv, listShimmerColumns, parseShimmerCsv } from '../../src/io/shimmerCsv.ts'

const fixture = readFileSync(
  new URL('../fixtures/ecg_scg_synthetic_shimmer.csv', import.meta.url),
  'utf8',
)
const FIXTURE_LOST = [500, 501] // rows left out by make-fixtures.mjs

interface InlineOptions {
  sepLine?: boolean // the Excel "sep=" line (default true)
  delimiter?: string // default ","
  times: (number | string)[] // ms, as written in the file
  ecgMv?: (number | string)[] // default 1, 2, 3, …
}

// A small Shimmer CSV with the UP-xx column names: time, Accel Z (m/s²), ECG LA-RA (mV), and the trailing delimiter.
function inlineCsv({ sepLine = true, delimiter = ',', times, ecgMv }: InlineOptions): string {
  const row = (cells: (number | string)[]) => cells.join(delimiter) + delimiter
  const lines = [
    row(['ECG_TimestampSync_Unix_CAL', 'ECG_Accel_LN_Z_CAL', 'ECG_ECG_LA-RA_24BIT_CAL']),
    row(['ms', 'm/(s^2)', 'mV']),
    ...times.map((time, i) => row([time, 9.75, ecgMv?.[i] ?? i + 1])),
  ]
  if (sepLine) lines.unshift(`"sep=${delimiter}"`)
  return lines.join('\n') + '\n'
}

// Times (ms) of `count` samples at `fs`, from an arbitrary Unix start.
function times(count: number, fs: number, decimals = 6): number[] {
  return Array.from({ length: count }, (_, i) =>
    Number((1522850550473.21 + (i * 1000) / fs).toFixed(decimals)),
  )
}

describe('isShimmerCsv', () => {
  it('recognises the three layouts of the dataset', () => {
    expect(isShimmerCsv(fixture)).toBe(true)
    expect(isShimmerCsv(inlineCsv({ delimiter: '\t', times: times(3, 256) }))).toBe(true)
    expect(isShimmerCsv(inlineCsv({ sepLine: false, times: times(3, 256) }))).toBe(true)
  })

  it('does not take a "time,value" CSV or an .lvm file for a Shimmer CSV', () => {
    expect(isShimmerCsv('time_s,scg_V\n0,1\n0.001,2\n')).toBe(false)
    expect(isShimmerCsv('LabVIEW Measurement\t\nWriter_Version\t2\n')).toBe(false)
    expect(isShimmerCsv('')).toBe(false)
  })
})

describe('listShimmerColumns', () => {
  it('lists the accelerometer axes and the ECG leads, with short names and units', () => {
    expect(listShimmerColumns(fixture)).toEqual([
      { letter: 'B', name: 'Accel X', index: 1, unit: 'm/s2' },
      { letter: 'C', name: 'Accel Y', index: 2, unit: 'm/s2' },
      { letter: 'D', name: 'Accel Z', index: 3, unit: 'm/s2' },
      { letter: 'G', name: 'ECG LA-RA', index: 6, unit: 'V' },
      { letter: 'H', name: 'ECG LL-LA', index: 7, unit: 'V' },
      { letter: 'I', name: 'ECG LL-RA', index: 8, unit: 'V' },
    ]) // not the time (A), the status (E, F), the unused Vx-RL lead (J) or the gyroscope (K–M)
  })

  it('needs only the start of the file (the UI reads 64 kB)', () => {
    expect(listShimmerColumns(fixture.slice(0, 2000))).toHaveLength(6)
  })

  it('is empty for other files', () => {
    expect(listShimmerColumns('time_s,scg_V\n0,1\n')).toEqual([])
  })
})

describe('parseShimmerCsv on the fixture (CP-xx layout)', () => {
  it('reads an ECG lead in volts at 256 Hz, with NaN where samples were lost', () => {
    const { fs, unit, samples } = parseShimmerCsv(fixture, 'G')
    expect(fs).toBe(256)
    expect(unit).toBe('V')
    expect(samples).toHaveLength(1024) // 1022 rows + 2 lost samples
    expect(samples[0]).toBeCloseTo(0.000200050319, 9) // 0.200050319 mV
    for (let i = 0; i < samples.length; i++) {
      expect(Number.isNaN(samples[i])).toBe(FIXTURE_LOST.includes(i))
    }
  })

  it('reads an accelerometer axis in m/s², exactly as in the file', () => {
    const { fs, unit, samples } = parseShimmerCsv(fixture, 'D')
    expect(fs).toBe(256)
    expect(unit).toBe('m/s2')
    expect(samples[0]).toBe(Math.fround(9.81))
    expect(Number.isNaN(samples[500])).toBe(true)
  })

  it('needs a column, and only a signal column', () => {
    expect(() => parseShimmerCsv(fixture, null)).toThrow(/6 signals .*: choose a column/)
    expect(() => parseShimmerCsv(fixture, 'J')).toThrow('Column J is not a signal')
    expect(() => parseShimmerCsv(fixture, 'A')).toThrow('Column A is not a signal')
  })
})

describe('parseShimmerCsv on the other layouts', () => {
  it('reads a tab-separated file whose clock drifts and is rounded to 0.01 ms (UP-01…21)', () => {
    // 3.9099 ms per sample instead of 3.90625: the computer clock of the Unix timestamps runs slightly fast.
    const drifting = times(2000, 255.76, 2)
    const { fs, samples } = parseShimmerCsv(inlineCsv({ delimiter: '\t', times: drifting }), 'C')
    expect(fs).toBe(256)
    expect(samples).toHaveLength(2000) // no gap invented by the drift
    expect(samples[1]).toBeCloseTo(0.002, 9) // 2 mV
  })

  it('computes 512 Hz, not 513, when each step is rounded to 1.95 or 1.96 ms (UP-22, UP-23)', () => {
    const { fs } = parseShimmerCsv(inlineCsv({ times: times(5000, 512, 2) }), 'B')
    expect(fs).toBe(512)
  })

  it('refuses a time column rounded by Excel (UP-24…30)', () => {
    const rounded = Array.from({ length: 50 }, () => '1.57356E+12')
    expect(() => parseShimmerCsv(inlineCsv({ sepLine: false, times: rounded }), 'C')).toThrow(
      /does not increase .*e\.g\. "1\.57356E\+12".*Excel .*not supported/,
    )
  })

  it('puts the samples after a long gap at the right time (1 s lost at 256 Hz)', () => {
    const before = times(1000, 256)
    // The first row after the gap is sample 1256: 1000 rows + 256 lost samples.
    const after = times(1000, 256).map((t) => t + (1256 * 1000) / 256)
    const { samples } = parseShimmerCsv(inlineCsv({ times: [...before, ...after] }), 'C')
    expect(samples).toHaveLength(2256) // 2000 rows + 256 lost samples
    expect(samples[999]).toBeCloseTo(1, 9) // last row before the gap (1000 mV)
    expect(samples.slice(1000, 1256).every(Number.isNaN)).toBe(true)
    expect(samples[1256]).toBeCloseTo(1.001, 6) // first row after the gap (1001 mV)
  })

  it('reads an empty cell as a missing sample but refuses text', () => {
    const ecgMv = [1, '', 3]
    const { samples } = parseShimmerCsv(inlineCsv({ times: times(3, 256), ecgMv }), 'C')
    expect(Number.isNaN(samples[1])).toBe(true)
    expect(() =>
      parseShimmerCsv(inlineCsv({ times: times(3, 256), ecgMv: [1, 'lead off', 3] }), 'C'),
    ).toThrow(/line 5: expected a time in column A and a number in column C/)
  })

  it('refuses a time that goes back', () => {
    const backwards = [1000, 1003.9, 1002, 1007.8]
    expect(() => parseShimmerCsv(inlineCsv({ times: backwards }), 'C')).toThrow(
      'line 6: the time does not increase',
    )
  })

  it('ignores a byte-order mark and Windows line endings', () => {
    const text = '﻿' + inlineCsv({ times: times(10, 256) }).replaceAll('\n', '\r\n')
    const { fs, samples } = parseShimmerCsv(text, 'C')
    expect(fs).toBe(256)
    expect(samples).toHaveLength(10)
  })
})

describe('parseRecording with a Shimmer CSV', () => {
  it('chooses the Shimmer parser from the header of a .csv file', async () => {
    const data = new TextEncoder().encode(fixture).buffer as ArrayBuffer
    const ecg = await parseRecording('CP-01-Raw.csv', data, 'G')
    const scg = await parseRecording('CP-01-Raw.csv', data, 'D')
    expect([ecg.fs, ecg.unit, scg.fs, scg.unit]).toEqual([256, 'V', 256, 'm/s2'])
  })
})
