/**
 * Policy gate for client-side video compression.
 *
 * The compression pipeline (videoCompress.ts) now streams the demux (bounded
 * sample queue, no whole-file buffering) and gates on duration, so the WebKit
 * jetsam risk that originally forced "never compress on iOS" is gone for the
 * WebCodecs path. iOS still gets 'fast-only' mode — WebCodecs or the original,
 * never the slow realtime MediaRecorder fallback — and every platform keeps a
 * hard size cap above which whole-file compression isn't worth attempting.
 * Skipped files upload as originals through the chunked/parallel paths, which
 * slice the Blob and are memory-safe regardless.
 */

export interface CompressionDecision {
  compress: boolean;
  /**
   * 'auto' — hardware WebCodecs encode when supported, MediaRecorder
   *   realtime fallback otherwise.
   * 'fast-only' — for iOS: WebCodecs or the original, never the realtime
   *   MediaRecorder fallback (too slow to be worth the battery/thermal cost
   *   on a phone that's about to jetsam-kill the tab anyway).
   */
  mode: "auto" | "fast-only";
  /**
   * Why, for telemetry. "duration-too-long" is part of the union for
   * telemetry-shape consistency but is never returned from here — duration
   * isn't known at gate time, only once videoCompress starts demuxing — so
   * that reason is reported via its own markStage breadcrumb instead.
   */
  reason: "ok" | "ok-ios-fast-only" | "file-too-large" | "duration-too-long";
}

/** Sanity cap: above this, encode time isn't worth it on any platform. */
export const COMPRESS_MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB

/**
 * True for any iOS/iPadOS device. iPadOS 13+ reports a desktop-Mac UA string,
 * so a "Macintosh" UA with multiple touch points is treated as iPad.
 */
function isIosWebKit(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function shouldCompress(
  fileSizeBytes: number,
  userAgent: string,
  maxTouchPoints: number
): CompressionDecision {
  if (fileSizeBytes > COMPRESS_MAX_BYTES) {
    return { compress: false, mode: "auto", reason: "file-too-large" };
  }
  if (isIosWebKit(userAgent, maxTouchPoints)) {
    return { compress: true, mode: "fast-only", reason: "ok-ios-fast-only" };
  }
  return { compress: true, mode: "auto", reason: "ok" };
}
