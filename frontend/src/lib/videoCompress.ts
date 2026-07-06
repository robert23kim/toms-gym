/**
 * Client-side video compression for the upload flow.
 *
 * Phone videos are frequently 50–200 MB at full sensor resolution; re-encoding
 * them down to 720p H.264 before upload shrinks the transfer by an order of
 * magnitude and gets large uploads off flaky mobile connections faster. All of
 * this runs in the browser so the backend never has to touch the original.
 *
 * Two pipelines, tried in order:
 *   1. WebCodecs — demux the source MP4 with mp4box, decode with `VideoDecoder`,
 *      scale each frame onto an `OffscreenCanvas`, re-encode with `VideoEncoder`,
 *      and mux the result with mp4-muxer. Fast, hardware-accelerated, exact.
 *   2. MediaRecorder — play the file in a hidden `<video>`, paint frames onto a
 *      canvas at the target height, capture the canvas stream and record it.
 *      Slower and only as good as the platform recorder, but widely supported.
 *
 * CRITICAL CONTRACT: `compressVideo` must NEVER throw and must never make the
 * file bigger. On any error, an unsupported browser, or a result that isn't at
 * least ~10% smaller than the input, it returns the ORIGINAL file untouched.
 *
 * AUDIO: dropped for v1. The decode→scale→encode path only carries the video
 * track; threading an `AudioEncoder`/AAC pass-through through mp4-muxer is a
 * follow-up. Lifting/bowling/golf clips are analyzed visually, so silent output
 * is acceptable for now. (The MediaRecorder fallback would carry audio, but we
 * deliberately mute it there too for parity.)
 */

import type {
  ChunkFeeder,
  Mp4BoxBufferCtor,
  Mp4DataStream,
  Mp4File,
  Mp4FileInfo,
  Mp4Trak,
  Mp4VideoTrackInfo,
} from "./mp4Stream";
import { AsyncSampleQueue, createChunkFeeder } from "./mp4Stream";

export interface CompressOptions {
  /** Target output height in pixels; width is derived to preserve aspect. Default 720. */
  maxHeight?: number;
  /** Target video bitrate in bits/sec passed to the encoder. Default 2_500_000. */
  videoBitrate?: number;
  /**
   * When true, only the hardware WebCodecs pipeline may run; the MediaRecorder
   * fallback (which plays the whole video back in realtime to re-record it) is
   * skipped and the original file is returned instead. Use when a slow encode
   * costs more than the transfer bytes it saves. Default false.
   */
  fastPathOnly?: boolean;
  /**
   * Optional telemetry sink for skip/fallback reasons the caller can't observe
   * from the outside (compressVideo never throws, so a silent fallback would
   * otherwise be indistinguishable from "compression wasn't attempted"). Signature
   * matches `uploadJourney.markStage` exactly so callers can pass it directly —
   * this module has no import-time dependency on uploadJourney and is a no-op
   * when omitted.
   */
  onBreadcrumb?: (stage: string, extra?: Record<string, unknown>) => void;
}

const DEFAULT_MAX_HEIGHT = 720;
const DEFAULT_VIDEO_BITRATE = 2_500_000;

/**
 * Above this track duration, the WebCodecs pipeline is skipped entirely: at the
 * default 2.5 Mbps bitrate a compressed output runs ~19 MB/min, and `mp4-muxer`'s
 * `ArrayBufferTarget` holds the whole muxed output in memory, so a 30-minute
 * video would buffer ~560 MB before it can be returned. Longer clips upload as
 * the original instead (chunked, memory-safe transfer paths handle any size).
 */
const MAX_DURATION_SECONDS = 15 * 60;

/**
 * Thrown when a track's duration/timescale (known once the demux reaches
 * `onReady`) exceeds {@link MAX_DURATION_SECONDS}. Caught by `compressVideo`'s
 * existing catch-and-fall-through, same as any other WebCodecs failure.
 */
export class DurationTooLongError extends Error {
  constructor(public readonly durationSeconds: number) {
    super(
      `video duration ${durationSeconds.toFixed(1)}s exceeds the ${MAX_DURATION_SECONDS}s compression cap`
    );
    this.name = "DurationTooLongError";
  }
}

