const mockIsNative = jest.fn(() => false);
jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => mockIsNative() } }));
jest.mock("@capacitor/preferences", () => ({ Preferences: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import {
  canRecordInApp,
  isRecorderTake,
  markRecorderTake,
  medianGravity,
  pickRecorderMimeType,
  readoutClock,
  readoutFit,
  readoutLines,
  readoutRun,
  readoutTurn,
  recorderRotation,
  recorderUploadFields,
  recordingFileName,
  rotationFromGravity,
} from "../inAppRecorder";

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
    expect(markRecorderTake(take, 90)).toBe(take);
    expect(isRecorderTake(take)).toBe(true);
    expect(isRecorderTake(picked)).toBe(false);
  });

  it("still knows a take whose orientation is not known, so it skips compression", () => {
    const take = markRecorderTake(new File(["x"], "recording-2.mp4", { type: "video/mp4" }), null);
    expect(isRecorderTake(take)).toBe(true);
    expect(recorderRotation(take)).toBeNull();
  });
});

describe("rotationFromGravity", () => {
  const G = 9.8;
  it.each`
    edge        | g                          | user   | environment
    ${"bottom"} | ${{ x: 0, y: G, z: 0 }}    | ${0}   | ${0}
    ${"top"}    | ${{ x: 0, y: -G, z: 0 }}   | ${180} | ${180}
    ${"left"}   | ${{ x: G, y: 0, z: 0 }}    | ${90}  | ${270}
    ${"right"}  | ${{ x: -G, y: 0, z: 0 }}   | ${270} | ${90}
  `("$edge edge down: front $user, back $environment", ({ g, user, environment }) => {
    expect(rotationFromGravity(g, "user", 0)).toBe(user);
    expect(rotationFromGravity(g, "environment", 0)).toBe(environment);
  });

  it("picks the axis gravity mostly lies on, and |y| wins a tie", () => {
    expect(rotationFromGravity({ x: 7, y: 6, z: 2 }, "user", 0)).toBe(90);
    expect(rotationFromGravity({ x: -6, y: 7, z: 2 }, "user", 0)).toBe(0);
    expect(rotationFromGravity({ x: 6, y: 6, z: 0 }, "user", 0)).toBe(0);
    expect(rotationFromGravity({ x: 6, y: -6, z: 0 }, "user", 0)).toBe(180);
  });

  it("does not know when the phone lies flat", () => {
    expect(rotationFromGravity({ x: 1, y: 2, z: 9.5 }, "user", 0)).toBeNull();
    expect(rotationFromGravity({ x: -4.8, y: 4.8, z: 7 }, "environment", 0)).toBeNull();
    expect(rotationFromGravity({ x: 4.9, y: 0, z: 8.5 }, "user", 0)).toBe(90);
  });

  it("does not know when the screen itself is rotated", () => {
    expect(rotationFromGravity({ x: G, y: 0, z: 0 }, "user", 90)).toBeNull();
    expect(rotationFromGravity({ x: 0, y: G, z: 0 }, "user", 270)).toBeNull();
  });
});

describe("readoutTurn", () => {
  const G = 9.8;
  it.each`
    edge        | g                          | turn
    ${"bottom"} | ${{ x: 0, y: G, z: 0 }}    | ${0}
    ${"top"}    | ${{ x: 0, y: -G, z: 0 }}   | ${180}
    ${"left"}   | ${{ x: G, y: 0, z: 0 }}    | ${90}
    ${"right"}  | ${{ x: -G, y: 0, z: 0 }}   | ${270}
  `("$edge edge down turns the readout $turn", ({ g, turn }) => {
    expect(readoutTurn(g)).toBe(turn);
  });

  it("is the same for either camera: left edge down is 90 where the back-camera take is tagged 270", () => {
    const left = { x: G, y: 0, z: 0 };
    expect(rotationFromGravity(left, "environment", 0)).toBe(270);
    expect(readoutTurn(left)).toBe(90);
  });

  it("is null when the phone lies flat, using the same threshold as the take", () => {
    expect(readoutTurn({ x: 1, y: 2, z: 9.5 })).toBeNull();
    expect(readoutTurn({ x: -4.8, y: 4.8, z: 7 })).toBeNull();
    expect(readoutTurn({ x: 4.9, y: 0, z: 8.5 })).toBe(90);
    expect(readoutTurn({ x: 0, y: -4.9, z: 8.5 })).toBe(180);
  });

  it("at 45 degrees |y| wins, as in rotationFromGravity", () => {
    const d = G * Math.SQRT1_2;
    expect(readoutTurn({ x: d, y: d, z: 0 })).toBe(0);
    expect(readoutTurn({ x: d, y: -d, z: 0 })).toBe(180);
    expect(readoutTurn({ x: -d, y: d, z: 0 })).toBe(0);
    expect(readoutTurn({ x: d + 0.01, y: d, z: 0 })).toBe(90);
    expect(readoutTurn({ x: -d - 0.01, y: -d, z: 0 })).toBe(270);
  });
});

