import { viewerProcessingAttempts, viewerStuckAttempts } from "../processing";
import type { LiftingResult } from "../../../lib/types";

const result = (status: LiftingResult["processing_status"]): LiftingResult =>
  ({ processing_status: status } as Partial<LiftingResult> as LiftingResult);

const VIDEOS = [
  { attempt_id: "a1", user_id: "u1" },
  { attempt_id: "a2", user_id: "u1" },
  { attempt_id: "a3", user_id: "u2" },
];

describe("viewerProcessingAttempts", () => {
  test("no viewer → nothing is processing", () => {
    expect(
      viewerProcessingAttempts(VIDEOS, { a1: result("processing") }, null)
    ).toEqual([]);
  });

  test("viewer's queued and processing attempts are returned", () => {
    const results = { a1: result("processing"), a2: result("queued") };
    expect(viewerProcessingAttempts(VIDEOS, results, "u1")).toEqual(["a1", "a2"]);
  });

  test("completed and failed attempts are not processing", () => {
    const results = { a1: result("completed"), a2: result("failed") };
    expect(viewerProcessingAttempts(VIDEOS, results, "u1")).toEqual([]);
  });

  test("other users' processing attempts are ignored", () => {
    expect(
      viewerProcessingAttempts(VIDEOS, { a3: result("processing") }, "u1")
    ).toEqual([]);
  });

  test("an attempt with no fetched result is not assumed processing", () => {
    // Old attempts may predate analysis; a missing result must not pin a
    // permanent "processing" banner on them.
    expect(viewerProcessingAttempts(VIDEOS, {}, "u1")).toEqual([]);
  });

  test("viewer id matching coerces number vs string ids", () => {
    const videos = [{ attempt_id: "a9", user_id: 42 }];
    expect(
      viewerProcessingAttempts(videos, { a9: result("processing") }, "42")
    ).toEqual(["a9"]);
  });
});

describe("stale analysis", () => {
  const NOW = Date.parse("2026-12-05T15:00:00Z");
  const videos = [
    { attempt_id: "fresh", user_id: "u1", created_at: "2026-12-05T14:50:00Z" },
    { attempt_id: "old", user_id: "u1", created_at: "2026-12-01T10:00:00Z" },
    { attempt_id: "noclock", user_id: "u1", created_at: "2026-12-01T10:00:00Z" },
  ];
  const at = (status: LiftingResult["processing_status"], updated_at?: string): LiftingResult =>
    ({ processing_status: status, updated_at } as Partial<LiftingResult> as LiftingResult);
  const results = {
    fresh: at("queued", "2026-12-05T14:50:00Z"),
    old: at("processing", "2026-12-02T10:00:00Z"),
    noclock: at("queued"),
  };

  test("a job untouched for 30 min is not processing, it is stuck", () => {
    expect(viewerProcessingAttempts(videos, results, "u1", NOW)).toEqual(["fresh"]);
    expect(viewerStuckAttempts(videos, results, "u1", NOW)).toEqual(["old", "noclock"]);
  });

  test("29 minutes is still processing", () => {
    const r = { fresh: at("processing", "2026-12-05T14:31:00Z") };
    expect(viewerProcessingAttempts(videos, r, "u1", NOW)).toEqual(["fresh"]);
    expect(viewerStuckAttempts(videos, r, "u1", NOW)).toEqual([]);
  });

  test("someone else's stuck job is never the viewer's", () => {
    expect(viewerStuckAttempts(videos, results, "u2", NOW)).toEqual([]);
  });
});
