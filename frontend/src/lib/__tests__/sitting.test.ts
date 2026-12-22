import {
  parseInstant,
  sittingCopy,
  sittingFor,
  sittingNeedsRefetch,
  sittingText,
  sittingTotal,
  SITTING_MAX_AGE_MS,
  type Sitting,
} from "../sitting";
import type { ChallengeLeaderboardHistoryPoint } from "../types";
import { consistencyLeaderboard, liveConsistencyBlock } from "../../__fixtures__/consistencyLeaderboard";

const WEEK = "2026-11-16";
const h = (id: string, at: string, score: number, date = "2026-11-18"): ChallengeLeaderboardHistoryPoint => ({
  score, date, at, attempt_id: id,
});

// Wednesday 2026-11-18, America/New_York (UTC-5): 21:00Z is 16:00 local.
const SITUP = h("s1", "2026-11-18T21:00:00+00:00", 34.5);
const PUSHUP = h("p1", "2026-11-18T21:05:00+00:00", 21);
const PLANK = h("k1", "2026-11-18T21:12:00+00:00", 5);
const LATER = h("l1", "2026-11-18T22:00:00+00:00", 30);

const result = (history: ChallengeLeaderboardHistoryPoint[], attemptId: string, pending = 0) =>
  sittingTotal({ history, pending, weekStart: WEEK, attemptId, attemptAt: null, screen: "result" });
const waiting = (history: ChallengeLeaderboardHistoryPoint[], attemptAt: string, pending = 1, attemptId = "new") =>
  sittingTotal({ history, pending, weekStart: WEEK, attemptId, attemptAt, screen: "waiting" });
const text = (s: Sitting | null, screen: "waiting" | "result") => (s ? sittingText(sittingCopy(s, screen)) : null);

describe("sittingTotal on the result screen", () => {
  it("reads the first set as a first set", () => {
    const s = result([SITUP], "s1");
    expect(s).toEqual({ n: 1, x: 34.5, p: 0 });
    expect(text(s, "result")).toBe("First set this sitting.");
  });

  it("adds several sets, a half-credit situp and a plank as the board banked them", () => {
    const s = result([SITUP, PUSHUP, PLANK], "k1");
    expect(s).toEqual({ n: 3, x: 60.5, p: 0 });
    expect(text(s, "result")).toBe("This sitting: 3 sets, 60.5 lifts.");
  });

  it("stops at the set the page is about when an earlier result is opened later", () => {
    expect(result([SITUP, PUSHUP, PLANK], "p1")).toEqual({ n: 2, x: 55.5, p: 0 });
  });

  it("splits at a 21-minute gap and keeps a 20-minute one", () => {
    const a = h("a", "2026-11-18T21:00:00Z", 10);
    const b20 = h("b", "2026-11-18T21:20:00Z", 10);
    const b21 = h("b", "2026-11-18T21:21:00Z", 10);
    expect(result([a, b20], "b")).toEqual({ n: 2, x: 20, p: 0 });
    expect(result([a, b21], "b")).toEqual({ n: 1, x: 10, p: 0 });
    expect(text(result([a, b21], "b"), "result")).toBe("First set this sitting.");
  });

  it("measures the gap set to set, so a chain of short gaps is one sitting", () => {
    const chain = [0, 15, 30, 45].map((m, i) => h(`c${i}`, new Date(Date.UTC(2026, 10, 18, 21, m)).toISOString(), 1));
    expect(result(chain, "c3")).toEqual({ n: 4, x: 4, p: 0 });
  });

  it("ignores a later sitting the same day", () => {
    expect(result([SITUP, PUSHUP, LATER], "l1")).toEqual({ n: 1, x: 30, p: 0 });
  });

  it("counts only banked sets: a failed analysis is not in history and adds nothing", () => {
    const failedBetween = [h("a", "2026-11-18T21:00:00Z", 12), h("c", "2026-11-18T21:08:00Z", 8)];
    expect(result(failedBetween, "c", 0)).toEqual({ n: 2, x: 20, p: 0 });
  });

  it("says how many more are being counted, including n = 1 with p = 1", () => {
    expect(text(result([SITUP], "s1", 1), "result")).toBe("This sitting: 1 set, 34.5 lifts, 1 more being counted.");
    expect(text(result([SITUP, PUSHUP], "p1", 2), "result")).toBe("This sitting: 2 sets, 55.5 lifts, 2 more being counted.");
  });

  it("prints one lift and half a lift with the board's plural rule", () => {
    const one = [h("a", "2026-11-18T21:00:00Z", 0), h("b", "2026-11-18T21:01:00Z", 1)];
    const half = [h("a", "2026-11-18T21:00:00Z", 0), h("b", "2026-11-18T21:01:00Z", 0.5)];
    expect(text(result(one, "b"), "result")).toBe("This sitting: 2 sets, 1 lift.");
    expect(text(result(half, "b"), "result")).toBe("This sitting: 2 sets, 0.5 lifts.");
  });

  it("hides the line when this attempt is not banked yet", () => {
    expect(result([SITUP, PUSHUP], "not-there")).toBeNull();
  });

  it("hides the line on a backend without upload instants", () => {
    expect(result([{ score: 34.5, date: "2026-11-18", attempt_id: "s1" }], "s1")).toBeNull();
    expect(waiting([{ score: 34.5, date: "2026-11-18" }], "2026-11-18T21:05:00Z")).toBeNull();
  });

  it("drops the sets from before the week turn, by the local date, not the UTC day", () => {
    // Sunday 23:50 New York is 04:50Z on Monday; it belongs to the week that closed.
    const sunday = h("sun", "2026-11-16T04:50:00Z", 40, "2026-11-15");
    const monday = h("mon", "2026-11-16T05:05:00Z", 20, "2026-11-16");
    expect(result([sunday, monday], "mon")).toEqual({ n: 1, x: 20, p: 0 });
    expect(waiting([sunday, monday], "2026-11-16T05:10:00Z")).toEqual({ n: 1, x: 20, p: 1 });
  });
});

