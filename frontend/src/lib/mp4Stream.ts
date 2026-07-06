/**
 * Streaming mp4 demux primitives.
 *
 * `demuxVideo()` in videoCompress.ts loads the whole file into memory via
 * `file.arrayBuffer()` and buffers every extracted sample in an array before
 * decoding starts — roughly 2x the file size resident at once. A 764 MiB
 * iPhone video crashes the Safari tab before compression even begins.
 *
 * This module provides the two pieces needed to stream instead:
 *   - `createChunkFeeder` reads the file in bounded chunks and feeds mp4box
 *     incrementally, honoring the seek offsets mp4box requests (iPhone .mov
 *     files commonly place `moov` at the end, so mp4box jumps around).
 *   - `AsyncSampleQueue` bounds how many extracted samples sit in memory
 *     between mp4box's `onSamples` callback and the decode loop consuming
 *     them, with high/low watermarks so the feeder can be paused while the
 *     decoder catches up, and release accounting so mp4box's own retained
 *     sample copies can be freed via `releaseUsedSamples`.
 *
 * Pure and DOM-free beyond `File`/`Blob` — no WebCodecs — so it's fully
 * unit-testable under jsdom with a mocked `Mp4File`.
 */

// ---------------------------------------------------------------------------
// mp4box structural typing
//
// Mirrors the slice of the mp4box.js runtime API this module depends on. See
// videoCompress.ts for the sibling declaration used by the (still whole-file)
// WebCodecs pipeline; kept separate here so this module stays import-free of
// mp4box/WebCodecs and fully mockable.
// ---------------------------------------------------------------------------

export interface Mp4BoxBufferCtor {
  /** ArrayBuffer subclass tagged with a `fileStart` offset for `appendBuffer`. */
  fromArrayBuffer(buffer: ArrayBuffer, fileStart: number): ArrayBuffer & { fileStart: number };
}

export interface Mp4VideoTrackInfo {
  id: number;
  codec: string;
  video?: { width: number; height: number };
  track_width?: number;
  track_height?: number;
  nb_samples: number;
  timescale: number;
  /** Track duration in `timescale` units. Used to derive a framerate without the full sample array. */
  duration: number;
}

export interface Mp4FileInfo {
  videoTracks: Mp4VideoTrackInfo[];
}

export interface Mp4Sample {
  /** Raw encoded sample bytes (one frame). */
  data: Uint8Array;
  /** Composition (presentation) timestamp in track timescale units. */
  cts: number;
  /** Decode timestamp in track timescale units. */
  dts: number;
  /** Sample duration in track timescale units. */
  duration: number;
  /** Track timescale (units per second). */
  timescale: number;
  /** Keyframe flag. */
  is_sync: boolean;
  /** 0-based index of this sample within its track — used for release accounting. */
  number: number;
}

/** A `DataStream`-like writer, used to serialize the avcC box for the decoder description. */
export interface Mp4DataStream {
  buffer: ArrayBuffer;
}

export interface Mp4StsdEntry {
  /** Present on avc1/avc2/avc3 entries; serializes the AVC decoder config. */
  avcC?: { write(stream: Mp4DataStream): void };
  /** Present on hvc1/hev1 entries (HEVC). */
  hvcC?: { write(stream: Mp4DataStream): void };
}

export interface Mp4Trak {
  mdia: { minf: { stbl: { stsd: { entries: Mp4StsdEntry[] } } } };
}

export interface Mp4File {
  onReady: ((info: Mp4FileInfo) => void) | null;
  onError: ((module: string, msg: string) => void) | null;
  onSamples: ((trackId: number, user: unknown, samples: Mp4Sample[]) => void) | null;
  /** Feed a chunk; returns the byte offset mp4box wants fed next (may jump). */
  appendBuffer(buffer: ArrayBuffer & { fileStart: number }): number;
  start(): void;
  stop(): void;
  flush(): void;
  setExtractionOptions(trackId: number, user: unknown, options: { nbSamples: number }): void;
  getTrackById(id: number): Mp4Trak | undefined;
  /** Frees mp4box's internal retained copies of samples up to and including sampleNumber. */
  releaseUsedSamples(trackId: number, sampleNumber: number): void;
}

/** Matches `CHUNK_SIZE` in resumableUpload.ts. */
export const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024;

export interface ChunkFeeder {
  /** Stop appending further chunks once the in-flight one completes. */
  pause(): void;
  /** Continue appending from wherever mp4box last asked. */
  resume(): void;
  /**
   * Stop feeding permanently and resolve `done` without a final `flush()`. Wakes
   * a paused loop so the caller can tear down after a mid-stream consumer error
   * (e.g. the decoder failed) instead of leaving the feeder pinned at a
   * watermark pause. Idempotent; a no-op once the file is fully consumed.
   */
  abort(): void;
  /** Resolves once the file is fully consumed and mp4box has been flushed; rejects on read error. */
  done: Promise<void>;
}

/**
 * Feed `file` to `mp4file` in `chunkSize`-byte chunks via `appendBuffer`,
 * following whatever byte offset mp4box requests next rather than marching
 * linearly — mp4box jumps around for `moov`-at-end files.
 */
