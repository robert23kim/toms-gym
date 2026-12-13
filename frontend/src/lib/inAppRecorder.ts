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

/** Clockwise degrees the stored picture must turn to stand upright (the backend's video_rotation). */
export type VideoRotation = 0 | 90 | 180 | 270;
export type CameraFacing = "user" | "environment";
export interface Gravity {
  x: number;
  y: number;
  z: number;
}

const FLAT_BELOW = 4.9;

/**
 * Which turn makes the take upright, from accelerationIncludingGravity (+9.8 on the axis pointing up).
 * Derived, not measured on a phone: the device proof in docs/sessions/2026-12-06-tom-jess-uploads decides.
 */
export const rotationFromGravity = (g: Gravity, facing: CameraFacing, screenAngle: number): VideoRotation | null => {
  if (screenAngle !== 0) return null;
  const ax = Math.abs(g.x);
  const ay = Math.abs(g.y);
  if (Math.max(ax, ay) < FLAT_BELOW) return null;
  if (ay >= ax) return g.y > 0 ? 0 : 180;
  const leftEdgeDown = g.x > 0;
  if (facing === "user") return leftEdgeDown ? 90 : 270;
  return leftEdgeDown ? 270 : 90;
};

/** Clockwise degrees the on-screen readout turns so it reads upright on a turned phone; camera facing does not matter. */
export type ReadoutTurn = 0 | 90 | 180 | 270;

export const TURN_HOLD_MS = 400;

export const readoutTurn = (g: Gravity): ReadoutTurn | null => {
  const ax = Math.abs(g.x);
  const ay = Math.abs(g.y);
  if (Math.max(ax, ay) < FLAT_BELOW) return null;
  if (ay >= ax) return g.y > 0 ? 0 : 180;
  return g.x > 0 ? 90 : 270;
};

export const readoutClock = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export const readoutLines = (ms: number): [string, string] => {
  const total = Math.floor(ms / 1000);
  return [String(Math.floor(total / 60)).padStart(2, "0"), String(total % 60).padStart(2, "0")];
};

/** The one-line readout's width in em (digits, colon and padding, Roboto Bold), which sizes its font. */
export const readoutRun = (line: string): number => (line.length > 4 ? 2.74 : 2.17);

export type ReadoutLayout = "stack" | "line" | "land";
interface Size {
  w: number;
  h: number;
}

/** Scale that keeps the readout inside its layout's limits when text zoom or a fallback font inflates it; 1 otherwise. */
export const readoutFit = (layout: ReadoutLayout, area: Size, box: Size): number => {
  if (area.w <= 0 || area.h <= 0 || box.w <= 0 || box.h <= 0) return 1;
  const [availW, availH] =
    layout === "stack" ? [0.86 * area.w, area.h - 140] : layout === "line" ? [area.h - 8, 0.57 * area.w] : [area.w - 16, area.h - 16];
  return Math.max(0, Math.min(1, availW / box.w, availH / box.h));
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const medianGravity = (samples: Gravity[]): Gravity | null =>
  samples.length === 0
    ? null
    : { x: median(samples.map((s) => s.x)), y: median(samples.map((s) => s.y)), z: median(samples.map((s) => s.z)) };

const recorderTakes = new WeakMap<File, VideoRotation | null>();

export const markRecorderTake = (file: File, rotation: VideoRotation | null = null): File => {
  recorderTakes.set(file, rotation);
  return file;
};

/** A take from the in-app recorder is already 720p at the compressor's bitrate, so uploads skip compression. */
export const isRecorderTake = (file: File): boolean => recorderTakes.has(file);

export const recorderRotation = (file: File): VideoRotation | null => recorderTakes.get(file) ?? null;

/** Upload fields only a recorder take with a known orientation adds; everything else adds nothing. */
export const recorderUploadFields = (file: File): { video_rotation?: VideoRotation } => {
  const rotation = recorderRotation(file);
  return rotation === null ? {} : { video_rotation: rotation };
};

const two = (n: number): string => String(n).padStart(2, "0");

export const recordingFileName = (now: Date): string =>
  `recording-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-` +
  `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.mp4`;
