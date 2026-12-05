import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link, useLocation, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Loader2, Mail, XCircle } from "lucide-react";
import axios from "axios";
import Layout from "../components/Layout";
import { API_URL } from "../config";
import { ANALYSIS_IN_PROGRESS, getChallengeLeaderboard, triggerLiftingAnalysis } from "../lib/api";
import { httpStatusOf, isOlderThan, STUCK_AFTER_MS } from "../lib/resultFetch";
import type { ChallengeLeaderboard } from "../lib/types";
import { deriveStanding, personalBest, attemptScore, metricForLift, formatWithUnit } from "../lib/standing";
import ResultLadder from "../components/challenge/ResultLadder";
import ConsistencyResult from "../components/challenge/ConsistencyResult";
import { cleanRepCount, isQualityScoredLift } from "../lib/cleanReps";
import { getUserId } from "../lib/identity";
import LiftTypeLine from "../components/challenge/LiftTypeLine";
import { autoLiftTypeEnabled, isAutoLiftType, offersAutomatic, pickLiftTypeFields, type LiftTypeFields } from "../lib/autoLiftType";
import { VideoDeletedNotice, VideoDeletePendingNotice } from "../components/VideoRetention";

// T8 — Post-upload status page. Survives reload via its URL (attemptId is in the
// path) and polls the existing per-attempt result endpoints. Covers LIFTING and
// BOWLING; golf review is synchronous so it has no status page.

type AnalysisKind = "lifting" | "bowling";

type ProcessingStatus = "queued" | "processing" | "completed" | "failed";

interface StatusResult extends LiftTypeFields {
  processing_status: ProcessingStatus;
  error_message?: string | null;
  user_id?: string | null;
  competition_id?: string | null;
  attempt_created_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  report?: {
    total_reps?: number | null;
    total_in_plank_s?: number | null;
    overall_grade?: string | null;
    lift_type?: string | null;
    rep_metrics?: { form_score?: number | null }[] | null;
  } | null;
  // Lifting
  annotated_video_url?: string | null;
  video_deleted?: boolean;
  delete_video_after_analysis?: boolean;
  // Bowling
  debug_video_url?: string | null;
  trajectory_png_url?: string | null;
}

interface KindConfig {
  label: string; // e.g. "your lift"
  resultEndpoint: (id: string) => string;
  resultPath: (id: string, result: StatusResult | null) => string | null;
  uploadPath: string;
  backPath: string;
  backLabel: string;
}

const KIND_CONFIG: Record<AnalysisKind, KindConfig> = {
  lifting: {
    label: "your lift",
    resultEndpoint: (id) => `${API_URL}/lifting/result/${id}`,
    resultPath: (id, result) =>
      result?.competition_id && result?.user_id
        ? `/challenges/${result.competition_id}/participants/${result.user_id}/video/${id}`
        : null,
    uploadPath: "/lift/upload",
    backPath: "/lift",
    backLabel: "Back to Lift",
  },
  bowling: {
    label: "your bowling video",
    resultEndpoint: (id) => `${API_URL}/bowling/result/${id}`,
    resultPath: (id) => `/bowling/result/${id}`,
    uploadPath: "/bowling/upload",
    backPath: "/bowl",
    backLabel: "Back to Bowl",
  },
};

const POLL_INTERVAL_MS = 4000;
export const MISSING_GIVE_UP_POLLS = 5;

type FetchFailure = { kind: "missing" | "error"; count: number };
type RefreshState = "idle" | "loading" | "done" | "failed";

interface AnalysisStatusProps {
  kind: AnalysisKind;
}

