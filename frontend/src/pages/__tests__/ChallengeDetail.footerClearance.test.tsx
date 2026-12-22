import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import ChallengeDetail from "../ChallengeDetail";
import * as api from "../../lib/api";
import { CONSISTENCY_COMPETITION_ID, consistencyLeaderboard, consistencyRules } from "../../__fixtures__/consistencyLeaderboard";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: "test" }));
// The prop is what this suite checks; Layout's own handling of it is pinned in LayoutFooter.test.tsx.
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children, phoneClearance }: { children: React.ReactNode; phoneClearance?: string }) => (
    <div data-testid="layout" data-clearance={phoneClearance ?? "default"}>{children}</div>
  ),
}));
jest.mock("../../lib/resumableUpload", () => ({ uploadVideo: jest.fn() }));
jest.mock("../../lib/telemetry", () => ({ reportUploadError: jest.fn() }));
jest.mock("../../components/ui/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), isAxiosError: () => false },
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  getChallengeLeaderboard: jest.fn(),
  getLiftingResult: jest.fn(),
  triggerLiftingAnalysis: jest.fn(),
  fetchChampions: jest.fn(),
}));

Element.prototype.scrollIntoView = jest.fn();

const ID = CONSISTENCY_COMPETITION_ID;
const LIFTS = ["Situp", "Pushup", "Squat", "Plank"];
const description = `100 lifts a week. - ${JSON.stringify({ lifttypes: LIFTS, weightclasses: [], gender: "", mode: "consistency", rules: consistencyRules })}`;
const competition = (end_date: string) => ({
  id: ID, name: "The 100 Club", start_date: "2026-01-01", end_date, description, lifttypes: LIFTS, mode: "consistency", rules: consistencyRules,
});

const setup = (end_date: string) => {
  (localStorage.getItem as jest.Mock).mockImplementation(() => null);
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(consistencyLeaderboard);
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition: competition(end_date) } });
    if (url.endsWith(`/competitions/${ID}/participants`)) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith(`/competitions/${ID}/lifts`)) return Promise.resolve({ data: { lifts: [] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  return render(
    <MemoryRouter initialEntries={[`/challenges/${ID}`]}>
      <Routes>
        <Route path="/challenges/:id" element={<ChallengeDetail />} />
      </Routes>
    </MemoryRouter>,
  );
};

describe("ChallengeDetail footer clearance on phones", () => {
  beforeEach(() => jest.clearAllMocks());

  it("asks Layout to clear the tab bar and the Record a set bar while uploads are open", async () => {
    setup("2099-12-27");
    await screen.findByTestId("mobile-upload-cta");
    expect(screen.getByTestId("layout")).toHaveAttribute("data-clearance", "tabs-and-cta");
  });

  it("clears only the tab bar on an ended board, which has no Record a set bar", async () => {
    setup("2020-12-27");
    await screen.findByTestId("consistency-hero");
    expect(screen.queryByTestId("mobile-upload-cta")).toBeNull();
    expect(screen.getByTestId("layout")).toHaveAttribute("data-clearance", "tabs");
  });
});
