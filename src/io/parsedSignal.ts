// What every recording parser (LVM, CSV, XLSX, Shimmer CSV) returns: one channel, ready for the replay source.
import type { SignalUnit } from '../core/units.ts'

export interface ParsedSignal {
  fs: number // Hz, computed from the time column
  unit: SignalUnit // volts for the lab files, m/s² for an accelerometer column of a Shimmer CSV
  samples: Float32Array // in `unit`, exactly as in the file (NaN = missing sample)
}

/**
 * A signal column of a multi-channel file (an .lvm file or a Shimmer CSV), as listed in the column picker.
 * Not a time, comment or status column.
 */
export interface SignalColumn {
  letter: string // spreadsheet letter, e.g. "D": the letter the lab sees when the file is opened in Excel
  name: string // title in the file (or a shorter form of it), e.g. "Voltage_1 (Filtered)" or "Accel Z"
  index: number // position in a data row (A = 0)
  // Unit of the column when the file says it (Shimmer CSV), undefined when it does not (.lvm).
  unit?: SignalUnit
}
