import React, { Fragment, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Loader2, RefreshCw } from "lucide-react";
import type { ChallengeLeaderboardHistoryPoint, ConsistencyWeek } from "../../lib/types";
import { firstWeekOf } from "../../lib/weekSheet";
import { formatScoreValue } from "./metric";
import { groupUploadsByDay, type ClubUpload } from "./clubBreakdown";
import { weekCheck, type WeekCheck } from "./weekUploads";
import UploadRow from "./UploadRow";

interface Props {
  weeks: ConsistencyWeek[];
  /** Index of the week in progress (its bonuses are not awarded yet). */
  liveIndex?: number | null;
  /** Types the athlete leads in the week in progress (provisional). */
  leading?: string[];
  uploads?: Record<number, ClubUpload[]>;
  tz?: string;
  onLoadWeek?: (ids: string[]) => void;
  onRetry?: (ids: string[]) => void;
  onRefetchBoard?: () => Promise<boolean>;
  /** The signed-in viewer's own row: only there is a missed week spelled out. */
  isViewer?: boolean;
  /** The row's history; with it, weeks before the first upload read "not in yet" and the first one "first week". */
  history?: ChallengeLeaderboardHistoryPoint[];
  warmupLifts?: number;
}

export const typeBreakdown = (w: ConsistencyWeek): string =>
  Object.entries(w.by_type)
    .filter(([, n]) => n > 0)
    .map(([t, n]) =>
      t === "Plank"
        ? `Plank ${formatScoreValue(n, "consistency")} (${formatScoreValue(w.plank_seconds, "consistency")} s)`
        : `${t} ${formatScoreValue(n, "consistency")}`,
    )
    .join(" · ");

const fmt = (n: number) => formatScoreValue(n, "consistency");

const CheckLine: React.FC<{ index: number; check: WeekCheck; onRetry: () => void }> = ({ index, check: c, onRetry }) => {
  const sub = (text: string) => <div className="text-[12px] font-medium text-white/60">{text}</div>;
  const analysing = c.analysing > 0 ? sub(`${c.analysing} still analysing`) : null;
  let icon: React.ReactNode;
  let tone: string;
  let body: React.ReactNode;
  if (c.state === "loading") {
    icon = <Loader2 className="h-5 w-5 animate-spin" />;
    tone = "text-white/60";
    body = (
      <>
        <div>Adding up… {c.loaded} of {c.total} loaded</div>
        {analysing}
      </>
    );
  } else if (c.state === "unknown") {
    icon = <AlertTriangle className="h-5 w-5" />;
    tone = "text-white/60";
    body = (
      <>
        <div>Can’t compare yet</div>
        {c.unknownBecause === "board"
          ? sub("The board couldn’t reload")
          : c.unknownBecause === "analysing"
            ? analysing
            : sub(`${c.failedLoads} couldn’t load`)}
      </>
    );
  } else if (c.state === "same") {
    icon = <Check className="h-5 w-5" />;
    tone = "text-[#86efac]";
    body = (
      <>
        <div>Uploads add up to {fmt(c.sum)}, same as the board</div>
        {analysing}
      </>
    );
  } else {
    icon = <AlertTriangle className="h-5 w-5" />;
    tone = "text-[#fcd34d]";
    body = (
      <>
        <div>
          Board says {fmt(c.board)}, uploads add up to {fmt(c.sum)}
        </div>
        {c.total === 0
          ? sub("No uploads with a video on this page for this week")
          : c.notCountedCount > 0
            ? sub(`${c.notCountedCount} ${c.notCountedCount === 1 ? "upload" : "uploads"} not counted here: ${c.notCounted.join(", ")}`)
            : null}
      </>
    );
  }
  return (
    <div
      data-testid={`week-check-${index}`}
      data-state={c.state}
      className={`flex items-center gap-3 py-2 text-[13.5px] font-semibold ${tone}`}
      aria-live="polite"
    >
      <span className="flex-none" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0 flex-1">{body}</div>
      {c.state === "unknown" && c.unknownBecause !== "analysing" && (
        <button
          type="button"
          data-testid={`week-retry-${index}`}
          onClick={onRetry}
          className="inline-flex min-h-[44px] flex-none items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-[13px] font-semibold text-white hover:bg-white/10"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      )}
    </div>
  );
};