/**
 * Thrown when `VideoDecoder.isConfigSupported` rejects the source track's codec
 * config. iPhone's default capture codec is HEVC (`hvc1`/`hev1`); Safari's
 * VideoDecoder supports it, but not every browser does. Caught by
 * `compressVideo`'s existing catch-and-fall-through, same as any other
 * WebCodecs failure — callers that want to skip the (slow, realtime)
 * MediaRecorder fallback on an unsupported codec should pass `fastPathOnly`.
 */
export class DecodeUnsupportedError extends Error {
  constructor(public readonly codec: string) {
    super(`decoder config unsupported for codec "${codec}"`);
    this.name = "DecodeUnsupportedError";
  }
}

/**
 * True when a track's duration (in its own `timescale` units) exceeds
 * {@link MAX_DURATION_SECONDS}. A missing/zero timescale never trips the gate —
 * we only skip compression when we can positively confirm the video is long.
 */
export function exceedsMaxDuration(duration: number, timescale: number): boolean {
  if (!duration || !timescale) {
    return false;
  }
  return duration / timescale > MAX_DURATION_SECONDS;
}

/**
 * Max frames allowed to sit unprocessed in the decoder/encoder queues at once.
 * The feed loop blocks once either queue exceeds this, so we hold only a handful
 * of in-flight frame buffers instead of the whole video. Without this cap the
 * loop enqueues every sample synchronously (thousands of frames), pinning that
 * many decoded/encoding buffers in native memory and OOM-crashing the browser
 * tab ("Aw, Snap!") on long phone videos — all before any upload begins.
 */
const MAX_INFLIGHT_FRAMES = 8;

/**
 * If the codec queues fail to drain for this long while feeding a single frame,
 * the encoder is wedged — throw so compressVideo falls back to MediaRecorder /
 * the original file instead of hanging the upload forever.
 */
const QUEUE_STALL_TIMEOUT_MS = 30_000;

/** Require this much shrinkage or we keep the original — re-encoding tiny files isn't worth it. */
const MIN_SHRINK_RATIO = 0.9;

/**
 * Samples pulled from mp4box per `onSamples` batch. Bounds how many extracted
 * samples arrive at once (mp4box would otherwise hand back the whole track in a
 * single callback), feeding the bounded `AsyncSampleQueue` in even increments.
 */
const SAMPLE_BATCH = 100;

/** Fallback framerate when the source track carries no usable duration/timescale. */
const DEFAULT_FRAMERATE = 30;

/**
 * Derive an integer framerate from a track's sample count and duration, avoiding
 * the whole-sample-array sum the buffered demux used. `duration`/`timescale` are
 * in the track's own time units; framerate ≈ `nb_samples / (duration/timescale)`.
 * Falls back to {@link DEFAULT_FRAMERATE} when either is missing or non-positive,
 * and never returns below 1 fps.
 */
export function deriveFramerate(
  nbSamples: number,
  duration: number,
  timescale: number
): number {
  if (!duration || !timescale) {
    return DEFAULT_FRAMERATE;
  }
  const seconds = duration / timescale;
  if (seconds <= 0) {
    return DEFAULT_FRAMERATE;
  }
  return Math.max(1, Math.round(nbSamples / seconds));
}

/**
 * H.264 codec strings to probe with `VideoEncoder.isConfigSupported`, cheapest
 * profile first. `avc1.42E01F` is Constrained Baseline @ L3.1 (the most broadly
 * playable); the others step up to Main and High for hardware that prefers them.
 */
const H264_CODEC_CANDIDATES = ["avc1.42E01F", "avc1.4D401F", "avc1.640020"] as const;

/**
 * Conservative capability probe. True only when every primitive the WebCodecs
 * pipeline needs is present. Callers should still treat `compressVideo` as the
 * source of truth — it falls back to the original even when this returns true.
 */
export function canCompressVideo(): boolean {
  return (
    typeof VideoEncoder !== "undefined" &&
    typeof VideoDecoder !== "undefined" &&
    typeof OffscreenCanvas !== "undefined"
  );
}

