import React, { Fragment, useEffect, useMemo, useState, useRef } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, Dumbbell, RefreshCw, Upload } from "lucide-react";
import VideoCaptureInput, { type VideoSource } from "../components/challenge/VideoCaptureInput";
import axios from "axios";
import { Challenge, ChallengeLeaderboard, ChallengeLeaderboardRow, LiftingResult } from "../lib/types";
import Layout from "../components/Layout";
import { API_URL } from "../config";
import { ANALYSIS_IN_PROGRESS, getChallengeLeaderboard, getLiftingResult, triggerLiftingAnalysis, fetchChampions, getModeFromMetadata } from "../lib/api";
// VideoGallery replaced by inline unified lift feed
import { useToast } from "../components/ui/use-toast";
import { ToastAction } from "../components/ui/toast";
import { reportUploadError } from "../lib/telemetry";
import { uploadVideo } from "../lib/resumableUpload";
import { useUploadGuard } from "../lib/useUploadGuard";
import StatusPill from "../components/challenge/StatusPill";
import Podium from "../components/challenge/Podium";
import LeaderboardRow from "../components/challenge/LeaderboardRow";
import NicknameBadge from "../components/challenge/NicknameBadge";
import { athleteNickname } from "../lib/plankStats";
import YouRow from "../components/challenge/YouRow";
import AttemptHistory from "../components/challenge/AttemptHistory";
import ConsistencyHero, { finalDayLabel } from "../components/challenge/ConsistencyHero";
import { attemptWeek } from "../components/challenge/ConsistencyResult";
import { type ClubUpload } from "../components/challenge/clubBreakdown";
import { attemptsByWeek, clubUpload, COUNTED_LIFT_TYPES } from "../components/challenge/weekUploads";
import { createResultLoader, httpStatusOf, instantMs, isSettled, mergeOutcomes, type ResultOutcome } from "../lib/resultFetch";
import ConsistencyWeekTable from "../components/challenge/ConsistencyWeekTable";
import { hasWeeks, tieLine } from "../components/challenge/ConsistencyMeta";
import MomentumLine from "../components/challenge/MomentumLine";
import { viewerProcessingAttempts, viewerStuckAttempts } from "../components/challenge/processing";
import StandingCard from "../components/challenge/StandingCard";
import RankChangeBanner from "../components/challenge/RankChangeBanner";
import { scoreColumnLabel, scoringNote, uploadCtaLabel } from "../components/challenge/metric";
import { deriveStanding, ctaLabelFor } from "../lib/standing";
import { UPLOAD_LOST } from "../lib/uploadError";
import { rankChange, readRank, writeRank, RankShift } from "../lib/rankMemory";
import { forget, getEmail, getUserId, remember } from "../lib/identity";
import { AUTO_HELPER, AUTO_LIFT_TYPE, autoLiftTypeEnabled, isAutoLiftType, offersAutomatic } from "../lib/autoLiftType";
import { getDeleteAfterAnalysis, setDeleteAfterAnalysis } from "../lib/videoRetention";
import { canRecordInApp, isRecorderTake, recorderUploadFields } from "../lib/inAppRecorder";
import InAppRecorder from "../components/InAppRecorder";
import { canQuickRecord, ctaMode as pickCtaMode, emailReady, isBodyweightLift, quickFailReason, uploadsOpen, type QuickTake } from "../lib/quickRecord";
import { DeleteAfterAnalysisCheckbox } from "../components/VideoRetention";
import WeekSheet from "../components/challenge/WeekSheet";
import { buildWeekSheet, decideAutoSheet, parseSheetParam, readSheetSeen, sheetCountsAsWeekly, sheetTurn, writeSheetSeen } from "../lib/weekSheet";

// Use the local API URL for competitions
const COMPETITIONS_API_URL = API_URL;

interface Attempt {
  id: string;
  participant_id: string;
  lift_type: string;
  weight: number;
  status: string;
  video_url: string | null;
  video_deleted?: boolean;
  timestamp?: string;
  created_at?: string;
}

interface VideoData {
  attempt_id: string;
  user_id: string;
  lift_type: string;
  weight: number;
  status: string;
  video_url: string | null;
  video_deleted?: boolean;
  created_at: string;
  competition_id: string;
  competition_name?: string;
}

function genderToCategories(gender: string | null | undefined): string[] {
  if (gender === 'F') return ['Women'];
  if (gender === 'M') return ['Men'];
  // 'MF', 'all', empty, or any other value => open to both
  return ['Men', 'Women'];
}

const LIFT_FORM_IDS: Record<string, string> = {
  'Squat': 'Squat',
  'Bench Press': 'Bench',
  'Deadlift': 'Deadlift',
  'Bicep Curl': 'BicepCurl',
  'Plank': 'Plank',
  'Pushup': 'Pushup',
  'Situp': 'Situp',
};

type UploadEnd = { kind: "ok" } | { kind: "invalid" } | { kind: "busy" } | { kind: "failed"; reason: string };

const readStoredUserId = getUserId;
const VISIBLE_REFRESH_GAP_MS = 5000;
const CLOCK_TICK_MS = 60_000;

const ChallengeDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [videoData, setVideoData] = useState<VideoData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [hasJoined, setHasJoined] = useState(false);
  const [selectedWeightClass, setSelectedWeightClass] = useState<string>("");
  const [challengeName, setChallengeName] = useState<string>("");
  const [showUpload, setShowUpload] = useState(false);
  const [autoOffered, setAutoOffered] = useState(false);
  const uploadRef = useRef<HTMLDivElement>(null);
  const [resultOutcomes, setResultOutcomes] = useState<Record<string, ResultOutcome>>({});
  const outcomesRef = useRef(resultOutcomes);
  const [loadResults] = useState(() => createResultLoader((attemptId) => getLiftingResult(attemptId)));
  outcomesRef.current = resultOutcomes;
  const liftingResults = useMemo(() => {
    const ok: Record<string, LiftingResult> = {};
    for (const [attemptId, o] of Object.entries(resultOutcomes)) if (o.state === "ok") ok[attemptId] = o.result;
    return ok;
  }, [resultOutcomes]);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(t);
  }, []);
  const [leaderboard, setLeaderboard] = useState<ChallengeLeaderboard | null>(null);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(readStoredUserId);
  const [rankShift, setRankShift] = useState<RankShift | null>(null);
  const rankSeen = useRef(false);
  useEffect(() => {
    if (!leaderboard || !id || !viewerId || rankSeen.current) return;
    const s = deriveStanding(leaderboard, viewerId);
    if (!s) return;
    rankSeen.current = true;
    setRankShift(rankChange(readRank(localStorage, id, viewerId), s));
    writeRank(localStorage, id, viewerId, { rank: s.rank, best: s.best, at: new Date().toISOString() });
  }, [leaderboard, id, viewerId]);
  // Which leaderboard row's attempt history is open (single-open accordion).
  const [expandedAttemptsUserId, setExpandedAttemptsUserId] = useState<string | null>(null);
  // Winner of this challenge once it has ended (crown flair); non-fatal fetch.
  const [championUserId, setChampionUserId] = useState<string | null>(null);

  // Upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [liftType, setLiftType] = useState<string>("Squat");
  const [weight, setWeight] = useState<string>("60");
  const [email, setEmail] = useState<string>(() => getEmail() ?? "");
  const [deleteAfter, setDeleteAfter] = useState<boolean>(getDeleteAfterAnalysis);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadInFlight = useRef(false);
  const uploadFormRef = useRef<HTMLFormElement>(null);
  const [inApp] = useState(canRecordInApp);
  const [quickTake, setQuickTake] = useState<QuickTake>("idle");
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickRecorderOpen, setQuickRecorderOpen] = useState(false);
  const quickCameraRef = useRef<HTMLInputElement>(null);
  const [seeded, setSeeded] = useState(false);
  const clearQuickFailure = () => {
    setQuickTake((t) => (t === "failed" ? "idle" : t));
    setQuickError(null);
  };

  // Keep the device awake + warn before navigating away during an upload.
  useUploadGuard(isUploading);

  // Analysis poll timer — a ref so unmount can cancel it (a dead analysis must
  // not keep the tab polling forever).
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  // Poll a triggered analysis with backoff (3s → 10s, capped at 10 min).
  // On completion: store the result AND refresh the leaderboard so the new
  // score/rank appears without a manual reload.
  const pollAnalysis = (attemptId: string) => {
    const startedAt = Date.now();
    let delay = 3000;
    const tick = async () => {
      if (unmountedRef.current) return;
      if (Date.now() - startedAt > 10 * 60 * 1000) {
        toast({
          title: "Analysis still running",
          description: "Taking longer than expected — check back in a bit to see your score.",
          duration: 6000,
        });
        return;
      }
      try {
        const result = await getLiftingResult(attemptId);
        if (result.processing_status === 'completed' || result.processing_status === 'failed') {
          setResultOutcomes(prev => ({ ...prev, [attemptId]: { state: "ok", result } }));
          fetchLeaderboard();
          const isPlank = result.report?.lift_type === 'plank';
          if (isAutoLiftType(result.report?.lift_type)) {
            toast({ title: "Analysis Complete", description: "Tell us which lift it was to count it.", duration: 6000 });
            return;
          }
          toast({
            title: isPlank
              ? "Plank Analyzed"
              : (result.report?.overall_grade && ['A','B','C','D'].includes(result.report.overall_grade)
                  ? "Lift Approved!" : "Analysis Complete"),
            description: isPlank
              ? `Held: ${result.report?.total_in_plank_s?.toFixed(1)}s (form ${((result.report?.overall_form_score ?? 0) * 100).toFixed(0)}%)`
              : (result.report
                  ? `Grade: ${result.report.overall_grade} (${result.report.overall_score?.toFixed(0)}%)`
                  : "Check your lift for details."),
            duration: 5000,
          });
          return;
        }
      } catch { /* transient — keep polling */ }
      delay = Math.min(delay * 1.5, 10000);
      pollTimerRef.current = setTimeout(tick, delay);
    };
    pollTimerRef.current = setTimeout(tick, delay);
  };

  // Default weights for each lift type
  const defaultWeights: Record<string, string> = {
    "Squat": "60",
    "Bench": "40",
    "Deadlift": "80",
    "BicepCurl": "15"
  };

  // A camera capture uploads straight away; a library pick waits for Submit.
  const handleFileSelect = (file: File, source: VideoSource) => {
    setSelectedFile(file);
    setUploadError(null);
    clearQuickFailure();
    if (source === "camera") void startUpload(file, { fromCapture: true });
  };

  // Handle lift type change
  const handleLiftTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newLiftType = e.target.value;
    setLiftType(newLiftType);
    // 100 Club squats are air squats by default.
    setWeight(
      leaderboard?.metric === "consistency" && newLiftType === "Squat"
        ? "0"
        : defaultWeights[newLiftType] || "60",
    );
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError("Please select a video file");
      return;
    }
    clearQuickFailure();
    void startUpload(selectedFile, { fromCapture: false });
  };

  // Takes the File as an argument: a capture handler runs before setSelectedFile lands.
  const startUpload = async (file: File, { fromCapture }: { fromCapture: boolean }): Promise<UploadEnd> => {
    if (uploadInFlight.current) return { kind: "busy" };

    const missing = !email.trim()
      ? "your email address"
      : !isBodyweightLift(liftType) && weight.trim() === ""
        ? "the weight"
        : null;
    if (missing) {
      setUploadError(`Enter ${missing}, then tap Upload Video. Your video is kept.`);
      return { kind: "invalid" };
    }
    // The auto path skips the browser's own checks (type="email", min) that Submit runs.
    if (fromCapture && uploadFormRef.current && !uploadFormRef.current.checkValidity()) {
      uploadFormRef.current.reportValidity();
      setUploadError("Fix the highlighted field, then tap Upload Video. Your video is kept.");
      return { kind: "invalid" };
    }

    uploadInFlight.current = true;
    setIsUploading(true);
    setUploadProgress(0);
    setUploadError(null);

    try {
      // Direct-to-GCS via signed URL — bypasses Cloud Run's 32 MiB request cap
      // that was silently 413-ing large phone videos.
      const data = await uploadVideo(
        file,
        {
          competition_id: id || '1',
          lift_type: liftType,
          weight: liftType === AUTO_LIFT_TYPE ? "0" : weight,
          email,
          delete_video_after_analysis: deleteAfter,
          ...recorderUploadFields(file),
        },
        (pct) => setUploadProgress(pct),
        // Planks: hardware WebCodecs compression is a big transfer win (phone
        // 1080p → 720p ≈ 3-5× fewer bytes) and near-free, but the realtime
        // MediaRecorder fallback costs more than it saves — the analyzer only
        // samples 15fps pose, so ship the original when hardware is missing.
        { compression: isRecorderTake(file) ? 'off' : liftType === 'Plank' || liftType === AUTO_LIFT_TYPE ? 'fast-only' : 'auto' }
      );

      if (data.url) {
        const storedId = readStoredUserId();
        const otherProfile = !!storedId && !!data.user_id && String(data.user_id) !== String(storedId);
        let adoptedId: string | null = null;
        if (!storedId && data.user_id) {
          remember({ userId: String(data.user_id), email });
          adoptedId = String(data.user_id);
          setViewerId(String(data.user_id));
        } else if (storedId && !otherProfile) {
          remember({ email });
        }
        // Kick off analysis first — it's the long pole; UI refreshes can wait
        // the extra second.
        const attemptId = data.attempt_id;
        if (attemptId) {
          try {
            await triggerLiftingAnalysis(attemptId);
            pollAnalysis(attemptId);
          } catch (err) {
            console.error("Auto-analyze failed:", err);
          }
        }

        const forgetAdopted = (forgetId: string) => () => {
          if (getUserId() === forgetId) void forget();
          setViewerId(null);
        };
        toast({
          title: "Upload Successful!",
          description: otherProfile
            ? `Logged to ${email}’s profile. This device stays on its current profile.`
            : adoptedId
              ? `Analyzing your form automatically. This device now logs as ${email}.`
              : "Analyzing your form automatically...",
          ...(adoptedId && {
            action: (
              <ToastAction altText="Not me: forget this profile on this device" onClick={forgetAdopted(adoptedId)}>
                Not me
              </ToastAction>
            ),
          }),
          duration: adoptedId ? 10000 : 5000,
        });

        // Reset form; Automatic is the default every time.
        setSelectedFile(null);
        if (autoOffered) setLiftType(AUTO_LIFT_TYPE);
        setUploadError(null);
        setShowUpload(false);

        // Refresh videos + leaderboard to show the new upload
        await fetchVideos({ viewer: otherProfile ? storedId : adoptedId ?? storedId });
        fetchLeaderboard();

        // Update hasJoined status
        setHasJoined(true);
        return { kind: "ok" };
      }
      return { kind: "failed", reason: "server error" };
    } catch (err: any) {
      console.error("Upload error:", err);
      reportUploadError("ChallengeDetail", file, err, {
        liftType,
        competitionId: id || "1",
      });
      let errorMsg = UPLOAD_LOST;
      if (err.response?.data?.error) {
        errorMsg = err.response.data.error;
      }
      setUploadError(errorMsg);
      return { kind: "failed", reason: quickFailReason(err) };
    } finally {
      uploadInFlight.current = false;
      setIsUploading(false);
    }
  };

  // Only the viewer's own results are read on this page; fetch those, a few at a time.
  const syncResults = async (videos: VideoData[], viewer: string | null, force: string[] = []) => {
    if (!viewer) return {};
    const ids = videos
      .filter((v) => String(v.user_id) === String(viewer))
      .sort((a, b) => (instantMs(b.created_at) ?? 0) - (instantMs(a.created_at) ?? 0))
      .map((v) => v.attempt_id)
      .filter((attemptId) => force.includes(attemptId) || !isSettled(outcomesRef.current[attemptId]));
    if (ids.length === 0) return {};
    const got = await loadResults(ids);
    setResultOutcomes((prev) => mergeOutcomes(prev, got));
    return got;
  };

  // Function to fetch videos - can be called to refresh after deletion
  const fetchVideos = async (
    { viewer = readStoredUserId(), force = [] }: { viewer?: string | null; force?: string[] } = {},
  ): Promise<Record<string, ResultOutcome> | null> => {
    try {
      const liftsResponse = await axios.get(`${COMPETITIONS_API_URL}/competitions/${id}/lifts`);
      const liftsDataBackend = liftsResponse.data.lifts || [];

      setAttempts(liftsDataBackend);

      const processedVideoData: VideoData[] = liftsDataBackend
        .filter((lift: any) => lift.video_url || lift.video_deleted)
        .map((lift: any) => ({
          attempt_id: lift.id.toString(),
          user_id: lift.participant_id,
          lift_type: lift.lift_type,
          weight: lift.weight,
          status: lift.status,
          video_url: lift.video_url,
          video_deleted: !!lift.video_deleted,
          created_at: lift.created_at || new Date().toISOString(),
          competition_id: id || '',
          competition_name: challengeName
        }));

      setVideoData(processedVideoData);
      return await syncResults(processedVideoData, viewer, force);
    } catch (err) {
      console.error("Error fetching videos:", err);
      return null;
    }
  };

  // Leaderboard is a separate fetch: its failure must not block the page (the
  // hero + upload CTA still render so the user can upload) — hence its own state.
  const fetchLeaderboard = async () => {
    try {
      const data = await getChallengeLeaderboard(id || "");
      setLeaderboard(data);
      setLeaderboardError(null);
      return true;
    } catch (err: any) {
      console.error("Error fetching leaderboard:", err);
      setLeaderboardError(
        err.response?.data?.error || err.message || "Failed to load the leaderboard"
      );
      return false;
    }
  };

  // /champions only ever returns ended challenges, so matching on the id is
  // enough — no status check needed. Non-fatal: no crown on failure.
  useEffect(() => {
    let cancelled = false;
    fetchChampions()
      .then((champs) => {
        if (cancelled) return;
        const mine = champs.find((c) => c.competition_id === id);
        setChampionUserId(mine ? String(mine.user_id) : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);

        const userId = readStoredUserId();

        // Fire the leaderboard fetch alongside the challenge load.
        fetchLeaderboard();

        // Fetch challenge, participants, and check if user has joined
        const [challengeData, participantsData, liftsData] = await Promise.all([
          axios.get(`${COMPETITIONS_API_URL}/competitions/${id}`),
          axios.get(`${COMPETITIONS_API_URL}/competitions/${id}/participants`),
          axios.get(`${COMPETITIONS_API_URL}/competitions/${id}/lifts`)
        ]);

        const backendData = challengeData.data.competition;
        const participantsDataBackend = participantsData.data.participants || [];
        const liftsDataBackend = liftsData.data.lifts || [];

        // Store challenge name for video refresh
        setChallengeName(backendData.name);

        // Store the lifts/attempts with full data including video URLs
        setAttempts(liftsDataBackend);

        // Process video data for the gallery
        const processedVideoData: VideoData[] = liftsDataBackend
          .filter((lift: any) => lift.video_url || lift.video_deleted) // Lifts with videos, plus ones whose video was deleted after analysis
          .map((lift: any) => ({
            attempt_id: lift.id.toString(),
            user_id: lift.participant_id,
            lift_type: lift.lift_type,
            weight: lift.weight,
            status: lift.status,
            video_url: lift.video_url,
            video_deleted: !!lift.video_deleted,
            created_at: lift.created_at || new Date().toISOString(),
            competition_id: id || '',
            competition_name: backendData.name
          }));

        setVideoData(processedVideoData);
        void syncResults(processedVideoData, userId);

        // Debug logging
        console.log("Processed video data:", processedVideoData);

        setParticipants(participantsDataBackend);

        // Check if the current user has already joined
        if (userId) {
          const hasUserJoined = participantsDataBackend.some((p: any) => p.id === userId);
          setHasJoined(hasUserJoined);
        }

        // Transform backend data to match frontend Challenge type
        const transformedChallenge: Challenge = {
          id: backendData.id,
          title: backendData.name,
          date: backendData.start_date,
          registrationDeadline: backendData.end_date,
          location: backendData.location || (backendData.description ? backendData.description.split(' - ')[0] : ""),
          description: backendData.description || "",
          status: determineStatus(backendData.start_date, backendData.end_date),
          categories: [],
          participants: participantsDataBackend.length,
          ...getModeFromMetadata(backendData),
        };

        // Add categories from metadata fields if available
        if (backendData.lifttypes || backendData.weightclasses || backendData.gender) {
          const categories = [
            ...(backendData.lifttypes || []),
            ...(backendData.weightclasses || []),
            ...genderToCategories(backendData.gender),
          ];
          transformedChallenge.categories = categories;
        }
        // Otherwise try to parse metadata from description field if it exists
        else if (backendData.description && backendData.description.includes(' - ')) {
          try {
            // Extract the JSON part from the description
            const metadataString = backendData.description.split(' - ')[1];
            const metadata = JSON.parse(metadataString);

            // Add categories from metadata
            const categories = [
              ...(metadata.lifttypes || []),
              ...(metadata.weightclasses || []),
              ...genderToCategories(metadata.gender),
            ];

            transformedChallenge.categories = categories;
          } catch (err) {
            console.warn('Failed to parse competition metadata from description', err);
            // Use empty categories if parsing fails
            transformedChallenge.categories = [];
          }
        }

        setAutoOffered(
          offersAutomatic(
            autoLiftTypeEnabled(challengeData.data),
            backendData.lifttypes ?? transformedChallenge.categories,
            transformedChallenge.mode ?? backendData.mode,
          ),
        );
        setChallenge(transformedChallenge);
      } catch (err: any) {
        console.error("Error fetching data:", err);
        console.error("Error details:", {
          message: err.message,
          response: err.response?.data,
          status: err.response?.status,
          url: `${COMPETITIONS_API_URL}/competitions/${id}`
        });
        setError(
          err.response?.data?.error ||
          err.message ||
          "Failed to load challenge details"
        );
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [id]);

  const allowedFormIds = useMemo(
    () =>
      (challenge?.categories ?? [])
        .filter((c) => !c.includes('kg') && c !== 'Men' && c !== 'Women')
        .map((d) => LIFT_FORM_IDS[d])
        .filter(Boolean),
    [challenge],
  );

  useEffect(() => {
    if (!challenge) return;
    if (challenge.categories) {
      const weightClasses = challenge.categories.filter(cat => cat.includes('kg'));
      if (weightClasses.length > 0) {
        setSelectedWeightClass(weightClasses[0]);
      }
      // Auto-select the challenge's lift type if the form's current selection isn't allowed.
      if (autoOffered) {
        setLiftType(AUTO_LIFT_TYPE);
        setWeight("0");
      } else if (allowedFormIds.length > 0 && !allowedFormIds.includes(liftType)) {
        setLiftType(allowedFormIds[0]);
        setWeight(defaultWeights[allowedFormIds[0]] || "60");
      }
    }
    setSeeded(true);
  }, [challenge]);

  // 100 Club: squats default to air squats and bodyweight lifts post 0.
  useEffect(() => {
    if (leaderboard?.metric === "consistency" && (liftType === "Squat" || isBodyweightLift(liftType))) {
      setWeight("0");
    }
  }, [leaderboard?.metric, liftType]);

  const determineStatus = (startDate: string, endDate: string): "upcoming" | "ongoing" | "completed" => {
    const now = new Date();
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (now < start) return "upcoming";
    if (now > end) return "completed";
    return "ongoing";
  };

  const handleJoinChallenge = async () => {
    try {
      setIsJoining(true);
      setJoinError(null);

      const userId = readStoredUserId();
      if (!userId) {
        setJoinError('Please create a profile before joining a challenge');
        return;
      }

      // Get appropriate weight class and gender from challenge metadata if available
      let weightClass = selectedWeightClass || "83kg"; // Use selected or default
      let gender = "male"; // Default to male instead of "M"

      if (challenge?.categories && challenge.categories.length > 0) {
        // Set gender based on whether 'Women' is in the categories
        if (challenge.categories.includes('Women')) {
          gender = "female"; // Use female instead of "F"
        }
      }

      await axios.post(
        `${COMPETITIONS_API_URL}/join_competition`,
        {
          user_id: userId,
          competition_id: id,
          weight_class: weightClass,
          gender: gender
        }
      );

      // Fetch updated participants count
      const participantsResponse = await axios.get(`${COMPETITIONS_API_URL}/competitions/${id}/participants`);
      const participantsData = participantsResponse.data.participants || [];

      // Update the challenge with the new participants count
      if (challenge) {
        setChallenge({
          ...challenge,
          participants: participantsData.length
        });
      }

      // Update hasJoined state
      setHasJoined(true);
      setParticipants(participantsData);
    } catch (err: any) {
      console.error("Error joining challenge:", err);
      setJoinError(err.response?.data?.error || "Failed to join challenge. Please try again.");
    } finally {
      setIsJoining(false);
    }
  };

  const handleUploadClick = () => {
    setShowUpload((prev) => !prev);
    if (!showUpload) {
      setTimeout(() => {
        uploadRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  };

  const openUpload = () => {
    setShowUpload(true);
    setTimeout(() => uploadRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const uploadFromLink = useRef(searchParams.get("upload") === "1");
  useEffect(() => {
    if (!challenge || !uploadFromLink.current) return;
    uploadFromLink.current = false;
    openUpload();
  }, [challenge]);

  const quickReady =
    !!challenge &&
    canQuickRecord({
      inApp,
      status: challenge.status,
      email,
      rememberedEmail: getEmail(),
      liftType,
      allowedLiftTypes: allowedFormIds,
    });
  const ctaMode = pickCtaMode({ inApp, quickTake, hasTake: !!selectedFile, ready: quickReady });

  const runQuickTake = async (file: File) => {
    setSelectedFile(file);
    setUploadError(null);
    setQuickError(null);
    setQuickTake("uploading");
    const end = await startUpload(file, { fromCapture: true });
    if (unmountedRef.current) return;
    if (end.kind === "failed") {
      setQuickTake("failed");
      setQuickError(end.reason);
      return;
    }
    setQuickTake("idle");
    if (end.kind === "invalid") openUpload();
  };

  const openMoreOptions = () => {
    setQuickTake("idle");
    setQuickError(null);
    openUpload();
  };

  const pressCta = () => {
    if (ctaMode === "record") setQuickRecorderOpen(true);
    else if (ctaMode === "retry" && selectedFile) void runQuickTake(selectedFile);
    else if (ctaMode === "form") handleUploadClick();
  };

  const recordFromLink = useRef(searchParams.get("record") === "1");
  useEffect(() => {
    if (!challenge || !seeded || !recordFromLink.current) return;
    recordFromLink.current = false;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("record");
        return next;
      },
      { replace: true },
    );
    if (!uploadsOpen(challenge.status)) return;
    if (quickReady) setQuickRecorderOpen(true);
    else openUpload();
  }, [challenge, seeded, liftType, autoOffered, email]);

  const sheetHeldByLink = useRef(searchParams.get("upload") === "1" || searchParams.get("record") === "1");
  const sheetAsked = useRef(searchParams.get("sheet"));
  const sheetEvaluated = useRef(false);
  const [openSheet, setOpenSheet] = useState<{ week: number; weekly: boolean } | null>(null);
  useEffect(() => {
    const block = leaderboard?.metric === "consistency" ? leaderboard.consistency : null;
    if (sheetEvaluated.current || !challenge || !id || !leaderboard || !block) return;
    sheetEvaluated.current = true;
    const asked = parseSheetParam(sheetAsked.current, sheetTurn(block));
    if (asked !== null) {
      setOpenSheet({ week: asked, weekly: sheetCountsAsWeekly(leaderboard, viewerId, asked) });
      return;
    }
    if (sheetHeldByLink.current || showUpload || quickRecorderOpen || isUploading || ctaMode === "uploading") return;
    const d = decideAutoSheet({
      board: leaderboard,
      userId: viewerId,
      seen: viewerId ? readSheetSeen(localStorage, id, viewerId) : null,
      now: Date.now(),
    });
    if (d.kind === "show") setOpenSheet({ week: d.week, weekly: true });
    else if (d.kind === "silent" && viewerId) writeSheetSeen(localStorage, id, viewerId, d.turn);
  }, [leaderboard, challenge]);

  // The viewer's uploads in the week in progress, with lifts from the
  // analysis results the page already fetches for every video.
  const clubUploads = useMemo<ClubUpload[]>(() => {
    const block = leaderboard?.metric === "consistency" ? leaderboard.consistency : null;
    if (!block || block.status !== "live" || !viewerId) return [];
    const now = Math.max(clock, Date.now());
    return attempts
      .filter((a) => String(a.participant_id) === String(viewerId) && a.created_at && (a.video_url || a.video_deleted))
      .filter((a) => attemptWeek(a.created_at, block.rules) === block.week_index)
      .map((a) =>
        clubUpload(a, resultOutcomes[String(a.id)], {
          rules: block.rules,
          now,
          deleted: deletedIds.has(String(a.id)),
          href: `/challenges/${id}/participants/${viewerId}/video/${a.id}`,
        }),
      );
  }, [attempts, resultOutcomes, deletedIds, leaderboard, viewerId, id, clock]);

  const weekUploadsFor = (r: ChallengeLeaderboardRow): Record<number, ClubUpload[]> => {
    const block = leaderboard?.metric === "consistency" ? leaderboard.consistency : null;
    if (!block) return {};
    const now = Math.max(clock, Date.now());
    const boardTypes = leaderboard?.lift_types?.length ? leaderboard.lift_types : COUNTED_LIFT_TYPES;
    const scoring = boardTypes.filter((t) => COUNTED_LIFT_TYPES.includes(t));
    const byWeek = attemptsByWeek(attempts, String(r.user_id), block.rules);
    const out: Record<number, ClubUpload[]> = {};
    for (const w of r.weeks ?? []) {
      out[w.index] = (byWeek.get(w.index) ?? []).map((a) =>
        clubUpload(a, resultOutcomes[String(a.id)], {
          rules: block.rules,
          now,
          scoring,
          deleted: deletedIds.has(String(a.id)),
          href: `/challenges/${id}/participants/${r.user_id}/video/${a.id}`,
        }),
      );
    }
    return out;
  };

  const loadWeekResults = (ids: string[]) => {
    const want = ids.filter((attemptId) => !isSettled(outcomesRef.current[attemptId]));
    for (const attemptId of want) {
      void loadResults([attemptId]).then((got) => setResultOutcomes((prev) => mergeOutcomes(prev, got)));
    }
  };

  const retryWeekResults = (ids: string[]) => {
    if (ids.length === 0) return;
    setResultOutcomes((prev) => {
      const next = { ...prev };
      for (const attemptId of ids) delete next[attemptId];
      return next;
    });
    loadWeekResults(ids);
  };

  const refetchBoardForCheck = async () => {
    const [boardOk, got] = await Promise.all([fetchLeaderboard(), fetchVideos({ viewer: viewerId })]);
    return boardOk && got !== null;
  };

  const bannerNow = Math.max(clock, Date.now());
  const viewerAnalysing = viewerProcessingAttempts(videoData, liftingResults, viewerId, bannerNow).length > 0;
  const viewerStuck = viewerStuckAttempts(
    [...videoData].sort((a, b) => (instantMs(b.created_at) ?? 0) - (instantMs(a.created_at) ?? 0)),
    liftingResults,
    viewerId,
    bannerNow,
  );

  const refreshUploads = async () => {
    const [boardOk, got] = await Promise.all([
      fetchLeaderboard(),
      fetchVideos({ viewer: viewerId, force: clubUploads.map((u) => u.id) }),
    ]);
    if (!boardOk || !got || Object.values(got).some((o) => o.state === "error")) throw new Error("Refresh incomplete");
  };

  const handleUploadAction = async (attemptId: string, action: "retry" | "reanalyse") => {
    if (action === "retry") {
      const got = await loadResults([attemptId]);
      setResultOutcomes((prev) => mergeOutcomes(prev, got));
      return;
    }
    const latest = (await loadResults([attemptId]))[attemptId];
    if (latest) setResultOutcomes((prev) => mergeOutcomes(prev, { [attemptId]: latest }));
    if (latest?.state === "ok" && latest.result.processing_status === "completed") {
      toast({ title: "Already analysed", description: "This video finished analysing, so it was not started again.", duration: 4000 });
      return;
    }
    try {
      const res = await triggerLiftingAnalysis(attemptId);
      if (res?.status !== "queued" || res.message === ANALYSIS_IN_PROGRESS) {
        toast({ title: "Still analysing", description: "The server is still working on this video. Check back in a few minutes.", duration: 5000 });
        return;
      }
      const at = new Date().toISOString();
      setResultOutcomes((prev) => {
        const o = prev[attemptId];
        const base: LiftingResult = o?.state === "ok" ? o.result : { id: res.lifting_result_id, attempt_id: attemptId, processing_status: "queued" };
        return { ...prev, [attemptId]: { state: "ok", result: { ...base, processing_status: "queued", report: undefined, updated_at: at } } };
      });
      pollAnalysis(attemptId);
      toast({ title: "Re-analysing", description: "This row updates when the analysis finishes.", duration: 4000 });
    } catch (err) {
      const code = httpStatusOf(err);
      if (code === 409) setDeletedIds((prev) => new Set(prev).add(attemptId));
      toast({
        title: code === 409 ? "Video was deleted" : "Couldn’t start the analysis",
        description:
          code === 409
            ? "This video was deleted after analysis, so it can’t be analysed again."
            : code === 400
              ? "This upload has no video to analyse."
              : "Try again in a moment.",
        duration: 5000,
      });
    }
  };

  const softRefresh = useRef<() => void>(() => undefined);
  softRefresh.current = () => {
    if (uploadInFlight.current) return;
    void fetchLeaderboard();
    void fetchVideos({ viewer: viewerId });
  };
  useEffect(() => {
    let last = 0;
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < VISIBLE_REFRESH_GAP_MS) return;
      last = Date.now();
      softRefresh.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // The video player route is keyed by attempt id, which each leaderboard row
  // now carries. Fall back to matching the row's clip URL against the fetched
  // lifts for responses cached from before attempt_id was added.
  const resolveClipHref = (row: ChallengeLeaderboardRow): string | null => {
    if (!row.clip_url && !(row.video_deleted && row.attempt_id)) return null;
    if (row.attempt_id) {
      return `/challenges/${id}/participants/${row.user_id}/video/${row.attempt_id}`;
    }
    const mine = attempts.filter(
      (a: any) => String(a.participant_id) === String(row.user_id) && a.video_url
    );
    if (mine.length === 0) return null;
    const exact = mine.find((a: any) => a.video_url === row.clip_url);
    const chosen = exact || mine[0];
    return `/challenges/${id}/participants/${row.user_id}/video/${chosen.id}`;
  };

  // Steadiness nickname for a podium athlete (time/plank challenges only).
  const rowNickname = (r: ChallengeLeaderboardRow) =>
    leaderboard?.metric === "time"
      ? athleteNickname({
          stdevDeg: r.steadiness,
          attemptCount: r.attempt_count,
          uploadDates: r.history.map((h) => h.date),
        })
      : null;

  if (loading) {
    return (
      <Layout>
        <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="flex items-center justify-center h-64">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
            </div>
          </div>
        </div>
      </Layout>
    );
  }

  if (error) {
    return (
      <Layout>
        <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-4 text-red-500">
              {error}
            </div>
          </div>
        </div>
      </Layout>
    );
  }

  if (!challenge) {
    return (
      <Layout>
        <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center">
              <h2 className="text-2xl font-bold">Challenge not found</h2>
              <Link to="/challenges" className="text-primary hover:underline mt-4 inline-block">
                Return to Challenges
              </Link>
            </div>
          </div>
        </div>
      </Layout>
    );
  }

  // Derive the viewer's standing once (drives the card, the "You" row subtitle,
  // and the goal-reframed CTA). Null when the viewer isn't entered.
  const standing = leaderboard ? deriveStanding(leaderboard, viewerId) : null;
  const uploadCta = leaderboard
    ? ctaLabelFor(standing, leaderboard.metric, leaderboard.lift_types)
    : uploadCtaLabel("weight");
  const ctaContent =
    ctaMode === "record" ? (
      <>
        <span aria-hidden className="h-3 w-3 rounded-full bg-white shadow-[0_0_0_3px_rgba(255,255,255,.25)]" />
        Record now
      </>
    ) : ctaMode === "retry" ? (
      <>
        <RefreshCw className="h-4 w-4" />
        Try again
      </>
    ) : ctaMode === "uploading" ? (
      uploadProgress < 100 ? `Uploading ${uploadProgress}% · keep this page open` : "Finishing up…"
    ) : (
      <>
        <Upload className="h-4 w-4" />
        {uploadCta}
      </>
    );
  const consistencyBlock =
    leaderboard?.metric === "consistency" ? leaderboard.consistency ?? null : null;
  const viewerBoardRow =
    leaderboard && viewerId
      ? leaderboard.rows.find((r) => String(r.user_id) === String(viewerId)) ?? null
      : null;
  const clubRules = consistencyBlock?.rules ?? (challenge.mode === "consistency" ? challenge.rules : undefined);
  const clubEndsLabel =
    clubRules?.week_start && clubRules.weeks
      ? finalDayLabel({ week_start: clubRules.week_start, weeks: clubRules.weeks })
      : null;
  const liveWeekIndex =
    consistencyBlock && consistencyBlock.status === "live" ? consistencyBlock.week_index : null;
  const heroDescription = challenge.description
    ? challenge.description.split(" - ")[0]
    : "";

  // Desktop-only hero date range, e.g. "May 9 – Jul 31, 2026" (#1b).
  const dateRange = (() => {
    const start = new Date(`${challenge.date}T00:00:00`);
    const end = new Date(`${challenge.registrationDeadline}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
    const md: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
    return `${start.toLocaleDateString(undefined, md)} – ${end.toLocaleDateString(
      undefined,
      { ...md, year: "numeric" },
    )}`;
  })();

  return (
    <Layout phoneClearance={uploadsOpen(challenge.status) ? "tabs-and-cta" : "tabs"}>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="min-h-screen bg-background pt-8 pb-44 sm:pb-28 px-4 sm:px-6 lg:px-8"
      >
        <div className="max-w-xl lg:max-w-6xl mx-auto">
          {/* Hero */}
          <Link
            to="/challenges"
            className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-5"
          >
            <ArrowLeft className="mr-2" size={16} />
            Back to Challenges
          </Link>

          <div className="mb-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <StatusPill
                  status={challenge.status}
                  startDate={challenge.date}
                  endDate={challenge.registrationDeadline}
                  endsLabel={clubEndsLabel}
                />
                {dateRange && (
                  <span className="hidden text-[12.5px] font-medium text-white/45 lg:inline">
                    {dateRange}
                  </span>
                )}
              </div>
              {(challenge.status === "upcoming" || challenge.status === "ongoing") && !ctaMode && (
                <button
                  onClick={handleUploadClick}
                  className="hidden sm:inline-flex flex-none items-center gap-2 rounded-lg bg-[#2f7bf6] px-4 py-2 font-medium text-white transition-colors hover:bg-blue-600 lg:gap-2.5 lg:rounded-xl lg:px-[22px] lg:py-3.5 lg:text-[15px] lg:shadow-[0_10px_26px_-6px_rgba(47,123,246,.7)]"
                >
                  <Upload className="w-4 h-4 lg:h-[18px] lg:w-[18px]" />
                  {uploadCta}
                </button>
              )}
              {uploadsOpen(challenge.status) && ctaMode && (
                <div className="hidden sm:flex flex-none items-center gap-3">
                  {(ctaMode === "record" || ctaMode === "retry") && (
                    <button
                      type="button"
                      data-testid="header-upload-more-options"
                      onClick={openMoreOptions}
                      className="min-h-[44px] px-1 text-sm font-medium text-white/70 hover:text-white"
                    >
                      More options
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="header-upload-cta"
                    data-mode={ctaMode}
                    onClick={pressCta}
                    disabled={ctaMode === "uploading" || (ctaMode === "record" && isUploading)}
                    className={`inline-flex items-center gap-2 rounded-lg bg-[#2f7bf6] px-4 py-2 font-medium text-white transition-colors hover:bg-blue-600 disabled:opacity-60 lg:gap-2.5 lg:rounded-xl lg:px-[22px] lg:py-3.5 lg:text-[15px] lg:shadow-[0_10px_26px_-6px_rgba(47,123,246,.7)] ${ctaMode === "retry" ? "border border-[rgba(252,211,77,.6)]" : ""}`}
                  >
                    {ctaContent}
                  </button>
                </div>
              )}
            </div>
            <h1 className="mb-2 font-display font-black text-[27px] sm:text-4xl lg:text-[42px] lg:leading-[1.05] leading-tight tracking-tight">
              {challenge.title}
            </h1>
            {heroDescription && (
              <p className="text-sm text-muted-foreground lg:max-w-[560px] lg:text-[14.5px] lg:leading-relaxed">
                {heroDescription}
              </p>
            )}
            {leaderboard && scoringNote(leaderboard.metric, leaderboard.lift_types, leaderboard.consistency?.rules) && (
              <p
                data-testid="scoring-note"
                className="mt-1.5 text-[12.5px] text-amber-200/80 lg:max-w-[560px]"
              >
                {scoringNote(leaderboard.metric, leaderboard.lift_types, leaderboard.consistency?.rules)}
              </p>
            )}
            {leaderboard && (
              <MomentumLine rows={leaderboard.rows} momentum={leaderboard.momentum} />
            )}
          </div>

          {/* A fresh upload has no leaderboard row until analysis completes —
              without this banner it looks like the upload vanished. */}
          {viewerAnalysing && (
            <div
              data-testid="processing-banner"
              className="flex items-center gap-3 rounded-xl border border-[#2f7bf6]/30 bg-[#2f7bf6]/10 p-4 text-sm text-white/85"
            >
              <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-b-2 border-[#2f7bf6]" />
              <p>
                Your lift is uploaded and being analyzed — it’ll appear on the
                board when analysis finishes (usually a few minutes).
              </p>
            </div>
          )}
          {viewerStuck.length > 0 && (
            <Link
              data-testid="stuck-banner"
              to={`/lift/status/${viewerStuck[0]}?challenge=${encodeURIComponent(id || "")}`}
              className="flex min-h-[44px] items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-white/85 hover:bg-amber-400/15"
            >
              <p>
                {viewerStuck.length === 1
                  ? "One of your uploads looks stuck in analysis."
                  : `${viewerStuck.length} of your uploads look stuck in analysis.`}{" "}
                <span className="font-semibold underline">Open it to refresh or re-analyse</span>
              </p>
            </Link>
          )}

          {leaderboard && consistencyBlock && (
            <ConsistencyHero
              block={consistencyBlock}
              liftTypes={leaderboard.lift_types}
              viewerRow={viewerBoardRow}
              uploads={clubUploads}
              onRefreshUploads={refreshUploads}
              onUploadAction={handleUploadAction}
            />
          )}
          {leaderboard && consistencyBlock && sheetTurn(consistencyBlock) !== null && (
            <button
              type="button"
              data-testid="week-sheet-link"
              onClick={() => setOpenSheet({ week: sheetTurn(consistencyBlock)! - 1, weekly: false })}
              className="mb-5 min-h-[44px] text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Week {sheetTurn(consistencyBlock)! - 1}’s sheet
            </button>
          )}
          {openSheet && leaderboard && id && (() => {
            const view = buildWeekSheet({ board: leaderboard, week: openSheet.week, userId: viewerId, competitionName: challenge.title });
            const turn = sheetTurn(consistencyBlock);
            return view ? (
              <WeekSheet
                view={view}
                competitionId={id}
                onClose={() => setOpenSheet(null)}
                onPrimary={() => setOpenSheet(null)}
                onShown={() => {
                  if (openSheet.weekly && viewerId && turn !== null) writeSheetSeen(localStorage, id, viewerId, turn);
                }}
                onToast={(title) => toast({ title })}
              />
            ) : null;
          })()}

          {/* Leaderboard */}
          {(() => {
            if (leaderboardError && !leaderboard) {
              return (
                <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">
                  <p className="mb-3">{leaderboardError}</p>
                  <button
                    onClick={fetchLeaderboard}
                    className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 px-3 py-1.5 font-medium text-red-300 hover:bg-red-500/10"
                  >
                    Retry
                  </button>
                </div>
              );
            }
            if (!leaderboard) {
              return (
                <div className="flex items-center justify-center py-16">
                  <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-[#2f7bf6]" />
                </div>
              );
            }

            const { metric, rows } = leaderboard;
            const isConsistency = metric === "consistency";
            const scoredRows = rows.filter((r) => r.score > 0);
            const podiumRows = scoredRows.slice(0, 3);
            // 100 Club rows at zero points still list (warm-ups, this week's 0/100).
            const tableRows = isConsistency
              ? rows.filter((r) => !podiumRows.includes(r))
              : rows.filter((r) => r.rank > 3);
            const expandable = (r: ChallengeLeaderboardRow) =>
              isConsistency ? hasWeeks(r) : r.attempt_count > 1;
            const detailPanel = (r: ChallengeLeaderboardRow) =>
              isConsistency ? (
                <ConsistencyWeekTable
                  weeks={r.weeks ?? []}
                  liveIndex={liveWeekIndex}
                  leading={r.this_week?.leading ?? []}
                  uploads={weekUploadsFor(r)}
                  tz={consistencyBlock?.rules.tz}
                  onLoadWeek={loadWeekResults}
                  onRetry={retryWeekResults}
                  onRefetchBoard={refetchBoardForCheck}
                  isViewer={!!viewerId && String(r.user_id) === String(viewerId)}
                  history={r.history}
                  warmupLifts={r.warmup_lifts ?? 0}
                />
              ) : (
                <AttemptHistory userId={String(r.user_id)} competitionId={id!} metric={metric} />
              );
            const viewerRow = viewerId
              ? rows.find((r) => String(r.user_id) === String(viewerId))
              : undefined;
            const viewerEntered = !!viewerRow;

            if (scoredRows.length === 0 && !(isConsistency && rows.length > 0)) {
              return (
                <div className="rounded-xl border border-white/[.07] bg-card p-8 text-center">
                  <Dumbbell className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="mb-4 text-muted-foreground">
                    No entries yet. Be the first on the podium!
                  </p>
                  {(challenge.status === "upcoming" || challenge.status === "ongoing") && (
                    <button
                      onClick={openUpload}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#2f7bf6] px-4 py-2 font-medium text-white hover:bg-blue-600"
                    >
                      <Upload className="h-4 w-4" />
                      {uploadCta}
                    </button>
                  )}
                </div>
              );
            }

            const showTable = tableRows.length > 0 || !viewerEntered;

            return (
              <>
                {standing && rankShift && <RankChangeBanner shift={rankShift} />}
                {standing && !isConsistency && <StandingCard standing={standing} metric={metric} />}

                <Podium rows={podiumRows} metric={metric} getClipHref={resolveClipHref} />
                {isConsistency && tieLine(rows) && (
                  <p data-testid="consistency-tie" className="-mt-3 mb-5 text-center text-[12px] text-white/55">
                    {tieLine(rows)}
                  </p>
                )}

                {/* Podium members' steadiness nickname + attempt history — the
                    podium cards stay pure visuals, so athletes get chips below:
                    a nickname badge (plank/time) and, for multi-attempt lifters,
                    an expandable attempts toggle. */}
                {podiumRows.some(
                  (r) =>
                    expandable(r) ||
                    rowNickname(r) ||
                    championUserId === String(r.user_id),
                ) && (
                  <div className="mb-6 -mt-2 space-y-2">
                    <div className={`flex flex-wrap justify-center ${isConsistency ? "gap-x-2 gap-y-5" : "gap-2"}`}>
                      {podiumRows
                        .filter(
                          (r) =>
                            expandable(r) ||
                            rowNickname(r) ||
                            championUserId === String(r.user_id),
                        )
                        .map((r) => {
                          const expanded = expandedAttemptsUserId === String(r.user_id);
                          const nickname = rowNickname(r);
                          const multi = expandable(r);
                          const inner = (
                            <>
                              {championUserId === String(r.user_id) && (
                                <span role="img" aria-label="Challenge champion">
                                  👑
                                </span>
                              )}
                              <span className="text-white/70">{r.name || "Athlete"}</span>
                              {nickname && <NicknameBadge nickname={nickname} />}
                              {multi && (
                                <span className="text-white/50">
                                  · {isConsistency ? "weeks" : `${r.attempt_count} attempts`} {expanded ? "▴" : "▾"}
                                </span>
                              )}
                            </>
                          );
                          return multi ? (
                            <button
                              key={r.user_id}
                              type="button"
                              aria-expanded={expanded}
                              onClick={() =>
                                setExpandedAttemptsUserId(expanded ? null : String(r.user_id))
                              }
                              className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/60 hover:text-white hover:bg-white/10 aria-expanded:border-[#2f7bf6]/50 aria-expanded:bg-[#2f7bf6]/15 aria-expanded:text-white transition-colors${isConsistency ? " relative before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-['']" : ""}`}
                            >
                              {inner}
                            </button>
                          ) : (
                            <span
                              key={r.user_id}
                              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/60"
                            >
                              {inner}
                            </span>
                          );
                        })}
                    </div>
                    {podiumRows.map((r) =>
                      expandedAttemptsUserId === String(r.user_id) ? (
                        <div
                          key={r.user_id}
                          className="overflow-hidden rounded-xl border border-white/5"
                        >
                          {detailPanel(r)}
                        </div>
                      ) : null
                    )}
                  </div>
                )}

                {showTable && (
                  <div>
                    {tableRows.length > 0 && (
                    <div className="mb-2 flex items-center justify-between px-1 lg:mb-3">
                      <h2 className="text-sm font-semibold text-white/70 lg:text-base lg:text-white/85">
                        Everyone else
                      </h2>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-white/40 lg:hidden">
                        {scoreColumnLabel(metric)}
                      </span>
                    </div>
                    )}
                    <div className="flex flex-col divide-y divide-white/[.06] overflow-hidden rounded-xl border border-white/[.07]">
                      {/* Desktop-only table header (#1b): RANK · ATHLETE · HOLD/TOTAL · CLIP. */}
                      {tableRows.length > 0 && (
                      <div
                        data-testid="leaderboard-header"
                        className="hidden bg-white/[.03] px-[18px] py-2.5 text-[11px] font-semibold uppercase tracking-[.04em] text-white/40 lg:grid lg:grid-cols-[52px_1fr_120px_90px] lg:gap-3.5"
                      >
                        <div>Rank</div>
                        <div>Athlete</div>
                        <div>{scoreColumnLabel(metric)}</div>
                        <div className="text-right">Clip</div>
                      </div>
                      )}
                      {tableRows.map((row) => {
                        // Single-open accordion: rows with >1 attempt expand
                        // into that athlete's attempt history (lazy fetch).
                        const expanded = expandedAttemptsUserId === String(row.user_id);
                        const toggle = () =>
                          setExpandedAttemptsUserId(expanded ? null : String(row.user_id));
                        return (
                          <Fragment key={row.user_id}>
                            {viewerEntered && String(row.user_id) === String(viewerId) ? (
                              <YouRow
                                entered
                                row={row}
                                metric={metric}
                                clipHref={resolveClipHref(row)}
                                subtitle={standing?.goalSubtitle}
                                attemptCount={row.attempt_count}
                                expanded={expanded}
                                onToggleAttempts={toggle}
                              />
                            ) : (
                              <LeaderboardRow
                                row={row}
                                metric={metric}
                                clipHref={resolveClipHref(row)}
                                attemptCount={row.attempt_count}
                                expanded={expanded}
                                onToggleAttempts={toggle}
                                isChampion={championUserId === String(row.user_id)}
                              />
                            )}
                            {expanded && detailPanel(row)}
                          </Fragment>
                        );
                      })}
                      {!viewerEntered &&
                        (viewerId ? (
                          <YouRow
                            entered={false}
                            onUpload={openUpload}
                            analysing={viewerAnalysing}
                          />
                        ) : (
                          <YouRow findProfileHref={`/find-profile?next=${encodeURIComponent(`/challenges/${id}`)}`} />
                        ))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {/* Upload form - toggled via header button */}
          {showUpload && (challenge.status === "upcoming" || challenge.status === "ongoing") && (
            <div ref={uploadRef} className="mt-8 bg-blue-500/5 rounded-lg p-6 border border-blue-500/10">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-blue-500/10 rounded-lg">
                  <Upload className="w-5 h-5 text-blue-500" />
                </div>
                <h2 className="text-xl font-semibold">Record a set</h2>
              </div>

              <form ref={uploadFormRef} onSubmit={handleUploadSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Your Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    required
                    className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  {inApp && !emailReady(email, getEmail()) && (
                    <p data-testid="quick-record-email-hint" className="mt-1 text-xs text-[#60a5fa]">
                      Add your email once. After that, Record now opens the camera in one tap.
                    </p>
                  )}
                </div>

                {(() => {
                  const ALL_LIFT_OPTIONS: { id: string; label: string; dbValue: string }[] = [
                    { id: 'Squat', label: 'Squat', dbValue: 'Squat' },
                    { id: 'Bench', label: 'Bench Press', dbValue: 'Bench Press' },
                    { id: 'Deadlift', label: 'Deadlift', dbValue: 'Deadlift' },
                    { id: 'BicepCurl', label: 'Bicep Curl', dbValue: 'Bicep Curl' },
                    { id: 'Plank', label: 'Plank', dbValue: 'Plank' },
                    { id: 'Pushup', label: 'Pushup', dbValue: 'Pushup' },
                    { id: 'Situp', label: 'Situp', dbValue: 'Situp' },
                  ];
                  const challengeLiftDbValues = (challenge?.categories || []).filter(
                    c => !c.includes('kg') && c !== 'Men' && c !== 'Women'
                  );
                  const liftOptions = challengeLiftDbValues.length > 0
                    ? ALL_LIFT_OPTIONS.filter(o => challengeLiftDbValues.includes(o.dbValue))
                    : ALL_LIFT_OPTIONS;
                  const onlyOne = liftOptions.length === 1;
                  return (
                    <div className={isBodyweightLift(liftType) ? '' : 'grid grid-cols-1 sm:grid-cols-2 gap-4'}>
                      <div>
                        <label className="block text-sm font-medium mb-1">Lift Type</label>
                        {onlyOne ? (
                          <div className="w-full px-3 py-2 bg-muted/40 border border-input rounded-lg text-foreground">
                            {liftOptions[0].label}
                          </div>
                        ) : (
                          <select
                            value={liftType}
                            onChange={handleLiftTypeChange}
                            className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                          >
                            {autoOffered && (
                              <option data-testid="lift-type-automatic" value={AUTO_LIFT_TYPE}>Automatic</option>
                            )}
                            {liftOptions.map(opt => (
                              <option key={opt.id} value={opt.id}>{opt.label}</option>
                            ))}
                          </select>
                        )}
                        {!onlyOne && liftType === AUTO_LIFT_TYPE && (
                          <p className="mt-1 text-xs text-muted-foreground">{AUTO_HELPER}</p>
                        )}
                      </div>

                      {!isBodyweightLift(liftType) && (
                        <div>
                          <label className="block text-sm font-medium mb-1">Weight (lbs)</label>
                          <input
                            type="number"
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            placeholder="Enter weight"
                            min={consistencyBlock ? "0" : "1"}
                            className="w-full px-3 py-2 bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                          />
                          {consistencyBlock && (
                            <p className="mt-1 text-xs text-muted-foreground">0 for air squats.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <DeleteAfterAnalysisCheckbox
                  id="challenge-delete-after-analysis"
                  checked={deleteAfter}
                  disabled={isUploading}
                  onChange={(checked) => {
                    setDeleteAfter(checked);
                    setDeleteAfterAnalysis(checked);
                  }}
                />

                <div>
                  <label className="block text-sm font-medium mb-1">Video</label>
                  <VideoCaptureInput
                    selectedFileName={selectedFile ? selectedFile.name : null}
                    onFileSelect={handleFileSelect}
                    disabled={isUploading}
                  />
                </div>

                {uploadError && (
                  <div className="text-red-500 text-sm">{uploadError}</div>
                )}

                {isUploading && (
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all duration-200"
                        style={{ width: `${uploadProgress >= 100 ? 100 : uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground text-center">
                      {uploadProgress < 100
                        ? `Uploading ${uploadProgress}% — keep this page open`
                        : 'Finishing up…'}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isUploading || !selectedFile}
                  className={`w-full py-3 px-4 rounded-lg bg-blue-500 text-white font-medium
                    shadow-sm transition-all hover:bg-blue-600 hover:shadow
                    ${(isUploading || !selectedFile) ? 'opacity-50 cursor-not-allowed' : 'hover:translate-y-[-1px]'}`}
                >
                  {isUploading
                    ? (uploadProgress < 100 ? `Uploading ${uploadProgress}%` : 'Finishing up…')
                    : 'Upload Video'}
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Mobile sticky CTA — opens the existing upload flow. */}
        {(challenge.status === "upcoming" || challenge.status === "ongoing") && !ctaMode && (
          <div
            data-testid="mobile-upload-cta"
            className="sm:hidden fixed inset-x-0 above-tab-bar z-40 px-4 pb-3 pt-8 bg-gradient-to-t from-background via-background to-transparent"
          >
            <button
              onClick={handleUploadClick}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2f7bf6] py-4 font-semibold text-white shadow-[0_8px_22px_-6px_rgba(47,123,246,.7)]"
            >
              <Upload className="h-4 w-4" />
              {uploadCta}
            </button>
          </div>
        )}
        {uploadsOpen(challenge.status) && ctaMode && (
          <div
            data-testid="mobile-upload-cta"
            className={`${ctaMode === "uploading" || ctaMode === "retry" ? "" : "sm:hidden "}fixed inset-x-0 above-tab-bar z-40 px-4 pb-3 pt-8 ${ctaMode === "retry" ? "" : "bg-gradient-to-t from-background via-background to-transparent"}`}
            style={ctaMode === "retry" ? { background: "linear-gradient(to top, hsl(var(--background)) 78%, hsl(var(--background) / 0))" } : undefined}
          >
            {ctaMode === "retry" && (
              <p
                role="alert"
                data-testid="quick-upload-error"
                className="mx-0.5 mb-2 flex items-start gap-1.5 text-[13px] font-semibold leading-[18px] text-[#fcd34d]"
              >
                <AlertTriangle className="mt-px h-4 w-4 shrink-0" />
                <span>
                  Upload failed · {quickError}.{" "}
                  <span className="font-medium text-white/75">Your take is kept.</span>
                </span>
              </p>
            )}
            {ctaMode === "uploading" ? (
              <button
                type="button"
                disabled
                data-testid="mobile-upload-cta-button"
                data-mode="uploading"
                className="relative flex h-14 w-full items-center justify-center overflow-hidden rounded-xl border border-[rgba(47,123,246,.45)] bg-[rgba(47,123,246,.22)]"
              >
                <span
                  role="progressbar"
                  data-testid="quick-upload-progress"
                  aria-label="Upload progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(uploadProgress, 100)}
                  className="absolute inset-y-0 left-0 bg-[#2f7bf6] transition-all duration-200"
                  style={{ width: `${Math.min(uploadProgress, 100)}%` }}
                />
                <span className="relative text-[15px] font-bold text-white">{ctaContent}</span>
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="mobile-upload-cta-button"
                  data-mode={ctaMode}
                  onClick={pressCta}
                  disabled={ctaMode === "record" && isUploading}
                  className={`flex h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-[#2f7bf6] text-base font-bold text-white shadow-[0_8px_22px_-6px_rgba(47,123,246,.7)] disabled:opacity-60 ${ctaMode === "retry" ? "border border-[rgba(252,211,77,.6)]" : ""}`}
                >
                  {ctaMode === "retry" ? <span data-testid="quick-upload-retry" className="contents">{ctaContent}</span> : ctaContent}
                </button>
                {(ctaMode === "record" || ctaMode === "retry") && (
                  <button
                    type="button"
                    data-testid="upload-more-options"
                    onClick={openMoreOptions}
                    className="flex h-14 w-[124px] flex-none items-center justify-center rounded-xl border border-white/[.16] bg-white/[.06] text-[15px] font-semibold text-white/90"
                  >
                    More options
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {inApp && uploadsOpen(challenge.status) && (
          <input
            ref={quickCameraRef}
            type="file"
            accept="video/*"
            capture="user"
            className="hidden"
            id="challenge-quick-camera"
            data-testid="challenge-quick-camera"
            disabled={isUploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void runQuickTake(file);
            }}
          />
        )}
        {quickRecorderOpen && (
          <InAppRecorder
            context={{
              title: challenge.title,
              lift: liftType === AUTO_LIFT_TYPE ? "Automatic" : liftType,
              note: deleteAfter ? "Video deleted after analysis" : undefined,
            }}
            onCapture={(file) => {
              setQuickRecorderOpen(false);
              void runQuickTake(file);
            }}
            onClose={() => setQuickRecorderOpen(false)}
            onUseCameraApp={() => {
              setQuickRecorderOpen(false);
              quickCameraRef.current?.click();
            }}
          />
        )}
      </motion.div>
    </Layout>
  );
};

export default ChallengeDetail;