export function createChunkFeeder(
  file: File,
  mp4file: Mp4File,
  chunkSize: number = DEFAULT_CHUNK_SIZE
): ChunkFeeder {
  let paused = false;
  let aborted = false;
  let offset = 0;
  let resumeSignal: (() => void) | null = null;

  async function run(): Promise<void> {
    while (offset < file.size) {
      if (aborted) {
        return;
      }
      if (paused) {
        await new Promise<void>((resolve) => {
          resumeSignal = resolve;
        });
        continue;
      }
      const end = Math.min(offset + chunkSize, file.size);
      const arrayBuffer = await file.slice(offset, end).arrayBuffer();
      if (aborted) {
        return;
      }
      const tagged = Object.assign(arrayBuffer, { fileStart: offset });
      offset = mp4file.appendBuffer(tagged);
    }
    if (aborted) {
      return;
    }
    mp4file.flush();
  }

  return {
    pause(): void {
      paused = true;
    },
    resume(): void {
      paused = false;
      if (resumeSignal) {
        const signal = resumeSignal;
        resumeSignal = null;
        signal();
      }
    },
    abort(): void {
      aborted = true;
      // Wake a loop parked on the pause promise so it can observe `aborted`.
      if (resumeSignal) {
        const signal = resumeSignal;
        resumeSignal = null;
        signal();
      }
    },
    done: run(),
  };
}

export interface AsyncSampleQueueOptions {
  highWaterMark?: number;
  lowWaterMark?: number;
  /** Called once when the queue depth rises above highWaterMark. */
  onHighWater?: () => void;
  /** Called once when the queue depth falls to/below lowWaterMark after a high-water trip. */
  onLowWater?: () => void;
}

/**
 * Bounded queue between mp4box's `onSamples` callback and the decode loop
 * consuming samples, plus release accounting for `releaseUsedSamples`.
 *
 * mp4box retains an internal copy of every extracted sample until told
 * otherwise — `release()` tracks the highest *contiguous* sample number the
 * consumer has finished with, so the caller can pass a monotonically
 * increasing cursor to `mp4file.releaseUsedSamples(trackId, n)`.
 */
export class AsyncSampleQueue {
  private readonly highWaterMark: number;
  private readonly lowWaterMark: number;
  private readonly onHighWater?: () => void;
  private readonly onLowWater?: () => void;

  private queue: Mp4Sample[] = [];
  private closed = false;
  private failure: Error | null = null;
  private tripped = false;
  /** FIFO of callers awaiting a sample, so overlapping pull() calls are each served in order. */
  private pendingPulls: Array<{
    resolve: (sample: Mp4Sample | null) => void;
    reject: (err: Error) => void;
  }> = [];

  private releasedThrough = -1;
  private pendingReleases = new Set<number>();

  constructor(options: AsyncSampleQueueOptions = {}) {
    this.highWaterMark = options.highWaterMark ?? 100;
    this.lowWaterMark = options.lowWaterMark ?? 25;
    this.onHighWater = options.onHighWater;
    this.onLowWater = options.onLowWater;
  }

  /** Enqueue a batch of samples from mp4box's `onSamples` callback. No-op once closed/failed. */
  push(samples: Mp4Sample[]): void {
    if (this.closed) {
      return;
    }
    for (const sample of samples) {
      const waiter = this.pendingPulls.shift();
      if (waiter) {
        waiter.resolve(sample);
      } else {
        this.queue.push(sample);
      }
    }
    this.checkWaterMarks();
  }

  /** Consume the next sample; resolves null once closed and drained, rejects on `fail()`. */
  async pull(): Promise<Mp4Sample | null> {
    if (this.queue.length > 0) {
      const sample = this.queue.shift();
      this.checkWaterMarks();
      return sample ?? null;
    }
    if (this.failure) {
      throw this.failure;
    }
    if (this.closed) {
      return null;
    }
    return new Promise<Mp4Sample | null>((resolve, reject) => {
      this.pendingPulls.push({ resolve, reject });
    });
  }

  /**
   * Mark `sampleNumber` as fully consumed. Returns the new highest
   * contiguous released sample number if it advanced (pass this to
   * `mp4file.releaseUsedSamples`), or null if a gap remains.
   */
  release(sampleNumber: number): number | null {
    this.pendingReleases.add(sampleNumber);
    const before = this.releasedThrough;
    while (this.pendingReleases.has(this.releasedThrough + 1)) {
      this.releasedThrough += 1;
      this.pendingReleases.delete(this.releasedThrough);
    }
    return this.releasedThrough > before ? this.releasedThrough : null;
  }

  /** Signal normal end of demux: any pending pulls resolve null. */
  close(): void {
    this.closed = true;
    while (this.pendingPulls.length > 0) {
      this.pendingPulls.shift()?.resolve(null);
    }
  }

  /** Signal an error: already-queued samples still drain normally, then further pulls reject. */
  fail(err: Error): void {
    this.failure = err;
    this.closed = true;
    while (this.pendingPulls.length > 0) {
      this.pendingPulls.shift()?.reject(err);
    }
  }

  private checkWaterMarks(): void {
    const depth = this.queue.length;
    if (!this.tripped && depth > this.highWaterMark) {
      this.tripped = true;
      this.onHighWater?.();
    } else if (this.tripped && depth <= this.lowWaterMark) {
      this.tripped = false;
      this.onLowWater?.();
    }
  }
}
