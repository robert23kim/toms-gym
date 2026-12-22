import type { ChallengeLeaderboard, ChallengeLeaderboardRow, ConsistencyBlock } from "../types";
import {
  buildWeekSheet,
  decideAutoSheet,
  firstWeekOf,
  parseSheetParam,
  readSheetSeen,
  sheetCountsAsWeekly,
  sheetTurn,
  shortDate,
  writeSheetSeen,
} from "../weekSheet";
import { consistencyRules } from "../../__fixtures__/consistencyLeaderboard";

const start = (w: number) => new Date(Date.UTC(2026, 10, 2 + 7 * (w - 1))).toISOString().slice(0, 10);

type WeekSpec = [quota: number, lifts: number, met: boolean, pending?: number];

const row = (
  uid: string,
  name: string,
  weeks: WeekSpec[],
  history: [string, number][],
  extra: Partial<ChallengeLeaderboardRow> = {},
): ChallengeLeaderboardRow => ({
  rank: 1,
  user_id: uid,
  name,
  score: 0,
  best_by_lift: {},
  form_score: null,
  steadiness: null,
  attempt_id: null,
  clip_url: null,
  thumbnail_url: null,
  date: null,
  weight_class: null,
  gender: null,
  attempt_count: history.length,
  history: history.map(([date, score]) => ({ date, score })),
  weeks_met: weeks.filter((w) => w[2]).length,
  warmup_lifts: 0,
  weeks: weeks.map(([quota, lifts, met, pending = 0], i) => ({
    index: i + 1,
    start: start(i + 1),
    quota,
    lifts,
    met,
    points: lifts,
    bonuses: [],
    by_type: {},
    plank_seconds: 0,
    pending,
  })),
  ...extra,
});

const zeros = (n: number): WeekSpec[] => Array.from({ length: n }, () => [100, 0, false] as WeekSpec);

const RILEY = row("b7bb417c", "riley.jordan.77", [
  [100, 107.5, true], [125, 263.5, true], [150, 492, true], [175, 191, true], [200, 468, true], [225, 497, true], [250, 0, false],
], [
  ["2026-11-02", 50], ["2026-11-03", 57.5], ["2026-12-07", 26], ["2026-12-07", 38.5], ["2026-12-07", 43], ["2026-12-07", 8],
  ["2026-12-07", 16], ["2026-12-07", 37.5], ["2026-12-07", 40], ["2026-12-07", 6], ["2026-12-07", 20], ["2026-12-08", 31],
  ["2026-12-08", 35], ["2026-12-12", 40],
]);
const MORGAN = row("7844e26d", "Morgan Lee", [
  [100, 100, true], [125, 162.5, true], [150, 285, true], [175, 227, true], [200, 330, true], [225, 360, true], [250, 0, false],
], [
  ["2026-11-02", 24], ["2026-12-07", 30.5], ["2026-12-07", 7], ["2026-12-07", 9], ["2026-12-08", 33.5], ["2026-12-08", 6],
  ["2026-12-08", 24], ["2026-12-10", 29.5], ["2026-12-10", 7], ["2026-12-10", 5], ["2026-12-11", 24], ["2026-12-11", 5],
  ["2026-12-11", 15], ["2026-12-12", 34], ["2026-12-12", 8], ["2026-12-12", 24], ["2026-12-13", 34.5],
]);
const CASEY = row("076d5ee7", "Casey", [...zeros(5), [100, 104, true], [125, 0, false]], [
  ["2026-12-12", 6], ["2026-12-12", 21], ["2026-12-12", 12], ["2026-12-12", 21], ["2026-12-12", 4], ["2026-12-12", 8],
  ["2026-12-12", 20], ["2026-12-12", 12],
]);
const JORDAN = row("f98ae820", "Jordan", [...zeros(4), [100, 58.5, false], [100, 9, false], [100, 0, false]], [
  ["2026-12-06", 42], ["2026-12-06", 3], ["2026-12-06", 10], ["2026-12-06", 3.5], ["2026-12-08", 9],
]);
const AVERY = row("7ce22b2e", "Avery", [...zeros(5), [100, 39, false], [100, 0, false]], [
  ["2026-12-12", 18], ["2026-12-12", 21],
]);

const block = (over: Partial<ConsistencyBlock> = {}): ConsistencyBlock => ({
  rules: consistencyRules,
  status: "live",
  week_index: 7,
  weeks_total: 8,
  week_start: "2026-12-14",
  week_end: "2026-12-20",
  days_left: 7,
  type_leaders: {},
  ...over,
});

const board = (rows: ChallengeLeaderboardRow[], over: Partial<ConsistencyBlock> = {}): ChallengeLeaderboard => ({
  competition_id: "club",
  metric: "consistency",
  lift_types: ["Situp", "Pushup", "Squat", "Plank"],
  momentum: { joined: rows.length, uploaded_today: 0 },
  consistency: block(over),
  rows,
});

