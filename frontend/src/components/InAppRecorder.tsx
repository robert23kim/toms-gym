import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, X } from "lucide-react";
import {
  type CameraFacing,
  type Gravity,
  MAX_RECORDING_MS,
  RECORDER_VIDEO_BITRATE,
  type ReadoutLayout,
  type ReadoutTurn,
  TURN_HOLD_MS,
  markRecorderTake,
  medianGravity,
  pickRecorderMimeType,
  readoutClock,
  readoutFit,
  readoutLines,
  readoutRun,
  readoutTurn,
  recordingFileName,
  rotationFromGravity,
} from "../lib/inAppRecorder";

type Facing = CameraFacing;
type Phase = "starting" | "ready" | "recording" | "error";

export interface RecorderContext {
  title: string;
  lift: string;
  note?: string;
}

interface Props {
  onCapture: (file: File) => void;
  onClose: () => void;
  onUseCameraApp: () => void;
  context?: RecorderContext;
}

interface WakeLockHandle {
  release: () => Promise<void>;
}
type WakeLockNavigator = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockHandle> } };
type TimerStyle = React.CSSProperties & Record<`--${string}`, string | number>;

const LANDSCAPE_QUERY = "(orientation: landscape)";
const TURN_CSS: Record<ReadoutTurn, string> = { 0: "0deg", 90: "90deg", 180: "180deg", 270: "-90deg" };

const stopTracks = (stream: MediaStream | null): void => {
  stream?.getTracks().forEach((track) => track.stop());
};

const cameraErrorMessage = (err: unknown): string =>
  err instanceof Error && (err.name === "NotAllowedError" || err.name === "SecurityError")
    ? "Camera access is off for Tom's Gym. Allow it in your phone's settings, or use the camera app."
    : "Couldn't start the camera here. You can use the camera app instead.";

const landscapeQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === "function" ? window.matchMedia(LANDSCAPE_QUERY) : null;

/** Turn of the readout from a live gravity listener that runs while the recorder is open; a new turn must hold for TURN_HOLD_MS. */
const useReadoutTurn = (): ReadoutTurn => {
  const [turn, setTurn] = useState<ReadoutTurn>(0);
  useEffect(() => {
    let current: ReadoutTurn = 0;
    let pending: { turn: ReadoutTurn; timer: ReturnType<typeof setTimeout> } | null = null;
    const cancel = (): void => {
      if (pending) clearTimeout(pending.timer);
      pending = null;
    };
    const onLiveMotion = (e: DeviceMotionEvent): void => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      const next = readoutTurn({ x: g.x, y: g.y, z: g.z });
      if (next === null || next === current) {
        cancel();
        return;
      }
      if (pending?.turn === next) return;
      cancel();
      pending = {
        turn: next,
        timer: setTimeout(() => {
          pending = null;
          current = next;
          setTurn(next);
        }, TURN_HOLD_MS),
      };
    };
    window.addEventListener("devicemotion", onLiveMotion);
    return () => {
      window.removeEventListener("devicemotion", onLiveMotion);
      cancel();
    };
  }, []);
  return turn;
};

