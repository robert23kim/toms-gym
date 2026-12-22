import type { ChallengeLeaderboard, ChallengeLeaderboardHistoryPoint } from "./types";
import { formatScoreValue } from "../components/challenge/metric";

export const SITTING_GAP_MS = 20 * 60_000;
export const SITTING_MAX_AGE_MS = 3 * 60 * 60_000;
export const SITTING_REFETCH_MS = 15_000;
export const SITTING_MAX_REFETCHES = 40;

export type SittingScreen = "waiting" | "result";

export interface Sitting {
  /** Banked sets in the sitting (the result screen counts the anchor, the waiting screen does not). */
  n: number;
  /** Lifts those sets banked. */
  x: number;
  /** The viewer's sets this week still being counted. */
  p: number;
}

const HAS_OFFSET = /([zZ]|[+-]\d\d:?\d\d)$/;

/** Epoch ms of a backend instant; a bare timestamp is UTC, as the backend writes it. */
export function parseInstant(at: string | null | undefined): number | null {
  if (!at) return null;
  const t = Date.parse(HAS_OFFSET.test(at) ? at : `${at}Z`);
  return Number.isNaN(t) ? null : t;
}

interface SittingArgs {
  history: ChallengeLeaderboardHistoryPoint[];
  pending: number;
  /** The live week's Monday, YYYY-MM-DD (the block's week_start, not the rules'). */
  weekStart: string;
  attemptId: string;
  attemptAt: string | null | undefined;
  screen: SittingScreen;
}

/** What this sitting has added, up to and including the set the page is about. Null hides the line. */
export function sittingTotal({ history, pending, weekStart, attemptId, attemptAt, screen }: SittingArgs): Sitting | null {
  if (history.some((h) => !h.at)) return null;
  const sets = history
    .filter((h) => !!h.date && h.date >= weekStart)
    .map((h) => ({ t: parseInstant(h.at), score: h.score, id: h.attempt_id ?? null }))
    .filter((h): h is { t: number; score: number; id: string | null } => h.t != null)
    .sort((a, b) => a.t - b.t);

  let from: number;
  let prev: number;
  let n = 0;
  let x = 0;
  if (screen === "result") {
    const idx = sets.findIndex((s) => s.id === attemptId);
    if (idx < 0) return null;
    from = idx - 1;
    prev = sets[idx].t;
    n = 1;
    x = sets[idx].score;
  } else {
    const anchor = parseInstant(attemptAt);
    if (anchor == null) return null;
    from = -1;
    for (let i = sets.length - 1; i >= 0; i--) {
      if (sets[i].t < anchor && sets[i].id !== attemptId) { from = i; break; }
    }
    prev = anchor;
  }
  for (let i = from; i >= 0; i--) {
    if (sets[i].id === attemptId) continue;
    if (prev - sets[i].t > SITTING_GAP_MS) break;
    n += 1;
    x += sets[i].score;
    prev = sets[i].t;
  }
  return { n, x, p: Math.max(0, pending) };
}

interface SittingGate {
  board: ChallengeLeaderboard | null;
  userId: string | null | undefined;
  viewerOwns: boolean;
  attemptId: string | null | undefined;
  attemptAt: string | null | undefined;
  /** The attempt's club week by the rules' zone (attemptWeek). */
  attemptWeekIndex: number | null;
  screen: SittingScreen;
  now: number;
}

/** The sitting line's data, or null when the page must not show it. */
export function sittingFor(g: SittingGate): Sitting | null {
  const block = g.board?.metric === "consistency" ? g.board.consistency : undefined;
  if (!block || block.status !== "live" || !g.viewerOwns || !g.attemptId || !g.userId) return null;
  const at = parseInstant(g.attemptAt);
  if (at == null || g.now - at >= SITTING_MAX_AGE_MS) return null;
  if (g.attemptWeekIndex !== block.week_index) return null;
  const row = g.board!.rows.find((r) => String(r.user_id) === String(g.userId));
  if (!row) return null;
  return sittingTotal({
    history: row.history ?? [],
    pending: row.this_week?.pending ?? 0,
    weekStart: block.week_start,
    attemptId: g.attemptId,
    attemptAt: g.attemptAt,
    screen: g.screen,
  });
}

/** True while another set than this one is still being counted, so the board is worth re-reading. */
export function sittingNeedsRefetch(s: Sitting | null, screen: SittingScreen): boolean {
  if (!s) return false;
  return screen === "waiting" ? s.p >= 2 : s.p >= 1;
}

export interface SittingCopy {
  lead: string;
  strong: string | null;
  tail: string;
}

const count = (v: number, word: string) => `${formatScoreValue(v, "consistency")} ${word}${v === 1 ? "" : "s"}`;

export function sittingCopy({ n, x, p }: Sitting, screen: SittingScreen): SittingCopy {
  const sets = `${count(n, "set")}, ${count(x, "lift")}`;
  if (screen === "waiting") {
    if (n >= 1) return { lead: "This sitting so far: ", strong: sets, tail: p >= 2 ? `, plus ${p} being counted.` : ", plus this one." };
    if (p >= 2) return { lead: `This sitting so far: ${p} sets being counted.`, strong: null, tail: "" };
    return { lead: "First set this sitting.", strong: null, tail: "" };
  }
  if (p >= 1) return { lead: "This sitting: ", strong: sets, tail: `, ${p} more being counted.` };
  if (n <= 1) return { lead: "First set this sitting.", strong: null, tail: "" };
  return { lead: "This sitting: ", strong: `${sets}.`, tail: "" };
}

export const sittingText = (c: SittingCopy) => `${c.lead}${c.strong ?? ""}${c.tail}`;
