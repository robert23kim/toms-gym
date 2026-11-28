/**
 * Every upload path must carry delete_video_after_analysis to /upload/finalize.
 * Only the network is mocked: the assertion is on the body axios was given.
 */
import axios from "axios";
import { uploadVideo, uploadVideoResumable } from "../resumableUpload";
import { uploadVideoViaSignedUrl } from "../upload";
import { uploadVideoParallel } from "../parallelUpload";

jest.mock("axios");
jest.mock("../../config", () => ({
  API_URL: "https://test-api.example",
  APP_BUILD: 1234567890,
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const MIB = 1024 * 1024;

interface FinalizeBody {
  object_name: string;
  public_url: string;
  competition_id: string;
  delete_video_after_analysis: boolean;
}

function routeAxios(opts: { failParallelPut?: boolean } = {}): void {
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
      return Promise.resolve({
        data: { url: "https://storage.example/videos/x.mp4", attempt_id: "attempt-1" },
      });
    }
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });
  mockedAxios.put.mockImplementation((url: string) =>
    opts.failParallelPut && url.includes("/part")
      ? Promise.reject(new Error("part down"))
      : Promise.resolve({ status: 200 }),
  );
}

function makeFile(reportedSize?: number): File {
  const file = new File([new Uint8Array(4096)], "clip.mp4", { type: "video/mp4" });
  if (reportedSize !== undefined) Object.defineProperty(file, "size", { value: reportedSize });
  return file;
}

const fieldsWith = (flag: boolean) => ({
  competition_id: "c1",
  lift_type: "Plank",
  weight: "0",
  user_id: "u1",
  delete_video_after_analysis: flag,
});

function finalizeBodies(): FinalizeBody[] {
  return mockedAxios.post.mock.calls
    .filter(([url]) => String(url).endsWith("/upload/finalize"))
    .map(([, body]) => body as FinalizeBody);
}

function postedUrls(): string[] {
  return mockedAxios.post.mock.calls.map(([url]) => String(url));
}

beforeEach(() => {
  jest.useRealTimers();
  mockedAxios.post.mockReset();
  mockedAxios.put.mockReset();
  (global.fetch as jest.Mock).mockReset();
  (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, headers: { get: () => null } });
  Object.defineProperty(navigator, "sendBeacon", { value: undefined, writable: true, configurable: true });
  routeAxios();
});

describe.each([true, false])("delete_video_after_analysis=%p reaches finalize", (flag) => {
  test("signed-URL single PUT", async () => {
    await uploadVideoViaSignedUrl(makeFile(), fieldsWith(flag));
    expect(finalizeBodies()).toEqual([
      expect.objectContaining({ object_name: "videos/x.mp4", delete_video_after_analysis: flag }),
    ]);
  });

  test("parallel composite", async () => {
    await uploadVideoParallel(makeFile(40 * MIB), fieldsWith(flag));
    expect(postedUrls().some((u) => u.endsWith("/upload/composite/complete"))).toBe(true);
    expect(finalizeBodies()).toEqual([expect.objectContaining({ delete_video_after_analysis: flag })]);
  });

  test("resumable chunked", async () => {
    await uploadVideoResumable(makeFile(), fieldsWith(flag));
    expect(postedUrls().some((u) => u.endsWith("/upload/resumable-url"))).toBe(true);
    expect(finalizeBodies()).toEqual([expect.objectContaining({ delete_video_after_analysis: flag })]);
  });

  test("uploadVideo small file goes single PUT", async () => {
    await uploadVideo(makeFile(), fieldsWith(flag), undefined, { compression: "off" });
    expect(postedUrls().some((u) => u.endsWith("/upload/signed-url"))).toBe(true);
    expect(finalizeBodies()).toEqual([expect.objectContaining({ delete_video_after_analysis: flag })]);
  });

  test("uploadVideo large file goes parallel", async () => {
    await uploadVideo(makeFile(40 * MIB), fieldsWith(flag), undefined, { compression: "off" });
    expect(postedUrls().some((u) => u.endsWith("/upload/composite/sign"))).toBe(true);
    expect(finalizeBodies()).toEqual([expect.objectContaining({ delete_video_after_analysis: flag })]);
  });

  test("uploadVideo falls back to resumable when the parallel parts fail", async () => {
    routeAxios({ failParallelPut: true });
    jest.useFakeTimers();
    const done = uploadVideo(makeFile(40 * MIB), fieldsWith(flag), undefined, { compression: "off" });
    await jest.runAllTimersAsync();
    await done;
    expect(postedUrls().some((u) => u.endsWith("/upload/resumable-url"))).toBe(true);
    expect(finalizeBodies()).toEqual([expect.objectContaining({ delete_video_after_analysis: flag })]);
  });
});

test("a caller that omits the flag at runtime still sends an explicit false", async () => {
  const { delete_video_after_analysis: _omit, ...legacy } = fieldsWith(true);
  await uploadVideoViaSignedUrl(makeFile(), legacy as Parameters<typeof uploadVideoViaSignedUrl>[1]);
  expect(finalizeBodies()[0].delete_video_after_analysis).toBe(false);
});
