import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Index from "../Index";
import * as api from "../../lib/api";
import { consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";

// The red apostrophe is its own span, so the accessible name splits; match the h1's text instead.
const h1Text = (text: string) => (_: string, el: Element | null) => el?.tagName === "H1" && el.textContent === text;

jest.mock("../../config", () => ({ API_URL: "https://test-api.example" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../components/StreakCard", () => ({
  __esModule: true,
  default: () => <div>streak-card</div>,
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  getCompetitions: jest.fn(),
  getChallengeLeaderboard: jest.fn(),
  uploadBowlingSheet: jest.fn(),
}));

const club = {
  id: "club-100",
  title: "The 100 Club",
  status: "ongoing",
  categories: ["Situp", "Pushup", "Squat", "Plank", "Men", "Women"],
  mode: "consistency",
};
const plank = { id: "c1", title: "Summer Plank Challenge", status: "ongoing", categories: ["Plank"] };

const renderHome = () =>
  render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>,
  );

describe("Index with The 100 Club open", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.getCompetitions as jest.Mock).mockResolvedValue([club, plank]);
    (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(consistencyLeaderboard);
  });
  afterEach(() => (localStorage.getItem as jest.Mock).mockReset());

  it("gives a saved user a progress pill on a link to the challenge page", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    renderHome();
    await waitFor(() => expect(screen.getByText("42 / 150 · 4 days left")).toBeInTheDocument());
    expect(screen.getByText("The 100 Club").closest("a")).toHaveAttribute("href", "/challenges/club-100");
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(1);
    expect(api.getChallengeLeaderboard).toHaveBeenCalledWith("club-100");
  });

  it("gives anonymous visitors the plain link row and fetches no board", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue(null);
    renderHome();
    await waitFor(() => expect(screen.getByText("The 100 Club")).toBeInTheDocument());
    expect(screen.getByText("The 100 Club").closest("a")).toHaveAttribute("href", "/challenges/club-100");
    expect(screen.queryByText(/days left/)).toBeNull();
    expect(api.getChallengeLeaderboard).not.toHaveBeenCalled();
  });

  it("keeps the plain row when the board fetch fails", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    (api.getChallengeLeaderboard as jest.Mock).mockRejectedValue(new Error("down"));
    renderHome();
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalled());
    expect(screen.getByText("The 100 Club").closest("a")).toHaveAttribute("href", "/challenges/club-100");
    expect(screen.queryByText(/days left/)).toBeNull();
  });
});

describe("Index club headline", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.getCompetitions as jest.Mock).mockResolvedValue([club, plank]);
    (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(consistencyLeaderboard);
  });
  afterEach(() => (localStorage.getItem as jest.Mock).mockReset());

  const metBoard = {
    ...consistencyLeaderboard,
    rows: consistencyLeaderboard.rows.map((r) => (r.user_id === "a1" ? { ...r, this_week: { ...r.this_week!, lifts: 160, met: true } } : r)),
  };

  it("tells a returning viewer how short they are, above the to-do list", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    renderHome();
    const h1 = await screen.findByText(h1Text("You’re 108 short."));
    expect(h1).toHaveClass("font-display");
    expect(h1.querySelector(".text-mark")?.textContent).toBe("’");
    expect(screen.getByTestId("club-headline-detail")).toHaveTextContent("42 of 150 · 4 days left");
    expect(h1.closest(".flex.flex-col.gap-6")).toContainElement(screen.getByText("The 100 Club"));
  });

  it("says the week is theirs once the quota is met", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(metBoard);
    renderHome();
    expect(await screen.findByText(h1Text("Week 3’s yours."))).toBeInTheDocument();
    expect(screen.getByTestId("club-headline-detail")).toHaveTextContent("160 of 150 · bar’s at 175 on Monday");
  });

  it("shows no headline signed out, without a row, or when the board fails", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue(null);
    const { unmount } = renderHome();
    await screen.findByText("The 100 Club");
    expect(screen.queryByTestId("club-headline")).toBeNull();
    unmount();

    (localStorage.getItem as jest.Mock).mockReturnValue("stranger");
    const second = renderHome();
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalled());
    await screen.findByText("The 100 Club");
    expect(screen.queryByTestId("club-headline")).toBeNull();
    second.unmount();

    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    (api.getChallengeLeaderboard as jest.Mock).mockRejectedValue(new Error("down"));
    renderHome();
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("club-headline")).toBeNull();
  });

  it("takes the first club in competition order even when a later board answers first", async () => {
    const second = { ...club, id: "club-200", title: "The 200 Club" };
    (api.getCompetitions as jest.Mock).mockResolvedValue([club, second]);
    let releaseFirst: (b: typeof consistencyLeaderboard) => void = () => {};
    (api.getChallengeLeaderboard as jest.Mock).mockImplementation((id: string) =>
      id === "club-100" ? new Promise((resolve) => { releaseFirst = resolve; }) : Promise.resolve(metBoard),
    );
    (localStorage.getItem as jest.Mock).mockReturnValue("a1");
    renderHome();
    expect(await screen.findByText(h1Text("Week 3’s yours."))).toBeInTheDocument();
    releaseFirst(consistencyLeaderboard);
    expect(await screen.findByText(h1Text("You’re 108 short."))).toBeInTheDocument();
  });
});
