import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  decideRecount,
  reopenRecount,
  revertRecount,
  voidRecount,
  type BoardEffect,
  type RecountDecision,
} from "../../lib/api";
import type { AdminRecount, Recount } from "../../lib/types";
import {
  adminErrorCopy,
  boardEffectLines,
  clampApplied,
  formatRecountValue,
  validRecountValue,
} from "../../lib/recount";
import { formatDayMonth } from "../../lib/dates";

interface Props {
  row: AdminRecount;
  /** Inline on the result page: no header, the count stepper shows at once. */
  inline?: boolean;
  onChange: (row: AdminRecount) => void;
}

const btn =
  "min-h-[40px] rounded-lg border border-white/15 px-3 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-50";
const btnPrimary =
  "min-h-[40px] rounded-lg bg-[#2f7bf6] px-3 text-sm font-semibold text-white hover:bg-blue-600 disabled:opacity-50";

const parse = (raw: string): number | null => (raw.trim() === "" || !Number.isFinite(Number(raw)) ? null : Number(raw));

const merge = (row: AdminRecount, r: Recount | undefined): AdminRecount => (r ? { ...row, ...r } : row);

/** One recount for the admin (S9, S11, S12, S20; section 12.2): claim, note and second engine shown at once; Use or Keep; Revert, Void, Reopen as allowed. */
const RecountAdminRow: React.FC<Props> = ({ row, inline = false, onChange }) => {
  const m = row.metric;
  const fmt = (v: number | null | undefined) => formatRecountValue(m, v);
  const [raw, setRaw] = useState(row.own && row.claimed_value != null ? String(row.claimed_value) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<BoardEffect | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");

  const open = row.status === "open" && !row.lapsed;
  const byEngine = row.decided_by === "second_engine";
  const value = parse(raw);
  const applyRef = useRef<HTMLButtonElement>(null);
  const confirmOpen = confirm != null;
  useEffect(() => {
    if (!confirmOpen) return;
    applyRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirm(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  const run = async (fn: () => Promise<AdminRecount | null>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      if (next) onChange(next);
    } catch (err) {
      const e = err as { response?: { status?: number; data?: { error?: string; board_effect?: BoardEffect } } };
      if (e?.response?.data?.error === "confirm_needed" && e.response.data.board_effect) {
        setConfirm(e.response.data.board_effect);
      } else {
        setError(adminErrorCopy(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const fromDecision = (d: RecountDecision) => merge(row, d.recount);

  // Section 12.2: no blind step. A count typed here goes with the accept, in one locked call.
  const accept = (confirmFinishedWeek = false) =>
    run(async () => {
      const inline = row.own || row.reviewer_value == null;
      if (!row.own && row.reviewer_value == null && !validRecountValue(m, value)) return null;
      const body = inline
        ? { decision: "accept" as const, final_value: value ?? undefined, confirm_finished_week: confirmFinishedWeek }
        : { decision: "accept" as const, confirm_finished_week: confirmFinishedWeek };
      const d = await decideRecount(row.id, body);
      setConfirm(null);
      return fromDecision(d);
    });

  const keep = () => run(async () => fromDecision(await decideRecount(row.id, { decision: "keep" })));
  const revert = () => run(async () => merge(row, (await revertRecount(row.id)).recount));
  const reopen = () => run(async () => merge(row, (await reopenRecount(row.id)).recount));
  const doVoid = () =>
    run(async () => {
      const next = merge(row, (await voidRecount(row.id, reason.trim() || "admin")).recount);
      setVoiding(false);
      return next;
    });

  const claim = row.claimed_value ?? null;
  const reviewer = row.own ? value : row.reviewer_value ?? value;
  const applied =
    !row.own && row.will_apply != null
      ? row.will_apply
      : reviewer != null && claim != null && validRecountValue(m, reviewer)
        ? clampApplied(reviewer, row.machine_value, claim)
        : null;
  const readerValue = row.reader?.status === "completed" ? row.reader.value : null;
  const readerText =
    row.reader?.status === "completed" && readerValue != null
      ? ` · second engine ${fmt(readerValue)}`
      : row.reader?.status === "failed" && row.reader.value != null
        ? ` · second engine ${fmt(row.reader.value)}, not applied`
      : row.reader?.status === "failed" || row.reader?.status === "completed"
        ? " · second engine couldn't read it"
        : row.reader?.status === "queued" || row.reader?.status === "processing"
          ? " · second engine counting"
          : "";

  const decideButtons = (
    <div className="mt-2 flex flex-wrap gap-2">
      {applied != null && applied !== row.machine_value && (
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => accept()}>
          Use {fmt(applied)}
        </button>
      )}
      <button type="button" className={btn} disabled={busy} onClick={keep}>
        Keep {fmt(row.machine_value)}
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (open && row.own) {
    body = (
      <>
        <label className="flex items-center gap-2 text-sm">
          Final count
          <input
            aria-label="Final count"
            inputMode={m === "hold_s" ? "decimal" : "numeric"}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-center tabular-nums"
          />
        </label>
        {decideButtons}
      </>
    );
  } else if (open) {
    body = (
      <>
        <p className="text-sm">
          {row.reviewer_value != null ? `You counted ${fmt(row.reviewer_value)} · they said ${fmt(claim)}` : `They said ${fmt(claim)}`}
        </p>
        <p className="text-sm text-muted-foreground">
          We counted {fmt(row.machine_value)}
          {readerText}
        </p>
        {row.note && <p className="text-sm italic text-muted-foreground">&ldquo;{row.note}&rdquo;</p>}
        {row.reviewer_value == null && (
          <label className="mt-2 flex items-center gap-2 text-sm">
            Your count
            <input
              aria-label="Your count"
              inputMode={m === "hold_s" ? "decimal" : "numeric"}
              value={raw}
              placeholder="__"
              onChange={(e) => setRaw(e.target.value)}
              className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-center tabular-nums"
            />
          </label>
        )}
        {applied != null && claim != null && (
          <p className="text-sm">
            Will apply {fmt(applied)} (held between {fmt(Math.min(row.machine_value, claim))} and {fmt(Math.max(row.machine_value, claim))}).
          </p>
        )}
        {decideButtons}
      </>
    );
  } else if (row.status === "open") {
    body = (
      <>
        <p className="text-sm">Not checked by {formatDayMonth(row.decide_by)}.</p>
        {!row.reopened_at && (
          <button type="button" className={`${btn} mt-2`} disabled={busy} onClick={reopen}>
            Reopen
          </button>
        )}
      </>
    );
  } else if (row.status === "accepted") {
    body = (
      <>
        <p className="text-sm">
          {byEngine
            ? `Second engine counted ${fmt(readerValue ?? row.final_value)}: ${fmt(row.final_value)} now counts (first count ${fmt(row.machine_value)})`
            : `Recounted: ${fmt(row.final_value)} (first count ${fmt(row.machine_value)})`}
        </p>
        <button type="button" className={`${btn} mt-2`} disabled={busy} onClick={revert}>
          Revert
        </button>
      </>
    );
  } else if (row.status === "kept" && byEngine) {
    body = (
      <>
        <p className="text-sm">
          Second engine counted {fmt(readerValue ?? row.machine_value)}: {fmt(row.machine_value)} stands · they said {fmt(claim)}
        </p>
        {!row.reopened_at && (
          <button type="button" className={`${btn} mt-2`} disabled={busy} onClick={reopen}>
            Reopen
          </button>
        )}
      </>
    );
  } else {
    const label: Record<string, string> = {
      kept: `Kept: ${fmt(row.machine_value)} stands`,
      unverifiable:
        row.reader_reason === "lift_not_measured"
          ? "Unverifiable: the second engine doesn't measure this lift"
          : "Unverifiable: the video was deleted",
      reverted: `Undone: ${fmt(row.machine_value)} stands`,
      void: [row.void_reason ? `Voided: ${row.void_reason.replace(/_/g, " ")}` : "Voided", row.reader_error]
        .filter(Boolean)
        .join(" · "),
    };
    body = <p className="text-sm">{label[row.status] ?? row.status}</p>;
  }

  const canVoid = row.status !== "accepted" && row.status !== "void";

  return (
    <div data-testid="recount-admin-row" data-status={row.status} className={inline ? "mt-3 rounded-lg border border-white/10 p-3" : "p-4"}>
      {!inline && (
        <div className="mb-2 text-sm">
          <p className="font-medium">
            {row.lift_type || "Lift"} · {row.athlete_name || "Athlete"} · {formatDayMonth(row.attempt_created_at)} ·{" "}
            {row.week_finished ? "week finished" : "week open"}
          </p>
          {row.status === "open" && <p className="text-xs text-muted-foreground">decide by {formatDayMonth(row.decide_by)}</p>}
          {m === "reps" && row.quiet_gaps.length > 0 && (
            <p className="text-xs text-muted-foreground">
              No reps counted {row.quiet_gaps.map(([a, b]) => `${a.toFixed(1)}-${b.toFixed(1)} s`).join(", ")} (hint)
            </p>
          )}
          {row.video_available ? (
            <Link to={row.result_path} className="text-xs text-[#7fb0ff] hover:underline">
              Open the video
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground">Video deleted</span>
          )}
        </div>
      )}
      {body}
      {canVoid && !inline && (
        <div className="mt-2">
          {voiding ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Void reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason"
                className="w-40 rounded-lg border border-border bg-background px-2 py-1 text-sm"
              />
              <button type="button" className={btn} disabled={busy} onClick={doVoid}>
                Confirm void
              </button>
            </div>
          ) : (
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setVoiding(true)}>
              Void
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-400">
          {error}
        </p>
      )}
      {confirm && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 md:items-center" onClick={() => !busy && setConfirm(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="This changes a finished week"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-2xl border border-white/[.07] bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left md:rounded-2xl md:pb-5"
          >
            <h2 className="text-lg font-semibold">This changes a finished week.</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {boardEffectLines(confirm).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <button ref={applyRef} type="button" className={`${btnPrimary} mt-4 w-full`} disabled={busy} onClick={() => accept(true)}>
              Apply
            </button>
            <button
              type="button"
              className="mt-2 w-full rounded-xl py-2 text-sm text-muted-foreground hover:text-foreground"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RecountAdminRow;
