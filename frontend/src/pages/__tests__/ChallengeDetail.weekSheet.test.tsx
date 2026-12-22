import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import ChallengeDetail from "../ChallengeDetail";
import * as api from "../../lib/api";
import type { ChallengeLeaderboard } from "../../lib/types";
import { consistencyRules } from "../../__fixtures__/consistencyLeaderboard";
import { AVERY_ID, JORDAN_ID, MONDAY_CLUB_ID, MORGAN_ID, mondayBoard } from "../../__fixtures__/mondaySheetBoard";

jest.mock("../../config", () => ({
  API_URL: "https://test-api.example",
  APP_BUILD: "test",
  PUBLIC_FRONTEND_URL: "https://my-frontend-quyiiugyoq-ue.a.run.app",
}));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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

const ID = MONDAY_CLUB_ID;
const LIFTS = ["Situp", "Pushup", "Squat", "Plank"];
const competition = {
  id: ID,
  name: "The 100 Club",
  start_date: "2026-11-02",
  end_date: "2026-12-27T23:59:59",
  description: `100 lifts a week. - ${JSON.stringify({ lifttypes: LIFTS, weightclasses: [], gender: "", mode: "consistency", rules: consistencyRules })}`,
  lifttypes: LIFTS,
  mode: "consistency",
  rules: consistencyRules,
};

const store = new Map<string, string>();
const ls = window.localStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock };
const KEY = (uid: string) => `weekSheetSeen:${ID}:${uid}`;
const keyWrites = () => ls.setItem.mock.calls.filter(([k]) => String(k).startsWith("weekSheetSeen:"));

const setup = (
  viewer: string | null,
  board: ChallengeLeaderboard | Promise<ChallengeLeaderboard>,
  path = `/challenges/${ID}`,
  seen?: number,
) => {
  store.clear();
  if (viewer) store.set("userId", viewer);
  if (viewer && seen !== undefined) store.set(KEY(viewer), String(seen));
  ls.getItem.mockImplementation((k: string) => store.get(k) ?? null);
  ls.setItem.mockImplementation((k: string, v: string) => void store.set(k, v));
  (api.getChallengeLeaderboard as jest.Mock).mockImplementation(() => Promise.resolve(board));
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition } });
    if (url.endsWith(`/competitions/${ID}/participants`)) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith(`/competitions/${ID}/lifts`)) return Promise.resolve({ data: { lifts: [] } });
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

const settled = async () => {
  await screen.findByTestId("consistency-hero");
  await act(async () => {});
};
const sheetTitle = () => within(screen.getByTestId("week-sheet")).getByRole("heading", { level: 2 }).textContent;

describe("the Monday sheet on the club board", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-14T09:00:00-05:00"));
  });
  afterEach(() => jest.restoreAllMocks());

  it("opens once for a member on the first open after the turn, then is found again from the link without the key", async () => {
    setup(MORGAN_ID, mondayBoard());
    await screen.findByTestId("week-sheet");
    expect(sheetTitle()).toBe("Sheet’s open.");
    expect(screen.getByTestId("week-sheet")).toHaveTextContent("The 100 Club · Week 7 of 8");
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent("Week 6’s yours. 360 of 225.");
    expect(store.get(KEY(MORGAN_ID))).toBe("7");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    const writes = keyWrites().length;
    fireEvent.click(screen.getByTestId("week-sheet-link"));
    expect(screen.getByTestId("week-sheet-link")).toHaveTextContent(/^Week 6’s sheet$/);
    expect(await screen.findByTestId("week-sheet")).toBeInTheDocument();
    expect(keyWrites().length).toBe(writes);
  });

  it("does not open again once seen this week", async () => {
    setup(MORGAN_ID, mondayBoard(), `/challenges/${ID}`, 7);
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(screen.getByTestId("week-sheet-link")).toBeInTheDocument();
  });

  it("never opens over an upload link, writes no key, and opens on the next plain visit", async () => {
    const first = setup(MORGAN_ID, mondayBoard(), `/challenges/${ID}?upload=1`);
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY(MORGAN_ID))).toBe(false);
    first.unmount();
    setup(MORGAN_ID, mondayBoard(), `/challenges/${ID}?record=1`);
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY(MORGAN_ID))).toBe(false);
  });

  it("?sheet=<past week> opens that week's sheet without a bar and leaves the key alone", async () => {
    setup(JORDAN_ID, mondayBoard(), `/challenges/${ID}?sheet=5`, 7);
    await screen.findByTestId("week-sheet");
    expect(sheetTitle()).toBe("Week 5’s sheet.");
    expect(screen.getByTestId("week-sheet")).toHaveTextContent("The 100 Club · Week 5 of 8");
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent("Week 5 was your first week. 58.5 in.");
    expect(screen.queryByTestId("week-sheet-bar")).toBeNull();
    expect(screen.getByRole("button", { name: "Back to the board" })).toBeInTheDocument();
    expect(keyWrites()).toEqual([]);
  });

  it("?sheet=6 opens for a visitor with no viewer line, and ignores a week that has not closed", async () => {
    const first = setup(null, mondayBoard(), `/challenges/${ID}?sheet=6`);
    await screen.findByTestId("week-sheet");
    expect(screen.queryByTestId("week-sheet-yours")).toBeNull();
    expect(screen.getAllByTestId("week-sheet-row")).toHaveLength(3);
    expect(screen.getByText("2 more were in.")).toBeInTheDocument();
    first.unmount();
    setup(MORGAN_ID, mondayBoard({ days_left: 2 }), `/challenges/${ID}?sheet=7`, 7);
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
  });

  it("a member's ?sheet=6 counts as this week's showing", async () => {
    setup(MORGAN_ID, mondayBoard({ days_left: 2 }), `/challenges/${ID}?sheet=6`, 6);
    await screen.findByTestId("week-sheet");
    expect(store.get(KEY(MORGAN_ID))).toBe("7");
  });

  it("the ended board shows the club's last sheet with the final board button", async () => {
    (Date.now as jest.Mock).mockReturnValue(Date.parse("2026-12-28T09:00:00-05:00"));
    setup(MORGAN_ID, mondayBoard({ status: "ended", week_index: 9, week_start: "2026-12-21", week_end: "2026-12-27", days_left: 0 }));
    await screen.findByTestId("week-sheet");
    expect(sheetTitle()).toBe("The club’s shut.");
    fireEvent.click(screen.getByRole("button", { name: "See the final board" }));
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(screen.getByTestId("week-sheet-link")).toHaveTextContent("Week 8’s sheet");
  });
});

