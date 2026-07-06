/**
 * Pure unit tests for the two streaming demux primitives: the chunk feeder
 * (Task 1.1) and the bounded sample queue (Task 1.2). `Mp4File` is fully
 * mocked — nothing here touches real mp4box or WebCodecs.
 */
import { createChunkFeeder, AsyncSampleQueue } from "../mp4Stream";
import type { Mp4File, Mp4Sample } from "../mp4Stream";

// jsdom's Blob doesn't implement `arrayBuffer()` (unlike every real browser
// WebCodecs actually runs in), so polyfill it via FileReader for these tests.
beforeAll(() => {
  if (typeof Blob.prototype.arrayBuffer !== "function") {
    Blob.prototype.arrayBuffer = function (this: Blob): Promise<ArrayBuffer> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (): void => resolve(reader.result as ArrayBuffer);
        reader.onerror = (): void => reject(reader.error ?? new Error("FileReader error"));
        reader.readAsArrayBuffer(this);
      });
    };
  }
});

/** Minimal mock satisfying the structural Mp4File contract used by the feeder. */
function makeMockMp4File(appendBuffer: Mp4File["appendBuffer"]): Mp4File & {
  flush: jest.Mock;
} {
  return {
    onReady: null,
    onError: null,
    onSamples: null,
    appendBuffer,
    start: jest.fn(),
    stop: jest.fn(),
    flush: jest.fn(),
    setExtractionOptions: jest.fn(),
    getTrackById: jest.fn(() => undefined),
    releaseUsedSamples: jest.fn(),
  };
}

function makeSample(number: number): Mp4Sample {
  return {
    data: new Uint8Array([number & 0xff]),
    cts: number,
    dts: number,
    duration: 1,
    timescale: 30,
    is_sync: number === 0,
    number,
  };
}

describe("createChunkFeeder", () => {
  test("issues slices at mp4box-requested offsets, including a moov-at-end jump", async () => {
    const file = new File([new Uint8Array(90)], "clip.mov");
    const starts: number[] = [];
    const lengths: number[] = [];
    // Script: read [0,30) then jump to 60 (moov at end), read [60,90) then
    // jump back to 30 (the mdat body skipped over), read [30,60), then done.
    const script = [60, 30, 90];
    let call = 0;
    const mp4file = makeMockMp4File((buf) => {
      starts.push(buf.fileStart);
      lengths.push(buf.byteLength);
      return script[call++];
    });

    const feeder = createChunkFeeder(file, mp4file, 30);
    await feeder.done;

    expect(starts).toEqual([0, 60, 30]);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(90);
    expect(mp4file.flush).toHaveBeenCalledTimes(1);
  });

  test("total bytes appended equals file size on a linear read", async () => {
    const file = new File([new Uint8Array(25)], "clip.mp4");
    const lengths: number[] = [];
    const mp4file = makeMockMp4File((buf) => {
      lengths.push(buf.byteLength);
      return buf.fileStart + buf.byteLength; // linear echo
    });

    const feeder = createChunkFeeder(file, mp4file, 10);
    await feeder.done;

    expect(lengths).toEqual([10, 10, 5]);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(file.size);
    expect(mp4file.flush).toHaveBeenCalledTimes(1);
  });

  test("pause() stops further appends until resume()", async () => {
    const file = new File([new Uint8Array(50)], "clip.mp4");
    let calls = 0;
    const mp4file = makeMockMp4File((buf) => {
      calls += 1;
      if (calls === 2) {
        feeder.pause();
      }
      return buf.fileStart + buf.byteLength;
    });

    const feeder = createChunkFeeder(file, mp4file, 10);

    // Let pending FileReader reads (jsdom's Blob#arrayBuffer polyfill runs on
    // the macrotask queue) settle so the paused loop has a chance to
    // (incorrectly) keep going if pause() didn't work.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toBe(2);

    feeder.resume();
    await feeder.done;
    expect(calls).toBe(5); // 50 bytes / 10-byte chunks
  });

  test("rejects the completion promise on a read error", async () => {
    const file = new File([new Uint8Array(10)], "clip.mp4");
    const brokenSlice = file.slice.bind(file);
    file.slice = (...args: Parameters<typeof brokenSlice>): Blob => {
      const blob = brokenSlice(...args);
      blob.arrayBuffer = (): Promise<ArrayBuffer> => Promise.reject(new Error("read failed"));
      return blob;
    };
    const mp4file = makeMockMp4File(() => 10);

    const feeder = createChunkFeeder(file, mp4file, 10);
    await expect(feeder.done).rejects.toThrow("read failed");
  });
});