const MONDAY = board([RILEY, MORGAN, CASEY, JORDAN, AVERY]);
const NOW = Date.parse("2026-12-14T09:00:00-05:00");
const NAME = "The 100 Club";

const sheetFor = (b: ChallengeLeaderboard, uid: string | null, week = (sheetTurn(b.consistency) ?? 0) - 1) =>
  buildWeekSheet({ board: b, week, userId: uid, competitionName: NAME })!;

describe("the Monday sheet's rules (walkthrough of 2026-12-14)", () => {
  it("names who met in the order they met, with the day and first week", () => {
    const s = sheetFor(MONDAY, MORGAN.user_id);
    expect(s.kicker).toBe("The 100 Club · Week 7 of 8");
    expect(s.headline).toBe("Sheet’s open.");
    expect(s.subLine).toBe("Week 6 closed Sunday. Week 7 runs to Sun 20 Dec.");
    expect(s.head).toBe("Week 6’s sheet");
    expect(s.met.map((m) => [m.name, m.note, m.lifts, m.quota])).toEqual([
      ["riley.jordan.77", "met it Monday", "497", 225],
      ["You", "met it Saturday", "360", 225],
      ["Casey", "met it Saturday · first week", "104", 100],
    ]);
    expect(s.othersLine).toBe("2 more were in.");
    expect(s.nobody).toBeNull();
  });

  it("met: the viewer's line and their new bar", () => {
    const s = sheetFor(MONDAY, MORGAN.user_id);
    expect(s.viewer).toEqual({ lead: "Week 6’s yours.", strong: "360 of 225.", tail: null });
    expect(s.bar).toEqual({ label: "Your bar for week 7", value: 250 });
    expect(s.primary).toBe("On to week 7");
  });

  it("missed: a reset in one sentence, never named on the sheet, and the others count drops the viewer", () => {
    const s = sheetFor(MONDAY, JORDAN.user_id);
    expect(s.viewer).toEqual({ lead: "Week 6 wasn’t yours. Sheet’s open again.", strong: null, tail: null });
    expect(s.bar).toEqual({ label: "Your bar for week 7", value: 100 });
    expect(s.met.map((m) => m.name)).not.toContain("Jordan");
    expect(s.othersLine).toBe("1 more was in.");
  });

  it("first week: a newcomer's partial week reads as a first week", () => {
    const s = sheetFor(MONDAY, AVERY.user_id);
    expect(s.viewer).toEqual({ lead: "Week 6 was your first week.", strong: "39 in.", tail: null });
    expect(s.othersLine).toBe("1 more was in.");
  });

  it("a visitor sees the sheet without a viewer line or bar", () => {
    const s = sheetFor(MONDAY, null);
    expect(s.viewer).toBeNull();
    expect(s.bar).toBeNull();
    expect(s.met.map((m) => m.name)).toEqual(["riley.jordan.77", "Morgan", "Casey"]);
    expect(s.othersLine).toBe("2 more were in.");
  });

  it("share text names first words of who met, the sharer included, and never who missed", () => {
    expect(sheetFor(MONDAY, MORGAN.user_id).shareText).toBe(
      "Week 6’s sheet at Tom’s: riley.jordan.77, Morgan and Casey met it. Week 7’s open.",
    );
  });

  it("nobody met", () => {
    const b = board([JORDAN, AVERY]);
    const s = sheetFor(b, JORDAN.user_id);
    expect(s.met).toEqual([]);
    expect(s.nobody).toBe("Nobody met week 6.");
    expect(s.shareText).toBe("Week 6’s sheet at Tom’s: nobody met it. Week 7’s open.");
  });

  it("final week", () => {
    const morgan8 = row(String(MORGAN.user_id), "Morgan", [...(MORGAN.weeks ?? []).slice(0, 6).map((w): WeekSpec => [w.quota, w.lifts, w.met]), [250, 260, true], [275, 0, false]], [...MORGAN.history.map((h): [string, number] => [h.date!, h.score]), ["2026-12-15", 260]]);
    const b = board([morgan8, JORDAN], { week_index: 8, week_start: "2026-12-21", week_end: "2026-12-27" });
    const s = sheetFor(b, MORGAN.user_id);
    expect(s.met.map((m) => [m.name, m.note])).toEqual([["You", "met it Tuesday"]]);
    expect(s.bar?.value).toBe(275);
    expect(s.variant).toBe("final");
    expect(s.headline).toBe("Last sheet’s open.");
    expect(s.subLine).toBe("Week 7 closed Sunday. Week 8 is the last: it shuts Sun 27 Dec.");
    expect(s.bar?.label).toBe("Your bar for week 8, the last");
    expect(s.primary).toBe("On to week 8");
  });

  it("ended club: no bar, the weeks-in count, and no promise of another season", () => {
    const late = (r: ChallengeLeaderboardRow, w8: WeekSpec, met: number) =>
      row(String(r.user_id), String(r.name), [...(r.weeks ?? []).map((w): WeekSpec => [w.quota, w.lifts, w.met]).slice(0, 7), w8], r.history.map((h) => [h.date!, h.score]), { weeks_met: met });
    const b = board([late(MORGAN, [250, 300, true], 7), late(AVERY, [100, 0, false], 0)], {
      status: "ended", week_index: 9, week_start: "2026-12-21", week_end: "2026-12-27", days_left: 0,
    });
    const s = sheetFor(b, MORGAN.user_id);
    expect(sheetTurn(b.consistency)).toBe(9);
    expect(s.variant).toBe("ended");
    expect(s.kicker).toBe("The 100 Club · Ended");
    expect(s.headline).toBe("The club’s shut.");
    expect(s.subLine).toBe("Week 8 closed it on Sun 27 Dec. The board stays up.");
    expect(s.bar).toBeNull();
    expect(s.primary).toBe("See the final board");
    expect(s.viewer?.tail).toBe("You met 7 of the 8 weeks you were in.");
    expect(s.met[0].note).toBe("met it");
    expect(s.shareText).toBe("The 100 Club’s shut. Week 8: Morgan met it.");
    const a = sheetFor(b, AVERY.user_id);
    expect(a.viewer).toEqual({ lead: "Week 8 wasn’t yours.", strong: null, tail: "You met 0 of the 3 weeks you were in." });
  });

  it("past week: no sub-line, no bar, and the reset names the next week's quota", () => {
    const s = buildWeekSheet({ board: MONDAY, week: 5, userId: JORDAN.user_id, competitionName: NAME })!;
    expect(s.variant).toBe("past");
    expect(s.kicker).toBe("The 100 Club · Week 5 of 8");
    expect(s.headline).toBe("Week 5’s sheet.");
    expect(s.subLine).toBeNull();
    expect(s.bar).toBeNull();
    expect(s.viewer?.lead).toBe("Week 5 was your first week.");
    expect(s.primary).toBe("Back to the board");
    const missedPast = board([JORDAN], { week_index: 8, week_start: "2026-12-21", week_end: "2026-12-27" });
    expect(buildWeekSheet({ board: missedPast, week: 6, userId: JORDAN.user_id })!.viewer?.lead).toBe(
      "Week 6 wasn’t yours. Sheet’s open again, at 100.",
    );
  });

  it("drops the name and the dot without a competition name, and has no sheet for an open week", () => {
    expect(buildWeekSheet({ board: MONDAY, week: 6, userId: null })!.kicker).toBe("Week 7 of 8");
    expect(buildWeekSheet({ board: MONDAY, week: 7, userId: null })).toBeNull();
    expect(buildWeekSheet({ board: MONDAY, week: 0, userId: null })).toBeNull();
  });
});

