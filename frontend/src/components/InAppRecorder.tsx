import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, X } from "lucide-react";
import {
  type CameraFacing,
  type Gravity,
  MAX_RECORDING_MS,
  RECORDER_VIDEO_BITRATE,
  markRecorderTake,
  medianGravity,
  pickRecorderMimeType,
  recordingFileName,
  rotationFromGravity,
} from "../lib/inAppRecorder";

type Facing = CameraFacing;
type Phase = "starting" | "ready" | "recording" | "error";

interface Props {
  onCapture: (file: File) => void;
  onClose: () => void;
  onUseCameraApp: () => void;
}

interface WakeLockHandle {
  release: () => Promise<void>;
}
type WakeLockNavigator = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockHandle> } };

const stopTracks = (stream: MediaStream | null): void => {
  stream?.getTracks().forEach((track) => track.stop());
};

const clock = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const cameraErrorMessage = (err: unknown): string =>
  err instanceof Error && (err.name === "NotAllowedError" || err.name === "SecurityError")
    ? "Camera access is off for Tom's Gym. Allow it in your phone's settings, or use the camera app."
    : "Couldn't start the camera here. You can use the camera app instead.";

/** Full-screen recorder for the Android app: front camera by default, MP4 out, no audio. */
const InAppRecorder: React.FC<Props> = ({ onCapture, onClose, onUseCameraApp }) => {
  const [facing, setFacing] = useState<Facing>("user");
  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const discardRef = useRef(false);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeRef = useRef<WakeLockHandle | null>(null);
  const gravityRef = useRef<Gravity[]>([]);
  const motionRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);

  const clearTimers = (): void => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (capRef.current) clearTimeout(capRef.current);
    tickRef.current = null;
    capRef.current = null;
  };

  const releaseWake = (): void => {
    void wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  };

  const stopMotion = (): void => {
    if (motionRef.current) window.removeEventListener("devicemotion", motionRef.current);
    motionRef.current = null;
  };

  const startMotion = (): void => {
    stopMotion();
    gravityRef.current = [];
    const onMotion = (e: DeviceMotionEvent): void => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      gravityRef.current.push({ x: g.x, y: g.y, z: g.z });
    };
    motionRef.current = onMotion;
    window.addEventListener("devicemotion", onMotion);
  };

  useEffect(() => {
    let cancelled = false;
    setPhase("starting");
    setError(null);
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stopTracks(stream);
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setPhase("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(cameraErrorMessage(err));
        setPhase("error");
      });
    return () => {
      cancelled = true;
      stopTracks(streamRef.current);
      streamRef.current = null;
    };
  }, [facing]);

  const stopRecording = useCallback((): void => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  useEffect(() => {
    discardRef.current = false;
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") stopRecording();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      discardRef.current = true;
      stopRecording();
      clearTimers();
      releaseWake();
      stopMotion();
    };
  }, [stopRecording]);

  const startRecording = (): void => {
    const stream = streamRef.current;
    const mimeType = pickRecorderMimeType();
    if (!stream || !mimeType) {
      setError("This phone can't record here. You can use the camera app instead.");
      setPhase("error");
      return;
    }
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: RECORDER_VIDEO_BITRATE });
    recorder.ondataavailable = (e: BlobEvent): void => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = (): void => {
      clearTimers();
      releaseWake();
      stopMotion();
      stopTracks(streamRef.current);
      streamRef.current = null;
      if (discardRef.current || chunksRef.current.length === 0) return;
      const gravity = medianGravity(gravityRef.current);
      const rotation = gravity ? rotationFromGravity(gravity, facing, window.screen.orientation?.angle ?? 0) : null;
      onCapture(markRecorderTake(new File(chunksRef.current, recordingFileName(new Date()), { type: "video/mp4" }), rotation));
    };
    recorderRef.current = recorder;
    startMotion();
    recorder.start(1000);
    const startedAt = Date.now();
    setElapsedMs(0);
    tickRef.current = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
    capRef.current = setTimeout(stopRecording, MAX_RECORDING_MS);
    void (navigator as WakeLockNavigator).wakeLock
      ?.request("screen")
      .then((lock) => {
        wakeRef.current = lock;
      })
      .catch(() => {});
    setPhase("recording");
  };

  const cancel = (): void => {
    discardRef.current = true;
    stopRecording();
    onClose();
  };

  return createPortal(
    <div data-testid="in-app-recorder" role="dialog" aria-label="Record a video" className="fixed inset-0 z-[100] bg-black text-white flex flex-col">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`flex-1 min-h-0 w-full object-contain ${facing === "user" ? "-scale-x-100" : ""}`}
      />
      <div className="absolute top-0 inset-x-0 flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" data-testid="recorder-cancel" aria-label="Close the recorder" onClick={cancel} className="w-11 h-11 grid place-items-center rounded-full bg-black/50">
          <X className="w-6 h-6" />
        </button>
        {phase === "recording" && (
          <span data-testid="recorder-clock" className="px-3 py-1 rounded-full bg-red-600 text-sm font-semibold tabular-nums">
            {clock(elapsedMs)}
          </span>
        )}
        <button
          type="button"
          data-testid="recorder-flip"
          aria-label="Switch camera"
          disabled={phase !== "ready"}
          onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}
          className="w-11 h-11 grid place-items-center rounded-full bg-black/50 disabled:opacity-40"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
      </div>
      <div className="p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3 bg-black">
        {phase === "error" ? (
          <>
            <p data-testid="recorder-error" className="text-sm text-center">{error}</p>
            <button type="button" data-testid="recorder-use-camera-app" onClick={onUseCameraApp} className="px-4 py-2 rounded-lg bg-white text-black text-sm font-medium">
              Use the camera app
            </button>
          </>
        ) : phase === "recording" ? (
          <button type="button" data-testid="recorder-stop" aria-label="Stop and upload" onClick={stopRecording} className="w-16 h-16 rounded-full border-4 border-white grid place-items-center">
            <span className="w-6 h-6 rounded-sm bg-red-600" />
          </button>
        ) : (
          <button
            type="button"
            data-testid="recorder-record"
            aria-label="Start recording"
            disabled={phase !== "ready"}
            onClick={startRecording}
            className="w-16 h-16 rounded-full border-4 border-white grid place-items-center disabled:opacity-40"
          >
            <span className="w-12 h-12 rounded-full bg-red-600" />
          </button>
        )}
        <p className="text-xs text-white/70">
          {phase === "recording" ? "Tap to stop. Your video uploads straight away." : phase === "error" ? "" : "Tap to start recording."}
        </p>
      </div>
    </div>,
    document.body,
  );
};

export default InAppRecorder;