/**
 * Compress `file` to ~720p H.264 MP4. Returns a NEW `File` (basename + ".mp4",
 * type "video/mp4") on success, or the original `file` unchanged on any failure
 * or insufficient size win. Never throws. `onProgress` reports 0..100.
 */
export async function compressVideo(
  file: File,
  opts?: CompressOptions,
  onProgress?: (pct: number) => void
): Promise<File> {
  const maxHeight = opts?.maxHeight ?? DEFAULT_MAX_HEIGHT;
  const videoBitrate = opts?.videoBitrate ?? DEFAULT_VIDEO_BITRATE;
  const onBreadcrumb = opts?.onBreadcrumb ?? ((): void => {});

  const report = (pct: number): void => {
    if (onProgress) {
      // Clamp defensively — a flaky decoder can over- or under-shoot.
      onProgress(Math.max(0, Math.min(100, Math.round(pct))));
    }
  };

  report(0);

  // Primary path: WebCodecs + mp4box demux + mp4-muxer mux.
  let durationTooLong = false;
  if (canCompressVideo()) {
    try {
      const compressed = await compressWithWebCodecs(
        file,
        maxHeight,
        videoBitrate,
        report,
        onBreadcrumb
      );
      if (compressed && isWorthwhile(compressed, file)) {
        report(100);
        return compressed;
      }
    } catch (err) {
      // Swallow — fall through to the MediaRecorder path, unless the video is
      // simply too long: MediaRecorder plays the source back in realtime, so
      // a video too long for the WebCodecs pipeline is too long for that one
      // too (a 20-minute video would take ~20 minutes to "compress").
      durationTooLong = err instanceof DurationTooLongError;
    }
  }

  // Fallback path: HTMLVideoElement playback → canvas → MediaRecorder.
  // Runs at ~realtime (it literally plays the video), so fast-only callers
  // would rather ship the original bytes than pay it.
  if (!opts?.fastPathOnly && !durationTooLong) {
    try {
      const recorded = await compressWithMediaRecorder(file, maxHeight, videoBitrate, report);
      if (recorded && isWorthwhile(recorded, file)) {
        report(100);
        return recorded;
      }
    } catch {
      // Swallow — fall through to returning the original.
    }
  }

  // Final fallback: the untouched original.
  report(100);
  return file;
}

/** True when `out` is at least MIN_SHRINK_RATIO smaller than `original`. */
function isWorthwhile(out: File, original: File): boolean {
  return out.size > 0 && out.size <= original.size * MIN_SHRINK_RATIO;
}

/** Strip a file extension so we can append ".mp4". */
function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Round to the nearest even integer ≥ 2 — H.264 requires even dimensions. */
function evenDimension(value: number): number {
  const rounded = Math.round(value);
  const even = rounded - (rounded % 2);
  return Math.max(2, even);
}

/**
 * Compute the scaled, even output dimensions for a source frame, clamped so the
 * height never exceeds `maxHeight` (and never upscales a smaller source).
 */
function targetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxHeight: number
): { width: number; height: number } {
  const outHeight = Math.min(maxHeight, srcHeight);
  const scale = outHeight / srcHeight;
  return {
    width: evenDimension(srcWidth * scale),
    height: evenDimension(outHeight),
  };
}

// ---------------------------------------------------------------------------
// mp4box runtime typing
//
// The published `mp4box` types (v2.x) are heavily alias-minified and not usable
// against the documented runtime surface, so we declare the narrow slice we use
// ourselves. These mirror the long-stable mp4box.js JS API. The structural
// types (Mp4File, Mp4Sample, track-info, MP4BoxBuffer, avcC/hvcC plumbing,
// imported above) live in mp4Stream.ts, which the streaming demux primitives
// also depend on; only the dynamic-import module shape below is specific to
// this file's (still whole-file) WebCodecs pipeline.
// ---------------------------------------------------------------------------

/** mp4box's DataStream constructor flag for big-endian writes (avcC is big-endian). */
const MP4BOX_BIG_ENDIAN = 1;

interface Mp4BoxModule {
  createFile(): Mp4File;
  MP4BoxBuffer: Mp4BoxBufferCtor;
  DataStream: new (
    buffer?: ArrayBuffer,
    byteOffset?: number,
    endianness?: number
  ) => Mp4DataStream;
}

