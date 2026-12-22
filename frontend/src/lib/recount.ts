import type { LiftingReport, LiftingResult, Recount, RecountMetric, RecountReader } from "./types";
import type { BoardEffect } from "./api";

export const RECOUNT_WINDOW_DAYS = 7;
export const READER_POLL_MS = 4000;
export const READER_POLL_MAX_MS = 15 * 60 * 1000;
export const NOTE_MAX = 280;
export const MAX_REPS = 500;
export const MAX_HOLD_S = 1800;

export const metricOfReport = (liftType: string | null | undefined): RecountMetric =>
  (liftType || "").trim().toLowerCase() === "plank" ? "hold_s" : "reps";

export const formatRecountValue = (metric: RecountMetric, v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(Number(v))) return "";
  return metric === "hold_s" ? `${Number(v).toFixed(1)} s` : `${Math.round(Number(v))}`;
};

/** The number an accept would apply: the reviewer's count held between the machine's and the claim. */
export const clampApplied = (reviewer: number, machine: number, claim: number): number =>
  Math.min(Math.max(reviewer, Math.min(machine, claim)), Math.max(machine, claim));

/** Client-side copy of the server's bad_value rule, so Send is disabled on nonsense. */
export const validRecountValue = (metric: RecountMetric, v: number | null): v is number => {
  if (v == null || !Number.isFinite(v) || v < 0) return false;
  if (metric === "reps") return Number.isInteger(v) && v <= MAX_REPS;
  return v <= MAX_HOLD_S && Math.abs(Math.round(v * 10) - v * 10) < 1e-9;
};

/** Section 5.9: the only lift types the second engine is offered for. */
const SECOND_ENGINE_LIFTS = new Set(["pushup", "situp", "plank", "squat"]);
export const secondEngineOffered = (liftType: string | null | undefined): boolean =>
  SECOND_ENGINE_LIFTS.has((liftType || "").trim().toLowerCase());

/** Section 13.5: the entry shows on every eligible result of a lift the second engine measures. */
export const recountEntryOffered = (
  result: { recount_eligible?: boolean; lift_type?: string | null; report?: { lift_type?: string | null } | null } | null | undefined,
): boolean =>
  !!result?.recount_eligible && secondEngineOffered(result.lift_type || result.report?.lift_type);

/** Section 13.3: the sheet's line when the claim is below the first count (Send is disabled). */
export const LOWER_CLAIM_COPY = "The second engine can only add what it finds. It can't lower a count.";
export const ENGINE_RULE_COPY =
  "A second engine counts it again. If it counts closer to your number, that count is used, up to your number. One recount per video.";
/** Section 13.9: the sheet's line when the server would answer unverifiable at once (a lift the reader is not trusted on). */
export const notCheckedRuleCopy = (liftType: string | null | undefined, first: string): string =>
  `The second engine doesn't re-check ${liftNounPlural(liftType)} yet, so ${first} will stand. Sending records your number and uses this video's one recount.`;
export const unverifiableCopy = (first: string): string => `We can't re-check this one. ${first} stands.`;
export const voidCopy = (first: string, canAsk: boolean): string =>
  `We couldn't re-check this one right now. ${first} stands.${canAsk ? " You can ask again." : ""}`;

/** Section 12: the second engine decided this request on its own. */
export const decidedByEngine = (r: Recount | null | undefined, report?: LiftingReport | null): boolean =>
  !!r && (r.decided_by === "second_engine" || (r.decided_by == null && r.status === "accepted" && report?.recount?.by === "second_engine"));

/** The count the result shows right now. */
export const liveValue = (metric: RecountMetric, report: LiftingReport | null | undefined): number | null => {
  const v = metric === "hold_s" ? report?.total_in_plank_s : report?.total_reps;
  return v == null || !Number.isFinite(Number(v)) ? null : Number(v);
};

/** "N stands" only while the result still shows N; a later re-analysis makes the mark stale, so it hides. */
export const standsValue = (r: Recount, report: LiftingReport | null | undefined): number | null => {
  const live = liveValue(r.metric, report);
  return live != null && formatRecountValue(r.metric, live) === formatRecountValue(r.metric, r.machine_value) ? r.machine_value : null;
};

/** Open and inside its window, or accepted: re-analysis is locked. */
export const recountLocksRerun = (r: Recount | null | undefined): boolean =>
  !!r && ((r.status === "open" && !r.lapsed) || r.status === "accepted");

export type AthleteRecountState =
  | "none"
  | "entry"
  | "find-profile"
  | "requested"
  | "lapsed"
  | "accepted"
  | "kept"
  | "unverifiable"
  | "reverted";

/** Which athlete-facing state (design S1-S19) the result page shows. */
export function athleteRecountState({
  recount,
  isOwner,
  viewerId,
  eligible,
  hintAllowed,
}: {
  recount: Recount | null | undefined;
  isOwner: boolean;
  viewerId: string | null;
  eligible: boolean;
  hintAllowed: boolean;
}): AthleteRecountState {
  if (!recount || recount.status === "void") {
    if (isOwner) return eligible ? "entry" : "none";
    return !viewerId && hintAllowed ? "find-profile" : "none";
  }
  switch (recount.status) {
    case "open":
      if (recount.lapsed) return isOwner ? "lapsed" : "none";
      return "requested";
    case "unverifiable":
      return isOwner ? "unverifiable" : "none";
    case "accepted":
    case "kept":
    case "reverted":
      return recount.status;
    default:
      return "none";
  }
}