const ConsistencyWeekTable: React.FC<Props> = ({
  weeks,
  liveIndex = null,
  leading = [],
  uploads,
  tz = "UTC",
  onLoadWeek,
  onRetry,
  onRefetchBoard,
  isViewer = false,
  history,
  warmupLifts = 0,
}) => {
  const firstWeek = history ? firstWeekOf({ history, warmup_lifts: warmupLifts, weeks }) : undefined;
  const opens = (w: ConsistencyWeek) => !!uploads && ((uploads[w.index]?.length ?? 0) > 0 || w.lifts > 0);
  const [openIndex, setOpenIndex] = useState<number | null>(() => {
    const live = weeks.find((w) => w.index === liveIndex);
    return live && opens(live) ? live.index : null;
  });
  const requested = useRef<Set<string>>(new Set());
  const refetchAsked = useRef<number | null>(null);
  const [refetchedFor, setRefetchedFor] = useState<number | null>(null);
  const [refetchFailedFor, setRefetchFailedFor] = useState<number | null>(null);

  const openWeek = weeks.find((w) => w.index === openIndex) ?? null;
  const openUploads = openWeek && uploads ? uploads[openWeek.index] ?? [] : [];
  const idsKey = openUploads.map((u) => u.id).join(",");
  const check = openWeek ? weekCheck(openUploads, openWeek.lifts, {
        boardRefetched: refetchedFor === openWeek.index,
        boardRefetchFailed: refetchFailedFor === openWeek.index,
      }) : null;
  const settledMismatch = !!check && check.mismatch && check.total > 0 && check.loaded + check.failedLoads === check.total && check.failedLoads === 0;

  useEffect(() => {
    if (openIndex == null || !onLoadWeek) return;
    const fresh = openUploads.map((u) => u.id).filter((id) => !requested.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => requested.current.add(id));
    onLoadWeek(fresh);
  }, [openIndex, idsKey]);

  const refetchBoard = (index: number) => {
    refetchAsked.current = index;
    if (!onRefetchBoard) return setRefetchedFor(index);
    void onRefetchBoard()
      .catch(() => false)
      .then((ok) => {
        setRefetchFailedFor(ok ? null : index);
        setRefetchedFor(index);
      });
  };

  useEffect(() => {
    if (openIndex == null || !settledMismatch || refetchAsked.current === openIndex) return;
    refetchBoard(openIndex);
  }, [openIndex, settledMismatch]);

  const retryBoard = (index: number) => {
    setRefetchedFor(null);
    setRefetchFailedFor(null);
    refetchBoard(index);
  };

  const toggle = (index: number) => {
    requested.current = new Set();
    refetchAsked.current = null;
    setRefetchedFor(null);
    setRefetchFailedFor(null);
    setOpenIndex((cur) => (cur === index ? null : index));
  };

  if (!weeks.length) {
    return (
      <div data-testid="week-table" className="px-4 py-3 text-[12.5px] text-white/50">
        No scoring weeks yet.
      </div>
    );
  }
  const cols = uploads ? 7 : 6;
  return (
    <div className="overflow-x-auto">
    <table data-testid="week-table" className="w-full bg-white/[.02] text-left text-[12px] tabular-nums lg:text-[12.5px]">
      <thead>
        <tr className="text-[10.5px] font-semibold uppercase tracking-wide text-white/40">
          <th className="px-2 py-2 lg:px-3 font-semibold">Week</th>
          <th className="px-1.5 py-2 font-semibold lg:px-2">Quota</th>
          <th className="px-1.5 py-2 font-semibold lg:px-2">Lifts</th>
          <th className="px-1.5 py-2 font-semibold lg:px-2">Met</th>
          <th className="hidden px-1.5 py-2 font-semibold sm:table-cell lg:px-2">Bonuses</th>
          <th className="px-2 py-2 lg:px-3 text-right font-semibold">Points</th>
          {uploads && <th className="w-11 p-0" aria-hidden="true" />}
        </tr>
      </thead>
      <tbody className="divide-y divide-white/[.05]">
        {weeks.map((w) => {
          const live = liveIndex === w.index;
          const bonus = w.bonuses.length
            ? w.bonuses.join(", ")
            : live && leading.length
              ? `${leading.join(", ")} · locks Sun`
              : "—";
          const types = typeBreakdown(w);
          const bonusTone = live && !w.bonuses.length && leading.length ? "text-amber-300/80" : "";
          const expandable = opens(w);
          const open = expandable && openIndex === w.index;
          const shade = open ? "bg-[#2f7bf6]/[.08]" : "";
          const reset = !live && !w.met && isViewer && firstWeek !== undefined && w.index > firstWeek;
          const nextQuota = weeks.find((x) => x.index === w.index + 1)?.quota;
          return (
            <Fragment key={w.index}>
            <tr
              data-testid={`week-row-${w.index}`}
              className={`text-white/75 ${uploads ? "h-[46px]" : ""} ${expandable ? "cursor-pointer" : ""} ${shade}`}
              onClick={expandable ? () => toggle(w.index) : undefined}
            >
              <td className="px-2 py-2 lg:px-3 font-semibold">
                {w.index}
                {live && <span className="ml-1.5 text-[10px] font-semibold uppercase text-[#7fb0ff]">now</span>}
              </td>
              <td className="px-1.5 py-2 lg:px-2">{w.quota}</td>
              <td className="px-1.5 py-2 lg:px-2">{formatScoreValue(w.lifts, "consistency")}</td>
              <td className="px-1.5 py-2 lg:px-2">
                {w.met ? (
                  <span className="text-[#4ade80]" role="img" aria-label="met">✓</span>
                ) : live ? (
                  <span className="text-white/35" role="img" aria-label="in progress">…</span>
                ) : history && (firstWeek === undefined || w.index < firstWeek) ? (
                  <span className="text-white/35" role="img" aria-label="not in yet">—</span>
                ) : history && w.index === firstWeek ? (
                  <span data-testid={`week-first-${w.index}`} className="font-note font-bold text-[16px] leading-none text-highlighter">first week</span>
                ) : reset ? (
                  <span className="text-white/70">reset</span>
                ) : (
                  <span className="text-white/35" role="img" aria-label="missed">—</span>
                )}
              </td>
              <td data-testid={`week-bonus-${w.index}`} className={`hidden px-1.5 py-2 sm:table-cell lg:px-2 ${bonusTone}`}>{bonus}</td>
              <td className="px-2 py-2 lg:px-3 text-right font-semibold">{formatScoreValue(w.points, "consistency")}</td>
              {uploads && (
                <td className="w-11 p-0">
                  {expandable && (
                    <button
                      type="button"
                      data-testid={`week-toggle-${w.index}`}
                      aria-expanded={open}
                      aria-controls={`week-uploads-${w.index}`}
                      aria-label={`Uploads in week ${w.index}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(w.index);
                      }}
                      className="inline-flex h-11 w-11 items-center justify-center text-white/60 hover:text-white"
                    >
                      {open ? <ChevronUp className="h-5 w-5 text-[#7fb0ff]" /> : <ChevronDown className="h-5 w-5" />}
                    </button>
                  )}
                </td>
              )}
            </tr>
            {reset && (
              <tr className={`!border-t-0 ${shade}`}>
                <td data-testid={`week-reset-${w.index}`} colSpan={cols} className="px-2 pb-2 pt-0 text-[11px] text-white/60 lg:px-3">
                  {nextQuota !== undefined
                    ? `Week ${w.index} wasn’t yours. Sheet’s open again, at ${nextQuota}.`
                    : `Week ${w.index} wasn’t yours.`}
                </td>
              </tr>
            )}
            {types && (
              <tr className={`!border-t-0 ${shade}`}>
                <td data-testid={`week-types-${w.index}`} colSpan={cols} className="px-2 pb-2 pt-0 text-[11px] text-white/45 lg:px-3">
                  {types}
                </td>
              </tr>
            )}
            {bonus !== "—" && (
              <tr className={`!border-t-0 sm:hidden ${shade}`}>
                <td data-testid={`week-bonus-line-${w.index}`} colSpan={cols} className={`px-2 pb-2 pt-0 text-[11px] ${bonusTone || "text-white/60"}`}>
                  Bonus: {bonus}
                </td>
              </tr>
            )}
            {open && check && (
              <tr>
                <td colSpan={cols} className="px-3 pb-2 pt-1">
                  <div data-testid="week-uploads" id={`week-uploads-${w.index}`} className="flex flex-col">
                    <CheckLine
                      index={w.index}
                      check={check}
                      onRetry={() =>
                        check.unknownBecause === "board"
                          ? retryBoard(w.index)
                          : onRetry?.(openUploads.filter((u) => u.status === "error").map((u) => u.id))
                      }
                    />
                    {groupUploadsByDay(openUploads, tz).map((d) => (
                      <Fragment key={d.day}>
                        <div className="pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">{d.day}</div>
                        {d.items.map((u) => (
                          <UploadRow key={u.id} upload={u} tz={tz} testIdPrefix="week-upload" deletedStyle="plain" arrow />
                        ))}
                      </Fragment>
                    ))}
                  </div>
                </td>
              </tr>
            )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
    </div>
  );
};

export default ConsistencyWeekTable;
