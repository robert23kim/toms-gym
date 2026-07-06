/**
 * Mode semantics for compressVideo. jsdom has no WebCodecs, so the hardware
 * path is unavailable here; these tests pin the fallback behavior around it:
 * fastPathOnly must return the original without ever consulting the realtime
 * MediaRecorder pipeline, while the default mode is allowed to attempt it.
 *
 * Observable: the fallback's first act is probing MediaRecorder mime support,
 * so a stubbed `MediaRecorder.isTypeSupported` records whether the fallback
 * was entered at all.
 */
import {
  compressVideo,
  canCompressVideo,
  deriveFramerate,
  runStreamDemux,
} from "../videoCompress";
import type { DemuxReady } from "../videoCompress";
import type { Mp4File, Mp4FileInfo, Mp4Sample, Mp4VideoTrackInfo } from "../mp4Stream";

const makeFile = () =>
  new File([new Uint8Array(2048)], "clip.mp4", { type: "video/mp4" });

// jsdom's Blob lacks arrayBuffer(); the chunk feeder inside runStreamDemux needs
// it. Polyfill via FileReader (same shim mp4Stream.test.ts uses).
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

describe("compressVideo modes", () => {
  const isTypeSupported = jest.fn(() => false);

  beforeEach(() => {
    isTypeSupported.mockClear();
    (globalThis as Record<string, unknown>).MediaRecorder = { isTypeSupported };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).MediaRecorder;
  });

  test("jsdom sanity: WebCodecs path is unavailable", () => {
    expect(canCompressVideo()).toBe(false);
  });

  test("fastPathOnly never consults the MediaRecorder fallback and returns the original", async () => {
    const file = makeFile();
    const out = await compressVideo(file, { fastPathOnly: true });
    expect(out).toBe(file);
    expect(isTypeSupported).not.toHaveBeenCalled();
  });

  test("default mode attempts the MediaRecorder fallback (then falls back to the original here)", async () => {
    const file = makeFile();
    const out = await compressVideo(file);
    // No supported mimeType in the stub, so the contract is: original returned…
    expect(out).toBe(file);
    // …but the fallback pipeline was at least consulted.
    expect(isTypeSupported).toHaveBeenCalled();
  });

  test("fastPathOnly still reports terminal progress", async () => {
    const file = makeFile();
    const seen: number[] = [];
    await compressVideo(file, { fastPathOnly: true }, (pct) => seen.push(pct));
    expect(seen[0]).toBe(0);
    expect(seen[seen.length - 1]).toBe(100);
  });
});

describe("deriveFramerate", () => {
  test.each([
    // nbSamples, duration, timescale, expected, label
    [300, 300, 30, 30, "normal: 300 samples over 10s"],
    [100, 0, 30, 30, "missing duration → default 30"],
    [100, 300, 0, 30, "zero timescale → default 30"],
    [100, 105, 30, 29, "fractional (28.57) rounds to nearest"],
    [1, 30, 1, 1, "sub-1fps clamps up to 1"],
  ])("%s", (nb, duration, timescale, expected) => {
    expect(deriveFramerate(nb, duration, timescale)).toBe(expected);
  });
});

// ---------------------------------------------------------------------------
// runStreamDemux — driven by a mocked Mp4File (no real mp4box / WebCodecs).
// ---------------------------------------------------------------------------

function makeTrack(overrides: Partial<Mp4VideoTrackInfo> = {}): Mp4VideoTrackInfo {
  return {
    id: 1,
    codec: "avc1.42E01E",
    video: { width: 1920, height: 1080 },
    nb_samples: 130,
    timescale: 30,
    duration: 130,
    ...overrides,
  };
}

interface FakeMp4File extends Mp4File {
  startCalls: number;
  stopCalls: number;
  releaseCalls: Array<[number, number]>;
  extractionOptions: { trackId: number; nbSamples: number } | null;
}

/**
 * Minimal mp4box stand-in. Fires `onReady` on the first append; once started,
 * emits every remaining sample in a single `onSamples` batch on the next append
 * (so a high-water crossing is deterministic), then reads out to EOF.
 */
