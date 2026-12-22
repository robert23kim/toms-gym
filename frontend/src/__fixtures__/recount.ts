/**
 * Response shapes for the recount endpoints (design 2026-12-13 section 5.4), one typed source for every test.
 * Key names follow the design; the reviewer diffs them against contract-backend.json.
 */
import type {
  AdminRecount,
  ChallengeLeaderboardRow,
  LiftingReport,
  LiftingResult,
  Recount,
  RecountProvenance,
} from "../lib/types";
import type { BoardEffect, RecountDecision } from "../lib/api";

export const RECOUNT_ATTEMPT_ID = "a-222b";
export const RECOUNT_OWNER_ID = "u-canary";
export const RECOUNT_COMPETITION_ID = "c-practice";
export const RECOUNT_ADMIN_NAME = "Tom";

const DAY = 24 * 3600 * 1000;
/** Midday instants keep the formatted day stable across zones. */
const iso = (msAgo: number, base: number = Date.now()): string => new Date(base - msAgo).toISOString();
export const midday = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d, 17, 0, 0)).toISOString();

export const situpReport = (over: Partial<LiftingReport> = {}): LiftingReport => ({
  camera_view: "side",
  active_arm: "both",
  lift_type: "situp",
  total_reps: 26,
  overall_grade: "B",
  overall_score: 88,
  rep_metrics: Array.from({ length: 26 }, (_, i) => ({
    rep_number: i + 1,
    elbow_angle_range: [0, 0] as [number, number],
    tempo_ratio: 1,
    elbow_drift_pct: 0,
    body_sway_pct: 0,
    form_grade: i < 22 ? "B" : "D",
    form_score: i < 22 ? 85 : 50,
    metrics: [
      { key: "rom", label: "Range of motion", value: i < 22 ? 85 : 50, unit: "%", target: ">70%", status: i < 22 ? ("pass" as const) : ("fail" as const) },
    ],
    peak_s: 2 + i * 2,
  })),
  insights: ["Focus on form for reps 23, 24, 25, 26"],
  ...over,
});

export const plankReport = (over: Partial<LiftingReport> = {}): LiftingReport => ({
  camera_view: "side",
  active_arm: "both",
  lift_type: "plank",
  total_reps: 0,
  overall_grade: "B",
  overall_score: 80,
  rep_metrics: [],
  insights: [],
  total_in_plank_s: 79.1,
  longest_run_s: 60,
  overall_form_score: 0.8,
  plank_type: "forearm",
  pose_detection_rate: 0.95,
  ...over,
});

export const provenance = (over: Partial<RecountProvenance> = {}): RecountProvenance => ({
  recount_id: "r-1",
  first_value: 26,
  final_value: 33,
  metric: "reps",
  by: "admin",
  own: false,
  at: "2026-12-13T16:02:11Z",
  ...over,
});

/** The public recount object, owner fields included (claimed_value, note, reader). */
export const recount = (over: Partial<Recount> = {}): Recount => ({
  id: "r-1",
  attempt_id: RECOUNT_ATTEMPT_ID,
  metric: "reps",
  status: "open",
  lapsed: false,
  machine_value: 26,
  final_value: null,
  own: false,
  decide_by: midday(2026, 12, 20),
  created_at: midday(2026, 12, 13),
  decided_at: null,
  decided_by: null,
  claimed_value: 33,
  note: "missed the middle ones",
  reader: { status: "not_offered", value: null, annotated_video_url: null },
  ...(over.own ? { claimant_name: RECOUNT_ADMIN_NAME } : {}),
  ...over,
});

/** The same object as the public view sees it before a count: no claim, note or reader. */
export const publicRecount = (over: Partial<Recount> = {}): Recount => {
  const { claimed_value: _c, note: _n, reader: _r, ...rest } = recount(over);
  return { ...rest, ...over };
};

export const liftingResult = (over: Partial<LiftingResult> & { user_id?: string; competition_id?: string } = {}): LiftingResult & {
  user_id: string;
  competition_id: string;
} => ({
  id: "lr-1",
  attempt_id: RECOUNT_ATTEMPT_ID,
  user_id: RECOUNT_OWNER_ID,
  competition_id: RECOUNT_COMPETITION_ID,
  processing_status: "completed",
  annotated_video_url: "https://storage.example/lifting/a-222b/annotated.mp4",
  report: situpReport(),
  attempt_created_at: iso(DAY),
  lift_type: "Situp",
  lift_type_source: "user",
  lift_type_confidence: null,
  needs_lift_type: false,
  video_deleted: false,
  delete_video_after_analysis: false,
  recount: null,
  recount_eligible: true,
  ...over,
});