/** S2 has no server flag (no user id): completed, typed, video present, inside the ask window. */
export function findProfileHintAllowed(result: LiftingResult | null | undefined, now: number = Date.now()): boolean {
  if (!result || result.processing_status !== "completed" || !result.report) return false;
  if (result.video_deleted || result.delete_video_after_analysis) return false;
  if (!secondEngineOffered(result.lift_type || result.report.lift_type)) return false;
  const at = result.attempt_created_at ? new Date(result.attempt_created_at).getTime() : NaN;
  if (!Number.isFinite(at)) return false;
  return now - at <= RECOUNT_WINDOW_DAYS * 24 * 3600 * 1000;
}

export type ReaderLine = { text: string; caveat: boolean; videoUrl: string | null } | null;

export function readerLine(reader: RecountReader | null | undefined, metric: RecountMetric): ReaderLine {
  if (!reader) return null;
  switch (reader.status) {
    case "queued":
    case "processing":
      return { text: readerCountingCopy(false), caveat: false, videoUrl: null };
    case "completed":
      if (reader.value == null) return null;
      return {
        text: `Second engine counted ${formatRecountValue(metric, reader.value)}.`,
        caveat: true,
        videoUrl: reader.annotated_video_url ?? null,
      };
    case "failed":
      return { text: "Second engine couldn't read this video.", caveat: false, videoUrl: null };
    default:
      return null;
  }
}

/** "About a minute" only while the page still polls; once the poll gives up the engine has stalled. */
export function readerCountingCopy(stalled: boolean): string {
  return stalled ? "Second engine hasn't finished yet. We'll email you the result." : "Second engine is counting. About a minute.";
}

/** Only an open request waits on the reader: a void (timed out) or kept (being re-read) row reports "queued" too. */
export const readerRunning = (r: Recount | null | undefined): boolean =>
  r?.status === "open" && (r.reader?.status === "queued" || r.reader?.status === "processing");

/** S5: the sheet's copy for a failed ask. */
export function askErrorCopy(err: unknown, metric: RecountMetric, machine: number): string {
  const e = err as { response?: { status?: number; data?: { error?: string; machine_value?: number; scope?: string } } };
  const code = e?.response?.data?.error;
  const m = formatRecountValue(metric, e?.response?.data?.machine_value ?? machine);
  switch (code) {
    case "within_tolerance":
      return metric === "reps"
        ? `That's within a rep of ${m}, so nothing would change.`
        : `That's within a second of ${m}, so nothing would change.`;
    case "already_asked":
      return "Already sent for this video.";
    case "claim_below_first":
      return LOWER_CLAIM_COPY;
    case "not_ready":
      return "Still analysing, try when it ends.";
    case "too_late":
      return "Too late: recounts are open for 7 days after upload.";
    case "no_video":
      return "There's no video to recount.";
    case "challenge_ended":
      return "This challenge has ended.";
    case "rate_limited":
      return e?.response?.data?.scope === "overall"
        ? "Too many recounts are waiting right now. Try again tomorrow."
        : "You have 3 recounts waiting. Try again after one is answered.";
    case "not_configured":
      return "Recounts aren't switched on yet.";
    case "not_owner":
      return "This isn't your lift on this device.";
    case "bad_value":
      return "That number can't be right. Check it and try again.";
    default:
      return "Couldn't send. Check your connection and try again.";
  }
}

/** "situps" for the sheet question. */
export function liftNounPlural(liftType: string | null | undefined): string {
  const k = (liftType || "").trim().toLowerCase().replace(/_/g, " ");
  if (!k) return "reps";
  if (k === "bench press" || k === "bench") return "bench presses";
  return k.endsWith("s") ? k : `${k}s`;
}

/** S12: plain-language diff of the athlete's board row before and after an accept. */
export function boardEffectLines(effect: BoardEffect | null | undefined): string[] {
  const before = effect?.before;
  const after = effect?.after;
  if (!before || !after) return [];
  const out: string[] = [];
  const beforeWeeks = new Map((before.weeks ?? []).map((w) => [w.index, w]));
  for (const w of after.weeks ?? []) {
    const b = beforeWeeks.get(w.index);
    if (!b) continue;
    if (b.lifts !== w.lifts) {
      const met = b.met !== w.met ? (w.met ? ", quota met" : ", quota missed") : "";
      out.push(`Week ${w.index}: ${fmtNum(b.lifts)} -> ${fmtNum(w.lifts)} lifts${met}`);
    }
    if (b.quota !== w.quota) out.push(`Week ${w.index} quota: ${fmtNum(b.quota)} -> ${fmtNum(w.quota)}`);
  }
  if (before.score !== after.score) out.push(`Points: ${fmtNum(before.score)} -> ${fmtNum(after.score)}`);
  return out;
}

const fmtNum = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Admin-side copy for a refused action. */
export function adminErrorCopy(err: unknown): string {
  const e = err as { response?: { status?: number; data?: { error?: string } } };
  if (e?.response?.status === 401) return "That admin token was rejected.";
  switch (e?.response?.data?.error) {
    case "not_open":
      return "Already decided.";
    case "lapsed":
      return "This request lapsed. Reopen it first.";
    case "challenge_ended":
      return "This challenge has ended.";
    case "video_deleted":
      return "The video was deleted, so it is now unverifiable.";
    case "result_changed":
      return "The result changed since the request.";
    case "count_first":
      return "Save your own count first.";
    case "already_counted":
      return "Already counted.";
    case "not_accepted":
      return "Only an accepted recount can be undone.";
    case "not_reopenable":
      return "This one can't be reopened.";
    case "revert_first":
      return "Undo the recount before voiding it.";
    case "bad_value":
      return "That number can't be right.";
    default:
      return "Couldn't save. Try again.";
  }
}
