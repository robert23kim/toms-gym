import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchRecounts } from "../../lib/api";
import type { AdminRecount, LiftingResult, Recount } from "../../lib/types";
import {
  athleteRecountState,
  decidedByEngine,
  findProfileHintAllowed,
  formatRecountValue,
  metricOfReport,
  READER_POLL_MAX_MS,
  readerCountingCopy,
  READER_POLL_MS,
  readerLine,
  readerRunning,
  recountEntryOffered,
  standsValue,
  unverifiableCopy,
  voidCopy,
} from "../../lib/recount";
import RecountSheet from "./RecountSheet";
import RecountAdminRow from "./RecountAdminRow";

interface Props {
  attemptId: string;
  result: LiftingResult;
  isOwner: boolean;
  viewerId: string | null;
  participantName: string;
  weightBoard: boolean;
  findProfileHref: string;
  /** ?recount=1: open the sheet on arrival when the entry is offered. */
  autoOpen: boolean;
  adminToken: string | null;
  onRecount: (recount: Recount) => void;
  /** Re-fetch the result (owner view when the device has an id). */
  onReload: () => Promise<void>;
}

/** Under the score: the "Not right?" entry, the request and decision marks, and the admin's inline decision. */
const RecountLine: React.FC<Props> = ({
  attemptId,
  result,
  isOwner,
  viewerId,
  participantName,
  weightBoard,
  findProfileHref,
  autoOpen,
  adminToken,
  onRecount,
  onReload,
}) => {
  const report = result.report;
  const recount = result.recount ?? null;
  const metric = recount?.metric ?? metricOfReport(report?.lift_type);
  // A void row holds no re-run lock, so its first count can be stale: read the live result instead.
  const firstHeld = recount && recount.status !== "void" ? recount.machine_value : null;
  const machine = firstHeld ?? (metric === "hold_s" ? report?.total_in_plank_s ?? 0 : report?.total_reps ?? 0);
  const fmt = (v: number | null | undefined) => formatRecountValue(metric, v);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [adminRow, setAdminRow] = useState<AdminRecount | null>(null);
  const autoOpened = useRef(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const pollStarted = useRef<number | null>(null);

  const state = athleteRecountState({
    recount,
    isOwner,
    viewerId,
    eligible: recountEntryOffered(result),
    hintAllowed: findProfileHintAllowed(result),
  });

  useEffect(() => {
    if (autoOpen && state === "entry" && !autoOpened.current) {
      autoOpened.current = true;
      setSheetOpen(true);
    }
  }, [autoOpen, state]);

  const recountId = recount?.id ?? null;
  const recountStatus = recount?.status ?? null;
  useEffect(() => {
    if (!adminToken || !recountId) {
      setAdminRow(null);
      return;
    }
    let cancelled = false;
    fetchRecounts({ attemptId, status: "all" })
      .then((rows) => {
        if (!cancelled) setAdminRow(rows.find((r) => r.id === recountId) ?? null);
      })
      .catch(() => {
        if (!cancelled) setAdminRow(null);
      });
    return () => {
      cancelled = true;
    };
  }, [adminToken, attemptId, recountId, recountStatus]);

  const running = readerRunning(recount);
  const [stalled, setStalled] = useState(false);
  // Section 13.3: a request closed with no decision (void) after this page saw it sent or running.
  const [voidedHere, setVoidedHere] = useState(false);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running) {
      wasRunning.current = true;
      return;
    }
    if (wasRunning.current) {
      wasRunning.current = false;
      pollStarted.current = null;
      setStalled(false);
      if (!recount || recount.status === "void") setVoidedHere(true);
    }
  }, [running, recount]);
  useEffect(() => {
    if (!running) return;
    if (pollStarted.current == null) pollStarted.current = Date.now();
    const t = setInterval(() => {
      if (Date.now() - (pollStarted.current ?? 0) > READER_POLL_MAX_MS) {
        clearInterval(t);
        setStalled(true);
        return;
      }
      onReload().catch(() => {});
    }, READER_POLL_MS);
    return () => clearInterval(t);
  }, [running, onReload]);

  const claim = recount?.claimed_value ?? null;
  const byEngine = decidedByEngine(recount, report);
  const stands = recount ? standsValue(recount, report) : null;
  const readerValue = recount?.reader?.value ?? null;
  const readerVideo = recount?.reader?.annotated_video_url ?? null;
  const watchLink = readerVideo && (
    <a href={readerVideo} target="_blank" rel="noreferrer" className="text-[#7fb0ff] hover:underline">
      Watch its video
    </a>
  );
  const reader = readerLine(recount?.reader, metric);
  const readerBlock = reader && (
    <>
      <p>{reader.text}</p>
      {reader.caveat && <p className="text-muted-foreground">It can miss the same things.</p>}
      {reader.videoUrl && watchLink}
    </>
  );

  // Section 12, 13.5: while open, the owner sees what the second engine is doing; no person is named.
  const openOwnerLines = () => {
    const status = recount?.reader?.status;
    const until = <p>{fmt(machine)} counts until then.</p>;
    if (status === "queued" || status === "processing") {
      return (
        <>
          <p>{readerCountingCopy(stalled)}</p>
          {until}
        </>
      );
    }
    if (status === "completed" && readerValue != null) {
      return (
        <>
          <p>Second engine counted {fmt(readerValue)}.</p>
          {until}
        </>
      );
    }
    if (status === "failed" || status === "completed") {
      return (
        <>
          <p>Second engine couldn't read this video.</p>
          {until}
        </>
      );
    }
    return (
      <>
        <p>No second engine for this one yet.</p>
        {until}
      </>
    );
  };

  let mark: React.ReactNode = null;
  switch (state) {
    case "requested":
      mark =
        isOwner && claim != null ? (
          <>
            <p className="font-medium text-foreground">Recount requested · you said {fmt(claim)}</p>
            {openOwnerLines()}
          </>
        ) : (
          <p className="font-medium text-foreground">Recount requested</p>
        );
      break;
    case "lapsed":
      mark = stands != null ? <p>Not checked in time. {fmt(stands)} stands.</p> : null;
      break;
    case "accepted":
      if (byEngine) {
        const counted = readerValue ?? recount?.final_value ?? null;
        const held = counted != null && fmt(counted) !== fmt(recount?.final_value);
        mark = (
          <>
            <p className="font-medium text-foreground">
              {held
                ? `Second engine counted ${fmt(counted)}. ${fmt(recount?.final_value)} used, the count given`
                : `Second engine counted ${fmt(counted)}`}
            </p>
            <p>(first count {fmt(machine)})</p>
            {watchLink}
          </>
        );
      } else {
        mark = (
          <>
            <p className="font-medium text-foreground">
              {recount?.own ? `${recount.claimant_name || participantName}'s own recount: ` : "Recounted from the video: "}
              {fmt(recount?.final_value)}
            </p>
            <p>(first count {fmt(machine)})</p>
            {readerBlock}
          </>
        );
      }
      break;
    case "kept":
      if (stands == null) {
        mark = null;
      } else if (byEngine) {
        mark = (
          <p>
            Second engine counted {fmt(readerValue ?? stands)}. {fmt(stands)} stands.
            {isOwner && claim != null && ` You said ${fmt(claim)}.`}
          </p>
        );
      } else {
        mark = (
          <p>
            Checked from the video: {fmt(stands)} stands.{isOwner && claim != null && ` You said ${fmt(claim)}.`}
          </p>
        );
      }
      break;
    case "unverifiable":
      mark = <p>{unverifiableCopy(fmt(machine))}</p>;
      break;
    case "reverted":
      mark = stands != null ? <p>Recount undone: {fmt(stands)} stands.</p> : null;
      break;
    default:
      mark = null;
  }

  const voidShown = isOwner && (recount?.status === "void" || (voidedHere && !recount));
  if (voidShown) mark = <p>{voidCopy(fmt(machine), state === "entry")}</p>;

  const showAdmin = !!adminRow && adminRow.status === "open";

  return (
    <>
      {state === "entry" && (
        <button
          type="button"
          data-testid="recount-entry"
          onClick={() => setSheetOpen(true)}
          className="mt-2 inline-flex min-h-[44px] items-center text-sm text-[#7fb0ff] hover:underline"
        >
          Not right? Count it yourself
        </button>
      )}
      {state === "find-profile" && (
        <Link to={findProfileHref} data-testid="recount-find-profile" className="mt-2 inline-block text-sm text-[#7fb0ff] hover:underline">
          Yours? Find your profile to recount
        </Link>
      )}
      {mark && (
        <div data-testid="recount-mark" data-state={voidShown ? "void" : state} className="mt-3 space-y-0.5 text-sm text-muted-foreground">
          {mark}
        </div>
      )}
      {showAdmin && adminRow && (
        <RecountAdminRow
          row={adminRow}
          inline
          onChange={(next) => {
            setAdminRow(next);
            onReload().catch(() => {});
          }}
        />
      )}
      {sheetOpen && viewerId && (
        <RecountSheet
          attemptId={attemptId}
          viewerId={viewerId}
          metric={metric}
          machine={machine}
          liftType={report?.lift_type}
          weightBoard={weightBoard}
          answeredAtOnce={result.recount_unverifiable === true}
          onClose={closeSheet}
          onSent={(r) => {
            setSheetOpen(false);
            if (!r || r.status === "void") setVoidedHere(true);
            if (r) onRecount(r);
          }}
          onAlreadyAsked={(r) => {
            setSheetOpen(false);
            if (r) onRecount(r);
            onReload().catch(() => {});
          }}
        />
      )}
    </>
  );
};

export default RecountLine;