/** A GET /recounts row. Section 12.2 drops the blind count: claim, note and reader are always there. */
export const adminRecount = (over: Partial<AdminRecount> = {}): AdminRecount => ({
  ...recount(),
  athlete_name: "Jess",
  lift_type: "Situp",
  attempt_created_at: midday(2026, 12, 11),
  competition_id: RECOUNT_COMPETITION_ID,
  result_path: `/challenges/${RECOUNT_COMPETITION_ID}/participants/${RECOUNT_OWNER_ID}/video/${RECOUNT_ATTEMPT_ID}`,
  video_available: true,
  week_finished: false,
  quiet_gaps: [
    [25.9, 32.9],
    [32.9, 40.9],
  ],
  reviewer_value: null,
  reopened_at: null,
  reverted_at: null,
  void_reason: null,
  reader_reason: null,
  reader_error: null,
  ...over,
});

export const askCreated = (over: Partial<Recount> = {}): { recount: Recount } => ({ recount: recount(over) });

export const recountsList = (rows: AdminRecount[]): { recounts: AdminRecount[] } => ({ recounts: rows });

export const apiError = (status: number, error: string, extra: Record<string, unknown> = {}) => ({
  response: { status, data: { error, ...extra } },
});

const clubRow = (over: Partial<ChallengeLeaderboardRow>): ChallengeLeaderboardRow => ({
  rank: 1,
  user_id: RECOUNT_OWNER_ID,
  name: "Canary",
  score: 92,
  best_by_lift: {},
  form_score: null,
  steadiness: null,
  attempt_id: RECOUNT_ATTEMPT_ID,
  clip_url: null,
  thumbnail_url: null,
  date: null,
  weight_class: null,
  gender: null,
  attempt_count: 3,
  history: [],
  ...over,
});

const week = (index: number, lifts: number, quota: number, met: boolean, points: number) => ({
  index,
  start: "2026-12-07",
  quota,
  lifts,
  met,
  points,
  bonuses: [],
  by_type: {},
  plank_seconds: 0,
  pending: 0,
});

export const finishedWeekEffect: BoardEffect = {
  finished_week: true,
  before: clubRow({ score: 92, weeks: [week(6, 92, 100, false, 92), week(7, 10, 100, false, 0)] }),
  after: clubRow({ score: 151, weeks: [week(6, 101, 100, true, 151), week(7, 10, 125, false, 0)] }),
};

/** Admin rows after the claim is revealed (count saved or decided). */
export const revealedAdminRecount = (over: Partial<AdminRecount> = {}): AdminRecount =>
  adminRecount({
    claimed_value: 33,
    note: "missed the middle ones",
    reader: { status: "not_offered", value: null, annotated_video_url: null },
    reviewer_value: 33,
    ...over,
  });

export const acceptDecision = (over: Partial<AdminRecount> = {}): RecountDecision => ({
  outcome: "accepted",
  applied: 33,
  recount: revealedAdminRecount({ status: "accepted", final_value: 33, decided_at: midday(2026, 12, 14), decided_by: "admin", ...over }),
  result: { report: situpReport({ total_reps: 33, recount: provenance() }) },
  board_effect: finishedWeekEffect,
});

export const keptDecision = (): RecountDecision => ({
  outcome: "kept",
  recount: revealedAdminRecount({ status: "kept", final_value: 26, reviewer_value: 26, decided_at: midday(2026, 12, 14), decided_by: "admin" }),
});

export const adminWrite = (over: Partial<AdminRecount> = {}): { recount: AdminRecount } => ({ recount: revealedAdminRecount(over) });

/** A /users/<id>/lifts row carrying `recount` (lr.report->'recount'). */
export const liftsRow = (over: Record<string, unknown> = {}) => ({
  attempt_id: RECOUNT_ATTEMPT_ID,
  competition_id: RECOUNT_COMPETITION_ID,
  competition_name: "Practice: Recount",
  lift_type: "situp",
  weight: 0,
  created_at: midday(2026, 12, 11),
  status: "completed",
  analysis_status: "completed",
  grade: "B",
  total_reps: 33,
  hold_s: null,
  steadiness: null,
  video_deleted: false,
  delete_video_after_analysis: false,
  recount: provenance(),
  ...over,
});

