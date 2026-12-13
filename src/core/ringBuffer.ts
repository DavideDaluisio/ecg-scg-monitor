// Fixed-size buffer holding the most recent samples of one channel, addressed by sample index.
// Preallocated once: push() and copyRange() never allocate, so they are safe in the hot path.
export class RingBuffer {
  readonly capacity: number
  private readonly data: Float32Array
  // Index of the next sample to be written (= number of samples written since the session started).
  private nextIndex = 0

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error(`RingBuffer capacity must be a positive integer, got ${capacity}`)
    }
    this.capacity = capacity
    this.data = new Float32Array(capacity)
  }

  /** Index one past the newest sample. */
  get endIndex(): number {
    return this.nextIndex
  }

  /** Index of the oldest sample still held. */
  get startIndex(): number {
    return Math.max(0, this.nextIndex - this.capacity)
  }

  /**
   * Writes samples that start at firstSampleIndex.
   * If samples are missing before firstSampleIndex, the gap is filled with NaN so the index stays continuous.
   * Samples older than what is already written (overlap) are ignored.
   */
  push(firstSampleIndex: number, samples: Float32Array): void {
    if (firstSampleIndex > this.nextIndex) {
      this.writeNaN(firstSampleIndex - this.nextIndex)
    }

    // Skip the part of the block that was already written.
    let offset = this.nextIndex - firstSampleIndex
    if (offset >= samples.length) return
    // Only the last `capacity` samples can be kept.
    const remaining = samples.length - offset
    if (remaining > this.capacity) {
      offset += remaining - this.capacity
      this.nextIndex = firstSampleIndex + offset
    }

    // A plain loop instead of data.set(samples.subarray(...)): subarray() would allocate a view on every call.
    for (let i = offset; i < samples.length; i++) {
      this.data[this.nextIndex % this.capacity] = samples[i]
      this.nextIndex++
    }
  }

  /**
   * Copies out.length samples starting at startIndex into out.
   * Samples that are too old (already overwritten) or not written yet become NaN.
   */
  copyRange(startIndex: number, out: Float32Array): void {
    // Three straight runs (NaN, held samples, NaN) instead of a range check and a `%` on every sample: this runs
    // on up to 90,000 samples per panel per frame (30 s window), and the per-sample `%` was most of its cost.
    const length = out.length
    // out[0 … firstHeld) is too old (already overwritten), out[firstHeld … endHeld) is held, the rest not written yet.
    const firstHeld = Math.min(Math.max(this.startIndex - startIndex, 0), length)
    const endHeld = Math.min(Math.max(this.nextIndex - startIndex, 0), length)

    let i = 0
    for (; i < firstHeld; i++) out[i] = NaN
    if (i < endHeld) {
      // Slot of the first held sample, then walk the ring, wrapping to slot 0 at the end.
      let slot = (startIndex + i) % this.capacity
      for (; i < endHeld; i++) {
        out[i] = this.data[slot]
        slot++
        if (slot === this.capacity) slot = 0
      }
    }
    for (; i < length; i++) out[i] = NaN
  }

  /**
   * An independent copy with the same samples and indices: later push() calls on this buffer do not change it.
   * It allocates a whole new array, so it is for rare events (pausing the display), never for every frame.
   */
  copy(): RingBuffer {
    const clone = new RingBuffer(this.capacity)
    clone.data.set(this.data)
    clone.nextIndex = this.nextIndex
    return clone
  }

  private writeNaN(count: number): void {
    const toWrite = Math.min(count, this.capacity)
    // Jumping ahead past the whole buffer: nothing old survives anyway.
    this.nextIndex += count - toWrite
    for (let i = 0; i < toWrite; i++) {
      this.data[this.nextIndex % this.capacity] = NaN
      this.nextIndex++
    }
  }
}
