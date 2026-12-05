import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
jest.mock("@capacitor/preferences", () => ({ Preferences: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import InAppRecorder from "../InAppRecorder";
import { isRecorderTake } from "../../lib/inAppRecorder";

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static supported = ["video/mp4;codecs=avc1.42E01F"];
  static isTypeSupported(type: string): boolean {
    return FakeRecorder.supported.includes(type);
  }
  state: "inactive" | "recording" = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown, public options: { mimeType: string; videoBitsPerSecond: number }) {
    FakeRecorder.instances.push(this);
  }
  start(): void {
    this.state = "recording";
  }
  stop(): void {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["frames"]) });
    this.onstop?.();
  }
}

const track = { stop: jest.fn() };
const stream = { getTracks: () => [track] };
const getUserMedia = jest.fn();

const mount = () => {
  const props = { onCapture: jest.fn(), onClose: jest.fn(), onUseCameraApp: jest.fn() };
  const view = render(<InAppRecorder {...props} />);
  return { ...props, ...view };
};
const ready = () => waitFor(() => expect(screen.getByTestId("recorder-record")).toBeEnabled());

beforeEach(() => {
  jest.clearAllMocks();
  FakeRecorder.instances = [];
  FakeRecorder.supported = ["video/mp4;codecs=avc1.42E01F"];
  getUserMedia.mockResolvedValue(stream);
  (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
});

describe("InAppRecorder", () => {
  it("opens the front camera with no microphone", async () => {
    mount();
    await ready();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    const constraints = getUserMedia.mock.calls[0][0];
    expect(constraints.video.facingMode).toBe("user");
    expect(constraints.audio).toBe(false);
  });

  it("records MP4 and hands back one .mp4 File when stopped, then lets go of the camera", async () => {
    const { onCapture } = mount();
    await ready();
    fireEvent.click(screen.getByTestId("recorder-record"));
    expect(FakeRecorder.instances).toHaveLength(1);
    expect(FakeRecorder.instances[0].options.mimeType).toBe("video/mp4;codecs=avc1.42E01F");
    expect(FakeRecorder.instances[0].stream).toBe(stream);
    expect(onCapture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("recorder-stop"));
    expect(onCapture).toHaveBeenCalledTimes(1);
    const file = onCapture.mock.calls[0][0] as File;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toMatch(/^recording-\d{8}-\d{6}\.mp4$/);
    expect(file.type).toBe("video/mp4");
    expect(file.size).toBeGreaterThan(0);
    expect(isRecorderTake(file)).toBe(true);
    expect(track.stop).toHaveBeenCalled();
  });

  it("switches to the back camera on flip", async () => {
    mount();
    await ready();
    fireEvent.click(screen.getByTestId("recorder-flip"));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    expect(getUserMedia.mock.calls[1][0].video.facingMode).toBe("environment");
    expect(track.stop).toHaveBeenCalled();
  });

  it("closing mid-recording uploads nothing and releases the camera", async () => {
    const { onCapture, onClose } = mount();
    await ready();
    fireEvent.click(screen.getByTestId("recorder-record"));
    fireEvent.click(screen.getByTestId("recorder-cancel"));
    expect(onCapture).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalled();
  });

  it("stops and keeps the take when the app goes to the background", async () => {
    const { onCapture } = mount();
    await ready();
    fireEvent.click(screen.getByTestId("recorder-record"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    expect(onCapture).toHaveBeenCalledTimes(1);
  });

  it("offers the camera app when the camera cannot be opened", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    const { onUseCameraApp } = mount();
    expect(await screen.findByTestId("recorder-error")).toHaveTextContent(/camera access is off/i);
    expect(screen.queryByTestId("recorder-record")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("recorder-use-camera-app"));
    expect(onUseCameraApp).toHaveBeenCalledTimes(1);
  });

  it("releases the camera when it is unmounted", async () => {
    const { unmount } = mount();
    await ready();
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });
});
