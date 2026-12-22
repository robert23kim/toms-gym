import React, { useEffect, useRef, useState } from "react";
import { askRecount } from "../../lib/api";
import type { Recount, RecountMetric } from "../../lib/types";
import {
  askErrorCopy,
  ENGINE_RULE_COPY,
  formatRecountValue,
  liftNounPlural,
  LOWER_CLAIM_COPY,
  NOTE_MAX,
  notCheckedRuleCopy,
  validRecountValue,
} from "../../lib/recount";

interface Props {
  attemptId: string;
  viewerId: string;
  metric: RecountMetric;
  machine: number;
  liftType: string | null | undefined;
  weightBoard: boolean;
  /** The server would answer this ask unverifiable at once, so the engine rule would be a false promise. */
  answeredAtOnce?: boolean;
  onClose: () => void;
  /** 201: the request as stored; null when the server returned no object (a void hidden from the owner view). */
  onSent: (recount: Recount | null) => void;
  /** 409 already_asked: the request exists; the page takes it over. */
  onAlreadyAsked: (recount: Recount | null) => void;
}

const parse = (raw: string): number | null => {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** S4/S5: the athlete states their count; one request per video. */
const RecountSheet: React.FC<Props> = ({
  attemptId,
  viewerId,
  metric,
  machine,
  liftType,
  weightBoard,
  answeredAtOnce = false,
  onClose,
  onSent,
  onAlreadyAsked,
}) => {
  const [raw, setRaw] = useState(metric === "reps" ? String(Math.round(machine)) : machine.toFixed(1));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = parse(raw);
  const step = 1;
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const bump = (d: number) => {
    const base = value ?? machine;
    const next = Math.max(0, base + d);
    setRaw(metric === "reps" ? String(Math.round(next)) : next.toFixed(1));
  };
  const shown = metric === "reps" ? machine : Number(machine.toFixed(1));
  const lower = value != null && value < shown;
  const canSend = !busy && validRecountValue(metric, value) && value !== shown && !lower;

  const send = async () => {
    if (!canSend || value == null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await askRecount(attemptId, { user_id: viewerId, value, ...(note.trim() ? { note: note.trim() } : {}) });
      onSent(res?.recount ?? null);
    } catch (err) {
      const data = (err as { response?: { data?: { error?: string; recount?: Recount | null } } })?.response?.data;
      if (data?.error === "already_asked") {
        onAlreadyAsked(data.recount ?? null);
        return;
      }
      setError(askErrorCopy(err, metric, machine));
    } finally {
      setBusy(false);
    }
  };

  const question = metric === "hold_s" ? "How long did you hold?" : `How many ${liftNounPlural(liftType)} did you do?`;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 md:items-center" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Count it yourself"
        data-testid="recount-sheet"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl border border-white/[.07] bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left md:rounded-2xl md:pb-5"
      >
        <h2 className="text-lg font-semibold">{question}</h2>
        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            type="button"
            aria-label="Less"
            onClick={() => bump(-step)}
            disabled={busy}
            className="h-11 w-11 rounded-full border border-white/10 bg-white/5 text-xl font-semibold disabled:opacity-50"
          >
            -
          </button>
          <input
            ref={inputRef}
            aria-label={metric === "hold_s" ? "Seconds held" : "Your count"}
            inputMode={metric === "hold_s" ? "decimal" : "numeric"}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="w-24 rounded-lg border border-border bg-background px-2 py-2 text-center text-3xl font-bold tabular-nums"
          />
          <button
            type="button"
            aria-label="More"
            onClick={() => bump(step)}
            disabled={busy}
            className="h-11 w-11 rounded-full border border-white/10 bg-white/5 text-xl font-semibold disabled:opacity-50"
          >
            +
          </button>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">We counted {formatRecountValue(metric, machine)}.</p>
        {weightBoard && (
          <p className="mt-1 text-sm text-muted-foreground">This board scores the weight you entered, so your rank will not change.</p>
        )}
        <label className="mt-3 block text-sm text-muted-foreground">
          Note (optional)
          <input
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </label>
        <p data-testid="recount-sheet-rule" className="mt-3 text-sm text-muted-foreground">
          {lower ? LOWER_CLAIM_COPY : answeredAtOnce ? notCheckedRuleCopy(liftType, formatRecountValue(metric, machine)) : ENGINE_RULE_COPY}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-400">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={send}
          disabled={!canSend}
          className="mt-4 w-full rounded-xl bg-[#2f7bf6] py-3 font-semibold text-white transition-colors hover:bg-blue-600 disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send"}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="mt-2 w-full rounded-xl py-2 text-sm text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default RecountSheet;
