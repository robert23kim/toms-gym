import React, { useEffect, useState } from "react";
import { fetchRecounts, type RecountListStatus } from "../../lib/api";
import type { AdminRecount } from "../../lib/types";
import RecountAdminRow from "./RecountAdminRow";

const TABS: { value: RecountListStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "decided", label: "Decided" },
  { value: "not_checked", label: "Not checked" },
  { value: "all", label: "All" },
];


interface Props {
  onUnauthorized: () => void;
}

/** S20: the admin's Recounts tab on /feedback/list. */
const RecountsPanel: React.FC<Props> = ({ onUnauthorized }) => {
  const [tab, setTab] = useState<RecountListStatus>("open");
  const [rows, setRows] = useState<AdminRecount[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    fetchRecounts({ status: tab })
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch((err: { response?: { status?: number } }) => {
        if (cancelled) return;
        if (err?.response?.status === 401) onUnauthorized();
        else setError("Failed to load recounts. Please try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [tab, onUnauthorized]);

  return (
    <div data-testid="recounts-panel">
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            aria-pressed={tab === t.value}
            className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
              tab === t.value ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <div className="mb-4 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
      {rows === null && !error ? (
        <p className="text-sm text-muted-foreground">Loading recounts…</p>
      ) : rows && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No recounts here.</p>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-lg bg-card shadow-lg">
          {(rows ?? []).map((row) => (
            <RecountAdminRow
              key={row.id}
              row={row}
              onChange={(next) => setRows((prev) => (prev ? prev.map((r) => (r.id === next.id ? next : r)) : prev))}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default RecountsPanel;
