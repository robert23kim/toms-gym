import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
jest.mock("@capacitor/preferences", () => ({ Preferences: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import InAppRecorder from "../InAppRecorder";
import { isRecorderTake, recorderRotation } from "../../lib/inAppRecorder";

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
  static deferStop = false;
  stop(): void {
    this.state = "inactive";
    if (FakeRecorder.deferStop) return;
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

  describe("which way is up", () => {
    const motion = (g: { x: number | null; y: number | null; z: number | null } | null) =>
      act(() => {
        window.dispatchEvent(Object.assign(new Event("devicemotion"), { accelerationIncludingGravity: g }));
      });
    const LEFT_DOWN = { x: 9.7, y: 0.3, z: 0.4 };

    afterEach(() => {
      Object.defineProperty(window.screen, "orientation", { configurable: true, value: undefined });
    });

    it("tags a front-camera take on its left edge as 90, from the median over the take only", async () => {
      const { onCapture } = mount();
      await ready();
      motion({ x: 0, y: 9.8, z: 0 });
      motion({ x: 0, y: 9.8, z: 0 });
      fireEvent.click(screen.getByTestId("recorder-record"));
      motion({ x: 0.5, y: 9.6, z: 1 });
      motion(LEFT_DOWN);
      motion(LEFT_DOWN);
      motion(null);
      motion({ x: null, y: null, z: null });
      motion(LEFT_DOWN);
      fireEvent.click(screen.getByTestId("recorder-stop"));
      const file = onCapture.mock.calls[0][0] as File;
      expect(recorderRotation(file)).toBe(90);
      expect(isRecorderTake(file)).toBe(true);
    });

    it("tags the same edge as 270 with the back camera", async () => {
      const { onCapture } = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-flip"));
      await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      motion(LEFT_DOWN);
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(recorderRotation(onCapture.mock.calls[0][0] as File)).toBe(270);
    });

    it("drops readings with a missing axis even when they outnumber the real ones", async () => {
      const { onCapture } = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      motion(LEFT_DOWN);
      motion({ x: null, y: null, z: null });
      motion({ x: null, y: null, z: null });
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(recorderRotation(onCapture.mock.calls[0][0] as File)).toBe(90);
    });

    it("does not know without samples or with the screen rotated, and the take is still a recorder take", async () => {
      const first = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      fireEvent.click(screen.getByTestId("recorder-stop"));
      const silent = first.onCapture.mock.calls[0][0] as File;
      expect(recorderRotation(silent)).toBeNull();
      expect(isRecorderTake(silent)).toBe(true);
      first.unmount();

      Object.defineProperty(window.screen, "orientation", { configurable: true, value: { angle: 90 } });
      const second = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      motion(LEFT_DOWN);
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(recorderRotation(second.onCapture.mock.calls[0][0] as File)).toBeNull();
    });

    it("stops listening when the take ends and when the recorder closes", async () => {
      const add = jest.spyOn(window, "addEventListener");
      const remove = jest.spyOn(window, "removeEventListener");
      const motionHandlers = () => add.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
      const removed = () => remove.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);

      const { unmount } = mount();
      await ready();
      expect(motionHandlers()).toHaveLength(0);
      fireEvent.click(screen.getByTestId("recorder-record"));
      expect(motionHandlers()).toHaveLength(1);
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(removed()).toEqual(motionHandlers());
      unmount();

      const again = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      fireEvent.click(screen.getByTestId("recorder-cancel"));
      again.unmount();
      expect(motionHandlers()).toHaveLength(2);
      expect(removed()).toEqual(expect.arrayContaining(motionHandlers()));
      add.mockRestore();
      remove.mockRestore();
    });

    it("stops listening on unmount even before the recorder reports it has stopped", async () => {
      FakeRecorder.deferStop = true;
      const add = jest.spyOn(window, "addEventListener");
      const remove = jest.spyOn(window, "removeEventListener");
      try {
        const { unmount } = mount();
        await ready();
        fireEvent.click(screen.getByTestId("recorder-record"));
        const [handler] = add.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
        expect(handler).toBeDefined();
        unmount();
        expect(remove.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h)).toEqual([handler]);
      } finally {
        FakeRecorder.deferStop = false;
        add.mockRestore();
        remove.mockRestore();
      }
    });
  });

  it("releases the camera when it is unmounted", async () => {
    const { unmount } = mount();
    await ready();
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });
});
