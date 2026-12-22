import { consistencyHeadline, consistencyPill } from "../prompts";
import type { ChallengeLeaderboard } from "../types";
import {
  consistencyLeaderboard,
  endedConsistencyLeaderboard,
  upcomingConsistencyLeaderboard,
} from "../../__fixtures__/consistencyLeaderboard";
import { buildPrompts, quickLiftType } from "../prompts";

describe("quickLiftType", () => {
  it("accepts a single bodyweight lift alongside gender and weight-class categories", () => {
    expect(quickLiftType(["Situp"])).toBe("Situp");
    expect(quickLiftType(["Situp", "Men", "Women"])).toBe("Situp");
    expect(quickLiftType(["Plank", "Open", "Men"])).toBe("Plank");
  });
  it("refuses weighted, multi-category or empty challenges", () => {
    expect(quickLiftType(["Squat"])).toBeNull();
    expect(quickLiftType(["Squat", "Men", "Women"])).toBeNull();
    expect(quickLiftType(["Situp", "Pushup", "Men"])).toBeNull();
    expect(quickLiftType([])).toBeNull();
    expect(quickLiftType(undefined)).toBeNull();
  });
});

describe("buildPrompts", () => {
  it("leads with the recap and single-game camera rows and ends with golf and lift", () => {
    const prompts = buildPrompts([]);
    expect(prompts.map((p) => p.id)).toEqual(["bowl-snap", "game-snap", "golf-snap", "lift-upload"]);
    expect(prompts[0]).toEqual({
      id: "bowl-snap",
      kind: "camera",
      title: "Snap tonight's bowling recap",
      sheetType: "night",
      fallbackTo: "/bowling/snap",
    });
    expect(prompts[1]).toEqual({
      id: "game-snap",
      kind: "camera",
      title: "Snap a bowling game",
      sheetType: "game",
      fallbackTo: "/bowling/snap",
    });
    expect(prompts[2]).toMatchObject({ kind: "link", to: "/golf/snap" });
    expect(prompts[3]).toMatchObject({ kind: "link", to: "/lift/upload" });
  });

  it("drops the bowling and golf rows when sports is off", () => {
    const prompts = buildPrompts([{ id: "c1", title: "Situp challenge", categories: ["Situp"] }], {}, { sports: false });
    expect(prompts.map((p) => p.id)).toEqual(["challenge:c1", "lift-upload"]);
  });

  it("makes a bodyweight challenge a video row with its lift type preset", () => {
    const prompts = buildPrompts([{ id: "c1", title: "Situp challenge", categories: ["Situp"] }]);
    expect(prompts[2]).toEqual({
      id: "challenge:c1",
      kind: "video",
      title: "Situp challenge",
      pill: "Situp",
      competitionId: "c1",
      liftType: "Situp",
      fallbackTo: "/challenges/c1",
    });
  });

  it("links weighted challenges to the challenge page, never the bare upload form", () => {
    const prompts = buildPrompts([{ id: "c2", title: "Squat-off", categories: ["Squat"] }]);
    expect(prompts[2]).toEqual({ id: "challenge:c2", kind: "link", title: "Squat-off", to: "/challenges/c2", pill: "Squat" });
    expect(prompts).toHaveLength(5);
  });
});


describe("100 Club home row", () => {
  const club = {
    id: "club-100",
    title: "The 100 Club",
    categories: ["Situp", "Pushup", "Squat", "Plank", "Men", "Women"],
    mode: "consistency",
  };

  it("reads the viewer's week progress and days left off the board", () => {
    expect(consistencyPill(consistencyLeaderboard, "a1")).toBe("42 / 150 · 4 days left");
    expect(consistencyPill(consistencyLeaderboard, "b1")).toBe("10 / 125 · 4 days left");
    expect(consistencyPill(consistencyLeaderboard, "c1")).toBe("0 / 100 · 4 days left");
  });

  it("says one day on the last day of the week", () => {
    const sunday = { ...consistencyLeaderboard, consistency: { ...consistencyLeaderboard.consistency!, days_left: 1 } };
    expect(consistencyPill(sunday, "a1")).toBe("42 / 150 · 1 day left");
  });

  it("says Starts Mon before week 1 and nothing after the end", () => {
    expect(consistencyPill(upcomingConsistencyLeaderboard, "a1")).toBe("Starts Mon");
    expect(consistencyPill(endedConsistencyLeaderboard, "a1")).toBeNull();
  });

  it("gives anonymous visitors and non-entrants no progress pill", () => {
    expect(consistencyPill(consistencyLeaderboard, null)).toBeNull();
    expect(consistencyPill(consistencyLeaderboard, "stranger")).toBeNull();
  });

  it("is a link row to the challenge page carrying the progress pill", () => {
    const prompts = buildPrompts([club], { "club-100": "42 / 150 · 4 days left" });
    expect(prompts[2]).toEqual({
      id: "challenge:club-100",
      kind: "link",
      title: "The 100 Club",
      to: "/challenges/club-100",
      pill: "42 / 150 · 4 days left",
      recordTo: "/challenges/club-100?record=1",
    });
  });

  it("is a plain link row with no pill for anonymous visitors, never the bare upload route", () => {
    const prompts = buildPrompts([club]);
    expect(prompts[2]).toEqual({
      id: "challenge:club-100",
      kind: "link",
      title: "The 100 Club",
      to: "/challenges/club-100",
      pill: undefined,
      recordTo: "/challenges/club-100?record=1",
    });
  });

  it("stays a link row even if the club only listed one bodyweight lift", () => {
    const prompts = buildPrompts([{ ...club, categories: ["Situp"] }]);
    expect(prompts[2]).toMatchObject({ kind: "link", to: "/challenges/club-100" });
  });
});

