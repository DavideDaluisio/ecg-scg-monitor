// Generates the synthetic test fixtures in tests/fixtures/ and the public demo recordings
// public/samples/ecg_synthetic_demo.lvm and scg_synthetic_demo.csv (deterministic, no real patient data).
// Usage: npm run fixtures
import { mkdirSync, writeFileSync } from 'node:fs'

const FS = 3000 // Hz, same as the lab recordings
const DURATION_S = 2
// 10 s = exactly 12 beats at 72 bpm, so the demo loops without a jump.
const DEMO_DURATION_S = 10
const HEART_RATE_BPM = 72
const R_TO_AO_S = 0.08 // delay between the ECG R peak and the SCG aortic-opening burst
const N = FS * DURATION_S
const BEAT_S = 60 / HEART_RATE_BPM
const FIRST_R_S = 0.3

// Sum of Gaussian bumps: a simple PQRST shape (amplitudes in volts).
const PQRST = [
  { offsetS: -0.2, amplitude: 0.00015, widthS: 0.025 }, // P
  { offsetS: -0.03, amplitude: -0.0001, widthS: 0.008 }, // Q
  { offsetS: 0, amplitude: 0.0012, widthS: 0.01 }, // R
  { offsetS: 0.03, amplitude: -0.0003, widthS: 0.009 }, // S
  { offsetS: 0.25, amplitude: 0.0003, widthS: 0.05 }, // T
]

function gaussian(x, width) {
  return Math.exp(-0.5 * (x / width) ** 2)
}

function rPeakTimes(durationS = DURATION_S) {
  const times = []
  for (let t = FIRST_R_S; t < durationS + 1; t += BEAT_S) times.push(t)
  return times
}

function ecgAt(t, durationS = DURATION_S) {
  let value = 1.6 // DC offset, like the lab ECG recording
  for (const r of rPeakTimes(durationS)) {
    for (const wave of PQRST) value += wave.amplitude * gaussian(t - r - wave.offsetS, wave.widthS)
  }
  return value
}

// Damped 30 Hz bursts: one at aortic opening (AO), a smaller one at aortic closing (AC).
function scgAt(t, durationS = DURATION_S) {
  let value = 0
  for (const r of rPeakTimes(durationS)) {
    for (const burst of [
      { startS: r + R_TO_AO_S, amplitude: 0.05 },
      { startS: r + 0.35, amplitude: 0.02 },
    ]) {
      const dt = t - burst.startS
      if (dt >= 0) value += burst.amplitude * Math.exp(-dt / 0.03) * Math.sin(2 * Math.PI * 30 * dt)
    }
  }
  return value
}

const time = (i) => (i / FS).toFixed(6)

const lvmHeader = [
  'LabVIEW Measurement\t',
  'Writer_Version\t2',
  'Reader_Version\t2',
  'Separator\tTab',
  'Decimal_Separator\t.',
  'Multi_Headings\tNo',
  'X_Columns\tMulti',
  'Time_Pref\tAbsolute',
  'Operator\tsynthetic',
  'Date\t2000/01/01',
  'Time\t00:00:00',
  '***End_of_Header***\t',
  '\t',
  'Channels\t1\t',
  'Samples\t1000\t', // deliberately wrong, like the lab file: parsers must count rows
  'Date\t2000/01/01\t',
  'Time\t00:00:00\t',
  'Y_Unit_Label\tVolts\t',
  'X_Dimension\tTime\t',
  'X0\t0.0000000000000000E+0\t',
  'Delta_X\t0.000333\t',
  '***End_of_Header***\t\t',
  'X_Value\tVoltage_0\tComment',
]
const ecgRows = []
const scgRows = ['time_s,scg_V']
for (let i = 0; i < N; i++) {
  ecgRows.push(`${time(i)}\t${ecgAt(i / FS).toFixed(6)}`)
  scgRows.push(`${time(i)},${scgAt(i / FS).toFixed(6)}`)
}

const outDir = new URL('../tests/fixtures/', import.meta.url)
mkdirSync(outDir, { recursive: true })
writeFileSync(new URL('ecg_synthetic.lvm', outDir), [...lvmHeader, ...ecgRows].join('\n') + '\n')
writeFileSync(new URL('scg_synthetic.csv', outDir), scgRows.join('\n') + '\n')
console.log(`Wrote ${N} ECG and ${N} SCG samples at ${FS} Hz to tests/fixtures/`)

