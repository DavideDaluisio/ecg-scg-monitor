import { beforeEach, describe, expect, it } from 'vitest'
import type { PqrstBeat, WavePoint } from '../../src/analysis/pqrstPoints.ts'
import { RingBuffer } from '../../src/core/ringBuffer.ts'
import type { ChannelId } from '../../src/core/types.ts'
import {
  chooseWindow,
  dragTo,
  resumeDisplay,
  reviewAt,
  scrollReviewTo,
  startDrag,
  takeReviewSnapshot,
  zoomAt,
} from '../../src/state/review.ts'
import type { ChannelBuffer } from '../../src/state/session.ts'
import { useAppStore } from '../../src/state/store.ts'

const initialState = useAppStore.getState()

function point(sampleIndex: number): WavePoint {
  return { sampleIndex, value: 1 }
}

function beat(rIndex: number): PqrstBeat {
  return { p: null, q: null, r: point(rIndex), s: null, t: null }
}

describe('takeReviewSnapshot', () => {
  it('copies the buffers and the wave arrays, so the live session no longer changes them', () => {
    const ecg = new RingBuffer(4)
    ecg.push(0, Float32Array.from([1, 2, 3]))
    const beats = [beat(1)]
    const aoPoints = [point(2)]
    const channels: [ChannelId, ChannelBuffer][] = [['ecg', { buffer: ecg, fs: 1000 }]]

    const snapshot = takeReviewSnapshot(channels, 0.003, beats, aoPoints)

    // The session goes on: new samples overwrite the oldest ones, the trackers add and drop points.
    ecg.push(3, Float32Array.from([4, 5, 6]))
    beats.push(beat(5))
    beats.shift()
    aoPoints.push(point(6))

    const copy = snapshot.channels.get('ecg')
    expect(copy?.fs).toBe(1000)
    const out = new Float32Array(3)
    copy?.buffer.copyRange(0, out)
    expect(Array.from(out)).toEqual([1, 2, 3])
    expect(snapshot.endS).toBe(0.003)
    expect(snapshot.beats.map((b) => b.r.sampleIndex)).toEqual([1])
    expect(snapshot.aoPoints.map((p) => p.sampleIndex)).toEqual([2])
  })
})

// The actions work on the store. The display is put in review directly with 100 s of data in the copy: the ring
// buffers hold the last 30 s (70…100 s).
describe('review actions', () => {
  beforeEach(() => {
    useAppStore.setState(initialState, true)
    useAppStore.getState().setReview(true, 100)
  })

  it('a drag moves the window from where the drag started, within what the copy holds', () => {
    scrollReviewTo(4)
    startDrag()
    dragTo(0.5) // half the plot to the right: 5 s further back
    expect(useAppStore.getState().reviewOffsetS).toBe(9)
    dragTo(0.2) // the pointer came back: relative to the start, not to the last move
    expect(useAppStore.getState().reviewOffsetS).toBe(6)
    dragTo(5)
    expect(useAppStore.getState().reviewOffsetS).toBe(20) // 70…80 s: the oldest window
    dragTo(-5)
    expect(useAppStore.getState().reviewOffsetS).toBe(0)
  })

  it('paused, zooming keeps the instant under the mouse in place', () => {
    scrollReviewTo(10) // 80…90 s; the mouse at 30 % points at 83 s
    zoomAt(-1, 0.3) // 10 s → 7 s: 83 s stays at 30 %, so the window is 80.9…87.9 s
    const { windowSeconds, reviewOffsetS } = useAppStore.getState()
    expect(windowSeconds).toBe(7)
    expect(100 - reviewOffsetS - windowSeconds).toBeCloseTo(80.9, 9)
    expect(useAppStore.getState().paused).toBe(true)
  })

  it('zoom stops at the first and last level', () => {
    zoomAt(-20, 0.5)
    expect(useAppStore.getState().windowSeconds).toBe(0.5)
    zoomAt(20, 0.5)
    expect(useAppStore.getState().windowSeconds).toBe(30)
  })

  it('live, zooming changes the window and stays live', () => {
    resumeDisplay()
    zoomAt(-2, 0.1) // 10 → 7 → 5 s
    expect(useAppStore.getState().windowSeconds).toBe(5)
    expect(useAppStore.getState().paused).toBe(false)
  })

  it('scrolls to an offset, clamped to 0…(30 s − window)', () => {
    scrollReviewTo(50)
    expect(useAppStore.getState().reviewOffsetS).toBe(20)
    scrollReviewTo(-1)
    expect(useAppStore.getState().reviewOffsetS).toBe(0)
  })

  it('centers the window on a point of the overview strip', () => {
    reviewAt(0.5) // 85 s
    expect(useAppStore.getState().reviewOffsetS).toBe(10)
  })

  it('keeps the center of the window when zooming while paused', () => {
    scrollReviewTo(10) // 80…90 s, center 85 s
    chooseWindow(2) // 84…86 s
    expect(useAppStore.getState().windowSeconds).toBe(2)
    expect(useAppStore.getState().reviewOffsetS).toBe(14)
    chooseWindow(30) // everything held: no room to scroll
    expect(useAppStore.getState().reviewOffsetS).toBe(0)
  })

  it('back to live forgets the position', () => {
    scrollReviewTo(10)
    resumeDisplay()
    const { paused, reviewOffsetS, reviewEndS } = useAppStore.getState()
    expect({ paused, reviewOffsetS, reviewEndS }).toEqual({
      paused: false,
      reviewOffsetS: 0,
      reviewEndS: 0,
    })
  })

  it('live, changing the window does not pause the display', () => {
    resumeDisplay()
    chooseWindow(5)
    expect(useAppStore.getState().paused).toBe(false)
    expect(useAppStore.getState().windowSeconds).toBe(5)
  })
})
