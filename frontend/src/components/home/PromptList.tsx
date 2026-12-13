import React, { Fragment, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { ArrowRight, Camera, CircleDot, Dumbbell, Flag, FolderOpen, Trophy, Video } from "lucide-react";
import { Prompt } from "../../lib/prompts";
import { triggerLiftingAnalysis, uploadBowlingSheet } from "../../lib/api";
import { buildSheetForm } from "../../lib/bowlingSheetForm";
import { todayLocal } from "../../lib/dates";
import { uploadVideo } from "../../lib/resumableUpload";
import { useUploadGuard } from "../../lib/useUploadGuard";
import { reportUploadError } from "../../lib/telemetry";
import { DELETE_AFTER_ANALYSIS_LABEL, getDeleteAfterAnalysis } from "../../lib/videoRetention";
import { canRecordInApp, isRecorderTake, recorderUploadFields } from "../../lib/inAppRecorder";
import { getEmail } from "../../lib/identity";
import InAppRecorder from "../InAppRecorder";

interface Props {
  prompts: Prompt[];
  userId: string | null;
}

const iconFor = (prompt: Prompt): React.ReactNode => {
  if (prompt.id === "bowl-snap" || prompt.id === "game-snap") return <CircleDot className="w-5 h-5" />;
  if (prompt.id === "golf-snap") return <Flag className="w-5 h-5" />;
  if (prompt.id === "lift-upload") return <Dumbbell className="w-5 h-5" />;
  return <Trophy className="w-5 h-5" />;
};

const uploadErrorMessage = (err: unknown): string => {
  if (axios.isAxiosError(err)) {
    const detail = (err.response?.data as { error?: string } | undefined)?.error;
    if (detail) return `Upload failed: ${detail}`;
    if (err.response?.status) return `Upload failed with status ${err.response.status}`;
  }
  return "Upload failed";
};

const rowClass =
  "group flex items-center gap-3 glass rounded-2xl pl-3 pr-2.5 py-2.5 text-left transition-colors hover:bg-secondary/40";
const chipClass = "w-11 h-11 shrink-0 rounded-xl bg-accent/10 text-accent grid place-items-center";
const primaryAction =
  "shrink-0 w-11 h-11 rounded-xl grid place-items-center bg-accent text-accent-foreground shadow-sm transition-colors hover:bg-accent/90 cursor-pointer";
const secondaryAction =
  "shrink-0 w-11 h-11 rounded-xl grid place-items-center border border-input text-foreground/80 transition-colors hover:bg-secondary/60 cursor-pointer";

interface ActionRowProps {
  icon: React.ReactNode;
  title: string;
  pill?: string;
  status: string | null;
  error: string | null;
  busy: boolean;
  inputs: { id: string; label: string; icon: React.ReactNode; accept: string; capture?: "environment" | "user"; primary: boolean; onPress?: () => void }[];
  onFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const ActionRow: React.FC<ActionRowProps> = ({ icon, title, pill, status, error, busy, inputs, onFile }) => (
  <div className={rowClass}>
    <span className={chipClass}>{icon}</span>
    <span className="flex-1 min-w-0">
      <span className="block font-medium leading-tight">{status ?? title}</span>
      {pill && !status && (
        <span className="inline-block text-[11px] font-semibold px-2 py-0.5 mt-0.5 rounded-full bg-accent/10 text-accent">
          {pill}
        </span>
      )}
      {error && <span className="block text-xs text-destructive mt-0.5">{error}</span>}
    </span>
    {inputs.map((input) => (
      <Fragment key={input.id}>
        {input.onPress ? (
          <button
            type="button"
            data-testid={`${input.id}-in-app`}
            aria-label={input.label}
            title={input.label}
            disabled={busy}
            onClick={input.onPress}
            className={`${input.primary ? primaryAction : secondaryAction} ${busy ? "opacity-50 pointer-events-none" : ""}`}
          >
            {input.icon}
          </button>
        ) : (
          <label
            htmlFor={input.id}
            aria-label={input.label}
            title={input.label}
            className={`${input.primary ? primaryAction : secondaryAction} ${busy ? "opacity-50 pointer-events-none" : ""}`}
          >
            {input.icon}
          </label>
        )}
        <input
          id={input.id}
          data-testid={input.id}
          type="file"
          accept={input.accept}
          capture={input.capture}
          className="hidden"
          disabled={busy}
          onChange={onFile}
        />
      </Fragment>
    ))}
  </div>
);

const BowlSnapRow: React.FC<{ prompt: Extract<Prompt, { kind: "camera" }>; userId: string }> = ({ prompt, userId }) => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const sheet = await uploadBowlingSheet(
        buildSheetForm(file, { sheetType: prompt.sheetType, playedOn: todayLocal(), userId }),
      );
      navigate(`/bowling/scoresheet/${sheet.sheet_id}`);
    } catch (err) {
      setError(uploadErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const idBase = prompt.sheetType === "night" ? "home-bowl" : "home-game";
  const what = prompt.sheetType === "night" ? "the night recap screen" : "the game screen";
  return (
    <ActionRow
      icon={iconFor(prompt)}
      title={prompt.title}
      status={busy ? "Reading…" : null}
      error={error}
      busy={busy}
      onFile={onFile}
      inputs={[
        { id: `${idBase}-camera`, label: `Take a photo of ${what}`, icon: <Camera className="w-5 h-5" />, accept: "image/*", capture: "environment", primary: true },
        { id: `${idBase}-library`, label: `Upload a photo of ${what}`, icon: <FolderOpen className="w-5 h-5" />, accept: "image/*", primary: false },
      ]}
    />
  );
};

const ChallengeVideoRow: React.FC<{ prompt: Extract<Prompt, { kind: "video" }>; userId: string }> = ({ prompt, userId }) => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useUploadGuard(busy);
  const [inApp] = useState(canRecordInApp);
  const [recorderOpen, setRecorderOpen] = useState(false);

  const uploadFile = async (file: File) => {
    setBusy(true);
    setProgress(0);
    setError(null);
    try {
      const data = await uploadVideo(
        file,
        {
          competition_id: prompt.competitionId,
          lift_type: prompt.liftType,
          weight: "0",
          user_id: userId,
          delete_video_after_analysis: getDeleteAfterAnalysis(),
          ...recorderUploadFields(file),
        },
        setProgress,
        { compression: isRecorderTake(file) ? "off" : prompt.liftType === "Plank" ? "fast-only" : "auto" },
      );
      if (!data.attempt_id) throw new Error("Upload finished without an attempt id");
      localStorage.setItem("last_attempt_id", data.attempt_id);
      try {
        await triggerLiftingAnalysis(data.attempt_id);
      } catch (analyzeErr) {
        console.error("Auto-analyze failed:", analyzeErr);
      }
      navigate(`/lift/status/${data.attempt_id}?challenge=${prompt.competitionId}`);
    } catch (err) {
      reportUploadError("PromptList", file, err, { liftType: prompt.liftType, competitionId: prompt.competitionId });
      setError(uploadErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await uploadFile(file);
    } finally {
      e.target.value = "";
    }
  };

  const status = busy ? (progress < 100 ? `Uploading ${progress}%` : "Finishing up…") : null;
  const idBase = `home-challenge-${prompt.competitionId}`;
  const deleteAfter = getDeleteAfterAnalysis();
  return (
    <>
    <ActionRow
      icon={iconFor(prompt)}
      title={prompt.title}
      pill={prompt.pill}
      status={status}
      error={error}
      busy={busy}
      onFile={onFile}
      inputs={[
        { id: `${idBase}-record`, label: `Record your ${prompt.liftType.toLowerCase()}s now`, icon: <Video className="w-5 h-5" />, accept: "video/*", capture: "user", primary: true, onPress: inApp ? () => setRecorderOpen(true) : undefined },
        { id: `${idBase}-upload`, label: `Upload a ${prompt.liftType.toLowerCase()} video`, icon: <FolderOpen className="w-5 h-5" />, accept: "video/*", primary: false },
      ]}
    />
    {deleteAfter && (
      <p data-testid="delete-after-analysis-on" className="-mt-1 px-3 text-xs text-muted-foreground">
        {DELETE_AFTER_ANALYSIS_LABEL}: on. Only your score is kept.
      </p>
    )}
    {recorderOpen && (
      <InAppRecorder
        onCapture={(file) => {
          setRecorderOpen(false);
          void uploadFile(file);
        }}
        onClose={() => setRecorderOpen(false)}
        onUseCameraApp={() => {
          setRecorderOpen(false);
          document.getElementById(`${idBase}-record`)?.click();
        }}
      />
    )}
    </>
  );
};

const ClubRecordRow: React.FC<{ prompt: Extract<Prompt, { kind: "link" }>; recordTo: string }> = ({ prompt, recordTo }) => {
  const competitionId = prompt.id.replace(/^challenge:/, "");
  return (
    <div className="group flex items-center gap-3 glass rounded-2xl pr-2.5 text-left transition-colors hover:bg-secondary/40">
      <Link
        to={prompt.to}
        data-testid={`home-club-open-${competitionId}`}
        className="flex flex-1 min-w-0 items-center gap-3 self-stretch py-2.5 pl-3"
      >
        <span className={chipClass}>{iconFor(prompt)}</span>
        <span className="flex-1 min-w-0">
          <span className="block font-medium leading-tight truncate">{prompt.title}</span>
          {prompt.pill && (
            <span className="inline-block text-[11px] font-semibold px-2 py-0.5 mt-0.5 rounded-full bg-accent/10 text-accent">
              {prompt.pill}
            </span>
          )}
        </span>
      </Link>
      <Link
        to={recordTo}
        data-testid={`home-club-record-${competitionId}`}
        aria-label={`Record for ${prompt.title}`}
        title={`Record for ${prompt.title}`}
        className={primaryAction}
      >
        <Video className="w-5 h-5" />
      </Link>
    </div>
  );
};

const PromptList: React.FC<Props> = ({ prompts, userId }) => {
  const [recordInApp] = useState(() => canRecordInApp() && !!getEmail());
  return (
  <section aria-label="To-do" className="flex flex-col gap-2.5 text-left">
    <h2 className="text-xs uppercase tracking-widest text-muted-foreground text-center mb-1">
      Tonight's to-do
    </h2>
    {prompts.map((prompt) => {
      if (prompt.kind === "camera" && userId) return <BowlSnapRow key={prompt.id} prompt={prompt} userId={userId} />;
      if (prompt.kind === "video" && userId) return <ChallengeVideoRow key={prompt.id} prompt={prompt} userId={userId} />;
      if (prompt.kind === "link" && prompt.recordTo && recordInApp) {
        return <ClubRecordRow key={prompt.id} prompt={prompt} recordTo={prompt.recordTo} />;
      }
      const to = prompt.kind === "link" ? prompt.to : prompt.fallbackTo;
      const pill = prompt.kind === "camera" ? undefined : prompt.pill;
      return (
        <Link key={prompt.id} to={to} className={rowClass}>
          <span className={chipClass}>{iconFor(prompt)}</span>
          <span className="flex-1 min-w-0 font-medium truncate">{prompt.title}</span>
          {pill && (
            <span className="shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-accent/10 text-accent">
              {pill}
            </span>
          )}
          <span className={primaryAction}>
            {prompt.kind === "camera" ? <Camera className="w-5 h-5" /> : prompt.kind === "video" ? <Video className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
          </span>
        </Link>
      );
    })}
  </section>
  );
};

export default PromptList;