// 4-channel LVM with the layout of the newer lab files: each signal has its own time column (X_Columns Multi),
// ECG in column B, SCG in column D ("Voltage_1 (Filtered)"), two flat unused channels in F and H.
const perChannel = (text) => `${text}\t\t`.repeat(4).slice(0, -1) // "<text>, tab, tab, <text>, …, <text>, tab"
const lvm4Header = [
  ...lvmHeader.slice(0, 13), // file header, same as above
  'Channels\t4\t\t\t\t\t\t\t',
  `Samples${'\t1000\t'.repeat(4)}`, // deliberately wrong, like the lab file
  `Date\t${perChannel('2000/01/01')}`,
  `Time\t${perChannel('00:00:00')}`,
  `Y_Unit_Label\t${perChannel('Volts')}`,
  `X_Dimension\t${perChannel('Time')}`,
  `X0\t${perChannel('0.0000000000000000E+0')}`,
  `Delta_X\t${perChannel('0.000333')}`,
  '***End_of_Header***\t\t\t\t\t\t\t\t',
  'X_Value\tVoltage_0\tX_Value\tVoltage_1 (Filtered)\tX_Value\tVoltage_2\tX_Value\tVoltage_3\tComment',
]
const lvm4Rows = []
for (let i = 0; i < N; i++) {
  const t = time(i)
  const ecg = ecgAt(i / FS).toFixed(6)
  const scg = scgAt(i / FS).toFixed(6)
  lvm4Rows.push(`${t}\t${ecg}\t${t}\t${scg}\t${t}\t2.326000\t${t}\t2.325500`)
}
writeFileSync(
  new URL('ecg_scg_synthetic_4ch.lvm', outDir),
  [...lvm4Header, ...lvm4Rows].join('\n') + '\n',
)
console.log(
  `Wrote ${N} rows of 4 channels (ECG in B, SCG in D) to tests/fixtures/ecg_scg_synthetic_4ch.lvm`,
)

// Public demos: the only recordings on the deployed site (synthetic, safe to publish).
const demoN = FS * DEMO_DURATION_S
const demoRows = []
const scgDemoRows = ['time_s,scg_V']
for (let i = 0; i < demoN; i++) {
  demoRows.push(`${time(i)}\t${ecgAt(i / FS, DEMO_DURATION_S).toFixed(6)}`)
  scgDemoRows.push(`${time(i)},${scgAt(i / FS, DEMO_DURATION_S).toFixed(6)}`)
}
writeFileSync(
  new URL('../public/samples/ecg_synthetic_demo.lvm', import.meta.url),
  [...lvmHeader, ...demoRows].join('\n') + '\n',
)
writeFileSync(
  new URL('../public/samples/scg_synthetic_demo.csv', import.meta.url),
  scgDemoRows.join('\n') + '\n',
)
console.log(`Wrote ${demoN} ECG and ${demoN} SCG samples at ${FS} Hz to public/samples/ (demos)`)

// Shimmer CSV with the layout of the open Zenodo VHD dataset (CP-xx files, see docs/data-formats.md): an Excel
// "sep=," line, column names, units, then rows with a trailing comma. 256 Hz, time in ms from an arbitrary start.
// ECG leads in mV, accelerometer in m/s² (SCG on Z, plus gravity), status, unused Vx-RL lead and gyro constant.
// Rows 500 and 501 are left out: 2 samples lost, as over Bluetooth.
const SHIMMER_FS = 256
const SHIMMER_N = SHIMMER_FS * 4
const SHIMMER_LOST = [500, 501]
const shimmerNames = [
  'Timestamp_Shimmer_CAL',
  'Accel_LN_X_CAL',
  'Accel_LN_Y_CAL',
  'Accel_LN_Z_CAL',
  'ECG_EMG_Status1_CAL',
  'ECG_EMG_Status2_CAL',
  'ECG_LA-RA_24BIT_CAL',
  'ECG_LL-LA_24BIT_CAL',
  'ECG_LL-RA_24BIT_CAL',
  'ECG_Vx-RL_24BIT_CAL',
  'Gyro_X_CAL',
  'Gyro_Y_CAL',
  'Gyro_Z_CAL',
].map((name) => `Shimmer_D0CD_${name}`)
const shimmerUnits = 'Ticks,m/(s^2),m/(s^2),m/(s^2),no_units,no_units,mV,mV,mV,mV,deg/s,deg/s,deg/s'
const shimmerRows = ['"sep=,"', `${shimmerNames.join(',')},`, `${shimmerUnits},`]
for (let i = 0; i < SHIMMER_N; i++) {
  if (SHIMMER_LOST.includes(i)) continue
  const t = i / SHIMMER_FS
  const ecgMv = (ecgAt(t, 5) - 1.6) * 1000 // the PQRST shape in mV, R peak ≈ 1.2 mV
  const cells = [
    12056.732177734375 + i * (1000 / SHIMMER_FS), // ms
    1.95,
    1.91,
    (9.81 + scgAt(t, 5)).toFixed(9), // m/s²: the SCG bursts (0.05 m/s² AO) on top of gravity
    128,
    128,
    (0.2 + ecgMv).toFixed(9), // LA-RA
    (-16 + 0.5 * ecgMv).toFixed(9), // LL-LA
    (-15.8 + 1.5 * ecgMv).toFixed(9), // LL-RA
    -605.0000721216288, // Vx-RL, not connected
    0.52,
    -0.11,
    -0.03,
  ]
  shimmerRows.push(`${cells.join(',')},`)
}
writeFileSync(new URL('ecg_scg_synthetic_shimmer.csv', outDir), shimmerRows.join('\r\n') + '\r\n')
console.log(
  `Wrote ${SHIMMER_N - SHIMMER_LOST.length} rows at ${SHIMMER_FS} Hz (2 lost) to ` +
    'tests/fixtures/ecg_scg_synthetic_shimmer.csv',
)
