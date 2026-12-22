import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, VideoOff } from "lucide-react";
import { STATUS_LABEL, timeLabel, typeColor, type ClubUpload } from "./clubBreakdown";
import { formatScoreValue } from "./metric";

interface UploadRowProps {
  upload: ClubUpload;
  tz: string;
  testIdPrefix: string;
  deletedStyle?: "link" | "plain";
  arrow?: boolean;
  trailing?: React.ReactNode;
}

const UploadRow: React.FC<UploadRowProps> = ({ upload: u, tz, testIdPrefix, deletedStyle = "link", arrow = false, trailing }) => {
  const plainDeleted = deletedStyle === "plain" && !!u.videoDeleted;
  const color = typeColor(u.liftType);
  const body = (
    <>
      <span
        className="flex h-10 w-10 flex-none items-center justify-center rounded-[10px] border"
        style={{ background: `${color}22`, borderColor: `${color}55` }}
        aria-hidden="true"
      >
        {plainDeleted ? (
          <VideoOff className="h-4 w-4" style={{ color }} />
        ) : (
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-1.5 text-[14px] font-bold">
          <span>{u.liftType}</span>
          {u.seconds != null && <span className="font-medium text-white/60">{u.seconds.toFixed(1)} s</span>}
        </span>
        <span className="text-[12px] text-white/60">
          {timeLabel(u.at, tz)}
          {plainDeleted && " · video deleted"}
        </span>
      </span>
      {u.status === "counted" && u.lifts != null ? (
        <span className="text-[16px] font-extrabold tabular-nums text-green-300">
          +{formatScoreValue(u.lifts, "consistency")}
          {u.recounted && (
            <span data-testid="recount-upload-chip" className="ml-1 text-[11px] font-semibold text-white/60">
              · recounted
            </span>
          )}
        </span>
      ) : (
        <span className="text-[12px] font-semibold text-white/60">{STATUS_LABEL[u.status === "counted" ? "uncounted" : u.status]}</span>
      )}
      {arrow && !plainDeleted && <ArrowRight className="h-4 w-4 flex-none text-white/45" aria-hidden="true" />}
    </>
  );
  const rowClass = "flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-1.5 text-white no-underline";
  return (
    <div className="flex min-h-[52px] items-center gap-2 border-t border-white/[.06]">
      {plainDeleted ? (
        <div data-testid={`${testIdPrefix}-${u.id}`} data-status={u.status} data-link="false" className={rowClass}>
          {body}
        </div>
      ) : (
        <Link
          to={u.href}
          data-testid={`${testIdPrefix}-${u.id}`}
          data-status={u.status}
          data-link={deletedStyle === "plain" ? "true" : undefined}
          className={`${rowClass} hover:bg-white/5`}
        >
          {body}
        </Link>
      )}
      {trailing}
    </div>
  );
};

export default UploadRow;
