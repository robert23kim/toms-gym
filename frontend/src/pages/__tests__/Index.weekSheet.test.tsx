import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import Index from "../Index";
import * as api from "../../lib/api";
import type { ChallengeLeaderboard } from "../../lib/types";
import { AVERY_ID, JORDAN_ID, MONDAY_CLUB_ID, MORGAN_ID, mondayBoard } from "../../__fixtures__/mondaySheetBoard";

jest.mock("../../config", () => ({
  API_URL: "https://test-api.example",
  PUBLIC_FRONTEND_URL: "https://my-frontend-quyiiugyoq-ue.a.run.app",
}));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../components/StreakCard", () => ({ __esModule: true, default: () => <div>streak-card</div> }));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  getCompetitions: jest.fn(),
  getChallengeLeaderboard: jest.fn(),
}));

const club = {
  id: MONDAY_CLUB_ID,
  title: "The 100 Club",
  status: "ongoing",
  categories: ["Situp", "Pushup", "Squat", "Plank"],
  mode: "consistency",
  registrationDeadline: "2026-12-27T23:59:59+00:00",
};

const store = new Map<string, string>();
const ls = window.localStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock };
const KEY = (uid: string) => `weekSheetSeen:${MONDAY_CLUB_ID}:${uid}`;

const renderHome = (viewer: string | null, board: ChallengeLeaderboard, comps: (typeof club)[] = [club]) => {
  store.clear();
  if (viewer) store.set("userId", viewer);
  ls.getItem.mockImplementation((k: string) => store.get(k) ?? null);
  ls.setItem.mockImplementation((k: string, v: string) => void store.set(k, v));
  (api.getCompetitions as jest.Mock).mockResolvedValue(comps);
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<Index />} />
        <Route path="/challenges/:id" element={<div>board page</div>} />
      </Routes>
    </MemoryRouter>,
  );
};

const remount = (board: ChallengeLeaderboard, comps: (typeof club)[] = [club]) => {
  (api.getCompetitions as jest.Mock).mockResolvedValue(comps);
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Index />
    </MemoryRouter>,
  );
};

describe("home shows the Monday sheet once per week", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (axios.get as jest.Mock).mockRejectedValue(new Error("no image in tests"));
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-14T09:00:00-05:00"));
  });
  afterEach(() => jest.restoreAllMocks());

  it("a member who met sees who met, their line and their new bar, and the key is written", async () => {
    renderHome(MORGAN_ID, mondayBoard());
    const sheet = await screen.findByTestId("week-sheet");
    expect(sheet).toHaveTextContent("The 100 Club · Week 7 of 8");
    expect(within(screen.getByTestId("week-sheet")).getByRole("heading", { level: 2 }).textContent).toBe("Sheet’s open.");
    expect(screen.getAllByTestId("week-sheet-row").map((r) => r.textContent)).toEqual([
      "’riley.jordan.77met it Monday497 of 225",
      "’Youmet it Saturday360 of 225",
      "’Caseymet it Saturday · first week104 of 100",
    ]);
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent("Week 6’s yours. 360 of 225.");
    expect(screen.getByTestId("week-sheet-bar")).toHaveTextContent("250");
    expect(store.get(KEY(MORGAN_ID))).toBe("7");
    fireEvent.click(screen.getByRole("button", { name: "On to week 7" }));
    expect(screen.queryByTestId("week-sheet")).toBeNull();
  });

  it("a member who missed reads a reset; a newcomer reads a first week; neither is named", async () => {
    const { unmount } = renderHome(JORDAN_ID, mondayBoard());
    await screen.findByTestId("week-sheet");
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent(/^Week 6 wasn’t yours\. Sheet’s open again\.$/);
    expect(screen.getByText("1 more was in.")).toBeInTheDocument();
    expect(screen.getByTestId("week-sheet")).not.toHaveTextContent("Jordan");
    unmount();
    renderHome(AVERY_ID, mondayBoard());
    await screen.findByTestId("week-sheet");
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent(/^Week 6 was your first week\. 39 in\.$/);
    expect(screen.getByTestId("week-sheet")).not.toHaveTextContent("Avery");
  });

  it("a second open the same week shows nothing, and clearing storage shows it again", async () => {
    const first = renderHome(MORGAN_ID, mondayBoard());
    await screen.findByTestId("week-sheet");
    first.unmount();
    remount(mondayBoard());
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    store.delete(KEY(MORGAN_ID));
    remount(mondayBoard());
    expect(await screen.findByTestId("week-sheet")).toBeInTheDocument();
  });

  it("a keyless device opened late in the week writes the key without showing", async () => {
    renderHome(MORGAN_ID, mondayBoard({ days_left: 2 }));
    await waitFor(() => expect(store.get(KEY(MORGAN_ID))).toBe("7"));
    expect(screen.queryByTestId("week-sheet")).toBeNull();
  });

  it("holds the sheet while the viewer's last set of week 6 is still being counted, and writes no key", async () => {
    const board = mondayBoard();
    const counting = {
      ...board,
      rows: board.rows.map((r) => (r.user_id === MORGAN_ID ? { ...r, weeks: r.weeks!.map((w) => (w.index === 6 ? { ...w, pending: 1 } : w)) } : r)),
    };
    renderHome(MORGAN_ID, counting);
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY(MORGAN_ID))).toBe(false);
  });

  it("a test account missing from the board and a visitor with no id see nothing", async () => {
    renderHome("test-account", mondayBoard());
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY("test-account"))).toBe(false);
  });

  it("the final week shows the last sheet", async () => {
    renderHome(MORGAN_ID, mondayBoard({ week_index: 8, week_start: "2026-12-21", week_end: "2026-12-27", days_left: 7 }));
    await screen.findByTestId("week-sheet");
    expect(within(screen.getByTestId("week-sheet")).getByRole("heading", { level: 2 }).textContent).toBe("Last sheet’s open.");
    expect(screen.getByTestId("week-sheet")).toHaveTextContent("Week 7 closed Sunday. Week 8 is the last: it shuts Sun 27 Dec.");
  });

  it("the day after the club ends, home fetches the ended board for its sheet only and sends the member to the final board", async () => {
    (Date.now as jest.Mock).mockReturnValue(Date.parse("2026-12-28T09:00:00-05:00"));
    const ended = { ...club, status: "completed" };
    renderHome(MORGAN_ID, mondayBoard({ status: "ended", week_index: 9, week_start: "2026-12-21", week_end: "2026-12-27", days_left: 0 }), [ended]);
    await screen.findByTestId("week-sheet");
    expect(within(screen.getByTestId("week-sheet")).getByRole("heading", { level: 2 }).textContent).toBe("The club’s shut.");
    expect(screen.getByTestId("week-sheet")).toHaveTextContent("The 100 Club · Ended");
    expect(screen.queryByTestId("week-sheet-bar")).toBeNull();
    expect(screen.queryByTestId("club-headline")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "See the final board" }));
    expect(await screen.findByText("board page")).toBeInTheDocument();
  });

  it("a club that ended more than a week ago is not fetched", async () => {
    (Date.now as jest.Mock).mockReturnValue(Date.parse("2027-01-06T09:00:00-05:00"));
    renderHome(MORGAN_ID, mondayBoard({ status: "ended", week_index: 9 }), [{ ...club, status: "completed" }]);
    await waitFor(() => expect(api.getCompetitions).toHaveBeenCalled());
    await act(async () => {});
    expect(api.getChallengeLeaderboard).not.toHaveBeenCalled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
  });
});
