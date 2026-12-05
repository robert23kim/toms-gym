import type { LiftingResult } from "../../lib/types";
import { isOlderThan, STUCK_AFTER_MS } from "../../lib/resultFetch";

type ViewerVideo = { attempt_id: string; user_id: string | number; created_at?: string };

function viewerInFlight(
  videos: ReadonlyArray<ViewerVideo>,
  results: Readonly<Record<string, LiftingResult | undefined>>,
  viewerId: string | number | null,
  now: number,
  stale: boolean,
): string[] {
  if (viewerId === null || viewerId === undefined) return [];
  return videos
    .filter((v) => String(v.user_id) === String(viewerId))
    .filter((v) => {
      const r = results[v.attempt_id];
      if (r?.processing_status !== "queued" && r?.processing_status !== "processing") return false;
      return isOlderThan(r.updated_at ?? r.created_at ?? v.created_at, STUCK_AFTER_MS, now) === stale;
    })
    .map((v) => v.attempt_id);
}

/**
 * Which of the viewer's attempts are still being analyzed.
 *
 * Leaderboard rows only exist once analysis completes, so a freshly uploaded
 * video is invisible on the challenge page for minutes (or forever, if the
 * job died) — which reads as "my upload vanished". The page uses this to show
 * a "processing" banner instead.
 *
 * An attempt with no fetched result is NOT treated as processing: old attempts
 * may predate analysis entirely, and a missing row must not pin a permanent
 * banner on them. A job untouched for 30 min is stuck, not processing.
 */
export function viewerProcessingAttempts(
  videos: ReadonlyArray<ViewerVideo>,
  results: Readonly<Record<string, LiftingResult | undefined>>,
  viewerId: string | number | null,
  now: number = Date.now(),
): string[] {
  return viewerInFlight(videos, results, viewerId, now, false);
}

/** The viewer's queued/processing attempts that nothing has touched for 30 min. */
export function viewerStuckAttempts(
  videos: ReadonlyArray<ViewerVideo>,
  results: Readonly<Record<string, LiftingResult | undefined>>,
  viewerId: string | number | null,
  now: number = Date.now(),
): string[] {
  return viewerInFlight(videos, results, viewerId, now, true);
}