describe("firstWeekOf", () => {
  it("is the week of the first scored upload, 1 after warm-ups, undefined with no history", () => {
    expect(firstWeekOf(JORDAN)).toBe(5);
    expect(firstWeekOf(CASEY)).toBe(6);
    expect(firstWeekOf(RILEY)).toBe(1);
    expect(firstWeekOf({ ...CASEY, warmup_lifts: 12 })).toBe(1);
    expect(firstWeekOf({ ...CASEY, history: [] })).toBeUndefined();
  });
});

describe("whether the sheet shows", () => {
  const decide = (b: ChallengeLeaderboard, uid: string | null, seen: number | null, now = NOW) =>
    decideAutoSheet({ board: b, userId: uid, seen, now });

  it("shows week 6 once to every member who was in before the turn (no key, first three days)", () => {
    for (const r of [RILEY, MORGAN, CASEY, JORDAN, AVERY]) expect(decide(MONDAY, String(r.user_id), null)).toEqual({ kind: "show", week: 6, turn: 7 });
  });

  it("already seen this week, and a second open the same week, show nothing", () => {
    expect(decide(MONDAY, MORGAN.user_id, 7)).toEqual({ kind: "none" });
    expect(decide(board([MORGAN], { days_left: 2 }), MORGAN.user_id, 7)).toEqual({ kind: "none" });
  });

  it("a key from an earlier week shows the new sheet on any day", () => {
    expect(decide(board([MORGAN], { days_left: 2 }), MORGAN.user_id, 6)).toEqual({ kind: "show", week: 6, turn: 7 });
  });

  it("storage cleared: a keyless device shows it early in the week and writes silently from Thursday", () => {
    expect(decide(board([MORGAN], { days_left: 5 }), MORGAN.user_id, null)).toEqual({ kind: "show", week: 6, turn: 7 });
    expect(decide(board([MORGAN], { days_left: 4 }), MORGAN.user_id, null)).toEqual({ kind: "silent", turn: 7 });
  });

  it("never joined, a test account missing from the board, and no user show nothing", () => {
    const fresh = row("new", "Riley", zeros(7), []);
    expect(decide(board([MORGAN, fresh]), "new", null)).toEqual({ kind: "none" });
    expect(decide(board([MORGAN, { ...fresh, warmup_lifts: 30 }]), "new", null)).toEqual({ kind: "none" });
    expect(decide(MONDAY, "test-account", null)).toEqual({ kind: "none" });
    expect(decide(MONDAY, null, null)).toEqual({ kind: "none" });
  });

  it("a member whose first upload is in the new week has nothing to close", () => {
    const joinedToday = row("today", "Avery", [...zeros(6), [100, 20, false]], [["2026-12-14", 20]]);
    expect(decide(board([MORGAN, joinedToday]), "today", null)).toEqual({ kind: "none" });
  });

  it("holds the sheet, without a key, while the viewer's set from the closing week is still counted", () => {
    const counting = row(String(MORGAN.user_id), "Morgan", (MORGAN.weeks ?? []).map((w): WeekSpec => [w.quota, w.lifts, w.met, w.index === 6 ? 1 : 0]), MORGAN.history.map((h) => [h.date!, h.score]));
    expect(decide(board([counting]), MORGAN.user_id, null)).toEqual({ kind: "none" });
    expect(sheetCountsAsWeekly(board([counting]), MORGAN.user_id, 6)).toBe(false);
  });

  it("upcoming and week 1 have no sheet", () => {
    expect(decide(board([MORGAN], { status: "upcoming", week_index: 0 }), MORGAN.user_id, null)).toEqual({ kind: "none" });
    expect(decide(board([MORGAN], { week_index: 1 }), MORGAN.user_id, null)).toEqual({ kind: "none" });
  });

  it("final week shows the week-7 sheet", () => {
    expect(decide(board([MORGAN], { week_index: 8, week_start: "2026-12-21", week_end: "2026-12-27" }), MORGAN.user_id, 7)).toEqual({ kind: "show", week: 7, turn: 8 });
  });

  it("ended club: a keyless device sees it for 7 days after the end, a stale key always", () => {
    const ended = board([MORGAN], { status: "ended", week_index: 9, week_start: "2026-12-21", week_end: "2026-12-27", days_left: 0 });
    expect(decide(ended, MORGAN.user_id, null, Date.parse("2026-12-28T09:00:00-05:00"))).toEqual({ kind: "show", week: 8, turn: 9 });
    expect(decide(ended, MORGAN.user_id, null, Date.parse("2027-01-06T09:00:00-05:00"))).toEqual({ kind: "silent", turn: 9 });
    expect(decide(ended, MORGAN.user_id, 8, Date.parse("2027-01-06T09:00:00-05:00"))).toEqual({ kind: "show", week: 8, turn: 9 });
    expect(decide(ended, MORGAN.user_id, 9, Date.parse("2026-12-28T09:00:00-05:00"))).toEqual({ kind: "none" });
  });
});