/**
 * Extract the codec-private decoder configuration (avcC / hvcC box bytes) the
 * `VideoDecoder` needs in its `description`. mp4box gives us the parsed box; we
 * re-serialize it and strip the 8-byte box header (size + fourcc) to get the raw
 * config record.
 */
function extractDecoderDescription(
  mp4box: Mp4BoxModule,
  trak: Mp4Trak
): Uint8Array | undefined {
  const entry = trak.mdia.minf.stbl.stsd.entries[0];
  const configBox = entry?.avcC ?? entry?.hvcC;
  if (!configBox) {
    return undefined;
  }
  const stream = new mp4box.DataStream(undefined, 0, MP4BOX_BIG_ENDIAN);
  configBox.write(stream);
  // Box layout: [4 bytes size][4 bytes fourcc][config record...]. Skip the header.
  return new Uint8Array(stream.buffer, 8);
}

/**
 * Everything the WebCodecs pipeline needs once mp4box has parsed the moov, handed
 * once to `streamDemux`'s `onReady` callback. `queue` streams the encoded samples;
 * `release` and `abort` let the consumer free mp4box's retained copies and tear the
 * demux down cleanly on a mid-stream failure.
 */
export interface DemuxReady {
  track: Mp4VideoTrackInfo;
  codec: string;
  description: Uint8Array | undefined;
  width: number;
  height: number;
  queue: AsyncSampleQueue;
  /** Mark a sample number fully consumed; frees mp4box's retained copies contiguously. */
  release: (sampleNumber: number) => void;
  /** Stop the demux and reject any pending/future pulls with `err`. */
  abort: (err: Error) => void;
}

/**
 * Streaming demux core, decoupled from the mp4box module import so it can be
 * driven by a mocked `Mp4File` under jsdom. Feeds `file` to `mp4file` in bounded
 * chunks, extracts samples 100 at a time into a bounded queue, and applies
 * backpressure by pausing the feeder AND `mp4file.stop()` above the high-water
 * mark, resuming both at the low-water mark. As the consumer releases samples,
 * `mp4file.releaseUsedSamples` frees mp4box's internal copies so peak memory is
 * O(inflight samples), not O(file). Resolves once the file is fully demuxed and
 * the queue closed; rejects (and fails the queue) on read error, a missing video
 * track, or zero extracted samples.
 */
export function runStreamDemux(
  file: File,
  mp4file: Mp4File,
  describe: (trak: Mp4Trak) => Uint8Array | undefined,
  onReady: (ready: DemuxReady) => void,
  chunkSize?: number
): Promise<void> {
  let feeder: ChunkFeeder;
  let trackId = -1;
  let sampleCount = 0;
  let readyFired = false;
  let aborted = false;

  const queue = new AsyncSampleQueue({
    highWaterMark: SAMPLE_BATCH,
    lowWaterMark: 25,
    onHighWater: (): void => {
      feeder.pause();
      mp4file.stop();
    },
    onLowWater: (): void => {
      mp4file.start();
      feeder.resume();
    },
  });

  const release = (sampleNumber: number): void => {
    const advanced = queue.release(sampleNumber);
    if (advanced !== null && trackId >= 0) {
      mp4file.releaseUsedSamples(trackId, advanced);
    }
  };

  const abort = (err: Error): void => {
    aborted = true;
    mp4file.stop();
    feeder.abort();
    queue.fail(err);
  };

  mp4file.onError = (_module, msg): void => {
    queue.fail(new Error(`mp4box demux error: ${msg}`));
  };

  mp4file.onReady = (info: Mp4FileInfo): void => {
    if (aborted) {
      return;
    }
    const track = info.videoTracks[0];
    if (!track) {
      queue.fail(new Error("no video track found"));
      return;
    }
    const width = track.video?.width ?? track.track_width ?? 0;
    const height = track.video?.height ?? track.track_height ?? 0;
    if (!width || !height) {
      queue.fail(new Error("video track missing dimensions"));
      return;
    }
    trackId = track.id;
    const trak = mp4file.getTrackById(track.id);
    const description = trak ? describe(trak) : undefined;
    readyFired = true;
    mp4file.setExtractionOptions(track.id, null, { nbSamples: SAMPLE_BATCH });
    onReady({ track, codec: track.codec, description, width, height, queue, release, abort });
    mp4file.start();
  };

  mp4file.onSamples = (_trackId, _user, batch): void => {
    if (aborted) {
      return;
    }
    sampleCount += batch.length;
    queue.push(batch);
  };

  feeder = createChunkFeeder(file, mp4file, chunkSize);

  return feeder.done.then(
    (): void => {
      if (aborted) {
        return;
      }
      if (!readyFired) {
        const err = new Error("no video track found");
        queue.fail(err);
        throw err;
      }
      if (sampleCount === 0) {
        const err = new Error("no video samples extracted");
        queue.fail(err);
        throw err;
      }
      queue.close();
    },
    (err: unknown): never => {
      const e = err instanceof Error ? err : new Error(String(err));
      queue.fail(e);
      throw e;
    }
  );
}