describe("the board evaluates the sheet once, and never under an open form", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-14T09:00:00-05:00"));
  });
  afterEach(() => jest.restoreAllMocks());

  const counting = (): ChallengeLeaderboard => {
    const b = mondayBoard();
    return {
      ...b,
      rows: b.rows.map((r) => (r.user_id === MORGAN_ID ? { ...r, weeks: r.weeks!.map((w) => (w.index === 6 ? { ...w, pending: 1 } : w)) } : r)),
    };
  };

  it("a board refetch later in the visit does not pop a sheet that was held for a set still being counted", async () => {
    setup(MORGAN_ID, counting());
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    const calls = (api.getChallengeLeaderboard as jest.Mock).mock.calls.length;
    (api.getChallengeLeaderboard as jest.Mock).mockImplementation(() => Promise.resolve(mondayBoard()));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    (Date.now as jest.Mock).mockReturnValue(Date.parse("2026-12-14T10:00:00-05:00"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect((api.getChallengeLeaderboard as jest.Mock).mock.calls.length).toBeGreaterThan(calls));
    await act(async () => {});
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY(MORGAN_ID))).toBe(false);
  });

  it("a keyless open late in the week writes the key without showing", async () => {
    setup(MORGAN_ID, mondayBoard({ days_left: 2 }));
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.get(KEY(MORGAN_ID))).toBe("7");
  });

  it("an upload form opened before the board arrives holds the sheet with no key", async () => {
    let resolveBoard: (b: ChallengeLeaderboard) => void = () => undefined;
    setup(MORGAN_ID, new Promise<ChallengeLeaderboard>((r) => (resolveBoard = r)));
    const cta = (await screen.findAllByText("Record a set"))[0].closest("button")!;
    fireEvent.click(cta);
    expect(await screen.findByRole("heading", { level: 2, name: "Record a set" })).toBeInTheDocument();
    await act(async () => resolveBoard(mondayBoard()));
    await settled();
    expect(screen.queryByTestId("week-sheet")).toBeNull();
    expect(store.has(KEY(MORGAN_ID))).toBe(false);
  });
});

describe("first week and the reset sentence in the board's week table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-14T09:00:00-05:00"));
  });
  afterEach(() => jest.restoreAllMocks());

  const openRow = async (testId: "you-row" | "leaderboard-row", name?: string) => {
    const rows = await screen.findAllByTestId(testId);
    const row = name ? rows.find((r) => r.textContent?.includes(name))! : rows[0];
    fireEvent.click(within(row).getByRole("button", { name: /Weeks/ }));
    return screen.findByTestId("week-table");
  };

  it("the viewer's own row spells out the reset after their first week", async () => {
    setup(JORDAN_ID, mondayBoard(), `/challenges/${ID}`, 7);
    await settled();
    const table = await openRow("you-row");
    expect(within(table).getByTestId("week-first-5")).toHaveTextContent("first week");
    expect(within(table).getByTestId("week-reset-6")).toHaveTextContent("Week 6 wasn’t yours. Sheet’s open again, at 100.");
    expect(within(table).getAllByRole("img", { name: "not in yet" })).toHaveLength(4);
  });

  it("someone else's row keeps the dash for a miss and still shows their first week", async () => {
    setup(AVERY_ID, mondayBoard(), `/challenges/${ID}`, 7);
    await settled();
    const table = await openRow("leaderboard-row", "Jordan");
    expect(within(table).getByTestId("week-first-5")).toBeInTheDocument();
    expect(within(table).queryByTestId("week-reset-6")).toBeNull();
    expect(within(within(table).getByTestId("week-row-6")).getByRole("img", { name: "missed" })).toBeInTheDocument();
    expect(screen.queryByText(/wasn’t yours/)).toBeNull();
  });
});
