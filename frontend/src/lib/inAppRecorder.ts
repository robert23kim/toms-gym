import { isNative } from "./identity";

// MP4 only: a WebM recording carries no frame count, which the analysis engine reads to time a lift.
const MIME_CANDIDATES = ["video/mp4;codecs=avc1.42E01F", "video/mp4"];

export const RECORDER_VIDEO_BITRATE = 2_500_000;
export const MAX_RECORDING_MS = 10 * 60 * 1000;

export const pickRecorderMimeType = (): string | null => {
  if (typeof MediaRecorder === "undefined") return null;
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
};

/** True only inside the Android app, and only when its WebView can record MP4 from a camera. */
export const canRecordInApp = (): boolean => {
  if (!isNative()) return false;
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return false;
  return pickRecorderMimeType() !== null;
};

const recorderTakes = new WeakSet<File>();

export const markRecorderTake = (file: File): File => {
  recorderTakes.add(file);
  return file;
};

/** A take from the in-app recorder is already 720p at the compressor's bitrate, so uploads skip compression. */
export const isRecorderTake = (file: File): boolean => recorderTakes.has(file);

const two = (n: number): string => String(n).padStart(2, "0");

export const recordingFileName = (now: Date): string =>
  `recording-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-` +
  `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.mp4`;
