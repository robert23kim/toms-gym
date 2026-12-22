import React, { useRef, useState } from "react";
import { Video, FolderOpen } from "lucide-react";
import InAppRecorder from "../InAppRecorder";
import { canRecordInApp } from "../../lib/inAppRecorder";

export type VideoSource = "camera" | "library";

interface Props {
  selectedFileName: string | null;
  onFileSelect: (file: File, source: VideoSource) => void;
  disabled?: boolean;
}

/**
 * Two-affordance video picker: "Record now" opens the phone camera directly
 * (capture attr — no external Camera app + file hunt); "Choose existing"
 * keeps the standard picker. Desktop degrades to a file dialog for both.
 * In the Android app "Record now" opens the in-app recorder instead, because the
 * phone's camera app ignores the front-camera request.
 */
const VideoCaptureInput: React.FC<Props> = ({ selectedFileName, onFileSelect, disabled = false }) => {
  const pick = (source: VideoSource) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onFileSelect(file, source);
  };
  const labelState = disabled ? "opacity-50 pointer-events-none" : "cursor-pointer";
  const [inApp] = useState(canRecordInApp);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recordClass = `${labelState} inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm`;
  return (
    <div className="border-2 border-dashed border-input rounded-lg p-4 text-center hover:border-primary/50 transition-colors">
      <input
        type="file"
        accept="video/*"
        capture="user"
        onChange={pick("camera")}
        disabled={disabled}
        className="hidden"
        id="challenge-video-camera"
        ref={cameraInputRef}
      />
      <input
        type="file"
        accept="video/*"
        onChange={pick("library")}
        disabled={disabled}
        className="hidden"
        id="challenge-video-upload"
      />
      <div className="flex gap-3 justify-center flex-wrap">
        {inApp ? (
          <button
            type="button"
            data-testid="record-in-app"
            disabled={disabled}
            onClick={() => setRecorderOpen(true)}
            className={recordClass}
          >
            <Video className="w-4 h-4" />
            Record now
          </button>
        ) : (
          <label htmlFor="challenge-video-camera" className={recordClass}>
            <Video className="w-4 h-4" />
            Record now
          </label>
        )}
        <label
          htmlFor="challenge-video-upload"
          className={`${labelState} inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-input text-sm`}
        >
          <FolderOpen className="w-4 h-4" />
          Choose existing video
        </label>
      </div>
      {selectedFileName && (
        <p className="text-sm text-muted-foreground mt-3">{selectedFileName}</p>
      )}
      {recorderOpen && (
        <InAppRecorder
          onCapture={(file) => {
            setRecorderOpen(false);
            onFileSelect(file, "camera");
          }}
          onClose={() => setRecorderOpen(false)}
          onUseCameraApp={() => {
            setRecorderOpen(false);
            cameraInputRef.current?.click();
          }}
        />
      )}
    </div>
  );
};

export default VideoCaptureInput;