describe("consistencyHeadline", () => {
  const withWeek = (
    week: Partial<NonNullable<ChallengeLeaderboard["rows"][number]["this_week"]>>,
    block: Partial<NonNullable<ChallengeLeaderboard["consistency"]>> = {},
  ): ChallengeLeaderboard => ({
    ...consistencyLeaderboard,
    consistency: { ...consistencyLeaderboard.consistency!, ...block },
    rows: consistencyLeaderboard.rows.map((r) =>
      r.user_id === "a1" ? { ...r, this_week: { ...r.this_week!, ...week } } : r,
    ),
  });

  it("not met: the gap, then lifts of quota and days left", () => {
    expect(consistencyHeadline(consistencyLeaderboard, "a1")).toEqual({
      title: "You’re 108 short.",
      detail: "42 of 150 · 4 days left",
    });
    expect(consistencyHeadline(withWeek({}, { days_left: 1 }), "a1")?.detail).toBe("42 of 150 · 1 day left");
  });

  it("met before the last week: the week is yours and the bar's next number", () => {
    expect(consistencyHeadline(withWeek({ lifts: 160, met: true }), "a1")).toEqual({
      title: "Week 3’s yours.",
      detail: "160 of 150 · bar’s at 175 on Monday",
    });
  });

  it("at the quota with met still false: the week reads as yours, never zero short", () => {
    expect(consistencyHeadline(withWeek({ lifts: 150, met: false }), "a1")?.title).toBe("Week 3’s yours.");
  });

  it("met in the last week: no bar line", () => {
    expect(consistencyHeadline(withWeek({ lifts: 150, met: true }, { week_index: 8 }), "a1")).toEqual({
      title: "Week 8’s yours.",
      detail: "150 of 150",
    });
  });

  it("keeps a half-credit situp as .5", () => {
    expect(consistencyHeadline(withWeek({ lifts: 41.5 }), "a1")).toEqual({
      title: "You’re 108.5 short.",
      detail: "41.5 of 150 · 4 days left",
    });
  });

  it("says nothing before week 1, after the end, to a stranger, signed out, or without a club", () => {
    expect(consistencyHeadline(upcomingConsistencyLeaderboard, "a1")).toBeNull();
    expect(consistencyHeadline(endedConsistencyLeaderboard, "a1")).toBeNull();
    expect(consistencyHeadline(consistencyLeaderboard, "stranger")).toBeNull();
    expect(consistencyHeadline(consistencyLeaderboard, null)).toBeNull();
    expect(consistencyHeadline({ ...consistencyLeaderboard, consistency: undefined }, "a1")).toBeNull();
    expect(consistencyHeadline(null, "a1")).toBeNull();
  });
});

describe("action labels", () => {
  it("the generic home row is Upload a lift, and no Record a set row goes to the generic page", () => {
    const prompts = buildPrompts(
      [{ id: "club", title: "The 100 Club", categories: ["Situp", "Pushup", "Squat", "Plank"], mode: "consistency" }],
      {},
      { sports: false },
    );
    const generic = prompts.find((p) => p.id === "lift-upload");
    expect(generic).toEqual({ id: "lift-upload", kind: "link", title: "Upload a lift", to: "/lift/upload" });
    expect(prompts.filter((p) => p.title === "Record a set" && p.kind === "link" && p.to === "/lift/upload")).toEqual([]);
  });
});
