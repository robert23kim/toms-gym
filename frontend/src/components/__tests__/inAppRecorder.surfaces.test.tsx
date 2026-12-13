import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: "test" }));
jest.mock("../Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../ui/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), isAxiosError: () => false },
}));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  uploadBowlingSheet: jest.fn(),
  triggerLiftingAnalysis: jest.fn(),
  getChallengeLeaderboard: jest.fn(),
  getLiftingResult: jest.fn(),
  fetchChampions: jest.fn(),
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
import * as api from "../../lib/api";
import axios from "axios";
import ChallengeDetail from "../../pages/ChallengeDetail";
import { CONSISTENCY_COMPETITION_ID, consistencyRules } from "../../__fixtures__/consistencyLeaderboard";
import { liveClubBoard } from "../../__fixtures__/liveClubBoard";

Element.prototype.scrollIntoView = jest.fn();

const CLUB_ID = CONSISTENCY_COMPETITION_ID;
const renderClubPage = (path = `/challenges/${CLUB_ID}`, email: string | null = "sam@example.com") => {
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userEmail" ? email : null));
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(liveClubBoard);
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
  (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${CLUB_ID}`)) {
      return Promise.resolve({
        data: {
          competition: {
            id: CLUB_ID,
            name: "The 100 Club",
            start_date: "2026-01-01",
            end_date: "2099-12-27",
            description: "100 lifts a week.",
            lifttypes: ["Situp", "Pushup", "Squat", "Plank"],
            mode: "consistency",
            rules: consistencyRules,
          },
          auto_lift_type_enabled: true,
        },
      });
    }
    if (url.endsWith("/participants")) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith("/lifts")) return Promise.resolve({ data: { lifts: [] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/challenges/:id" element={<ChallengeDetail />} />
      </Routes>
    </MemoryRouter>,
  );
};

const TODAY_STICKY_CLASS =
  "sm:hidden fixed inset-x-0 above-tab-bar z-40 px-4 pb-3 pt-8 bg-gradient-to-t from-background via-background to-transparent";
const TODAY_STICKY_BUTTON_CLASS =
  "flex w-full items-center justify-center gap-2 rounded-xl bg-[#2f7bf6] py-4 font-semibold text-white shadow-[0_8px_22px_-6px_rgba(47,123,246,.7)]";
const TODAY_HEADER_BUTTON_CLASS =
  "hidden sm:inline-flex flex-none items-center gap-2 rounded-lg bg-[#2f7bf6] px-4 py-2 font-medium text-white transition-colors hover:bg-blue-600 lg:gap-2.5 lg:rounded-xl lg:px-[22px] lg:py-3.5 lg:text-[15px] lg:shadow-[0_10px_26px_-6px_rgba(47,123,246,.7)]";

const ctaMarkup = () => {
  const sticky = screen.getByTestId("mobile-upload-cta");
  const header = screen
    .getAllByRole("button", { name: "Log this week's lifts" })
    .find((b) => !sticky.contains(b))!;
  return { sticky, header, html: `${header.outerHTML}|${sticky.outerHTML}` };
};

const expectTodaysCta = () => {
  const { sticky, header } = ctaMarkup();
  expect(sticky.className).toBe(TODAY_STICKY_CLASS);
  expect(sticky.children).toHaveLength(1);
  const button = sticky.children[0] as HTMLElement;
  expect(button.tagName).toBe("BUTTON");
  expect(button.className).toBe(TODAY_STICKY_BUTTON_CLASS);
  expect(button.textContent).toBe("Log this week's lifts");
  expect(button.querySelector("svg.lucide-upload")).not.toBeNull();
  expect(header.className).toBe(TODAY_HEADER_BUTTON_CLASS);
  expect(header.textContent).toBe("Log this week's lifts");
  for (const el of [sticky, header, ...Array.from(sticky.querySelectorAll("*"))]) {
    expect(el.getAttribute("data-mode")).toBeNull();
    expect(el.hasAttribute("disabled")).toBe(false);
  }
  expect(header.parentElement!.textContent).not.toMatch(/Record now|More options/);
  expect(sticky.textContent).not.toMatch(/Record now|More options|Try again|Uploading/);
  expect(screen.queryByTestId("upload-more-options")).toBeNull();
};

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

describe("Challenge page upload button in a browser (unchanged)", () => {
  it("is today's button, and tapping it opens the form, never the recorder", async () => {
    renderClubPage();
    await screen.findByTestId("mobile-upload-cta");
    expectTodaysCta();
    fireEvent.click(screen.getByTestId("mobile-upload-cta").querySelector("button")!);
    expect(await screen.findByText("Upload Your Lift")).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    expect(screen.queryByTestId("quick-record-email-hint")).toBeNull();
  });

  it("keeps today's markup while a form upload runs and after it fails", async () => {
    let fail: (e: unknown) => void = () => {};
    (resumable.uploadVideo as jest.Mock).mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    renderClubPage(`/challenges/${CLUB_ID}?upload=1`);
    const camera = (await screen.findByText("Lift Type")).closest("form")!.querySelector("#challenge-video-camera") as HTMLInputElement;
    await screen.findByTestId("mobile-upload-cta");
    const idle = ctaMarkup().html;
    fireEvent.change(camera, { target: { files: [new File(["x"], "clip.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(resumable.uploadVideo).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/keep this page open/)).toBeInTheDocument();
    expect(ctaMarkup().html).toBe(idle);
    expectTodaysCta();
    fail({ response: { data: { error: "network went away" } } });
    expect(await screen.findByText("network went away")).toBeInTheDocument();
    expect(ctaMarkup().html).toBe(idle);
    expectTodaysCta();
  });

  it("an athlete's week opens to its uploads for every viewer, and the CTA stays today's", async () => {
    renderClubPage();
    await screen.findByTestId("mobile-upload-cta");
    fireEvent.click(await screen.findByRole("button", { name: /athlete\.two.*weeks/ }));
    expect(await screen.findByTestId("week-uploads")).toBeInTheDocument();
    expectTodaysCta();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    expect(api.getLiftingResult).not.toHaveBeenCalled();
  });

  it("opens the form, never the recorder, from ?record=1", async () => {
    renderClubPage(`/challenges/${CLUB_ID}?record=1`);
    expect(await screen.findByText("Upload Your Lift")).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("with no stored email and the form open: no app hint and no page-level camera input", async () => {
    renderClubPage(`/challenges/${CLUB_ID}?upload=1`, null);
    expect(await screen.findByText("Upload Your Lift")).toBeInTheDocument();
    expect(screen.queryByTestId("quick-record-email-hint")).toBeNull();
    expect(screen.queryByTestId("challenge-quick-camera")).toBeNull();
    expect(document.querySelectorAll('input[capture="user"]')).toHaveLength(1);
    expectTodaysCta();
  });
});

describe("Home 100 Club row", () => {
  const clubPrompts = buildPrompts(
    [{ id: "club-100", title: "The 100 Club", categories: ["Situp", "Pushup", "Squat", "Plank"], mode: "consistency" }],
    { "club-100": "261.5 / 225 · 1 day left" },
  );
  const renderClubRow = (email: string | null) => {
    (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userEmail" ? email : null));
    return render(
      <MemoryRouter>
        <PromptList prompts={clubPrompts} userId="u1" />
      </MemoryRouter>,
    );
  };
  const todaysRow = () => {
    const link = screen.getByText("The 100 Club").closest("a")!;
    expect(link).toHaveAttribute("href", "/challenges/club-100");
    expect(link.querySelector("svg.lucide-arrow-right")).not.toBeNull();
    expect(link).toHaveTextContent("261.5 / 225 · 1 day left");
    expect(screen.queryByTestId("home-club-record-club-100")).toBeNull();
    expect(screen.queryByTestId("home-club-open-club-100")).toBeNull();
    expect(document.querySelector('a[href*="record=1"]')).toBeNull();
  };

  it("in a browser stays one link to the board, even with a stored email", () => {
    renderClubRow("sam@example.com");
    todaysRow();
  });

  it("in the app without a stored email stays one link to the board", () => {
    mockCanRecordInApp.mockReturnValue(true);
    renderClubRow(null);
    todaysRow();
  });

  it("in the app with a stored email: the body opens the board, the video button opens ?record=1", () => {
    mockCanRecordInApp.mockReturnValue(true);
    renderClubRow("sam@example.com");
    const open = screen.getByTestId("home-club-open-club-100");
    expect(open).toHaveAttribute("href", "/challenges/club-100");
    expect(open).toHaveTextContent("The 100 Club");
    expect(open).toHaveTextContent("261.5 / 225 · 1 day left");
    const record = screen.getByTestId("home-club-record-club-100");
    expect(record).toHaveAttribute("href", "/challenges/club-100?record=1");
    expect(record).toHaveAttribute("aria-label", "Record for The 100 Club");
    expect(screen.getByLabelText("Record for The 100 Club")).toBe(record);
    expect(open.contains(record)).toBe(false);
  });
});