describe("readout text", () => {
  it.each`
    ms                    | clock      | lines           | run
    ${0}                  | ${"0:00"}  | ${["00", "00"]} | ${2.17}
    ${999}                | ${"0:00"}  | ${["00", "00"]} | ${2.17}
    ${102_400}            | ${"1:42"}  | ${["01", "42"]} | ${2.17}
    ${599_999}            | ${"9:59"}  | ${["09", "59"]} | ${2.17}
    ${600_000}            | ${"10:00"} | ${["10", "00"]} | ${2.74}
  `("$ms ms reads $clock", ({ ms, clock, lines, run }) => {
    expect(readoutClock(ms)).toBe(clock);
    expect(readoutLines(ms)).toEqual(lines);
    expect(readoutRun(readoutClock(ms))).toBe(run);
  });
});

describe("readoutFit", () => {
  const area = { w: 360, h: 594 };
  it("is 1 while the box fits the layout's own limits", () => {
    expect(readoutFit("stack", area, { w: 300, h: 380 })).toBe(1);
    expect(readoutFit("line", area, { w: 500, h: 200 })).toBe(1);
    expect(readoutFit("land", { w: 688, h: 312 }, { w: 670, h: 290 })).toBe(1);
  });

  it("shrinks a box inflated by text zoom to the tighter limit", () => {
    expect(readoutFit("stack", area, { w: 0.86 * 360 * 2, h: 100 })).toBeCloseTo(0.5);
    expect(readoutFit("stack", area, { w: 100, h: (594 - 140) * 4 })).toBeCloseTo(0.25);
    expect(readoutFit("line", area, { w: (594 - 8) * 2, h: 100 })).toBeCloseTo(0.5);
    expect(readoutFit("line", area, { w: 100, h: 0.57 * 360 * 4 })).toBeCloseTo(0.25);
    expect(readoutFit("land", { w: 688, h: 312 }, { w: 100, h: (312 - 16) * 2 })).toBeCloseTo(0.5);
  });

  it("leaves the box alone when nothing has been measured, and never flips it", () => {
    expect(readoutFit("stack", area, { w: 0, h: 0 })).toBe(1);
    expect(readoutFit("stack", { w: 0, h: 0 }, { w: 300, h: 380 })).toBe(1);
    expect(readoutFit("stack", { w: 360, h: 100 }, { w: 300, h: 380 })).toBe(0);
  });
});

describe("medianGravity", () => {
  it("takes the per-axis median, so the moments around pressing record do not count", () => {
    const samples = [
      { x: 0.2, y: 9.7, z: 0.5 },
      { x: 9.6, y: 0.4, z: 0.3 },
      { x: 9.8, y: 0.2, z: 0.1 },
      { x: 9.7, y: 0.3, z: 0.2 },
      { x: 3, y: 4, z: 8 },
    ];
    expect(medianGravity(samples)).toEqual({ x: 9.6, y: 0.4, z: 0.3 });
  });

  it("averages the middle pair on an even count and is null with no samples", () => {
    expect(medianGravity([{ x: 1, y: 2, z: 3 }, { x: 3, y: 4, z: 5 }])).toEqual({ x: 2, y: 3, z: 4 });
    expect(medianGravity([])).toBeNull();
  });
});

describe("recorderUploadFields", () => {
  it("adds video_rotation for a take with a known turn, including 0", () => {
    const sideways = markRecorderTake(new File(["x"], "recording-3.mp4", { type: "video/mp4" }), 90);
    const upright = markRecorderTake(new File(["x"], "recording-4.mp4", { type: "video/mp4" }), 0);
    expect(recorderUploadFields(sideways)).toEqual({ video_rotation: 90 });
    expect(recorderUploadFields(upright)).toEqual({ video_rotation: 0 });
  });

  it("adds nothing for an unknown turn or a picked file", () => {
    const unknown = markRecorderTake(new File(["x"], "recording-5.mp4", { type: "video/mp4" }), null);
    const picked = new File(["x"], "situps.mp4", { type: "video/mp4" });
    expect(recorderUploadFields(unknown)).toEqual({});
    expect(recorderUploadFields(picked)).toEqual({});
    expect("video_rotation" in recorderUploadFields(picked)).toBe(false);
  });
});

describe("recordingFileName", () => {
  it("is an .mp4 name the upload route accepts, stamped with local time", () => {
    expect(recordingFileName(new Date(2026, 11, 4, 9, 5, 7))).toBe("recording-20261204-090507.mp4");
  });
});
