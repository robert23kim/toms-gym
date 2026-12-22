import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import VideoPlayer from "../VideoPlayer";
import * as api from "../../lib/api";
import * as share from "../../lib/share";
import type { ChallengeLeaderboard, ChallengeMetric } from "../../lib/types";
import { CONSISTENCY_COMPETITION_ID, consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";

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
}));
jest.mock("../../lib/share", () => ({ shareResult: jest.fn() }));

const ID = CONSISTENCY_COMPETITION_ID;

const clubBoard: ChallengeLeaderboard = {
  ...consistencyLeaderboard,
  rows: consistencyLeaderboard.rows.map((r) => ({ ...r, history: [{ score: r.score, date: "2026-11-02" }] })),
};

const mkRow = (rank: number, user_id: string, name: string, score: number, lift: string) => ({
  rank, user_id, name, score, best_by_lift: { [lift]: score }, form_score: null, steadiness: null,
  attempt_id: `${user_id}-best`, clip_url: null, thumbnail_url: null, date: "2026-08-28",
  weight_class: null, gender: null, attempt_count: 1, history: [{ score, date: "2026-08-01" }],
});

const legacyBoard = (metric: ChallengeMetric, lift: string, top: number, mine: number): ChallengeLeaderboard => ({
  competition_id: ID, metric, lift_types: [lift], momentum: { joined: 2, uploaded_today: 0 },
  rows: [mkRow(1, "riley", "Riley", top, lift), mkRow(2, "casey", "Casey", mine, lift)],
});

const rep = (form_score: number, i: number) => ({
  rep_number: i + 1, elbow_angle_range: [60, 150], tempo_ratio: 1, elbow_drift_pct: 0, body_sway_pct: 0,
  form_grade: form_score >= 70 ? "B" : "D", form_score,
  metrics: [{ key: "rom", label: "Range of motion", value: form_score, unit: "%", target: ">= 70%", status: form_score >= 70 ? "pass" : "fail" }],
});

const result = (report: Record<string, unknown>) => ({
  id: "lr-1", attempt_id: "v1", processing_status: "completed",
  report: { overall_score: 62, camera_view: "side", active_arm: "both", insights: [], rep_metrics: [], ...report },
});

async function shareFrom({
  board, report, liftType, weight, participant, ready,
}: {
  board: ChallengeLeaderboard;
  report: Record<string, unknown>;
  liftType: string;
  weight: number;
  participant: string;
  ready: () => Promise<HTMLElement>;
}) {
  (share.shareResult as jest.Mock).mockResolvedValue({ url: "https://s/x", method: "share" });
  (localStorage.getItem as jest.Mock).mockImplementation((key: string) => (key === "userId" ? participant : null));
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  (api.getLiftingResult as jest.Mock).mockResolvedValue(result(report));
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`))
      return Promise.resolve({ data: { competition: { id: ID, name: "The 100 Club", start_date: "2026-01-01", end_date: "2099-12-27" } } });
    if (url.includes("/attempts/v1"))
      return Promise.resolve({ data: { id: "v1", lift_type: liftType, weight, participant_name: "Casey", status: "completed" } });
    return Promise.resolve({ data: { lifts: [] } });
  });
  render(
    <MemoryRouter initialEntries={[`/challenges/${ID}/participants/${participant}/video/v1`]}>
      <Routes>
        <Route path="/challenges/:id/participants/:participantId/video/:videoId" element={<VideoPlayer />} />
      </Routes>
    </MemoryRouter>,
  );
  await ready();
  fireEvent.click(screen.getByTitle("Copy short link to share"));
  await waitFor(() => expect(share.shareResult).toHaveBeenCalled());
  return (share.shareResult as jest.Mock).mock.calls.at(-1)[0];
}

beforeEach(() => jest.clearAllMocks());

it("puts the club count and the clean-of-total line on the card", async () => {
  const card = await shareFrom({
    board: clubBoard, participant: "b1", liftType: "Situp", weight: 0,
    report: { lift_type: "Situp", total_reps: 4, overall_grade: "C", rep_metrics: [90, 80, 40, 30].map(rep) },
    ready: () => screen.findByTestId("consistency-result"),
  });
  expect(card).toMatchObject({ ogTitle: "Casey’s Situp", ogStat: "That’s 4 reps.", ogDescription: "Grade C · 2 clean of 4" });
});

it("counts a club squat's reps even when it carries a weight", async () => {
  const card = await shareFrom({
    board: clubBoard, participant: "b1", liftType: "Squat", weight: 135,
    report: { lift_type: "Squat", total_reps: 24, overall_grade: "B" },
    ready: () => screen.findByTestId("consistency-result"),
  });
  expect(card).toMatchObject({ ogStat: "That’s 24 reps.", ogDescription: "Grade B" });
});

it("puts a plank's seconds on the card", async () => {
  const card = await shareFrom({
    board: legacyBoard("time", "Plank", 150, 100), participant: "casey", liftType: "Plank", weight: 0,
    report: { lift_type: "Plank", total_in_plank_s: 120.5, overall_grade: "B" },
    ready: () => screen.findByText(/to pass Riley/),
  });
  expect(card).toMatchObject({ ogStat: "That’s 120.5s.", ogDescription: "Grade B" });
});

it("puts a plank's seconds on the card from a board that does not time it", async () => {
  const card = await shareFrom({
    board: legacyBoard("weight", "Squat", 315, 200), participant: "casey", liftType: "Plank", weight: 0,
    report: { lift_type: "Plank", total_in_plank_s: 41.5, overall_grade: "A" },
    ready: () => screen.findByText(/to pass Riley/),
  });
  expect(card).toMatchObject({ ogStat: "That’s 41.5s.", ogDescription: "Grade A" });
});

it("puts a weighted lift's weight on the card with its reps and grade", async () => {
  const card = await shareFrom({
    board: legacyBoard("weight", "Squat", 315, 200), participant: "casey", liftType: "Squat", weight: 225,
    report: { lift_type: "Squat", total_reps: 3, overall_grade: "B" },
    ready: () => screen.findByText(/to pass Riley/),
  });
  expect(card).toMatchObject({ ogStat: "That’s 225 lbs.", ogDescription: "3 reps · Grade B" });
});

it("keeps today's card for a zero count", async () => {
  const card = await shareFrom({
    board: legacyBoard("reps", "Pushup", 39, 35), participant: "casey", liftType: "Pushup", weight: 0,
    report: { lift_type: "Pushup", total_reps: 0, overall_grade: "D" },
    ready: () => screen.findByText(/to pass Riley/),
  });
  expect(card).toMatchObject({ ogStat: "D", ogDescription: "0 reps" });
});

it("keeps today's card for a club squat of zero reps that carries a weight", async () => {
  const card = await shareFrom({
    board: clubBoard, participant: "b1", liftType: "Squat", weight: 135,
    report: { lift_type: "Squat", total_reps: 0, overall_grade: "F" },
    ready: () => screen.findByTestId("consistency-result"),
  });
  expect(card).toMatchObject({ ogStat: "F", ogDescription: "0 reps · 135 lbs" });
});

it("keeps today's card for a plank under a twentieth of a second", async () => {
  const card = await shareFrom({
    board: legacyBoard("time", "Plank", 150, 100), participant: "casey", liftType: "Plank", weight: 0,
    report: { lift_type: "Plank", total_in_plank_s: 0.04, overall_grade: "D" },
    ready: () => screen.findByText(/to pass Riley/),
  });
  expect(card).toMatchObject({ ogStat: "D", ogDescription: "Graded on Tom’s Gym" });
});