const AnalysisStatus: React.FC<AnalysisStatusProps> = ({ kind }) => {
  const { attemptId } = useParams<{ attemptId: string }>();
  const config = KIND_CONFIG[kind];
  const [result, setResult] = useState<StatusResult | null>(null);
  const [failure, setFailure] = useState<FetchFailure | null>(null);
  const [refreshState, setRefreshState] = useState<RefreshState>("idle");
  const [reanalyseError, setReanalyseError] = useState<string | null>(null);
  const [reanalysing, setReanalysing] = useState(false);
  const [elapsedS, setElapsedS] = useState(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const isDone = (s?: ProcessingStatus) => s === "completed" || s === "failed";

  const poll = useCallback(async (): Promise<boolean> => {
    if (!attemptId) return false;
    try {
      const response = await axios.get<StatusResult>(config.resultEndpoint(attemptId));
      setResult(response.data);
      setFailure(null);
      if (isDone(response.data.processing_status) && pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      } else if (!isDone(response.data.processing_status) && !pollRef.current) {
        pollRef.current = setInterval(poll, POLL_INTERVAL_MS);
      }
      return true;
    } catch (err) {
      const kind = httpStatusOf(err) === 404 ? "missing" : "error";
      if (kind === "error") console.error("Error polling analysis status:", err);
      setFailure((f) => (f?.kind === kind ? { kind, count: f.count + 1 } : { kind, count: 1 }));
      return kind === "missing";
    }
  }, [attemptId, config]);

  useEffect(() => {
    startedAtRef.current = Date.now();
    poll();
    pollRef.current = setInterval(poll, POLL_INTERVAL_MS);
    const elapsedTimer = setInterval(
      () => setElapsedS(Math.floor((Date.now() - startedAtRef.current) / 1000)),
      1000
    );
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      clearInterval(elapsedTimer);
    };
  }, [poll]);

  const status: ProcessingStatus = result?.processing_status ?? "queued";
  const noResult = !result && failure?.kind === "missing" && failure.count >= MISSING_GIVE_UP_POLLS;
  const unreachable = !result && failure?.kind === "error";
  const stuck = !!result && !isDone(result.processing_status) &&
    isOlderThan(result.updated_at ?? result.created_at, STUCK_AFTER_MS, Date.now());
  useEffect(() => {
    if (noResult && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [noResult]);
  const userId = getUserId();
  const [searchParams] = useSearchParams();
  const challengeParam = searchParams.get("challenge");
  const [board, setBoard] = useState<ChallengeLeaderboard | null>(null);
  const reduceMotion = useReducedMotion();
  const boardId = kind === "lifting" ? result?.competition_id || challengeParam : null;
  // A challenge upload goes back to that board's own form, never the generic page (competition '1').
  const uploadPath = kind === "lifting" && challengeParam
    ? `/challenges/${encodeURIComponent(challengeParam)}?upload=1`
    : config.uploadPath;

  useEffect(() => {
    if (!boardId) return;
    let cancelled = false;
    getChallengeLeaderboard(boardId)
      .then((b) => { if (!cancelled) setBoard(b); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [boardId, status]);

  const [autoEnabled, setAutoEnabled] = useState(false);
  useEffect(() => {
    if (!boardId) return;
    let cancelled = false;
    axios
      .get(`${API_URL}/competitions/${boardId}`)
      .then((r) => { if (!cancelled) setAutoEnabled(autoLiftTypeEnabled(r.data)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [boardId]);
  const location = useLocation();

  const leader = board?.rows[0] && board.rows[0].score > 0 ? board.rows[0] : null;

  const liftLine = pickLiftTypeFields(result);
  const candidates = board?.lift_types ?? [];
  const viewerOwns = !!userId && !!result?.user_id && String(userId) === String(result.user_id);
  const restartPolling = () => {
    startedAtRef.current = Date.now();
    setElapsedS(0);
    if (!pollRef.current) pollRef.current = setInterval(poll, POLL_INTERVAL_MS);
  };
  const refreshNow = async () => {
    if (refreshState === "loading") return;
    setRefreshState("loading");
    setRefreshState((await poll()) ? "done" : "failed");
  };
  const canReanalyse = kind === "lifting" && !!attemptId && !result?.video_deleted && (!result?.user_id || viewerOwns);
  const reanalyse = async () => {
    if (!attemptId || reanalysing) return;
    setReanalysing(true);
    setReanalyseError(null);
    try {
      const res = await triggerLiftingAnalysis(attemptId);
      if (res.message === ANALYSIS_IN_PROGRESS) {
        setReanalyseError("The server is still working on this video. Check back in a few minutes.");
        return;
      }
      const at = new Date().toISOString();
      setResult((r) => ({ ...(r ?? {}), processing_status: res.status === "processing" ? "processing" : "queued", report: null, updated_at: res.status === "queued" ? at : r?.updated_at ?? at }));
      setFailure(null);
      restartPolling();
    } catch (err) {
      const code = httpStatusOf(err);
      setReanalyseError(
        code === 409
          ? "This video was deleted after analysis, so it can't be analysed again."
          : code === 400
            ? "This upload has no video to analyse."
            : "Couldn't start the analysis. Try again in a moment.",
      );
    } finally {
      setReanalysing(false);
    }
  };
  const renderRefresh = () => (
    <button
      type="button"
      data-testid="status-refresh"
      onClick={refreshNow}
      disabled={refreshState === "loading"}
      aria-busy={refreshState === "loading"}
      className="min-h-[44px] w-full rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:opacity-60"
    >
      {refreshState === "loading"
        ? "Refreshing…"
        : refreshState === "done"
          ? "Updated · Refresh again"
          : refreshState === "failed"
            ? "Couldn't refresh · Try again"
            : "Refresh"}
    </button>
  );
  const renderReanalyse = (label: string) =>
    canReanalyse ? (
      <button
        type="button"
        data-testid="status-reanalyse"
        onClick={reanalyse}
        disabled={reanalysing}
        className="min-h-[44px] w-full rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
      >
        {reanalysing ? "Starting…" : label}
      </button>
    ) : null;

  const handleLiftTypeRequeued = (liftType: string) => {
    setResult((r) =>
      r
        ? { ...r, processing_status: "queued", report: null, lift_type: liftType, lift_type_source: "user", lift_type_confidence: null, needs_lift_type: false }
        : r,
    );
    restartPolling();
  };
  const uncounted = kind === "lifting" && status === "completed" && isAutoLiftType(liftLine.liftType);
  const renderLiftLine = (prominent = false) =>
    kind === "lifting" && liftLine.present && attemptId && !result?.video_deleted && !!board && offersAutomatic(autoEnabled, candidates, board.metric) ? (
      <LiftTypeLine
        attemptId={attemptId}
        viewerId={userId}
        isOwner={viewerOwns}
        candidates={candidates}
        liftType={liftLine.liftType}
        source={liftLine.source}
        confidence={liftLine.confidence}
        needsLiftType={liftLine.needsLiftType}
        onRequeued={handleLiftTypeRequeued}
        findProfileHref={`/find-profile?next=${encodeURIComponent(location.pathname + location.search)}`}
        prominent={prominent}
        className="justify-center"
      />
    ) : null;

  const renderReveal = () => {
    if (kind !== "lifting" || !result?.report || isAutoLiftType(result.report.lift_type)) return null;
    const club = board?.metric === "consistency" ? board : null;
    const liftMetric = metricForLift(result.report.lift_type);
    const metric = club ? (liftMetric === "time" ? "time" : "reps") : board?.metric ?? liftMetric;
    const score = club
      ? metric === "time"
        ? result.report.total_in_plank_s ?? null
        : result.report.total_reps ?? null
      : attemptScore(metric, result.report, null);
    const grade = result.report.overall_grade;
    if (score == null && !grade) return null;
    const standing = !club && board && result.user_id ? deriveStanding(board, result.user_id) : null;
    const clean = club && metric === "reps" && isQualityScoredLift(result.report.lift_type)
      ? cleanRepCount(result.report.rep_metrics)
      : null;
    const total = result.report.total_reps ?? null;
    const halfCredit = clean != null && total != null && clean < total;
    return (
      <>
        <motion.div
          initial={reduceMotion ? false : { scale: 1.15, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
          className="mb-6"
        >
          <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">
            Your {result.report.lift_type || "lift"}
          </p>
          <h1 className="text-6xl font-bold tabular-nums leading-none">
            {score != null ? formatWithUnit(score, metric) : `Grade ${grade}`}
          </h1>
          {score != null && grade && (
            <p className="mt-3 text-muted-foreground">
              Grade <span className="font-semibold text-foreground">{grade}</span>
            </p>
          )}
          {halfCredit && (
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
              {clean} clean of {total} · sloppy reps count half
            </p>
          )}
          {renderLiftLine()}
        </motion.div>
        {club && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-left mb-6"
          >
            <ConsistencyResult
              board={club}
              userId={result.user_id}
              report={result.report}
              attemptAt={result.attempt_created_at}
              isOwner={!userId || !result.user_id || String(userId) === String(result.user_id)}
            />
          </motion.div>
        )}
        {standing && board && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-left mb-6"
          >
            <ResultLadder
              standing={standing}
              personalBest={personalBest(standing, score)}
              metric={metric}
              athleteName={standing.row.name}
              isOwner
              challengeId={board.competition_id}
              challengeOpen={false}
            />
          </motion.div>
        )}
      </>
    );
  };

  const renderElapsed = () => {
    const mins = Math.floor(elapsedS / 60);
    const secs = elapsedS % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  };

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8"
      >
        <div className="max-w-2xl mx-auto">
          <Link
            to={config.backPath}
            className="inline-flex items-center text-muted-foreground hover:text-foreground mb-8"
          >
            <ArrowLeft className="mr-2" size={16} />
            {config.backLabel}
          </Link>

          <div className="bg-card rounded-lg shadow-lg overflow-hidden">
            <div className="p-6 sm:p-8">
              {noResult || unreachable || stuck ? (
                <div className="text-center" data-testid="status-attention">
                  <XCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <h1 className="text-2xl font-bold mb-2">
                    {noResult ? "No analysis found" : unreachable ? "Couldn't reach the server" : "This analysis looks stuck"}
                  </h1>
                  <p className="text-muted-foreground mb-6">
                    {noResult
                      ? `We have no analysis for ${config.label}.`
                      : unreachable
                        ? "Retrying every few seconds."
                        : `It has not finished in ${STUCK_AFTER_MS / 60000} minutes.`}
                  </p>
                  {reanalyseError && <p className="text-sm text-red-500 mb-4" role="alert">{reanalyseError}</p>}
                  <div className="flex flex-col gap-3">
                    {!unreachable && renderReanalyse(noResult ? "Analyse this video" : "Re-analyse")}
                    {renderRefresh()}
                  </div>
                </div>
              ) : status === "failed" ? (
                <div className="text-center">
                  <XCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                  <h1 className="text-2xl font-bold mb-2">Analysis failed</h1>
                  <p className="text-muted-foreground mb-6">
                    {result?.error_message ||
                      "Something went wrong while analyzing your video. Please try uploading again."}
                  </p>
                  <Link
                    to={uploadPath}
                    className="inline-block w-full bg-primary text-primary-foreground py-2 px-4 rounded-lg hover:bg-primary/90 text-center"
                  >
                    Upload Again
                  </Link>
                </div>
              ) : status === "completed" ? (
                <div className="text-center">
                  {uncounted ? (
                    <>
                      <h1 className="text-2xl font-bold mb-2">Which lift was this?</h1>
                      <p className="text-muted-foreground mb-6">
                        {viewerOwns && !result?.video_deleted
                          ? "We couldn't tell from the video. Pick one and we'll count it."
                          : "We couldn't tell from the video, so it isn't counted yet."}
                      </p>
                      {renderLiftLine(true) && <div className="mb-3">{renderLiftLine(true)}</div>}
                    </>
                  ) : renderReveal() ?? (
                    <>
                      <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
                      <h1 className="text-2xl font-bold mb-2">Analysis complete!</h1>
                      <p className="text-muted-foreground mb-6">
                        Your results are ready to view.
                      </p>
                      {renderLiftLine() && <div className="-mt-4 mb-6">{renderLiftLine()}</div>}
                    </>
                  )}
                  {kind === "lifting" && result?.video_deleted && (
                    <VideoDeletedNotice className="py-6 mb-6" />
                  )}
                  {kind === "lifting" && result?.delete_video_after_analysis && !result.video_deleted && (
                    <VideoDeletePendingNotice awaitingLiftType={!!result.needs_lift_type} className="mb-6" />
                  )}
                  <div className="flex flex-col gap-3">
                    {config.resultPath(attemptId ?? "", result) ? (
                      <Link
                        to={config.resultPath(attemptId ?? "", result) as string}
                        className={
                          uncounted && viewerOwns && autoEnabled
                            ? "w-full bg-secondary text-secondary-foreground py-2 px-4 rounded-lg hover:bg-secondary/90 text-center"
                            : "w-full bg-primary text-primary-foreground py-2 px-4 rounded-lg hover:bg-primary/90 text-center"
                        }
                      >
                        See your result
                      </Link>
                    ) : (
                      <Link
                        to={userId ? `/profile/${userId}` : "/"}
                        className="w-full bg-primary text-primary-foreground py-2 px-4 rounded-lg hover:bg-primary/90 text-center"
                      >
                        View Your Profile
                      </Link>
                    )}
                    <Link
                      to={uploadPath}
                      className="w-full bg-secondary text-secondary-foreground py-2 px-4 rounded-lg hover:bg-secondary/90 text-center"
                    >
                      Upload Another
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="text-center">
                  <Loader2 className="w-12 h-12 text-primary mx-auto mb-4 animate-spin" />
                  <h1 className="text-2xl font-bold mb-2">
                    {status === "processing"
                      ? `Analyzing ${config.label}…`
                      : "Queued for analysis"}
                  </h1>
                  <p className="text-muted-foreground mb-2">
                    {status === "processing"
                      ? "Our AI is breaking down your video frame by frame."
                      : `${config.label.charAt(0).toUpperCase() + config.label.slice(1)} is in line to be analyzed.`}
                  </p>
                  <p className="text-sm text-muted-foreground mb-6">
                    This usually takes about 2 minutes. Longer videos (like planks)
                    can take up to 10 minutes.
                  </p>

                  {kind === "lifting" && result?.delete_video_after_analysis && !result.video_deleted && (
                    <p data-testid="video-delete-pending" className="text-sm text-muted-foreground mb-6">
                      Your video will be deleted when analysis finishes. Only your score is kept, and we'll email you when the video is gone.
                    </p>
                  )}

                  {board && (
                    <p className="text-sm text-muted-foreground mb-6">
                      {leader ? (
                        <>
                          <span className="font-semibold text-foreground">{leader.name || "Someone"}</span>
                          {" leads at "}
                          <span className="font-semibold text-foreground">{formatWithUnit(leader.score, board.metric)}</span>
                          {` · ${board.rows.length} ${board.rows.length === 1 ? "athlete" : "athletes"} on the board`}
                        </>
                      ) : (
                        "Nobody on the board yet — you're first in."
                      )}
                    </p>
                  )}

                  <div className="bg-muted/50 rounded-lg p-4 text-sm text-muted-foreground mb-6">
                    <div className="flex items-center justify-center gap-2 mb-1">
                      <Mail className="w-4 h-4" />
                      <span>We'll email you a link when it's ready.</span>
                    </div>
                    <p className="text-xs">
                      You can safely close this page — this link keeps your place
                      and updates automatically.
                    </p>
                  </div>

                  <p className="text-xs text-muted-foreground mb-4">
                    Elapsed: {renderElapsed()} · checking every few seconds…
                  </p>
                  {renderRefresh()}
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </Layout>
  );
};

export default AnalysisStatus;