const useLandscapeUI = (): boolean => {
  const [landscape, setLandscape] = useState(() => landscapeQuery()?.matches ?? false);
  useEffect(() => {
    const query = landscapeQuery();
    if (!query) return;
    const onChange = (): void => setLandscape(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return landscape;
};

/** Full-screen recorder for the Android app: front camera by default, MP4 out, no audio. */
const InAppRecorder: React.FC<Props> = ({ onCapture, onClose, onUseCameraApp, context }) => {
  const [facing, setFacing] = useState<Facing>("user");
  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const gravityTurn = useReadoutTurn();
  const landscape = useLandscapeUI();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const discardRef = useRef(false);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeRef = useRef<WakeLockHandle | null>(null);
  const gravityRef = useRef<Gravity[]>([]);
  const motionRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);
  const [areaSize, setAreaSize] = useState({ w: 0, h: 0 });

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

  useEffect(() => {
    const area = areaRef.current;
    if (!area || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setAreaSize({ w: area.clientWidth, h: area.clientHeight }));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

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

  const turn: ReadoutTurn = landscape ? 0 : gravityTurn;
  const layout: ReadoutLayout = landscape ? "land" : turn === 90 || turn === 270 ? "line" : "stack";
  const clockText = readoutClock(phase === "recording" ? elapsedMs : 0);
  const lines = readoutLines(phase === "recording" ? elapsedMs : 0);
  const timerStyle: TimerStyle = { "--turn": TURN_CSS[turn], "--run": readoutRun(clockText) };

  useLayoutEffect(() => {
    const el = timerRef.current;
    if (!el) return;
    const fit = readoutFit(layout, areaSize, { w: el.offsetWidth, h: el.offsetHeight });
    el.style.setProperty("--fit", String(fit));
  }, [layout, turn, clockText, areaSize, phase]);

  const closeButton = (
    <button type="button" data-testid="recorder-cancel" aria-label="Close the recorder" onClick={cancel} className="w-11 h-11 grid place-items-center rounded-full bg-black/50">
      <X className="w-6 h-6" />
    </button>
  );
  const flipButton = (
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
  );
  const mainControls =
    phase === "error" ? (
      <>
        <p data-testid="recorder-error" className="text-sm text-center">{error}</p>
        <button type="button" data-testid="recorder-use-camera-app" onClick={onUseCameraApp} className="px-4 py-2 rounded-lg bg-white text-black text-sm font-medium">
          Use the camera app
        </button>
      </>
    ) : (
      <>
        {phase === "recording" ? (
          <button type="button" data-testid="recorder-stop" aria-label="Stop and upload" onClick={stopRecording} className="w-16 h-16 shrink-0 rounded-full border-4 border-white grid place-items-center">
            <span className="w-6 h-6 rounded-sm bg-red-600" />
          </button>
        ) : (
          <button
            type="button"
            data-testid="recorder-record"
            aria-label="Start recording"
            disabled={phase !== "ready"}
            onClick={startRecording}
            className="w-16 h-16 shrink-0 rounded-full border-4 border-white grid place-items-center disabled:opacity-40"
          >
            <span className="w-12 h-12 rounded-full bg-red-600" />
          </button>
        )}
        <p className={`text-white/70 text-center ${landscape ? "text-[11px] leading-[14px] max-w-[96px]" : "text-xs"}`}>
          {phase === "recording" ? "Tap to stop. Your video uploads straight away." : "Tap to start recording."}
        </p>
      </>
    );

  return createPortal(
    <div
      data-testid="in-app-recorder"
      role="dialog"
      aria-label="Record a video"
      data-orientation={landscape ? "landscape" : "portrait"}
      className="recorder z-[100] bg-black text-white"
    >
      <div ref={areaRef} className="recorder-video">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`absolute inset-0 w-full h-full object-contain ${facing === "user" ? "-scale-x-100" : ""}`}
        />
        {phase !== "error" && (
          <div
            ref={timerRef}
            data-testid="recorder-timer"
            data-phase={phase === "recording" ? "recording" : "ready"}
            data-turn={turn}
            data-layout={layout}
            aria-hidden="true"
            className="recorder-timer"
            style={timerStyle}
          >
            <i className="dot" />
            {layout === "stack" ? (
              <>
                <span className="ln">{lines[0]}</span>
                <span className="ln">{lines[1]}</span>
              </>
            ) : (
              <span className="ln">{clockText}</span>
            )}
          </div>
        )}
        <span data-testid="recorder-clock" role="timer" className="sr-only">
          {clockText}
        </span>
        {context && (phase === "starting" || phase === "ready") && (
          <p data-testid="recorder-context" className="recorder-context">
            {context.title} <span>· {context.lift}</span>
            {context.note && (
              <>
                <br />
                <span>{context.note}</span>
              </>
            )}
          </p>
        )}
        {landscape && phase === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6">{mainControls}</div>
        )}
      </div>
      {landscape ? (
        <div data-testid="recorder-controls" className="recorder-controls flex flex-col items-center bg-black">
          {closeButton}
          {phase !== "error" && <div className="flex flex-col items-center gap-2">{mainControls}</div>}
          {flipButton}
        </div>
      ) : (
        <>
          <div className="absolute top-0 inset-x-0 z-[3] flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
            {closeButton}
            {flipButton}
          </div>
          <div data-testid="recorder-controls" className="recorder-controls p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3 bg-black">
            {mainControls}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
};

export default InAppRecorder;
