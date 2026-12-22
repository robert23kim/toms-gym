import type { ChallengeLeaderboard, ChallengeLeaderboardHistoryPoint, ConsistencyBlock, ConsistencyWeek } from "./types";
import { formatScoreValue } from "../components/challenge/metric";
import { firstName } from "../components/challenge/ConsistencyResult";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

interface WeekRow {
  history?: ChallengeLeaderboardHistoryPoint[];
  warmup_lifts?: number;
  weeks?: ConsistencyWeek[];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86400000;

const calendarDay = (iso: string | null | undefined): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
};

const addDays = (iso: string, days: number): string | null => {
  const d = calendarDay(iso);
  return d ? new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10) : null;
};

export const weekdayOf = (iso: string | null | undefined): string | null => {
  const d = calendarDay(iso);
  return d ? WEEKDAYS[d.getUTCDay()] : null;
};

/** "Sun 20 Dec" from a bare calendar date; "" when it is not one. */
export const shortDate = (iso: string | null | undefined): string => {
  const d = calendarDay(iso);
  return d ? `${WEEKDAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : "";
};

export const weekOf = (row: WeekRow | null | undefined, index: number): ConsistencyWeek | undefined =>
  row?.weeks?.find((w) => w.index === index);

/** Week of the member's first scored upload; 1 after warm-up lifts; undefined with no history. */
export function firstWeekOf(row: WeekRow): number | undefined {
  const dates = (row.history ?? []).map((h) => h.date).filter((d): d is string => !!d);
  if (!dates.length) return undefined;
  if ((row.warmup_lifts ?? 0) > 0) return 1;
  const first = dates.reduce((a, b) => (b < a ? b : a));
  const starts = (row.weeks ?? []).filter((w) => w.start && w.start <= first);
  if (!starts.length) return undefined;
  return starts.reduce((a, b) => (b.start > a.start ? b : a)).index;
}

/** The week the sheet opens onto; null before there is a closed week to show. */
export function sheetTurn(block: ConsistencyBlock | null | undefined): number | null {
  if (!block || (block.status !== "live" && block.status !== "ended")) return null;
  const turn = block.status === "ended" ? block.weeks_total + 1 : block.week_index;
  return turn >= 2 ? turn : null;
}

const seenKey = (competitionId: string, userId: string) => `weekSheetSeen:${competitionId}:${userId}`;

export function readSheetSeen(storage: StorageLike, competitionId: string, userId: string): number | null {
  try {
    const raw = storage.getItem(seenKey(competitionId, userId));
    return typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : null;
  } catch {
    return null;
  }
}

export function writeSheetSeen(storage: StorageLike, competitionId: string, userId: string, turn: number): void {
  try {
    storage.setItem(seenKey(competitionId, userId), String(turn));
  } catch {
    /* storage unavailable: the sheet shows again on the next open */
  }
}

const viewerRow = (board: ChallengeLeaderboard, userId: string | null) =>
  userId ? board.rows.find((r) => String(r.user_id) === String(userId)) ?? null : null;

const inBeforeTurn = (board: ChallengeLeaderboard, userId: string | null): boolean => {
  const block = board.consistency;
  const row = viewerRow(board, userId);
  if (!block || !row) return false;
  return row.history.some((h) => !!h.date && (block.status === "ended" || h.date < block.week_start));
};

/** The ended sheet's one use of the browser clock: a keyless device sees it for 7 days after the end. */
export const endedSheetWindowOpen = (weekEnd: string, now: number): boolean => {
  const end = calendarDay(weekEnd) ? new Date(`${weekEnd}T00:00:00`).getTime() : NaN;
  return Number.isFinite(end) && now < end + 8 * DAY_MS;
};

/** Home also reads a club that ended in the last 7 days, for its last sheet only. */
export const clubEndedRecently = (endDate: string | null | undefined, now: number): boolean => {
  if (!endDate) return false;
  const end = calendarDay(endDate) ? new Date(`${endDate}T00:00:00`).getTime() + DAY_MS : Date.parse(endDate);
  return Number.isFinite(end) && end <= now && now < end + 7 * DAY_MS;
};

export type SheetDecision = { kind: "show"; week: number; turn: number } | { kind: "silent"; turn: number } | { kind: "none" };

/** Whether this open shows the Monday sheet, writes the key without showing it, or does nothing. */
export function decideAutoSheet(args: {
  board: ChallengeLeaderboard | null | undefined;
  userId: string | null;
  seen: number | null;
  now: number;
}): SheetDecision {
  const { board, userId, seen, now } = args;
  const block = board?.consistency;
  const turn = sheetTurn(block);
  if (!board || !block || turn === null || !userId || !inBeforeTurn(board, userId)) return { kind: "none" };
  const row = viewerRow(board, userId);
  if ((weekOf(row, turn - 1)?.pending ?? 0) > 0) return { kind: "none" };
  if (seen !== null) return seen < turn ? { kind: "show", week: turn - 1, turn } : { kind: "none" };
  const fresh = block.status === "ended" ? endedSheetWindowOpen(block.week_end, now) : block.days_left >= 5;
  return fresh ? { kind: "show", week: turn - 1, turn } : { kind: "silent", turn };
}

/** `?sheet=<n>`: a closed week, else null (ignored). */
export function parseSheetParam(raw: string | null | undefined, turn: number | null): number | null {
  if (!raw || turn === null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n < turn ? n : null;
}

/** True when opening `week` counts as this week's showing for this viewer (it may write the key). */
export function sheetCountsAsWeekly(board: ChallengeLeaderboard, userId: string | null, week: number): boolean {
  const turn = sheetTurn(board.consistency);
  if (turn === null || week !== turn - 1 || !inBeforeTurn(board, userId)) return false;
  return (weekOf(viewerRow(board, userId), week)?.pending ?? 0) === 0;
}

export type SheetVariant = "live" | "final" | "ended" | "past";

export interface SheetMetRow {
  userId: string;
  name: string;
  you: boolean;
  note: string;
  lifts: string;
  quota: number;
}

export interface SheetViewerLine {
  lead: string;
  strong: string | null;
  tail: string | null;
}

export interface WeekSheetView {
  week: number;
  turn: number;
  variant: SheetVariant;
  kicker: string;
  headline: string;
  subLine: string | null;
  head: string;
  met: SheetMetRow[];
  nobody: string | null;
  othersLine: string | null;
  viewer: SheetViewerLine | null;
  bar: { label: string; value: number } | null;
  primary: string;
  shareTitle: string;
  shareText: string;
}

const fmt = (n: number) => formatScoreValue(n, "consistency");

const listNames = (names: string[]): string =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The local date on which the cumulative banked score inside the week first reached its quota. */
const metOn = (history: ChallengeLeaderboardHistoryPoint[], wk: ConsistencyWeek): string | null => {
  const end = addDays(wk.start, 7);
  if (!end) return null;
  let total = 0;
  const inWeek = history
    .filter((h): h is ChallengeLeaderboardHistoryPoint & { date: string } => !!h.date && h.date >= wk.start && h.date < end)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const h of inWeek) {
    total += h.score || 0;
    if (total >= wk.quota) return h.date;
  }
  return null;
};

/** Everything the Monday sheet for closed week `week` says, or null when that week is not closed. */
export function buildWeekSheet(args: {
  board: ChallengeLeaderboard;
  week: number;
  userId: string | null;
  competitionName?: string | null;
}): WeekSheetView | null {
  const { board, week, userId } = args;
  const block = board.consistency;
  const turn = sheetTurn(block);
  if (!block || turn === null || week < 1 || week >= turn) return null;
  const total = block.weeks_total;
  const ended = block.status === "ended";
  const variant: SheetVariant = week < turn - 1 ? "past" : ended ? "ended" : turn === total ? "final" : "live";
  const name = (args.competitionName ?? "").trim();
  const withName = (s: string) => (name ? `${name} · ${s}` : s);
  const me = viewerRow(board, userId);

  const kicker = withName(variant === "past" ? `Week ${week} of ${total}` : ended ? "Ended" : `Week ${turn} of ${total}`);
  const headline =
    variant === "past" ? `Week ${week}’s sheet.` : ended ? "The club’s shut." : variant === "final" ? "Last sheet’s open." : "Sheet’s open.";

  let subLine: string | null = null;
  if (variant === "ended") {
    const shut = shortDate(block.week_end);
    subLine = shut ? `Week ${week} closed it on ${shut}. The board stays up.` : "The board stays up.";
  } else if (variant !== "past") {
    const closedDay = weekdayOf(addDays(block.week_start, -1));
    const ends = shortDate(block.week_end);
    const closed = closedDay ? `Week ${week} closed ${closedDay}.` : "";
    const runs = ends ? (variant === "final" ? `Week ${turn} is the last: it shuts ${ends}.` : `Week ${turn} runs to ${ends}.`) : "";
    subLine = [closed, runs].filter(Boolean).join(" ") || null;
  }

  const metRows = board.rows
    .map((r) => ({ r, wk: weekOf(r, week) }))
    .filter((x): x is { r: (typeof board.rows)[number]; wk: ConsistencyWeek } => !!x.wk?.met)
    .map(({ r, wk }) => {
      const on = metOn(r.history, wk);
      const day = weekdayOf(on);
      const first = firstWeekOf(r) === week;
      return {
        on: on ?? "9999-99-99",
        liftsN: wk.lifts,
        shareName: firstName(r.name),
        row: {
          userId: String(r.user_id),
          name: me && String(me.user_id) === String(r.user_id) ? "You" : firstName(r.name),
          you: !!me && String(me.user_id) === String(r.user_id),
          note: `${day ? `met it ${day}` : "met it"}${first ? " · first week" : ""}`,
          lifts: fmt(wk.lifts),
          quota: wk.quota,
        },
      };
    })
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : b.liftsN - a.liftsN));

  const others = board.rows.filter((r) => {
    if (me && String(me.user_id) === String(r.user_id)) return false;
    const wk = weekOf(r, week);
    return !!wk && wk.lifts > 0 && !wk.met;
  }).length;

  let viewer: SheetViewerLine | null = null;
  let bar: WeekSheetView["bar"] = null;
  const fw = me ? firstWeekOf(me) : undefined;
  if (me && fw !== undefined && week >= fw) {
    const wk = weekOf(me, week);
    if (wk?.met) viewer = { lead: `Week ${week}’s yours.`, strong: `${fmt(wk.lifts)} of ${wk.quota}.`, tail: null };
    else if (fw === week) viewer = { lead: `Week ${week} was your first week.`, strong: `${fmt(wk?.lifts ?? 0)} in.`, tail: null };
    else if (variant === "past") {
      const next = weekOf(me, week + 1);
      viewer = {
        lead: next ? `Week ${week} wasn’t yours. Sheet’s open again, at ${next.quota}.` : `Week ${week} wasn’t yours.`,
        strong: null,
        tail: null,
      };
    } else viewer = { lead: ended ? `Week ${week} wasn’t yours.` : `Week ${week} wasn’t yours. Sheet’s open again.`, strong: null, tail: null };
    if (ended && variant === "ended") {
      const n = total - fw + 1;
      if (n > 1) viewer.tail = `You met ${me.weeks_met ?? 0} of the ${n} weeks you were in.`;
    }
    if (variant === "live" || variant === "final") {
      const value = weekOf(me, turn)?.quota ?? me.this_week?.quota;
      if (typeof value === "number")
        bar = { label: variant === "final" ? `Your bar for week ${turn}, the last` : `Your bar for week ${turn}`, value };
    }
  }

  const names = listNames(metRows.map((m) => m.shareName));
  const metPhrase = names ? `${names} met it.` : "nobody met it.";
  const shareText =
    variant === "past"
      ? `Week ${week}’s sheet at Tom’s: ${metPhrase}`
      : variant === "ended"
        ? `${name ? `${name}’s shut.` : "The club’s shut."} Week ${week}: ${metPhrase}`
        : `Week ${week}’s sheet at Tom’s: ${metPhrase} Week ${turn}’s open.`;

  return {
    week,
    turn,
    variant,
    kicker,
    headline,
    subLine,
    head: `Week ${week}’s sheet`,
    met: metRows.map((m) => m.row),
    nobody: metRows.length ? null : `Nobody met week ${week}.`,
    othersLine: others === 1 ? "1 more was in." : others > 1 ? `${others} more were in.` : null,
    viewer,
    bar,
    primary: variant === "past" ? "Back to the board" : ended ? "See the final board" : `On to week ${turn}`,
    shareTitle: `Week ${week}’s sheet`,
    shareText,
  };
}
