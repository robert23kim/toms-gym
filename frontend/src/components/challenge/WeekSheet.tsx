import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Marked } from "../brand/Wordmark";
import type { WeekSheetView } from "../../lib/weekSheet";
import { prefetchSheetFile, shareWeekSheet, SHEET_COPIED, SHEET_SHARE_FAILED } from "../../lib/weekSheetShare";

interface Props {
  view: WeekSheetView;
  competitionId: string;
  /** Close, then whatever the primary button does on this page. */
  onPrimary: () => void;
  onClose: () => void;
  /** Called once the dialog is on top of a visible page (the moment the week counts as seen). */
  onShown?: () => void;
  onToast: (message: string) => void;
}

const WeekSheet: React.FC<Props> = ({ view, competitionId, onPrimary, onClose, onShown, onToast }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sharing, setSharing] = useState(false);
  const shownRef = useRef(onShown);
  shownRef.current = onShown;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let live = true;
    void prefetchSheetFile(competitionId, view.week).then((f) => {
      if (live) setFile(f);
    });
    return () => {
      live = false;
    };
  }, [competitionId, view.week]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    headingRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    let done = false;
    const mark = () => {
      if (done || document.visibilityState !== "visible") return;
      done = true;
      shownRef.current?.();
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, []);

  const share = () => {
    if (sharing) return;
    setSharing(true);
    void shareWeekSheet({ file, text: view.shareText, title: view.shareTitle, competitionId, week: view.week }).then((out) => {
      setSharing(false);
      if (out === "copied") onToast(SHEET_COPIED);
      else if (out === "failed") onToast(SHEET_SHARE_FAILED);
    });
  };

  return createPortal(
    <div
      data-testid="week-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="week-sheet-title"
      className="fixed inset-0 z-[60] overflow-y-auto bg-background text-foreground"
    >
      <div className="relative mx-auto flex min-h-full max-w-md flex-col px-4 pb-8 pt-4">
        <button
          type="button"
          data-testid="week-sheet-close"
          aria-label="Close the sheet"
          onClick={onClose}
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <p className="mt-1.5 pr-12 text-xs uppercase tracking-[.1em] text-muted-foreground">{view.kicker}</p>
        <h2
          id="week-sheet-title"
          ref={headingRef}
          tabIndex={-1}
          className="mb-1.5 mt-2 font-display font-black text-[44px] leading-[1.02] outline-none"
        >
          <Marked text={view.headline} />
        </h2>
        {view.subLine && <p className="mb-4 text-[15px] text-muted-foreground">{view.subLine}</p>}

        <div
          data-testid="week-sheet-paper"
          className="rounded-[4px] border-[1.5px] border-primary-foreground bg-primary px-4 pb-3 pt-3.5 text-left text-primary-foreground shadow-[4px_4px_0_hsl(var(--border))]"
        >
          <div className="flex justify-between text-[11px] font-semibold uppercase tracking-[.1em] text-secondary">
            <span>{view.head}</span>
            <span>closed</span>
          </div>
          {view.met.length > 0 ? (
            <ul>
              {view.met.map((m) => (
                <li
                  key={m.userId}
                  data-testid="week-sheet-row"
                  className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-1.5 border-b border-muted-foreground py-2 last:border-b-0"
                >
                  <span aria-hidden="true" className="font-display font-black text-[28px] leading-none text-mark">’</span>
                  <span className="min-w-0">
                    <span className="block truncate font-display font-black text-xl">
                      {m.you ? <span className="rounded-sm bg-highlighter px-1">You</span> : m.name}
                    </span>
                    <span className="block font-note font-bold text-[19px] leading-tight text-secondary">{m.note}</span>
                  </span>
                  <span className="pt-0.5 text-[15px] font-bold tabular-nums">
                    {m.lifts} <span className="font-normal text-secondary">of {m.quota}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-3 text-[15px]">{view.nobody}</p>
          )}
          {view.othersLine && (
            <p className="mt-1 border-t border-dashed border-muted-foreground pt-2 text-sm text-secondary">{view.othersLine}</p>
          )}
        </div>

        {view.viewer && (
          <p data-testid="week-sheet-yours" className="mt-[18px] text-[17px] leading-snug">
            {view.viewer.lead}
            {view.viewer.strong && <b className="font-semibold"> {view.viewer.strong}</b>}
            {view.viewer.tail && ` ${view.viewer.tail}`}
          </p>
        )}
        {view.bar && (
          <div data-testid="week-sheet-bar" className="mt-3.5 flex items-baseline justify-between border-t border-border/60 pt-3">
            <span className="text-xs uppercase tracking-[.1em] text-muted-foreground">{view.bar.label}</span>
            <span className="font-display font-black text-[44px] leading-none">{view.bar.value}</span>
          </div>
        )}

        <div className="mt-7 flex flex-col gap-3">
          <button
            type="button"
            data-testid="week-sheet-primary"
            onClick={onPrimary}
            className="min-h-[44px] rounded-[4px] bg-primary px-4 py-2.5 text-base font-semibold text-primary-foreground"
          >
            {view.primary}
          </button>
          <button
            type="button"
            data-testid="week-sheet-share"
            onClick={share}
            disabled={sharing}
            className="min-h-[44px] rounded-[4px] border border-border px-4 py-2.5 text-base text-foreground disabled:opacity-60"
          >
            Share the sheet
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default WeekSheet;
