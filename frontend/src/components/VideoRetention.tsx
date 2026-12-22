import React from "react";
import { VideoOff } from "lucide-react";
import {
  DELETE_AFTER_ANALYSIS_HELPER,
  DELETE_AFTER_ANALYSIS_LABEL,
  VIDEO_DELETED_LABEL,
} from "../lib/videoRetention";

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id: string;
}

export const DeleteAfterAnalysisCheckbox: React.FC<CheckboxProps> = ({ checked, onChange, disabled = false, id }) => (
  <div className="flex items-start gap-2">
    <input
      id={id}
      type="checkbox"
      data-testid="delete-after-analysis"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      aria-describedby={`${id}-help`}
      className="mt-1 h-4 w-4 shrink-0 rounded border-input"
    />
    <div>
      <label htmlFor={id} className="text-sm font-medium cursor-pointer">
        {DELETE_AFTER_ANALYSIS_LABEL}
      </label>
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        {DELETE_AFTER_ANALYSIS_HELPER}
      </p>
    </div>
  </div>
);

interface NoticeProps {
  variant?: "panel" | "inline";
  className?: string;
}

export const VideoDeletedNotice: React.FC<NoticeProps> = ({ variant = "panel", className = "h-64" }) =>
  variant === "inline" ? (
    <span
      data-testid="video-deleted"
      title={VIDEO_DELETED_LABEL}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground shrink-0"
    >
      <VideoOff className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Video deleted</span>
    </span>
  ) : (
    <div
      data-testid="video-deleted"
      className={`flex flex-col items-center justify-center gap-2 w-full bg-muted rounded-lg text-muted-foreground text-center px-4 ${className}`}
    >
      <VideoOff className="w-8 h-8" aria-hidden="true" />
      <p className="font-medium text-foreground">{VIDEO_DELETED_LABEL}</p>
      <p className="text-sm">Your results are kept.</p>
    </div>
  );

interface PendingProps {
  awaitingLiftType?: boolean;
  className?: string;
}

/** Flagged attempt whose analysis finished but whose video is not deleted yet. */
export const VideoDeletePendingNotice: React.FC<PendingProps> = ({ awaitingLiftType = false, className = "" }) => (
  <p data-testid="video-delete-pending" className={`text-sm text-muted-foreground ${className}`}>
    {awaitingLiftType
      ? "You asked us to delete this video. We’ll delete it once you pick a lift type and it has been re-analysed."
      : "You asked us to delete this video. It hasn’t been deleted yet; we’ll keep trying and email you when it’s gone."}
  </p>
);
