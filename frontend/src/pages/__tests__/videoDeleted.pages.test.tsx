import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import VideoPlayer from "../VideoPlayer";
import AnalysisStatus from "../AnalysisStatus";
import * as api from "../../lib/api";
import { CONSISTENCY_COMPETITION_ID, consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";

// The red apostrophe is its own span, so the accessible name splits; match the h1's text instead.
const h1Text = (text: string) => (_: string, el: Element | null) => el?.tagName === "H1" && el.textContent === text;

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", PROD_API_URL: "https://test-api.example" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), isAxiosError: () => false },
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  getChallengeLeaderboard: jest.fn(),
  getLiftingResult: jest.fn(),
  triggerLiftingAnalysis: jest.fn(),
  changeLiftType: jest.fn(),
}));
jest.mock("../../lib/share", () => ({ shareResult: jest.fn() }));

const ID = CONSISTENCY_COMPETITION_ID;
const OWNER = "b1";
const STALE_VIDEO = "https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/20261128_x.mp4";
const STALE_ANNOTATED = "https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/lifting/v1/annotated.mp4";

const result = (over: object = {}) => ({
  id: "lr-1",
  attempt_id: "v1",
  user_id: OWNER,
  competition_id: ID,
  processing_status: "completed",
  lift_type: "Pushup",
  lift_type_source: "auto",
  lift_type_confidence: 0.91,
  needs_lift_type: false,
  annotated_video_url: STALE_ANNOTATED,
  report: {
    lift_type: "pushup",
    total_reps: 12,
    overall_grade: "B",
    overall_score: 81,
    camera_view: "side",
    active_arm: "both",
    insights: [],
    rep_metrics: [
      {
        rep_number: 1,
        elbow_angle_range: [70, 160],
        tempo_ratio: 1,
        elbow_drift_pct: 0,
        body_sway_pct: 0,
        form_grade: "B",
        form_score: 81,
        metrics: [
          {
            key: "rom",
            label: "Range of motion",
            value: 81,
            unit: "%",
            target: ">= 70%",
            status: "pass",
            best_time_s: 1,
            worst_time_s: 2,
            clip_url: "https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/lifting/v1/clips/rom.mp4",
          },
        ],
      },
    ],
  },
  ...over,
});

