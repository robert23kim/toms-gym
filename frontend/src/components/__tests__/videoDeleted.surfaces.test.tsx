import React from "react";
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import AttemptHistory from "../challenge/AttemptHistory";
import LiftHistoryList from "../profile/LiftHistoryList";
import VideoGallery from "../VideoGallery";
import ChallengeVideos from "../../pages/ChallengeVideos";
import type { ChallengeLeaderboardRow } from "../../lib/types";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: "test" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../lib/api", () => ({
  getGolfAvatar: (name?: string | null, id?: string | number) => `avatar:${name || id || "x"}`,
}));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), delete: jest.fn() } }));

import LeaderboardRow from "../challenge/LeaderboardRow";
import YouRow from "../challenge/YouRow";

const STALE = "https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/x.mp4";

const attempt = (id: string, deleted: boolean | undefined) => ({
  attempt_id: id,
  competition_id: "comp1",
  competition_name: "Plank Challenge",
  lift_type: "plank",
  weight: 0,
  created_at: "2026-11-20T12:00:00Z",
  status: "completed",
  analysis_status: "completed",
  grade: null,
  total_reps: null,
  hold_s: 75,
  steadiness: null,
  ...(deleted === undefined ? {} : { video_deleted: deleted }),
});

const routeLifts = (lifts: object[]) =>
  (axios.get as jest.Mock).mockResolvedValue({ data: { lifts, total: lifts.length } });

const inRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("ChallengeDetail attempt history", () => {
  beforeEach(() => jest.clearAllMocks());

  test("a deleted attempt keeps its hold time and shows the deleted marker", async () => {
    routeLifts([attempt("a1", true), attempt("a2", false)]);
    inRouter(<AttemptHistory userId="u1" competitionId="comp1" metric="time" />);
    const rows = await screen.findAllByRole("link");
    expect(within(rows[0]).getByTestId("video-deleted")).toHaveTextContent("Video deleted");
    expect(rows[0]).toHaveTextContent("1:15");
    expect(within(rows[1]).queryByTestId("video-deleted")).toBeNull();
  });

  test("no marker when the field is absent", async () => {
    routeLifts([attempt("a1", undefined)]);
    inRouter(<AttemptHistory userId="u1" competitionId="comp1" metric="time" />);
    await screen.findAllByRole("link");
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });
});

describe("Profile lift history", () => {
  beforeEach(() => jest.clearAllMocks());

  test("a deleted lift keeps its payoff and shows the marker; a kept one does not", async () => {
    routeLifts([attempt("a1", true), attempt("a2", false)]);
    inRouter(<LiftHistoryList userId="u1" />);
    const rows = await screen.findAllByRole("link");
    expect(within(rows[0]).getByTestId("video-deleted")).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("1:15");
    expect(within(rows[1]).queryByTestId("video-deleted")).toBeNull();
  });
});

const galleryVideo = (id: string, deleted: boolean | undefined) => ({
  attempt_id: id,
  user_id: "u1",
  lift_type: "Plank",
  weight: 0,
  status: "completed",
  created_at: "2026-11-20T12:00:00Z",
  video_url: STALE,
  competition_id: "comp1",
  ...(deleted === undefined ? {} : { video_deleted: deleted }),
});

describe("VideoGallery", () => {
  test("a deleted video renders the deleted state instead of a thumbnail video", () => {
    const { container } = inRouter(<VideoGallery videos={[galleryVideo("a1", true)]} showDeleteButton={false} />);
    expect(screen.getByTestId("video-deleted")).toHaveTextContent("Video deleted at your request");
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("Plank - 0kg")).toBeInTheDocument();
  });

  test.each([false, undefined])("video_deleted=%p keeps the thumbnail video", (flag) => {
    const { container } = inRouter(<VideoGallery videos={[galleryVideo("a1", flag)]} showDeleteButton={false} />);
    expect(container.querySelector("video")).not.toBeNull();
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });
});

describe("ChallengeVideos", () => {
  test("keeps a deleted lift (null URL) in the gallery as the deleted state", async () => {
    (axios.get as jest.Mock).mockImplementation((url: string) =>
      url.endsWith("/lifts")
        ? Promise.resolve({
            data: {
              lifts: [
                { id: "a1", participant_id: "u1", lift_type: "Plank", weight: 0, status: "completed", video_url: null, video_deleted: true },
                { id: "a2", participant_id: "u1", lift_type: "Plank", weight: 0, status: "completed", video_url: STALE },
                { id: "a3", participant_id: "u1", lift_type: "Plank", weight: 0, status: "completed", video_url: null },
              ],
            },
          })
        : Promise.resolve({ data: { competition: { id: "c9", name: "Plank Challenge", lifttypes: ["Plank"] } } }),
    );
    const { container } = render(
      <MemoryRouter initialEntries={["/challenges/c9/videos"]}>
        <Routes>
          <Route path="/challenges/:id/videos" element={<ChallengeVideos />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("video-deleted")).toBeInTheDocument();
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(screen.getAllByText("Plank - 0kg")).toHaveLength(2);
  });
});

const boardRow = (over: Partial<ChallengeLeaderboardRow> = {}): ChallengeLeaderboardRow => ({
  rank: 1,
  user_id: "u1",
  name: "Jade",
  score: 75,
  best_by_lift: { Plank: 75 },
  form_score: null,
  steadiness: null,
  attempt_id: "a1",
  clip_url: STALE,
  thumbnail_url: null,
  date: "2026-11-20",
  weight_class: null,
  gender: null,
  attempt_count: 1,
  history: [],
  ...over,
});

describe("leaderboard rows", () => {
  test("a deleted best attempt shows the marker, no clip video, and links to the result", () => {
    const { container } = inRouter(
      <LeaderboardRow row={boardRow({ video_deleted: true })} metric="time" clipHref="/challenges/c/participants/u1/video/a1" />,
    );
    expect(screen.getByTestId("video-deleted")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByRole("link", { name: "View Jade’s result (video deleted)" })).toBeInTheDocument();
  });

  test("control: a kept clip still renders its video", () => {
    const { container } = inRouter(
      <LeaderboardRow row={boardRow()} metric="time" clipHref="/challenges/c/participants/u1/video/a1" />,
    );
    expect(container.querySelector("video")).not.toBeNull();
    expect(screen.queryByTestId("video-deleted")).toBeNull();
  });

  test("the You row follows the same rule", () => {
    const deleted = inRouter(
      <YouRow entered row={boardRow({ video_deleted: true })} metric="time" clipHref="/x" />,
    );
    expect(deleted.container.querySelector("video")).toBeNull();
    expect(screen.getByTestId("video-deleted")).toBeInTheDocument();
    deleted.unmount();
    const kept = inRouter(<YouRow entered row={boardRow()} metric="time" clipHref="/x" />);
    expect(kept.container.querySelector("video")).not.toBeNull();
  });
});