function makeFakeMp4File(track: Mp4VideoTrackInfo | null, totalSamples: number): FakeMp4File {
  let readyFired = false;
  let started = false;
  let emitted = 0;
  let remaining = totalSamples;

  const fake: FakeMp4File = {
    startCalls: 0,
    stopCalls: 0,
    releaseCalls: [],
    extractionOptions: null,
    onReady: null,
    onError: null,
    onSamples: null,
    appendBuffer(buf): number {
      if (!readyFired) {
        readyFired = true;
        const info: Mp4FileInfo = { videoTracks: track ? [track] : [] };
        fake.onReady?.(info);
      } else if (started && remaining > 0) {
        const batch: Mp4Sample[] = Array.from({ length: remaining }, (_, i) => ({
          data: new Uint8Array([1]),
          cts: emitted + i,
          dts: emitted + i,
          duration: 1,
          timescale: 30,
          is_sync: emitted + i === 0,
          number: emitted + i,
        }));
        emitted += remaining;
        remaining = 0;
        fake.onSamples?.(track?.id ?? 1, null, batch);
      }
      return buf.fileStart + buf.byteLength;
    },
    start(): void {
      started = true;
      fake.startCalls += 1;
    },
    stop(): void {
      started = false;
      fake.stopCalls += 1;
    },
    flush(): void {},
    setExtractionOptions(trackId, _user, options): void {
      fake.extractionOptions = { trackId, nbSamples: options.nbSamples };
    },
    getTrackById(): { mdia: { minf: { stbl: { stsd: { entries: [] } } } } } {
      return { mdia: { minf: { stbl: { stsd: { entries: [] } } } } };
    },
    releaseUsedSamples(trackId, sampleNumber): void {
      fake.releaseCalls.push([trackId, sampleNumber]);
    },
  };
  return fake;
}

describe("runStreamDemux", () => {
  test("sets nbSamples=100 extraction options and rejects when zero samples are extracted", async () => {
    const file = new File([new Uint8Array(300)], "clip.mp4");
    const mock = makeFakeMp4File(makeTrack(), 0);

    await expect(
      runStreamDemux(file, mock, () => undefined, () => {}, 100)
    ).rejects.toThrow("no video samples extracted");

    expect(mock.extractionOptions).toEqual({ trackId: 1, nbSamples: 100 });
  });

  test("rejects when the file has no video track", async () => {
    const file = new File([new Uint8Array(300)], "clip.mp4");
    const mock = makeFakeMp4File(null, 0);

    await expect(
      runStreamDemux(file, mock, () => undefined, () => {}, 100)
    ).rejects.toThrow("no video track found");
  });

  test("streams samples with watermark stop/start and monotonic releaseUsedSamples", async () => {
    const file = new File([new Uint8Array(300)], "clip.mp4");
    const mock = makeFakeMp4File(makeTrack({ nb_samples: 130 }), 130);

    let resolveReady!: (r: DemuxReady) => void;
    const readyPromise = new Promise<DemuxReady>((resolve) => {
      resolveReady = resolve;
    });
    const done = runStreamDemux(file, mock, () => undefined, resolveReady, 100);

    const ready = await readyPromise;
    expect(ready.width).toBe(1920);
    expect(ready.height).toBe(1080);

    const pulled: number[] = [];
    for (;;) {
      const s = await ready.queue.pull();
      if (s === null) {
        break;
      }
      pulled.push(s.number);
      ready.release(s.number);
    }
    await done;

    // Every sample streamed through in order.
    expect(pulled).toHaveLength(130);
    expect(pulled[0]).toBe(0);
    expect(pulled[129]).toBe(129);
    // High-water tripped (130 > 100) → stop; low-water recovery → a second start.
    expect(mock.stopCalls).toBeGreaterThanOrEqual(1);
    expect(mock.startCalls).toBeGreaterThanOrEqual(2);
    // releaseUsedSamples advanced contiguously, ending at the last sample number.
    expect(mock.releaseCalls[mock.releaseCalls.length - 1]).toEqual([1, 129]);
  });

  test("abort() rejects pending pulls and stops the demux", async () => {
    const file = new File([new Uint8Array(300)], "clip.mp4");
    const mock = makeFakeMp4File(makeTrack({ nb_samples: 130 }), 130);

    let resolveReady!: (r: DemuxReady) => void;
    const readyPromise = new Promise<DemuxReady>((resolve) => {
      resolveReady = resolve;
    });
    const done = runStreamDemux(file, mock, () => undefined, resolveReady, 100);
    // Swallow: aborting resolves `done` (it does not reject on a clean abort).
    const settled = done.catch(() => {});

    const ready = await readyPromise;
    ready.abort(new Error("consumer bailed"));

    // fail() lets any already-queued samples drain first, then pulls reject —
    // so drain to the rejection rather than assuming an empty queue.
    let rejection: Error | null = null;
    try {
      for (;;) {
        const s = await ready.queue.pull();
        if (s === null) {
          break;
        }
      }
    } catch (err) {
      rejection = err as Error;
    }
    expect(rejection?.message).toBe("consumer bailed");
    expect(mock.stopCalls).toBeGreaterThanOrEqual(1);
    await settled;
  });
});