/**
 * Stream-demux `file` with a real mp4box instance, resolving the codec-private
 * description via the module's `DataStream`. Thin wrapper over
 * {@link runStreamDemux} that owns the dynamic mp4box import.
 */
export function streamDemux(
  file: File,
  onReady: (ready: DemuxReady) => void
): Promise<void> {
  return import("mp4box").then((mod) => {
    const mp4box = mod as unknown as Mp4BoxModule;
    const mp4file = mp4box.createFile();
    return runStreamDemux(
      file,
      mp4file,
      (trak) => extractDecoderDescription(mp4box, trak),
      onReady
    );
  });
}

/** Find the first H.264 codec string the encoder will accept at the given size/bitrate. */
async function pickSupportedH264Codec(
  width: number,
  height: number,
  bitrate: number,
  framerate: number
): Promise<string | undefined> {
  for (const codec of H264_CODEC_CANDIDATES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate,
      });
      if (support.supported) {
        return codec;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return undefined;
}

/**
 * WebCodecs pipeline: stream-demux → decode → scale-on-canvas → encode → mux.
 * Returns the compressed File, or throws so the caller can fall back.
 *
 * Peak memory is O(MAX_INFLIGHT_FRAMES decoded frames + queued samples +
 * output buffer): the demux streams the file in 8 MiB chunks, buffers at most
 * ~SAMPLE_BATCH encoded samples ahead of the decoder, and releases mp4box's
 * copies as it goes — no whole-file `arrayBuffer()` and no all-samples array.
 */
