import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example" }));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  uploadBowlingSheet: jest.fn(),
  triggerLiftingAnalysis: jest.fn(),
}));
jest.mock("../../lib/resumableUpload", () => ({ uploadVideo: jest.fn() }));
jest.mock("../../lib/telemetry", () => ({ reportUploadError: jest.fn() }));

const mockCanRecordInApp = jest.fn(() => false);
const recorded = new File(["frames"], "recording-20261204-090507.mp4", { type: "video/mp4" });
jest.mock("../../lib/inAppRecorder", () => ({
  canRecordInApp: () => mockCanRecordInApp(),
  isRecorderTake: (file: File) => file.name.startsWith("recording-"),
  recorderUploadFields: (file: File) => (file.name.startsWith("recording-") ? { video_rotation: 90 } : {}),
}));
jest.mock("../InAppRecorder", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");
  const Stub = ({ onCapture, onClose, onUseCameraApp }: { onCapture: (f: File) => void; onClose: () => void; onUseCameraApp: () => void }) => {
    useEffect(() => {
      const live = () => {};
      window.addEventListener("devicemotion", live);
      return () => window.removeEventListener("devicemotion", live);
    }, []);
    return (
      <div data-testid="in-app-recorder">
        <div data-testid="recorder-timer" />
        <button data-testid="stub-capture" onClick={() => onCapture(recorded)} />
        <button data-testid="stub-close" onClick={onClose} />
        <button data-testid="stub-camera-app" onClick={onUseCameraApp} />
      </div>
    );
  };
  return { __esModule: true, default: Stub };
});

import VideoCaptureInput from "../challenge/VideoCaptureInput";
import PromptList from "../home/PromptList";
import { buildPrompts } from "../../lib/prompts";
import * as resumable from "../../lib/resumableUpload";

const prompts = buildPrompts([{ id: "c1", title: "Situp challenge", categories: ["Situp"] }]);
const renderHome = () =>
  render(
    <MemoryRouter>
      <PromptList prompts={prompts} userId="u1" />
    </MemoryRouter>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockCanRecordInApp.mockReturnValue(false);
});

describe("Record now in a browser (unchanged)", () => {
  it("challenge form: a label for the capture input, no recorder button", () => {
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={jest.fn()} />);
    const label = screen.getByText(/record now/i).closest("label");
    expect(label).toHaveAttribute("for", "challenge-video-camera");
    expect(document.getElementById("challenge-video-camera")).toHaveAttribute("capture", "user");
    expect(screen.queryByTestId("record-in-app")).toBeNull();
    fireEvent.click(label!);
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("home row: a label for the capture input, no recorder button", () => {
    renderHome();
    const label = screen.getByLabelText("Record your situps now");
    expect(label.tagName).toBe("LABEL");
    expect(label).toHaveAttribute("for", "home-challenge-c1-record");
    expect(screen.getByTestId("home-challenge-c1-record")).toHaveAttribute("capture", "user");
    expect(screen.queryByTestId("home-challenge-c1-record-in-app")).toBeNull();
  });

  it("no readout and no motion listener anywhere: the recorder (which listens from open) never mounts", () => {
    const add = jest.spyOn(window, "addEventListener");
    try {
      render(<VideoCaptureInput selectedFileName={null} onFileSelect={jest.fn()} />);
      fireEvent.click(screen.getByText(/record now/i).closest("label")!);
      renderHome();
      fireEvent.click(screen.getByLabelText("Record your situps now"));
      expect(screen.queryByTestId("recorder-timer")).toBeNull();
      expect(add.mock.calls.filter(([type]) => type === "devicemotion")).toHaveLength(0);
    } finally {
      add.mockRestore();
    }
  });

  it("home row: a browser capture uploads exactly today's fields, with no video_rotation", async () => {
    (resumable.uploadVideo as jest.Mock).mockResolvedValue({ attempt_id: "a1", url: "u" });
    renderHome();
    const captured = new File(["mp4"], "VID_20261206.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByTestId("home-challenge-c1-record"), { target: { files: [captured] } });
    await waitFor(() => expect(resumable.uploadVideo).toHaveBeenCalledTimes(1));
    expect((resumable.uploadVideo as jest.Mock).mock.calls[0][1]).toEqual({
      competition_id: "c1",
      lift_type: "Situp",
      weight: "0",
      user_id: "u1",
      delete_video_after_analysis: false,
    });
  });
});

describe("Record now in the Android app", () => {
  beforeEach(() => mockCanRecordInApp.mockReturnValue(true));

  it("challenge form: opens the recorder and passes the take on as a camera capture", () => {
    const onFileSelect = jest.fn();
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={onFileSelect} />);
    expect(screen.getByText(/record now/i).closest("label")).toBeNull();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    fireEvent.click(screen.getByTestId("record-in-app"));
    expect(screen.getByTestId("in-app-recorder")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("stub-capture"));
    expect(onFileSelect).toHaveBeenCalledTimes(1);
    expect(onFileSelect).toHaveBeenCalledWith(recorded, "camera");
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("challenge form: 'use the camera app' falls back to the capture input", () => {
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={jest.fn()} />);
    const input = document.getElementById("challenge-video-camera") as HTMLInputElement;
    const click = jest.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByTestId("record-in-app"));
    fireEvent.click(screen.getByTestId("stub-camera-app"));
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("challenge form: the recorder button is disabled during an upload", () => {
    render(<VideoCaptureInput selectedFileName="x.mp4" onFileSelect={jest.fn()} disabled />);
    expect(screen.getByTestId("record-in-app")).toBeDisabled();
  });

  it("challenge form: 'Choose existing video' still uses the picker", () => {
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={jest.fn()} />);
    expect(screen.getByText(/choose existing video/i).closest("label")).toHaveAttribute("for", "challenge-video-upload");
  });

  it("home row: opens the recorder and uploads the take", async () => {
    (resumable.uploadVideo as jest.Mock).mockResolvedValue({ attempt_id: "a1", url: "u" });
    renderHome();
    fireEvent.click(screen.getByTestId("home-challenge-c1-record-in-app"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await waitFor(() => expect(resumable.uploadVideo).toHaveBeenCalledTimes(1));
    const [file, fields] = (resumable.uploadVideo as jest.Mock).mock.calls[0];
    expect(file).toBe(recorded);
    expect(fields.competition_id).toBe("c1");
    expect(fields.lift_type).toBe("Situp");
    expect(fields.user_id).toBe("u1");
    expect(fields.video_rotation).toBe(90);
    expect((resumable.uploadVideo as jest.Mock).mock.calls[0][3]).toEqual({ compression: "off" });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/lift/status/a1?challenge=c1"));
  });

  it("home row: a library pick still goes through the compressor", async () => {
    (resumable.uploadVideo as jest.Mock).mockResolvedValue({ attempt_id: "a1", url: "u" });
    renderHome();
    const picked = new File(["mp4"], "situps.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByTestId("home-challenge-c1-upload"), { target: { files: [picked] } });
    await waitFor(() => expect(resumable.uploadVideo).toHaveBeenCalledTimes(1));
    expect("video_rotation" in (resumable.uploadVideo as jest.Mock).mock.calls[0][1]).toBe(false);
    expect((resumable.uploadVideo as jest.Mock).mock.calls[0][3]).toEqual({ compression: "auto" });
  });

  it("home row: the library button is still a picker label", () => {
    renderHome();
    expect(screen.getByLabelText("Upload a situp video").tagName).toBe("LABEL");
  });
});