describe("AsyncSampleQueue", () => {
  test("invokes onHighWater above 100 queued samples and onLowWater at/below 25", async () => {
    const onHighWater = jest.fn();
    const onLowWater = jest.fn();
    const queue = new AsyncSampleQueue({ onHighWater, onLowWater });

    queue.push(Array.from({ length: 101 }, (_, i) => makeSample(i)));
    expect(onHighWater).toHaveBeenCalledTimes(1);
    expect(onLowWater).not.toHaveBeenCalled();

    // Drain to exactly the low-water mark: 101 - 76 = 25 remaining.
    for (let i = 0; i < 75; i++) {
      await queue.pull();
    }
    expect(onLowWater).not.toHaveBeenCalled();
    await queue.pull();
    expect(onLowWater).toHaveBeenCalledTimes(1);
  });

  test("release() reports the highest contiguous released sample number, monotonically increasing", () => {
    const queue = new AsyncSampleQueue();
    expect(queue.release(0)).toBe(0);
    expect(queue.release(1)).toBe(1);
    expect(queue.release(2)).toBe(2);
  });

  test("release() withholds advance until a gap is filled, then catches up contiguously", () => {
    const queue = new AsyncSampleQueue();
    expect(queue.release(2)).toBeNull(); // 0 and 1 not released yet
    expect(queue.release(0)).toBe(0);
    expect(queue.release(1)).toBe(2); // fills the gap; 1 and 2 both become contiguous
  });

  test("pull() returns queued samples in order before waiting", async () => {
    const queue = new AsyncSampleQueue();
    queue.push([makeSample(0), makeSample(1)]);
    await expect(queue.pull()).resolves.toEqual(makeSample(0));
    await expect(queue.pull()).resolves.toEqual(makeSample(1));
  });

  test("a queue closed without ever pushing samples resolves a pending pull() with null", async () => {
    const queue = new AsyncSampleQueue();
    const pending = queue.pull();
    queue.close();
    await expect(pending).resolves.toBeNull();
  });

  test("fail() rejects a pending pull()", async () => {
    const queue = new AsyncSampleQueue();
    const pending = queue.pull();
    queue.fail(new Error("demux failed"));
    await expect(pending).rejects.toThrow("demux failed");
  });

  test("fail() lets already-queued samples drain before later pulls reject", async () => {
    const queue = new AsyncSampleQueue();
    queue.push([makeSample(0)]);
    queue.fail(new Error("demux failed"));
    await expect(queue.pull()).resolves.toEqual(makeSample(0));
    await expect(queue.pull()).rejects.toThrow("demux failed");
  });

  test("overlapping pull() calls are each served in FIFO order, not dropped", async () => {
    const queue = new AsyncSampleQueue();
    const first = queue.pull();
    const second = queue.pull();
    queue.push([makeSample(0)]);
    queue.push([makeSample(1)]);
    await expect(first).resolves.toEqual(makeSample(0));
    await expect(second).resolves.toEqual(makeSample(1));
  });

  test("push() after close() is a no-op — no phantom sample", async () => {
    const queue = new AsyncSampleQueue();
    queue.close();
    queue.push([makeSample(0)]);
    await expect(queue.pull()).resolves.toBeNull();
  });

  test("push() after fail() is a no-op — no phantom sample", async () => {
    const queue = new AsyncSampleQueue();
    queue.fail(new Error("demux failed"));
    queue.push([makeSample(0)]);
    await expect(queue.pull()).rejects.toThrow("demux failed");
  });
});