async function compressWithWebCodecs(
  file: File,
  maxHeight: number,
  videoBitrate: number,
  report: (pct: number) => void,
  onBreadcrumb: (stage: string, extra?: Record<string, unknown>) => void
): Promise<File> {
  // Kick off the streaming demux; `onReady` fires once mp4box has the moov. The
  // feeder runs in the background applying its own backpressure via the queue.
  let demuxDone!: Promise<void>;
  const ready = await new Promise<DemuxReady>((resolve, reject) => {
    demuxDone = streamDemux(file, resolve);
    // If demux fails before ever reaching onReady, unblock this wait.
    demuxDone.catch(reject);
  });
  report(10);

  // Duration gate: check before any decode/encode setup so a too-long video
  // never reaches the ArrayBufferTarget muxer that would buffer it whole.
  if (exceedsMaxDuration(ready.track.duration, ready.track.timescale)) {
    const durationSeconds = ready.track.duration / ready.track.timescale;
    onBreadcrumb("compress-skip-duration", {
      durationSeconds: Math.round(durationSeconds),
      maxDurationSeconds: MAX_DURATION_SECONDS,
    });
    const err = new DurationTooLongError(durationSeconds);
    ready.abort(err);
    throw err;
  }

  const { width: outWidth, height: outHeight } = targetDimensions(
    ready.width,
    ready.height,
    maxHeight
  );
  const framerate = deriveFramerate(
    ready.track.nb_samples,
    ready.track.duration,
    ready.track.timescale
  );

  // Probe the source decoder config before configuring. iPhone's default
  // capture codec is HEVC (hvc1/hev1); Safari's VideoDecoder supports it, but
  // not every browser does — surface a typed error so callers using
  // `fastPathOnly` (Task 1.5) fall straight through to the original file
  // instead of paying for the realtime MediaRecorder pipeline.
  const decoderConfig: VideoDecoderConfig = {
    codec: ready.codec,
    description: ready.description,
  };
  let decoderSupported = false;
  try {
    decoderSupported = (await VideoDecoder.isConfigSupported(decoderConfig)).supported === true;
  } catch {
    decoderSupported = false;
  }
  if (!decoderSupported) {
    onBreadcrumb("compress-hevc-unsupported", { codec: ready.codec });
    const err = new DecodeUnsupportedError(ready.codec);
    ready.abort(err);
    throw err;
  }

  const codec = await pickSupportedH264Codec(outWidth, outHeight, videoBitrate, framerate);
  if (!codec) {
    ready.abort(new Error("no supported H.264 encoder config"));
    throw new Error("no supported H.264 encoder config");
  }

  // mp4-muxer is dynamically imported so it (and mp4box) stay out of the main bundle.
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: outWidth, height: outHeight, frameRate: framerate },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  const canvas = new OffscreenCanvas(outWidth, outHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    ready.abort(new Error("OffscreenCanvas 2D context unavailable"));
    throw new Error("OffscreenCanvas 2D context unavailable");
  }

  let encodeError: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err;
    },
  });
  encoder.configure({
    codec,
    width: outWidth,
    height: outHeight,
    bitrate: videoBitrate,
    framerate,
  });

  // Decoder emits VideoFrames; we scale each onto the canvas and re-encode it,
  // then immediately close it (VideoFrames hold scarce GPU/decoder buffers).
  let decoded = 0;
  const total = ready.track.nb_samples || 1;
  let decodeError: unknown = null;

  const decoder = new VideoDecoder({
    output: (frame) => {
      try {
        ctx.drawImage(frame, 0, 0, outWidth, outHeight);
        const keyFrame = decoded % framerate === 0; // force periodic keyframes
        const encFrame = new VideoFrame(canvas, {
          timestamp: frame.timestamp,
          duration: frame.duration ?? undefined,
        });
        encoder.encode(encFrame, { keyFrame });
        encFrame.close();
      } catch (err) {
        decodeError = err;
      } finally {
        frame.close();
        decoded += 1;
        // Decode is the dominant cost; map it across 10→90% of the bar.
        report(10 + Math.round((decoded / total) * 80));
      }
    },
    error: (err) => {
      decodeError = err;
    },
  });
  decoder.configure(decoderConfig);

  try {
    // Pull encoded samples from the demux queue in decode order, applying
    // backpressure: never let more than MAX_INFLIGHT_FRAMES sit unprocessed in
    // the decoder/encoder queues. This caps native frame-buffer memory to a
    // handful of frames regardless of video length. Each released sample lets
    // the demux free mp4box's retained copy. timestamp/duration in microseconds.
    for (;;) {
      if (decodeError || encodeError) {
        break;
      }
      const waitStart = performance.now();
      while (
        decoder.decodeQueueSize > MAX_INFLIGHT_FRAMES ||
        encoder.encodeQueueSize > MAX_INFLIGHT_FRAMES
      ) {
        if (decodeError || encodeError) {
          break;
        }
        if (performance.now() - waitStart > QUEUE_STALL_TIMEOUT_MS) {
          throw new Error("video compression stalled (codec queue did not drain)");
        }
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      if (decodeError || encodeError) {
        break;
      }
      const s = await ready.queue.pull();
      if (s === null) {
        break;
      }
      const tsMicros = Math.round((s.cts / s.timescale) * 1_000_000);
      const durMicros = Math.round((s.duration / s.timescale) * 1_000_000);
      const chunk = new EncodedVideoChunk({
        type: s.is_sync ? "key" : "delta",
        timestamp: tsMicros,
        duration: durMicros,
        data: s.data,
      });
      decoder.decode(chunk);
      // The chunk copied `s.data`, so mp4box's copy is now free to release.
      ready.release(s.number);
    }

    await decoder.flush();
    await encoder.flush();
  } catch (err) {
    ready.abort(err instanceof Error ? err : new Error(String(err)));
    safeClose(decoder);
    safeClose(encoder);
    throw err;
  }

  decoder.close();
  encoder.close();

  if (decodeError) {
    ready.abort(decodeError instanceof Error ? decodeError : new Error(String(decodeError)));
    throw decodeError instanceof Error ? decodeError : new Error(String(decodeError));
  }
  if (encodeError) {
    ready.abort(encodeError instanceof Error ? encodeError : new Error(String(encodeError)));
    throw encodeError instanceof Error ? encodeError : new Error(String(encodeError));
  }

  // On the happy path the queue is already closed and this is settled; awaiting
  // it surfaces any late demux read error before we commit to the output.
  await demuxDone;

  muxer.finalize();
  const target = muxer.target as InstanceType<typeof ArrayBufferTarget>;
  report(95);

  const blob = new Blob([target.buffer], { type: "video/mp4" });
  return new File([blob], `${baseName(file.name)}.mp4`, { type: "video/mp4" });
}

