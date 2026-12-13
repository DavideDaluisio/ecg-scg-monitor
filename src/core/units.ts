// The unit of a channel's samples. Lab files, the synthetic source and ECG leads are in volts; a digital
// accelerometer (e.g. the Shimmer patch of the Zenodo VHD dataset) gives the SCG in m/s². The samples are always
// kept exactly in their unit ("raw is sacred"); only the display scales them (V → mV).
export type SignalUnit = 'V' | 'm/s2'

export interface UnitInfo {
  displayLabel: string // on the plot axis and the panel title, e.g. "mV"
  displayScale: number // sample value × displayScale = value shown on the plot
  exportSuffix: string // export column name = `${channel}_${exportSuffix}`, e.g. "scg_m_s2"
  longName: string // in the export descriptions, e.g. "in volts"
  shortName: string // in the Excel column title, e.g. "SCG (V)"
}

export const UNITS: Record<SignalUnit, UnitInfo> = {
  V: {
    displayLabel: 'mV',
    displayScale: 1000,
    exportSuffix: 'V',
    longName: 'volts',
    shortName: 'V',
  },
  'm/s2': {
    displayLabel: 'm/s²',
    displayScale: 1,
    exportSuffix: 'm_s2',
    longName: 'm/s²',
    shortName: 'm/s²',
  },
}
