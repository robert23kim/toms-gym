import type { ConsistencyRules, ConsistencyThisWeek } from "../../lib/types";
import { isOlderThan, STUCK_AFTER_MS, type ResultOutcome } from "../../lib/resultFetch";

const TYPE_COLORS: Record<string, string> = {
  situp: "#5b9cff",
  pushup: "#4ade80",
  plank: "#fbbf24",
  squat: "#a1a1aa",
};
const OTHER_COLOR = "#c4b5fd";

export const typeColor = (type: string): string => TYPE_COLORS[type.trim().toLowerCase()] ?? OTHER_COLOR;

export interface RingSegment {
  type: string;
  fraction: number;
  start: number;
}

/** Arcs for the quota ring, one per type with lifts, in lift-type order; never past a full ring. */
export function ringSegments(
  week: Pick<ConsistencyThisWeek, "by_type" | "quota" | "lifts">,
  liftTypes: string[],
): RingSegment[] {
  const byType = week.by_type ?? {};
  const order = [...liftTypes, ...Object.keys(byType).filter((t) => !liftTypes.includes(t))];
  const denominator = Math.max(week.quota, week.lifts, 1);
  const out: RingSegment[] = [];
  let start = 0;
  for (const type of order) {
    const n = byType[type] ?? 0;
    if (n <= 0) continue;
    const fraction = Math.min(n / denominator, 1 - start);
    if (fraction <= 0) break;
    out.push({ type, fraction, start });
    start += fraction;
  }
  return out;
}

export interface Receipt {
  banked: number;
  quota: number;
  met: boolean;
  toGo: number;
  quotaBonus: number;
  leads: string[];
  typeBonus: number;
  total: number;
  ifLeadsHold: number;
}

/** This week's points itemised; mirrors backend consistency scoring for the week in progress. */
export function pointsReceipt(
  week: Pick<ConsistencyThisWeek, "quota" | "lifts" | "met" | "leading">,
  rules: Pick<ConsistencyRules, "quota_bonus" | "type_bonus">,
): Receipt {
  const banked = Math.min(week.lifts, week.quota);
  const quotaBonus = week.met ? rules.quota_bonus : 0;
  const leads = week.leading ?? [];
  const total = banked + quotaBonus;
  return {
    banked,
    quota: week.quota,
    met: week.met,
    toGo: Math.max(0, week.quota - week.lifts),
    quotaBonus,
    leads,
    typeBonus: rules.type_bonus,
    total,
    ifLeadsHold: total + leads.length * rules.type_bonus,
  };
}

export type UploadStatus =
  | "loading"
  | "error"
  | "missing"
  | "analysing"
  | "stuck"
  | "failed"
  | "counted"
  | "pick-lift"
  | "uncounted";

export type UploadAction = "retry" | "reanalyse" | null;

export interface ClubUpload {
  id: string;
  liftType: string;
  /** Upload instant, ISO. */
  at: string;
  /** Lifts the attempt banked; null unless status is "counted". */
  lifts: number | null;
  /** Plank seconds held, when known. */
  seconds: number | null;
  status: UploadStatus;
  action: UploadAction;
  href: string;
  videoDeleted?: boolean;
  /** The banked lifts include an accepted recount. */
  recounted?: boolean;
}

export const STATUS_LABEL: Record<Exclude<UploadStatus, "counted">, string> = {
  loading: "loading…",
  error: "couldn’t load",
  missing: "no analysis",
  analysing: "analysing",
  stuck: "stuck",
  failed: "failed",
  "pick-lift": "pick lift type",
  uncounted: "0 counted",
};

/** True when the result's report carries an accepted recount. */
export const isRecounted = (result: { report?: { recount?: unknown } | null } | null | undefined): boolean =>
  !!result?.report?.recount;

/** Row status from the result fetch; never "analysing" unless the server said queued/processing recently. */
export function uploadStatus(
  outcome: ResultOutcome | undefined,
  lifts: number | null,
  { at, liftType, videoDeleted, now }: { at: string; liftType: string; videoDeleted: boolean; now: number },
): { status: UploadStatus; action: UploadAction } {
  const canAnalyse = !videoDeleted && liftType.trim().toLowerCase() !== "bowling";
  const reanalyse: UploadAction = canAnalyse ? "reanalyse" : null;
  if (!outcome) return { status: "loading", action: null };
  if (outcome.state === "error") return { status: "error", action: "retry" };
  if (outcome.state === "missing") {
    return { status: "missing", action: isOlderThan(at, STUCK_AFTER_MS, now) ? reanalyse : null };
  }
  const r = outcome.result;
  if (r.processing_status === "failed") return { status: "failed", action: reanalyse };
  if (r.processing_status === "queued" || r.processing_status === "processing") {
    const since = r.updated_at ?? r.created_at ?? at;
    return isOlderThan(since, STUCK_AFTER_MS, now) ? { status: "stuck", action: reanalyse } : { status: "analysing", action: null };
  }
  if (lifts != null) return { status: "counted", action: null };
  const auto = (r.report?.lift_type ?? "").trim().toLowerCase() === "auto";
  return { status: r.needs_lift_type || auto ? "pick-lift" : "uncounted", action: null };
}

const HAS_OFFSET = /([zZ]|[+-]\d\d:?\d\d)$/;
const instantOf = (at: string): Date => new Date(HAS_OFFSET.test(at) ? at : `${at}Z`);

const dayKey = (at: string, tz: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(instantOf(at));

const dayLabel = (at: string, tz: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" })
    .format(instantOf(at))
    .replace(",", "");

/** "1:24 pm" in the challenge's zone. */
export const timeLabel = (at: string, tz: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(instantOf(at))
    .toLowerCase()
    .replace(/\s+/g, " ");

export interface UploadDay {
  day: string;
  items: ClubUpload[];
}

/** Uploads grouped by local day, newest day and newest upload first. */
export function groupUploadsByDay(uploads: ClubUpload[], tz: string): UploadDay[] {
  const sorted = [...uploads].sort((a, b) => instantOf(b.at).getTime() - instantOf(a.at).getTime());
  const groups: { key: string; day: string; items: ClubUpload[] }[] = [];
  for (const u of sorted) {
    const key = dayKey(u.at, tz);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(u);
    else groups.push({ key, day: dayLabel(u.at, tz), items: [u] });
  }
  return groups.map(({ day, items }) => ({ day, items }));
}