export const ENGINE_REVISION = "bowling-service-00075-xuq";
export const ENGINE_VIDEO = "https://storage.example/lifting/a-222b/opinion2/annotated.mp4";

const withoutNote = ({ note: _n, ...rest }: Recount): Recount => rest;

const engineReader = (value: number) => ({ status: "completed" as const, value, annotated_video_url: ENGINE_VIDEO });

/** Section 12.9 clip C: stored 5, the second engine counted 19, the athlete said 19; accepted by the engine. */
export const engineAcceptedResult = (
  { first = 5, claim = 19, engine = 19, final = Math.min(engine, claim) }: { first?: number; claim?: number; engine?: number; final?: number } = {},
  view: "owner" | "public" = "public",
) => {
  const r = recount({
    status: "accepted",
    decided_by: "second_engine",
    machine_value: first,
    final_value: final,
    claimed_value: claim,
    decided_at: midday(2026, 12, 13),
    reader: engineReader(engine),
  });
  return liftingResult({
    report: situpReport({
      total_reps: final,
      recount: provenance({ first_value: first, final_value: final, by: "second_engine", revision: ENGINE_REVISION }),
    }),
    recount: view === "owner" ? r : withoutNote(r),
    recount_eligible: view === "owner" ? false : undefined,
  });
};

/** Section 12.9 clip A: stored 26, the second engine counted 26, the athlete said 33; kept by the engine. */
export const engineKeptResult = (view: "owner" | "public" = "public", over: Partial<Recount> = {}) => {
  const r = recount({
    status: "kept",
    decided_by: "second_engine",
    final_value: 26,
    decided_at: midday(2026, 12, 13),
    reader: engineReader(26),
    ...over,
  });
  return liftingResult({
    recount: view === "owner" ? r : withoutNote(r),
    recount_eligible: view === "owner" ? false : undefined,
  });
};

/** Section 13.3: a request closed with no decision; the owner view carries `void_reason` (contract result_owner_void_*). */
export const voidedRecount = (void_reason = "reader_timeout", over: Partial<Recount> = {}): Recount =>
  recount({
    status: "void",
    void_reason,
    reader: { status: void_reason === "reader_timeout" ? "queued" : "failed", value: null, annotated_video_url: null },
    ...over,
  });

/** 201 from POST /attempts/<id>/recount when the reader is off, dispatch is off or the enqueue failed (contract ask_201_void_*). */
export const askVoided = (void_reason = "reader_off"): { recount: Recount } => ({
  recount: voidedRecount(void_reason, {
    reader: { status: void_reason === "enqueue_failed" ? "failed" : "not_offered", value: null, annotated_video_url: null },
  }),
});

/** 13.3 row 2: video gone or to be deleted, or a lift the engine does not measure. */
export const askUnverifiable = (): { recount: Recount } => ({
  recount: recount({ status: "unverifiable", reader: { status: "not_offered", value: null, annotated_video_url: null } }),
});

/** GET /recounts?status=not_checked (13.4, contract list_not_checked): unverifiable and void rows, newest first. */
export const notCheckedSource = (): AdminRecount[] => [
  adminRecount({
    id: "r-timeout",
    status: "void",
    void_reason: "reader_timeout",
    reader_error: "no reading 30 minutes after the ask",
    athlete_name: "Caleb",
    created_at: midday(2026, 12, 13),
    reader: { status: "queued", value: null, annotated_video_url: null },
  }),
  adminRecount({
    id: "r-failed",
    status: "void",
    void_reason: "reader_bad_count",
    reader_error: "no count in the response",
    athlete_name: "Jess",
    created_at: midday(2026, 12, 12),
    reader: { status: "failed", value: null, annotated_video_url: null },
  }),
  adminRecount({
    id: "r-gone",
    status: "unverifiable",
    reader_reason: "video_unavailable",
    lift_type: "Bench Press",
    athlete_name: "Ana",
    video_available: false,
    created_at: midday(2026, 12, 11),
    reader: { status: "not_offered", value: null, annotated_video_url: null },
  }),
  adminRecount({
    id: "r-bench",
    status: "unverifiable",
    lift_type: "Bench Press",
    reader_reason: "lift_not_measured",
    athlete_name: "Ben",
    video_available: true,
    created_at: midday(2026, 12, 10),
    reader: { status: "not_offered", value: null, annotated_video_url: null },
  }),
];