describe("sittingTotal on the waiting screen", () => {
  it("counts the banked sets before this one and says plus this one", () => {
    const s = waiting([SITUP, PUSHUP], "2026-11-18T21:10:00+00:00", 1);
    expect(s).toEqual({ n: 2, x: 55.5, p: 1 });
    expect(text(s, "waiting")).toBe("This sitting so far: 2 sets, 55.5 lifts, plus this one.");
    expect(text({ ...s!, p: 0 }, "waiting")).toBe("This sitting so far: 2 sets, 55.5 lifts, plus this one.");
  });

  it("says plus p being counted while another set is still analysing", () => {
    const s = waiting([SITUP], "2026-11-18T21:04:00Z", 2);
    expect(text(s, "waiting")).toBe("This sitting so far: 1 set, 34.5 lifts, plus 2 being counted.");
  });

  it("reads a first set only while nothing else is being counted", () => {
    expect(text(waiting([], "2026-11-18T21:00:00Z", 0), "waiting")).toBe("First set this sitting.");
    expect(text(waiting([], "2026-11-18T21:00:00Z", 1), "waiting")).toBe("First set this sitting.");
    expect(text(waiting([], "2026-11-18T21:00:00Z", 2), "waiting")).toBe("This sitting so far: 2 sets being counted.");
  });

  it("treats a bare timestamp as UTC, as the backend writes it", () => {
    expect(waiting([SITUP], "2026-11-18T21:04:00")).toEqual({ n: 1, x: 34.5, p: 1 });
    expect(parseInstant("2026-11-18T21:04:00")).toBe(Date.UTC(2026, 10, 18, 21, 4));
  });

  it("leaves out this attempt if it is already in history, and sets after it", () => {
    const self = h("new", "2026-11-18T21:09:00Z", 9);
    expect(waiting([SITUP, self, LATER], "2026-11-18T21:09:00Z", 1)).toEqual({ n: 1, x: 34.5, p: 1 });
  });

  it("splits at a 21-minute gap from this upload", () => {
    expect(waiting([SITUP], "2026-11-18T21:21:00Z", 1)).toEqual({ n: 0, x: 0, p: 1 });
  });
});

describe("sittingFor gates", () => {
  const now = Date.parse("2026-11-18T21:20:00Z");
  const board = {
    ...consistencyLeaderboard,
    rows: consistencyLeaderboard.rows.map((r, i) =>
      i === 0 ? { ...r, history: [SITUP, PUSHUP], this_week: { ...r.this_week!, pending: 1 } } : r,
    ),
  };
  const viewer = board.rows[0].user_id;
  const base = {
    board, userId: viewer, viewerOwns: true, attemptId: "new",
    attemptAt: "2026-11-18T21:10:00Z", attemptWeekIndex: liveConsistencyBlock.week_index,
    screen: "waiting" as const, now,
  };

  it("shows for the owner on a live club board in the live week", () => {
    expect(sittingFor(base)).toEqual({ n: 2, x: 55.5, p: 1 });
  });

  it("hides for someone else's result, an ended board, another week, an old upload and a non-club board", () => {
    expect(sittingFor({ ...base, viewerOwns: false })).toBeNull();
    expect(sittingFor({ ...base, board: { ...board, consistency: { ...board.consistency!, status: "ended" } } })).toBeNull();
    expect(sittingFor({ ...base, attemptWeekIndex: 2 })).toBeNull();
    expect(sittingFor({ ...base, now: Date.parse("2026-11-18T21:10:00Z") + SITTING_MAX_AGE_MS })).toBeNull();
    expect(sittingFor({ ...base, now: Date.parse("2026-11-18T21:10:00Z") + SITTING_MAX_AGE_MS - 1 })).not.toBeNull();
    expect(sittingFor({ ...base, board: { ...board, metric: "reps" } })).toBeNull();
    expect(sittingFor({ ...base, userId: "nobody" })).toBeNull();
    expect(sittingFor({ ...base, attemptAt: null })).toBeNull();
  });

  it("refetches only while another set is pending", () => {
    expect(sittingNeedsRefetch({ n: 1, x: 1, p: 1 }, "waiting")).toBe(false);
    expect(sittingNeedsRefetch({ n: 1, x: 1, p: 2 }, "waiting")).toBe(true);
    expect(sittingNeedsRefetch({ n: 1, x: 1, p: 0 }, "result")).toBe(false);
    expect(sittingNeedsRefetch({ n: 1, x: 1, p: 1 }, "result")).toBe(true);
    expect(sittingNeedsRefetch(null, "result")).toBe(false);
  });
});