const routeGets = (res: object, attempt: object = {}) => {
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(consistencyLeaderboard);
  (api.getLiftingResult as jest.Mock).mockResolvedValue(res);
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`))
      return Promise.resolve({
        data: {
          competition: { id: ID, name: "The 100 Club", start_date: "2026-01-01", end_date: "2099-12-27", auto_lift_type_enabled: true },
        },
      });
    if (url.includes("/attempts/v1"))
      return Promise.resolve({
        data: { id: "v1", lift_type: "Pushup", weight: 0, participant_name: "Ben", status: "completed", video_url: STALE_VIDEO, ...attempt },
      });
    if (url.includes("/lifting/result/v1")) return Promise.resolve({ data: res });
    return Promise.resolve({ data: { lifts: [] } });
  });
};

const viewer = (id: string | null) =>
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userId" ? id : null));

const openVideo = () =>
  render(
    <MemoryRouter initialEntries={[`/challenges/${ID}/participants/${OWNER}/video/v1`]}>
      <Routes>
        <Route path="/challenges/:id/participants/:participantId/video/:videoId" element={<VideoPlayer />} />
      </Routes>
    </MemoryRouter>,
  );

const openStatus = () =>
  render(
    <MemoryRouter initialEntries={[`/status/v1?challenge=${ID}`]}>
      <Routes>
        <Route path="/status/:attemptId" element={<AnalysisStatus kind="lifting" />} />
      </Routes>
    </MemoryRouter>,
  );

describe("VideoPlayer after the video was deleted", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    viewer(OWNER);
  });

  test("control: a kept video plays and offers re-analyse and Change", async () => {
    routeGets(result());
    const { container } = openVideo();
    expect(await screen.findByTestId("lift-type-line")).toBeInTheDocument();
    expect(container.querySelector("video")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Re-analyze" })).toBeInTheDocument();
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });

  test("deleted on the attempt: no player, no re-analyse, no Change, metrics kept", async () => {
    routeGets(result({ video_deleted: true }), { video_deleted: true });
    const { container } = openVideo();
    expect(await screen.findByTestId("video-deleted")).toHaveTextContent("Video deleted at your request");
    await screen.findByTestId("consistency-result");
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /Re-analyz/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Analyze Form" })).toBeNull();
    expect(screen.queryByTestId("lift-type-line")).toBeNull();
    expect(screen.getAllByText(/\b12\b/).length).toBeGreaterThan(0);
  });

  test("production shape (null URLs + video_deleted): deleted state, not 'No video available'", async () => {
    routeGets(result({ video_deleted: true, annotated_video_url: null }), { video_deleted: true, video_url: null });
    const { container } = openVideo();
    expect(await screen.findByTestId("video-deleted")).toBeInTheDocument();
    expect(screen.queryByText("No video available")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /Re-analyz/ })).toBeNull();
  });

  test("a flagged, analysed video that is not deleted yet tells the owner", async () => {
    routeGets(result({ delete_video_after_analysis: true, video_deleted: false }));
    openVideo();
    expect(await screen.findByTestId("video-delete-pending")).toHaveTextContent("hasn’t been deleted yet");
  });

  test("control: an unflagged, analysed video shows no pending-deletion notice", async () => {
    routeGets(result());
    openVideo();
    await screen.findByTestId("lift-type-line");
    expect(screen.queryByTestId("video-delete-pending")).toBeNull();
  });

  test("deleted flag on the lifting result alone is enough", async () => {
    routeGets(result({ video_deleted: true }));
    const { container } = openVideo();
    expect(await screen.findByTestId("video-deleted")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /Re-analyz/ })).toBeNull();
  });
});

describe("per-metric clips on a rep-by-rep lift", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    viewer(OWNER);
  });

  const squat = (over: object = {}) => {
    const base = result(over);
    return { ...base, lift_type: "Squat", report: { ...base.report, lift_type: "squat" } };
  };
  const CLIP = "lifting/v1/clips/rom.mp4";

  test("control: expanding a metric plays its clip", async () => {
    routeGets(squat(), { lift_type: "Squat" });
    const { container } = openVideo();
    const toggles = await screen.findAllByText("▶");
    fireEvent.click(toggles[0].closest("div")!);
    expect(Array.from(container.querySelectorAll("video")).some((v) => v.getAttribute("src")?.endsWith(CLIP))).toBe(true);
  });

  test("deleted: no metric clip toggles and no clip video", async () => {
    routeGets(squat({ video_deleted: true }), { lift_type: "Squat", video_deleted: true });
    const { container } = openVideo();
    await screen.findByTestId("video-deleted");
    await screen.findAllByText("Range of motion");
    expect(screen.queryAllByText("▶")).toHaveLength(0);
    expect(container.querySelector("video")).toBeNull();
  });
});

describe("AnalysisStatus and the delete-after-analysis flag", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    viewer(OWNER);
  });

  test("a flagged attempt still processing says the video will be deleted", async () => {
    routeGets(result({ processing_status: "processing", report: null, delete_video_after_analysis: true }));
    openStatus();
    expect(await screen.findByTestId("video-delete-pending")).toHaveTextContent(
      "Your video will be deleted when analysis finishes.",
    );
  });

  test("an unflagged attempt still processing says nothing about deletion", async () => {
    routeGets(result({ processing_status: "processing", report: null, delete_video_after_analysis: false }));
    openStatus();
    await screen.findByText(h1Text("We’re counting."));
    expect(screen.queryByTestId("video-delete-pending")).toBeNull();
  });

  test("a completed, deleted attempt shows the deleted state and no Change", async () => {
    routeGets(result({ video_deleted: true, delete_video_after_analysis: true, annotated_video_url: null }));
    openStatus();
    expect(await screen.findByTestId("video-deleted")).toBeInTheDocument();
    expect(screen.queryByTestId("lift-type-line")).toBeNull();
    expect(screen.queryByTestId("video-delete-pending")).toBeNull();
  });

  test("a completed, flagged attempt whose video is not deleted yet says so", async () => {
    routeGets(result({ delete_video_after_analysis: true, video_deleted: false }));
    openStatus();
    expect(await screen.findByTestId("video-delete-pending")).toHaveTextContent("hasn’t been deleted yet");
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });

  test("a completed, flagged attempt waiting on a lift type says deletion waits for the pick", async () => {
    routeGets(result({ delete_video_after_analysis: true, video_deleted: false, needs_lift_type: true }));
    openStatus();
    expect(await screen.findByTestId("video-delete-pending")).toHaveTextContent("once you pick a lift type");
  });

  test("control: a completed, kept attempt offers Change and no deleted state", async () => {
    routeGets(result());
    openStatus();
    expect(await screen.findByTestId("lift-type-line")).toBeInTheDocument();
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });
});
