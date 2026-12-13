import { describe, expect, it } from 'vitest'
import { SYMBOLS_MIN_PX_PER_S, symbolsFit } from '../../src/plot/plotPoints.ts'

describe('symbolsFit (room for the P, Q, R, S, T and AO letters)', () => {
  it('shows them on a laptop-wide 10 s window and hides them at 30 s', () => {
    expect(symbolsFit(1000, 10)).toBe(true)
    expect(symbolsFit(1000, 30)).toBe(false)
  })

  it('hides them on a phone-wide 10 s window but shows them at 2 s', () => {
    expect(symbolsFit(220, 10)).toBe(false)
    expect(symbolsFit(220, 2)).toBe(true)
  })

  it('switches exactly at the threshold', () => {
    expect(symbolsFit(SYMBOLS_MIN_PX_PER_S * 5, 5)).toBe(true)
    expect(symbolsFit(SYMBOLS_MIN_PX_PER_S * 5 - 1, 5)).toBe(false)
  })

  it('hides them for an empty window instead of dividing by zero', () => {
    expect(symbolsFit(1000, 0)).toBe(false)
  })
})
