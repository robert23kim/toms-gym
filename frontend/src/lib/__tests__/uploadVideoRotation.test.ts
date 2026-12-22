/**
 * video_rotation reaches /upload/finalize only for an in-app recorder take with a known turn.
 * Only the network and Capacitor are mocked: the assertion is on the body axios was given.
 */
import axios from "axios";

jest.mock("axios");
jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: 1234567890 }));
jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
jest.mock("@capacitor/preferences", () => ({ Preferences: { get: jest.fn(), set: jest.fn(), remove: jest.fn() } }));

import { uploadVideo, uploadVideoResumable } from "../resumableUpload";
import { uploadVideoViaSignedUrl, type UploadFields } from "../upload";
import { uploadVideoParallel } from "../parallelUpload";
import { markRecorderTake, recorderUploadFields } from "../inAppRecorder";

const mockedAxios = axios as jest.Mocked<typeof axios>;
const MIB = 1024 * 1024;

function routeAxios(): void {
  mockedAxios.post.mockImplementation((url: string, body?: unknown) => {
    if (url.endsWith("/upload/signed-url")) {
      return Promise.resolve({
        data: {
          upload_url: "https://storage.example/signed",
          object_name: "videos/x.mp4",
          public_url: "https://storage.example/videos/x.mp4",
          content_type: "video/mp4",
        },
      });
    }
    if (url.endsWith("/upload/composite/sign")) {
      const parts = (body as { parts: number }).parts;
      return Promise.resolve({
        data: {
          final_object: "videos/x.mp4",
          public_url: "https://storage.example/videos/x.mp4",
          content_type: "video/mp4",
          parts: Array.from({ length: parts }, (_, i) => ({
            part_number: i + 1,
            object_name: `videos/x.mp4.part${i + 1}`,
            upload_url: `https://storage.example/part${i + 1}`,
          })),
        },
      });
    }
    if (url.endsWith("/upload/composite/complete")) {
      return Promise.resolve({ data: { public_url: "https://storage.example/videos/x.mp4" } });
    }
    if (url.endsWith("/upload/resumable-url")) {
      return Promise.resolve({
        data: {
          session_uri: "https://storage.example/session",
          object_name: "videos/x.mp4",
          public_url: "https://storage.example/videos/x.mp4",
          content_type: "video/mp4",
        },
      });
    }
    if (url.endsWith("/upload/finalize")) {
      return Promise.resolve({ data: { url: "https://storage.example/videos/x.mp4", attempt_id: "attempt-1" } });
    }
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });
  mockedAxios.put.mockResolvedValue({ status: 200 });
}

const baseFields: UploadFields = {
  competition_id: "c1",
  lift_type: "Pushup",
  weight: "0",
  user_id: "u1",
  delete_video_after_analysis: false,
};

function file(name: string, reportedSize?: number): File {
  const f = new File([new Uint8Array(4096)], name, { type: "video/mp4" });
  if (reportedSize !== undefined) Object.defineProperty(f, "size", { value: reportedSize });
  return f;
}

function finalizeBodies(): Record<string, unknown>[] {
  return mockedAxios.post.mock.calls
    .filter(([url]) => String(url).endsWith("/upload/finalize"))
    .map(([, body]) => body as Record<string, unknown>);
}

beforeEach(() => {
  mockedAxios.post.mockReset();
  mockedAxios.put.mockReset();
  (global.fetch as jest.Mock).mockReset();
  (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, headers: { get: () => null } });
  Object.defineProperty(navigator, "sendBeacon", { value: undefined, writable: true, configurable: true });
  routeAxios();
});

describe("the fields a caller builds from the file", () => {
  it("a recorder take tagged 90 sends video_rotation: 90", async () => {
    const take = markRecorderTake(file("recording-20261206-174000.mp4"), 90);
    await uploadVideo(take, { ...baseFields, ...recorderUploadFields(take) }, undefined, { compression: "off" });
    expect(finalizeBodies()).toEqual([expect.objectContaining({ video_rotation: 90 })]);
  });

  it("an upright recorder take sends video_rotation: 0", async () => {
    const take = markRecorderTake(file("recording-20261206-174001.mp4"), 0);
    await uploadVideo(take, { ...baseFields, ...recorderUploadFields(take) }, undefined, { compression: "off" });
    expect(finalizeBodies()[0].video_rotation).toBe(0);
  });

  it.each([
    ["a picked file", () => file("situps.mp4")],
    ["a recorder take with an unknown turn", () => markRecorderTake(file("recording-20261206-174002.mp4"), null)],
  ])("%s sends no video_rotation key at all", async (_label, make) => {
    const f = make();
    await uploadVideo(f, { ...baseFields, ...recorderUploadFields(f) }, undefined, { compression: "off" });
    const [body] = finalizeBodies();
    expect("video_rotation" in body).toBe(false);
    expect(Object.keys(body).sort()).toEqual(
      ["competition_id", "delete_video_after_analysis", "lift_type", "object_name", "public_url", "user_id", "weight"],
    );
  });
});

describe.each([
  ["signed-URL single PUT", undefined, (f: File, fields: UploadFields) => uploadVideoViaSignedUrl(f, fields)],
  ["parallel composite", 40 * MIB, (f: File, fields: UploadFields) => uploadVideoParallel(f, fields)],
  ["resumable chunked", undefined, (f: File, fields: UploadFields) => uploadVideoResumable(f, fields)],
])("%s finalize", (_label, size, upload) => {
  const big = (name: string) => file(name, size);

  it("carries video_rotation when the fields have it", async () => {
    await upload(big("recording-1.mp4"), { ...baseFields, video_rotation: 270 });
    expect(finalizeBodies()).toEqual([expect.objectContaining({ video_rotation: 270 })]);
  });

  it("has no video_rotation key when the fields do not", async () => {
    await upload(big("clip.mp4"), baseFields);
    expect(finalizeBodies()).toHaveLength(1);
    expect("video_rotation" in finalizeBodies()[0]).toBe(false);
  });
});
