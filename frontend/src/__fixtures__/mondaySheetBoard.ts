import type { ChallengeLeaderboard, ChallengeLeaderboardRow, ConsistencyBlock } from "../lib/types";
import { consistencyRules } from "./consistencyLeaderboard";

// The 100 Club on Monday 2026-12-14 (week 7 of 8 just opened), from the step 3
// walkthrough's shapes with mock names. Ids are mock prefixes.

export const MONDAY_CLUB_ID = "32ca7bad-a970-4a09-acec-02b768793063";
export const RILEY_ID = "b7bb417c";
export const MORGAN_ID = "7844e26d";
export const CASEY_ID = "076d5ee7";
export const JORDAN_ID = "f98ae820";
export const AVERY_ID = "7ce22b2e";

type WeekSpec = [quota: number, lifts: number, met: boolean, pending?: number];

const start = (w: number) => new Date(Date.UTC(2026, 10, 2 + 7 * (w - 1))).toISOString().slice(0, 10);
const zeros = (n: number): WeekSpec[] => Array.from({ length: n }, () => [100, 0, false] as WeekSpec);

export const clubRow = (
  uid: string,
  name: string,
  weeks: WeekSpec[],
  history: [string, number][],
  extra: Partial<ChallengeLeaderboardRow> = {},
): ChallengeLeaderboardRow => {
  const live = weeks[weeks.length - 1];
  const score = weeks.reduce((s, w) => s + w[1], 0);
  return {
    rank: 1,
    user_id: uid,
    name,
    score,
    best_by_lift: {},
    form_score: null,
    steadiness: null,
    attempt_id: null,
    clip_url: null,
    thumbnail_url: null,
    date: history.length ? history[history.length - 1][0] : null,
    weight_class: null,
    gender: null,
    attempt_count: history.length,
    history: history.map(([date, s]) => ({ date, score: s })),
    streak: 0,
    best_streak: 0,
    weeks_met: weeks.filter((w) => w[2]).length,
    warmup_lifts: 0,
    this_week: {
      index: weeks.length,
      quota: live[0],
      lifts: live[1],
      met: live[2],
      pending: live[3] ?? 0,
      by_type: { Situp: live[1], Pushup: 0, Squat: 0, Plank: 0 },
      plank_seconds: 0,
      leading: [],
    },
    weeks: weeks.map(([quota, lifts, met, pending = 0], i) => ({
      index: i + 1,
      start: start(i + 1),
      quota,
      lifts,
      met,
      points: lifts,
      bonuses: [],
      by_type: { Situp: lifts, Pushup: 0, Squat: 0, Plank: 0 },
      plank_seconds: 0,
      pending,
    })),
    ...extra,
  };
};

export const mondayRows = (): ChallengeLeaderboardRow[] => [
  clubRow(RILEY_ID, "riley.jordan.77", [[100, 107.5, true], [125, 263.5, true], [150, 492, true], [175, 191, true], [200, 468, true], [225, 497, true], [250, 0, false]], [
    ["2026-11-02", 107.5], ["2026-11-09", 263.5], ["2026-11-16", 492], ["2026-11-23", 191], ["2026-11-30", 468], ["2026-12-07", 497],
  ]),
  clubRow(MORGAN_ID, "Morgan Lee", [[100, 100, true], [125, 162.5, true], [150, 285, true], [175, 227, true], [200, 330, true], [225, 360, true], [250, 0, false]], [
    ["2026-11-02", 100], ["2026-11-09", 162.5], ["2026-11-16", 285], ["2026-11-23", 227], ["2026-11-30", 330], ["2026-12-08", 110], ["2026-12-12", 250],
  ]),
  clubRow(CASEY_ID, "Casey", [...zeros(5), [100, 104, true], [125, 0, false]], [["2026-12-12", 104]]),
  clubRow(JORDAN_ID, "Jordan", [...zeros(4), [100, 58.5, false], [100, 9, false], [100, 0, false]], [["2026-12-06", 58.5], ["2026-12-08", 9]]),
  clubRow(AVERY_ID, "Avery", [...zeros(5), [100, 39, false], [100, 0, false]], [["2026-12-12", 39]]),
];

export const mondayBlock = (over: Partial<ConsistencyBlock> = {}): ConsistencyBlock => ({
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

export const mondayBoard = (
  over: Partial<ConsistencyBlock> = {},
  rows: ChallengeLeaderboardRow[] = mondayRows(),
): ChallengeLeaderboard => ({
  competition_id: MONDAY_CLUB_ID,
  metric: "consistency",
  lift_types: ["Situp", "Pushup", "Squat", "Plank"],
  momentum: { joined: rows.length, uploaded_today: 0 },
  consistency: mondayBlock(over),
  rows: rows.map((r, i) => ({ ...r, rank: i + 1 })),
});
