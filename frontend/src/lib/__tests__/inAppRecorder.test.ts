const mockIsNative = jest.fn(() => false);
jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => mockIsNative() } }));
jest.mock("@capacitor/preferences", () => ({ Preferences: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import { canRecordInApp, isRecorderTake, markRecorderTake, pickRecorderMimeType, recordingFileName } from "../inAppRecorder";

type Global = { MediaRecorder?: unknown };
const g = globalThis as unknown as Global;
const nav = navigator as unknown as { mediaDevices?: unknown };

const installRecorder = (supported: string[]) => {
  g.MediaRecorder = { isTypeSupported: (t: string) => supported.includes(t) };
};
const installCamera = () => {
  Object.defineProperty(nav, "mediaDevices", { configurable: true, value: { getUserMedia: jest.fn() } });
};

const MP4 = "video/mp4;codecs=avc1.42E01F";

beforeEach(() => {
  mockIsNative.mockReturnValue(false);
  delete g.MediaRecorder;
  Object.defineProperty(nav, "mediaDevices", { configurable: true, value: undefined });
});

describe("canRecordInApp", () => {
  it("is off in a browser even when the browser could record MP4", () => {
    installRecorder([MP4, "video/mp4"]);
    installCamera();
    expect(canRecordInApp()).toBe(false);
  });

  it("is on in the Android app when the WebView can record MP4 from a camera", () => {
    mockIsNative.mockReturnValue(true);
    installRecorder([MP4]);
    installCamera();
    expect(canRecordInApp()).toBe(true);
  });

  it("is off in the app when the WebView can only record WebM", () => {
    mockIsNative.mockReturnValue(true);
    installRecorder(["video/webm;codecs=vp8", "video/webm"]);
    installCamera();
    expect(canRecordInApp()).toBe(false);
  });

  it("is off in the app without a camera API or a recorder", () => {
    mockIsNative.mockReturnValue(true);
    installRecorder([MP4]);
    expect(canRecordInApp()).toBe(false);
    delete g.MediaRecorder;
    installCamera();
    expect(canRecordInApp()).toBe(false);
  });
});

describe("pickRecorderMimeType", () => {
  it("prefers H.264 MP4, accepts plain MP4, and never picks WebM", () => {
    installRecorder([MP4, "video/mp4", "video/webm"]);
    expect(pickRecorderMimeType()).toBe(MP4);
    installRecorder(["video/mp4", "video/webm"]);
    expect(pickRecorderMimeType()).toBe("video/mp4");
    installRecorder(["video/webm"]);
    expect(pickRecorderMimeType()).toBeNull();
  });
});

describe("isRecorderTake", () => {
  it("knows a take it marked and nothing else", () => {
    const take = new File(["x"], "recording-1.mp4", { type: "video/mp4" });
    const picked = new File(["x"], "recording-1.mp4", { type: "video/mp4" });
    expect(markRecorderTake(take)).toBe(take);
    expect(isRecorderTake(take)).toBe(true);
    expect(isRecorderTake(picked)).toBe(false);
  });
});

describe("recordingFileName", () => {
  it("is an .mp4 name the upload route accepts, stamped with local time", () => {
    expect(recordingFileName(new Date(2026, 11, 4, 9, 5, 7))).toBe("recording-20261204-090507.mp4");
  });
});
