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
      const [live] = motionHandlers();
      expect(motionHandlers()).toHaveLength(1);
      fireEvent.click(screen.getByTestId("recorder-record"));
      const take = motionHandlers().filter((h) => h !== live);
      expect(take).toHaveLength(1);
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(removed()).toEqual(take);
      unmount();
      expect(removed()).toEqual([...take, live]);

      const before = motionHandlers().length;
      const again = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      fireEvent.click(screen.getByTestId("recorder-cancel"));
      again.unmount();
      expect(motionHandlers()).toHaveLength(before + 2);
      expect(removed()).toHaveLength(motionHandlers().length);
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
        const [live] = add.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
        fireEvent.click(screen.getByTestId("recorder-record"));
        const [handler] = add.mock.calls.filter(([type, h]) => type === "devicemotion" && h !== live).map(([, h]) => h);
        expect(handler).toBeDefined();
        unmount();
        const removedHandlers = remove.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
        expect(removedHandlers).toHaveLength(2);
        expect(removedHandlers).toEqual(expect.arrayContaining([handler, live]));
      } finally {
        FakeRecorder.deferStop = false;
        add.mockRestore();
        remove.mockRestore();
      }
    });
  });

  describe("the readout", () => {
    const tilt = (g: { x: number; y: number; z: number }) =>
      act(() => {
        window.dispatchEvent(Object.assign(new Event("devicemotion"), { accelerationIncludingGravity: g }));
      });
    const UP = { x: 0, y: 9.8, z: 0 };
    const LEFT = { x: 9.7, y: 0.3, z: 0.4 };
    const RIGHT = { x: -9.7, y: 0.3, z: 0.4 };
    const TOP = { x: 0.3, y: -9.7, z: 0.4 };
    const FLAT = { x: 0.2, y: 0.3, z: 9.8 };
    const timer = () => screen.getByTestId("recorder-timer");
    const lines = () => Array.from(timer().querySelectorAll(".ln")).map((el) => el.textContent);
    const hold = (ms: number) =>
      act(() => {
        jest.advanceTimersByTime(ms);
      });

    afterEach(() => {
      jest.useRealTimers();
      Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
    });

    it("shows a ghost 00 over 00 before recording, upright, with the time for screen readers", async () => {
      mount();
      expect(timer()).toHaveAttribute("data-phase", "ready");
      await ready();
      expect(timer()).toHaveAttribute("data-phase", "ready");
      expect(timer()).toHaveAttribute("data-turn", "0");
      expect(timer()).toHaveAttribute("data-layout", "stack");
      expect(timer()).toHaveAttribute("aria-hidden", "true");
      expect(lines()).toEqual(["00", "00"]);
      expect(timer().style.getPropertyValue("--turn")).toBe("0deg");
      const clock = screen.getByTestId("recorder-clock");
      expect(clock).toHaveAttribute("role", "timer");
      expect(clock).toHaveTextContent("0:00");
    });

    it("counts in solid digits while recording, minutes over seconds, and reaches 10:00 at the auto-stop", async () => {
      const { onCapture } = mount();
      await ready();
      jest.useFakeTimers();
      fireEvent.click(screen.getByTestId("recorder-record"));
      expect(timer()).toHaveAttribute("data-phase", "recording");
      hold(102_400);
      expect(lines()).toEqual(["01", "42"]);
      expect(screen.getByTestId("recorder-clock")).toHaveTextContent("1:42");
      hold(600_000 - 102_400);
      expect(onCapture).toHaveBeenCalledTimes(1);
      expect(lines()).toEqual(["10", "00"]);
      expect(screen.getByTestId("recorder-clock")).toHaveTextContent("10:00");
    });

    it("on its side reads one line M:SS, and 10:00 gets the wider run", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(LEFT);
      hold(400);
      fireEvent.click(screen.getByTestId("recorder-record"));
      hold(599_750);
      expect(timer()).toHaveAttribute("data-layout", "line");
      expect(lines()).toEqual(["9:59"]);
      expect(timer().style.getPropertyValue("--run")).toBe("2.17");
      hold(250);
      expect(lines()).toEqual(["10:00"]);
      expect(timer().style.getPropertyValue("--run")).toBe("2.74");
    });

    it.each`
      edge        | g        | turn     | css         | layout
      ${"left"}   | ${LEFT}  | ${"90"}  | ${"90deg"}  | ${"line"}
      ${"right"}  | ${RIGHT} | ${"270"} | ${"-90deg"} | ${"line"}
      ${"top"}    | ${TOP}   | ${"180"} | ${"180deg"} | ${"stack"}
      ${"bottom"} | ${UP}    | ${"0"}   | ${"0deg"}   | ${"stack"}
    `("$edge edge down turns the readout $css", async ({ g, turn, css, layout }) => {
      mount();
      await ready();
      jest.useFakeTimers();
      fireEvent.click(screen.getByTestId("recorder-record"));
      tilt(g === LEFT ? RIGHT : LEFT);
      hold(400);
      expect(timer()).not.toHaveAttribute("data-turn", turn);
      tilt(g);
      hold(400);
      expect(timer()).toHaveAttribute("data-turn", turn);
      expect(timer()).toHaveAttribute("data-layout", layout);
      expect(timer().style.getPropertyValue("--turn")).toBe(css);
    });

    it("turns the ghost too, before recording", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(RIGHT);
      hold(400);
      expect(timer()).toHaveAttribute("data-phase", "ready");
      expect(timer()).toHaveAttribute("data-turn", "270");
      expect(lines()).toEqual(["0:00"]);
    });

    it("waits until a new turn has held for 400 ms", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(LEFT);
      hold(200);
      tilt(LEFT);
      hold(199);
      expect(timer()).toHaveAttribute("data-turn", "0");
      hold(1);
      expect(timer()).toHaveAttribute("data-turn", "90");
    });

    it("a turn that does not hold changes nothing, and a different one starts the wait again", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(LEFT);
      hold(300);
      tilt(UP);
      hold(500);
      expect(timer()).toHaveAttribute("data-turn", "0");
      tilt(LEFT);
      hold(300);
      tilt(RIGHT);
      hold(300);
      expect(timer()).toHaveAttribute("data-turn", "0");
      hold(100);
      expect(timer()).toHaveAttribute("data-turn", "270");
    });

    it("keeps the last turn when the phone lies flat, and a flat reading cancels a turn that had not held", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(LEFT);
      hold(400);
      tilt(FLAT);
      hold(2000);
      expect(timer()).toHaveAttribute("data-turn", "90");
      tilt(TOP);
      hold(200);
      tilt(FLAT);
      hold(1000);
      expect(timer()).toHaveAttribute("data-turn", "90");
    });

    it("stays upright with no motion events at all", async () => {
      const { onCapture } = mount();
      await ready();
      fireEvent.click(screen.getByTestId("recorder-record"));
      expect(timer()).toHaveAttribute("data-turn", "0");
      expect(timer()).toHaveAttribute("data-layout", "stack");
      fireEvent.click(screen.getByTestId("recorder-stop"));
      expect(onCapture).toHaveBeenCalledTimes(1);
    });

    it("only the readout turns: the buttons stay put", async () => {
      mount();
      await ready();
      jest.useFakeTimers();
      tilt(LEFT);
      hold(400);
      expect(timer()).toHaveAttribute("data-turn", "90");
      for (const id of ["recorder-cancel", "recorder-flip", "recorder-record"]) {
        const button = screen.getByTestId(id);
        expect(button.closest('[data-testid="recorder-timer"]')).toBeNull();
        expect(button.getAttribute("style")).toBeNull();
      }
    });

    it("is hidden when the camera fails", async () => {
      getUserMedia.mockRejectedValue(new Error("no camera"));
      mount();
      await screen.findByTestId("recorder-error");
      expect(screen.queryByTestId("recorder-timer")).toBeNull();
    });

    it("removes the live listener and its pending turn on every way out", async () => {
      const add = jest.spyOn(window, "addEventListener");
      const remove = jest.spyOn(window, "removeEventListener");
      const added = () => add.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
      const removed = () => remove.mock.calls.filter(([type]) => type === "devicemotion").map(([, h]) => h);
      try {
        const fromReady = mount();
        await ready();
        const [live] = added();
        expect(added()).toHaveLength(1);
        fromReady.unmount();
        expect(removed()).toEqual([live]);

        const afterCapture = mount();
        await ready();
        fireEvent.click(screen.getByTestId("recorder-record"));
        fireEvent.click(screen.getByTestId("recorder-stop"));
        expect(afterCapture.onCapture).toHaveBeenCalledTimes(1);
        afterCapture.unmount();

        getUserMedia.mockRejectedValueOnce(new Error("no camera"));
        const fromError = mount();
        await screen.findByTestId("recorder-error");
        fromError.unmount();

        expect(added()).toHaveLength(4);
        expect(removed()).toHaveLength(4);
        expect(removed()).toEqual(expect.arrayContaining(added()));

        const pending = mount();
        await ready();
        jest.useFakeTimers();
        tilt(LEFT);
        expect(jest.getTimerCount()).toBe(1);
        pending.unmount();
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        add.mockRestore();
        remove.mockRestore();
      }
    });

    describe("when the page itself turns (landscape UI)", () => {
      const media = (matches: boolean) => {
        const listeners = new Set<() => void>();
        const state = { matches };
        const query = {
          get matches() {
            return state.matches;
          },
          addEventListener: jest.fn((_: string, l: () => void) => listeners.add(l)),
          removeEventListener: jest.fn((_: string, l: () => void) => listeners.delete(l)),
        };
        Object.defineProperty(window, "matchMedia", { configurable: true, value: jest.fn(() => query) });
        const turnPage = (next: boolean) =>
          act(() => {
            state.matches = next;
            listeners.forEach((l) => l());
          });
        return { query, listeners, turnPage };
      };

      it("keeps the readout unturned on one line and moves the controls to the side strip", async () => {
        media(true);
        mount();
        await ready();
        jest.useFakeTimers();
        tilt(LEFT);
        hold(400);
        expect(timer()).toHaveAttribute("data-layout", "land");
        expect(timer()).toHaveAttribute("data-turn", "0");
        expect(timer().style.getPropertyValue("--turn")).toBe("0deg");
        expect(lines()).toEqual(["0:00"]);
        expect(screen.getByTestId("in-app-recorder")).toHaveAttribute("data-orientation", "landscape");
        const strip = screen.getByTestId("recorder-controls");
        for (const id of ["recorder-cancel", "recorder-record", "recorder-flip"]) expect(strip).toContainElement(screen.getByTestId(id));
      });

      it("puts a camera error over the empty preview, not in the narrow strip", async () => {
        media(true);
        getUserMedia.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
        const { onUseCameraApp } = mount();
        const message = await screen.findByTestId("recorder-error");
        const strip = screen.getByTestId("recorder-controls");
        expect(strip).not.toContainElement(message);
        expect(strip).toContainElement(screen.getByTestId("recorder-cancel"));
        fireEvent.click(screen.getByTestId("recorder-use-camera-app"));
        expect(onUseCameraApp).toHaveBeenCalledTimes(1);
      });

      it("follows the page turning back and stops listening on close", async () => {
        const { query, listeners, turnPage } = media(true);
        const { unmount } = mount();
        await ready();
        jest.useFakeTimers();
        tilt(LEFT);
        hold(400);
        turnPage(false);
        expect(timer()).toHaveAttribute("data-layout", "line");
        expect(timer()).toHaveAttribute("data-turn", "90");
        expect(screen.getByTestId("in-app-recorder")).toHaveAttribute("data-orientation", "portrait");
        expect(screen.getByTestId("recorder-controls")).not.toContainElement(screen.getByTestId("recorder-cancel"));
        unmount();
        expect(query.removeEventListener).toHaveBeenCalled();
        expect(listeners.size).toBe(0);
      });
    });

    describe("context pill", () => {
      it("says where the take goes before recording and leaves when recording starts", async () => {
        render(
          <InAppRecorder
            onCapture={jest.fn()}
            onClose={jest.fn()}
            onUseCameraApp={jest.fn()}
            context={{ title: "The 100 Club", lift: "Automatic", note: "Video deleted after analysis" }}
          />,
        );
        await ready();
        const pill = screen.getByTestId("recorder-context");
        expect(pill).toHaveTextContent("The 100 Club · Automatic");
        expect(pill).toHaveTextContent("Video deleted after analysis");
        fireEvent.click(screen.getByTestId("recorder-record"));
        expect(screen.queryByTestId("recorder-context")).toBeNull();
      });

      it("is absent when the opener passes nothing", async () => {
        mount();
        await ready();
        expect(screen.queryByTestId("recorder-context")).toBeNull();
      });
    });
  });

  it("releases the camera when it is unmounted", async () => {
    const { unmount } = mount();
    await ready();
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });
});

describe("InAppRecorder readout fit", () => {
  const sizes: Array<[string, number]> = [
    ["offsetWidth", 600],
    ["offsetHeight", 400],
    ["clientWidth", 360],
    ["clientHeight", 708],
  ];
  const saved = sizes.map(([k]) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)] as const);
  const savedObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
  let resized: () => void = () => {};

  beforeEach(() => {
    for (const [k, v] of sizes) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      constructor(cb: () => void) {
        resized = cb;
      }
      observe(): void {}
      disconnect(): void {}
    };
  });

  afterEach(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
    }
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = savedObserver;
  });

  it("shrinks the digits with --fit when the box is wider than the preview", async () => {
    mount();
    await ready();
    act(() => resized());
    const fit = Number(screen.getByTestId("recorder-timer").style.getPropertyValue("--fit"));
    expect(fit).toBeCloseTo((0.86 * 360) / 600, 5);
  });
});
