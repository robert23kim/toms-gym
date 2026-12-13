import { attemptsByWeek, clubUpload, weekCheck, type ClubAttempt } from "../weekUploads";
import type { ClubUpload } from "../clubBreakdown";
import type { ResultOutcome } from "../../../lib/resultFetch";
import type { LiftingReport } from "../../../lib/types";
import { consistencyRules } from "../../../__fixtures__/consistencyLeaderboard";

const BEN = "4f1c2a9e-7d3b-4c8e-9a61-2b5d0e7f3c14";
const ANA = "9a7e3b21-0c4d-4f6a-8e2b-5d1c7f9a0b36";

const lift = (id: string, created_at: string, lift_type: string, extra: Partial<ClubAttempt> = {}): ClubAttempt => ({
  id,
  participant_id: BEN,
  lift_type,
  created_at,
  status: "completed",
  video_deleted: false,
  video_url: `https://storage.googleapis.com/bucket/videos/${id}.mp4`,
  ...extra,
});

const done = (report: Partial<LiftingReport>): ResultOutcome => ({
  state: "ok",
  result: {
    id: "3d9b6c1e-52f0-4a7d-b8e1-0c6f2a9d4e75",
    attempt_id: "a",
    processing_status: "completed",
    report: {
      camera_view: "side",
      active_arm: "none",
      total_reps: 0,
      overall_grade: "B",
      overall_score: 80,
      rep_metrics: [],
      insights: [],
      ...report,
    },
  },
});

const upload = (id: string, status: ClubUpload["status"], lifts: number | null = null): ClubUpload => ({
  id,
  liftType: "Situp",
  at: "2026-11-17T13:00:00+00:00",
  lifts,
  seconds: null,
  status,
  action: null,
  href: `/x/${id}`,
});

describe("attemptsByWeek", () => {
  it("buckets one athlete's uploads by challenge week in the board's time zone, as the board counts them", () => {
    const byWeek = attemptsByWeek(
      [
        lift("w3-mon", "2026-11-16T05:30:00+00:00", "Situp"),
        lift("w2-sun-late", "2026-11-16T04:30:00+00:00", "Pushup"),
        lift("w3-deleted", "2026-11-18T23:40:00+00:00", "Plank", { video_url: null, video_deleted: true }),
        lift("w3-failed", "2026-11-18T12:00:00+00:00", "Situp", { status: "failed" }),
        lift("w3-novideo", "2026-11-18T12:00:00+00:00", "Situp", { video_url: null }),
        lift("warmup", "2026-10-30T15:00:00+00:00", "Situp"),
        lift("w3-ana", "2026-11-17T12:00:00+00:00", "Situp", { participant_id: ANA }),
      ],
      BEN,
      consistencyRules,
    );
    expect(byWeek.get(3)?.map((a) => a.id)).toEqual(["w3-mon", "w3-deleted"]);
    expect(byWeek.get(2)?.map((a) => a.id)).toEqual(["w2-sun-late"]);
    expect(byWeek.get(0)?.map((a) => a.id)).toEqual(["warmup"]);
    expect([...byWeek.values()].flat().some((a) => a.id === "w3-ana")).toBe(false);
  });
});

describe("clubUpload", () => {
  const opts = { rules: consistencyRules, now: Date.parse("2026-11-19T12:00:00Z"), href: "/v" };

  it("floors plank lifts per upload and keeps a deleted video's count", () => {
    const u = clubUpload(
      lift("p", "2026-11-18T23:40:00+00:00", "Plank", { video_url: null, video_deleted: true }),
      done({ lift_type: "Plank", total_in_plank_s: 59.9 }),
      opts,
    );
    expect(u).toMatchObject({ status: "counted", lifts: 5, seconds: 59.9, videoDeleted: true });
  });

  it("counts nothing for a type the board does not score", () => {
    const a = lift("s", "2026-11-17T12:00:00+00:00", "Squat");
    const result = done({ lift_type: "Squat", total_reps: 20 });
    expect(clubUpload(a, result, opts).lifts).toBe(20);
    const off = clubUpload(a, result, { ...opts, scoring: ["Situp", "Pushup", "Plank"] });
    expect(off.lifts).toBeNull();
    expect(off.status).toBe("uncounted");
  });

  it("is loading with no outcome yet", () => {
    expect(clubUpload(lift("x", "2026-11-17T12:00:00+00:00", "Situp"), undefined, opts).status).toBe("loading");
  });
});

describe("weekCheck", () => {
  it("is green when the counted uploads add up to the board's lifts at displayed precision", () => {
    const c = weekCheck([upload("a", "counted", 30.5), upload("b", "counted", 7), upload("c", "missing")], 37.5, { boardRefetched: false });
    expect(c).toMatchObject({ state: "same", sum: 37.5, loaded: 3, total: 3 });
  });

  it("stays loading while any row is loading, and says how many are in", () => {
    const c = weekCheck([upload("a", "counted", 5), upload("b", "loading")], 10, { boardRefetched: true });
    expect(c).toMatchObject({ state: "loading", loaded: 1, total: 2 });
  });

  it("does not go amber before one board refetch, then does", () => {
    const rows = [upload("a", "counted", 5), upload("b", "pick-lift")];
    expect(weekCheck(rows, 10, { boardRefetched: false })).toMatchObject({ state: "loading", mismatch: true });
    expect(weekCheck(rows, 10, { boardRefetched: true })).toMatchObject({
      state: "differs",
      sum: 5,
      board: 10,
      notCounted: ["pick lift type"],
      notCountedCount: 1,
    });
  });

  it("does not go amber while a row is still analysing; after the refetch it cannot compare, without a spinner", () => {
    const rows = [upload("a", "counted", 5), upload("b", "analysing")];
    expect(weekCheck(rows, 10, { boardRefetched: false })).toMatchObject({ state: "loading", analysing: 1, loaded: 2 });
    expect(weekCheck(rows, 10, { boardRefetched: true })).toMatchObject({ state: "unknown", unknownBecause: "analysing", analysing: 1 });
  });

  it("cannot compare against a board whose refetch failed, and never goes amber on it", () => {
    const rows = [upload("a", "counted", 5), upload("b", "pick-lift")];
    expect(weekCheck(rows, 10, { boardRefetched: true, boardRefetchFailed: true })).toMatchObject({ state: "unknown", unknownBecause: "board" });
    expect(weekCheck([upload("a", "counted", 10)], 10, { boardRefetched: true, boardRefetchFailed: true })).toMatchObject({ state: "same" });
  });

  it("cannot compare while a row failed to load", () => {
    const c = weekCheck([upload("a", "counted", 10), upload("b", "error")], 10, { boardRefetched: true });
    expect(c).toMatchObject({ state: "unknown", unknownBecause: "loads", failedLoads: 1, loaded: 1 });
  });

  it("flags a week the board counts with no uploads on the page straight away", () => {
    expect(weekCheck([], 25, { boardRefetched: false })).toMatchObject({ state: "differs", sum: 0, total: 0 });
  });
});
