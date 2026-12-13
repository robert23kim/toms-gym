import type { ConsistencyRules } from "../../lib/types";
import type { ResultOutcome } from "../../lib/resultFetch";
import { attemptLifts, attemptWeek, type ConsistencyReport } from "./ConsistencyResult";
import { STATUS_LABEL, uploadStatus, type ClubUpload, type UploadStatus } from "./clubBreakdown";
import { formatScoreValue } from "./metric";

export interface ClubAttempt {
  id: string;
  participant_id: string;
  lift_type: string;
  status?: string;
  video_url?: string | null;
  video_deleted?: boolean;
  created_at?: string;
}

export const COUNTED_LIFT_TYPES = ["Situp", "Pushup", "Squat", "Plank"];

/** One upload row from an attempt and its result; `scoring` limits counting to the board's scored types. */
export function clubUpload(
  a: ClubAttempt,
  outcome: ResultOutcome | undefined,
  {
    rules,
    now,
    href,
    deleted = false,
    scoring,
  }: {
    rules: Pick<ConsistencyRules, "plank_seconds_per_lift">;
    now: number;
    href: string;
    deleted?: boolean;
    scoring?: string[];
  },
): ClubUpload {
  const result = outcome?.state === "ok" ? outcome.result : undefined;
  const report = result?.report as ConsistencyReport | undefined;
  const onBoard = !scoring || scoring.includes(a.lift_type);
  const lifts = result?.processing_status === "completed" && report && onBoard ? attemptLifts(report, rules) : null;
  const videoDeleted = !!a.video_deleted || deleted;
  const { status, action } = uploadStatus(outcome, lifts, {
    at: a.created_at!,
    liftType: a.lift_type,
    videoDeleted,
    now,
  });
  return {
    id: String(a.id),
    liftType: a.lift_type,
    at: a.created_at!,
    lifts,
    seconds: report?.total_in_plank_s ?? null,
    status,
    action,
    href,
    videoDeleted,
  };
}

/** An athlete's uploads by challenge week, as the board sees them: with a video (or one deleted after analysis), not failed. */
export function attemptsByWeek(
  attempts: ClubAttempt[],
  userId: string,
  rules: Pick<ConsistencyRules, "tz" | "week_start">,
): Map<number, ClubAttempt[]> {
  const out = new Map<number, ClubAttempt[]>();
  for (const a of attempts) {
    if (String(a.participant_id) !== String(userId) || !a.created_at) continue;
    if (!(a.video_url || a.video_deleted) || a.status === "failed") continue;
    const w = attemptWeek(a.created_at, rules);
    if (w == null) continue;
    const list = out.get(w);
    if (list) list.push(a);
    else out.set(w, [a]);
  }
  return out;
}

export type WeekCheckState = "loading" | "unknown" | "same" | "differs";
export type UnknownBecause = "loads" | "board" | "analysing";

export interface WeekCheck {
  state: WeekCheckState;
  total: number;
  loaded: number;
  analysing: number;
  failedLoads: number;
  sum: number;
  board: number;
  /** Sum and board disagree; the caller refetches the board once before amber. */
  mismatch: boolean;
  /** Status words of rows that are loaded but add nothing. */
  notCounted: string[];
  notCountedCount: number;
  unknownBecause?: UnknownBecause;
}

const same = (a: number, b: number) => formatScoreValue(a, "consistency") === formatScoreValue(b, "consistency");

export const statusWord = (s: Exclude<UploadStatus, "counted">): string => STATUS_LABEL[s];

/** The check line: never amber while a row is loading, failed to load or analysing, nor before one board refetch. */
export function weekCheck(
  uploads: ClubUpload[],
  board: number,
  { boardRefetched, boardRefetchFailed = false }: { boardRefetched: boolean; boardRefetchFailed?: boolean },
): WeekCheck {
  const total = uploads.length;
  const loading = uploads.filter((u) => u.status === "loading").length;
  const failedLoads = uploads.filter((u) => u.status === "error").length;
  const analysing = uploads.filter((u) => u.status === "analysing").length;
  const sum = uploads.reduce((s, u) => (u.status === "counted" && u.lifts != null ? s + u.lifts : s), 0);
  const idle = uploads.filter((u) => u.status !== "counted" && u.status !== "loading" && u.status !== "error");
  const notCounted = [...new Set(idle.map((u) => statusWord(u.status as Exclude<UploadStatus, "counted">)))];
  const mismatch = !same(sum, board);
  const base = { total, loaded: total - loading - failedLoads, analysing, failedLoads, sum, board, mismatch, notCounted, notCountedCount: idle.length };
  if (total === 0) return { ...base, state: mismatch ? "differs" : "same" };
  if (loading > 0) return { ...base, state: "loading" };
  if (failedLoads > 0) return { ...base, state: "unknown", unknownBecause: "loads" };
  if (!mismatch) return { ...base, state: "same" };
  if (!boardRefetched) return { ...base, state: "loading" };
  if (boardRefetchFailed) return { ...base, state: "unknown", unknownBecause: "board" };
  if (analysing > 0) return { ...base, state: "unknown", unknownBecause: "analysing" };
  return { ...base, state: "differs" };
}