/** Close a codec without letting a double-close/teardown error mask the real failure. */
function safeClose(codec: { close: () => void }): void {
  try {
    codec.close();
  } catch {
    // Already closed or errored — nothing to recover.
  }
}

/**
 * MediaRecorder fallback: play the file in a hidden <video>, paint each frame to
 * a canvas downscaled to `maxHeight`, capture the canvas stream and record it.
 * Audio is intentionally not captured (parity with the WebCodecs path).
 */
async function compressWithMediaRecorder(
  file: File,
  maxHeight: number,
  videoBitrate: number,
  report: (pct: number) => void
): Promise<File> {
  if (typeof MediaRecorder === "undefined" || typeof document === "undefined") {
    throw new Error("MediaRecorder unavailable");
  }

  const mimeType = pickRecorderMimeType();
  if (!mimeType) {
    throw new Error("no supported MediaRecorder mimeType");
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = (): void => resolve();
      video.onerror = (): void => reject(new Error("video metadata load failed"));
    });

    const srcWidth = video.videoWidth;
    const srcHeight = video.videoHeight;
    if (!srcWidth || !srcHeight) {
      throw new Error("video has no dimensions");
    }

    const { width: outWidth, height: outHeight } = targetDimensions(srcWidth, srcHeight, maxHeight);
    const duration = Number.isFinite(video.duration) ? video.duration : 0;

    const canvas = document.createElement("canvas");
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("canvas 2D context unavailable");
    }

    // captureStream at 30fps; MediaRecorder pulls frames we paint each rAF.
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: videoBitrate,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e: BlobEvent): void => {
      if (e.data.size > 0) {
        chunks.push(e.data);
      }
    };

    const recordingDone = new Promise<void>((resolve, reject) => {
      recorder.onstop = (): void => resolve();
      recorder.onerror = (): void => reject(new Error("MediaRecorder error"));
    });

    recorder.start();

    // Paint frames until the source finishes playing, reporting progress against
    // duration as we go.
    let rafId = 0;
    const paint = (): void => {
      ctx.drawImage(video, 0, 0, outWidth, outHeight);
      if (duration > 0) {
        report(Math.min(95, (video.currentTime / duration) * 95));
      }
      rafId = requestAnimationFrame(paint);
    };

    await video.play();
    paint();

    await new Promise<void>((resolve, reject) => {
      video.onended = (): void => resolve();
      video.onerror = (): void => reject(new Error("video playback error"));
    });

    cancelAnimationFrame(rafId);
    recorder.stop();
    await recordingDone;

    const outType = mimeType.startsWith("video/mp4") ? "video/mp4" : "video/webm";
    const blob = new Blob(chunks, { type: outType });
    // We always name it .mp4 per contract; the bytes may be webm on browsers
    // that only support that container, but the upload flow keys off extension
    // and the backend sniffs content — keep the contract simple here.
    return new File([blob], `${baseName(file.name)}.mp4`, { type: outType });
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute("src");
    video.load();
  }
}

/** Prefer an MP4 recorder container, then WebM; undefined if neither works. */
function pickRecorderMimeType(): string | undefined {
  const candidates = [
    "video/mp4;codecs=avc1.42E01F",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return undefined;
}