describe("?sheet= and the remembered week", () => {
  it("accepts only a closed week", () => {
    expect(parseSheetParam("6", 7)).toBe(6);
    expect(parseSheetParam("1", 7)).toBe(1);
    expect(parseSheetParam("7", 7)).toBeNull();
    expect(parseSheetParam("0", 7)).toBeNull();
    expect(parseSheetParam("6x", 7)).toBeNull();
    expect(parseSheetParam("6", null)).toBeNull();
  });

  it("the last closed week counts as the weekly showing for a member; a past week or a visitor does not", () => {
    expect(sheetCountsAsWeekly(MONDAY, MORGAN.user_id, 6)).toBe(true);
    expect(sheetCountsAsWeekly(MONDAY, MORGAN.user_id, 5)).toBe(false);
    expect(sheetCountsAsWeekly(MONDAY, null, 6)).toBe(false);
  });

  it("reads only an integer key and writes the turn", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readSheetSeen(storage, "club", "u")).toBeNull();
    writeSheetSeen(storage, "club", "u", 7);
    expect(store.get("weekSheetSeen:club:u")).toBe("7");
    expect(readSheetSeen(storage, "club", "u")).toBe(7);
    store.set("weekSheetSeen:club:u", "a1");
    expect(readSheetSeen(storage, "club", "u")).toBeNull();
  });

  it("formats a calendar date without the browser's zone", () => {
    expect(shortDate("2026-12-20")).toBe("Sun 20 Dec");
    expect(shortDate("2026-12-27T00:00:00Z")).toBe("");
  });
});
