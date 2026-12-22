import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ConsistencyWeek } from "../../../lib/types";
import type { ClubUpload } from "../clubBreakdown";
import ConsistencyWeekTable from "../ConsistencyWeekTable";
import { consistencyLeaderboard } from "../../../__fixtures__/consistencyLeaderboard";

const ana = consistencyLeaderboard.rows.find((r) => r.user_id === "a1")!;

describe("ConsistencyWeekTable", () => {
  it("shows the live week's provisional leads as locking on Sunday", () => {
    render(<ConsistencyWeekTable weeks={ana.weeks!} liveIndex={3} leading={["Situp"]} />);
    expect(screen.getByTestId("week-bonus-3")).toHaveTextContent("Situp · locks Sun");
    expect(screen.getByTestId("week-bonus-1")).toHaveTextContent(/^Situp, Plank$/);
  });

  it("shows a dash on the live week when the athlete leads nothing", () => {
    render(<ConsistencyWeekTable weeks={ana.weeks!} liveIndex={3} leading={[]} />);
    expect(screen.getByTestId("week-bonus-3")).toHaveTextContent(/^—$/);
  });

  it("moves the bonus onto its own line on phones so the table fits", () => {
    render(<ConsistencyWeekTable weeks={ana.weeks!} liveIndex={3} leading={["Situp"]} uploads={{}} tz="America/New_York" />);
    expect(screen.getByTestId("week-bonus-3")).toHaveClass("hidden", "sm:table-cell");
    expect(screen.getByRole("columnheader", { name: "Bonuses", hidden: true })).toHaveClass("hidden", "sm:table-cell");
    const line = screen.getByTestId("week-bonus-line-3");
    expect(line).toHaveTextContent(/^Bonus: Situp · locks Sun$/);
    expect(line.parentElement).toHaveClass("sm:hidden");
    expect(line).toHaveAttribute("colspan", "7");
    expect(screen.getByTestId("week-bonus-line-1")).toHaveTextContent(/^Bonus: Situp, Plank$/);
    expect(screen.getByTestId("week-toggle-3").className).not.toMatch(/mx-\[-/);
    expect(screen.getByTestId("week-toggle-3").parentElement).toHaveClass("w-11");
  });

  it("adds no bonus line to a week with no bonus", () => {
    render(<ConsistencyWeekTable weeks={ana.weeks!} liveIndex={3} leading={[]} />);
    expect(screen.queryByTestId("week-bonus-line-3")).toBeNull();
  });

  it("breaks each week down by lift type, plank with its seconds", () => {
    render(<ConsistencyWeekTable weeks={ana.weeks!} liveIndex={3} />);
    expect(screen.getByTestId("week-types-1")).toHaveTextContent(/^Situp 45 · Pushup 43 · Plank 24 \(240 s\)$/);
    expect(screen.getByTestId("week-types-3")).toHaveTextContent(/^Situp 42$/);
    const halves = [{ ...ana.weeks![0], by_type: { Situp: 31.5, Pushup: 65, Squat: 0, Plank: 11 }, plank_seconds: 119.5 }];
    render(<ConsistencyWeekTable weeks={halves} />);
    expect(within(screen.getAllByTestId("week-types-1")[1]).getByText(/Situp 31.5 · Pushup 65 · Plank 11 \(119.5 s\)/)).toBeInTheDocument();
  });
});

describe("ConsistencyWeekTable week uploads", () => {
  const TZ = "America/New_York";
  const BEN = "4f1c2a9e-7d3b-4c8e-9a61-2b5d0e7f3c14";
  const href = (id: string) => `/challenges/club-100/participants/${BEN}/video/${id}`;
  const row = (id: string, at: string, liftType: string, status: ClubUpload["status"], lifts: number | null, extra: Partial<ClubUpload> = {}): ClubUpload => ({
    id, liftType, at, lifts, seconds: null, status, action: null, href: href(id), ...extra,
  });
  const weeks: ConsistencyWeek[] = [
    { ...ana.weeks![0], index: 1, lifts: 0, met: false, points: 0, bonuses: [], by_type: { Situp: 0, Pushup: 0, Squat: 0, Plank: 0 }, plank_seconds: 0 },
    { ...ana.weeks![1], index: 2, lifts: 100, by_type: { Situp: 0, Pushup: 0, Squat: 100, Plank: 0 } },
    { ...ana.weeks![2], index: 3, lifts: 10, by_type: { Situp: 0, Pushup: 0, Squat: 0, Plank: 10 }, plank_seconds: 103.4 },
  ];
  const week3 = [
    row("p1", "2026-11-17T13:05:00+00:00", "Plank", "counted", 5, { seconds: 52.4 }),
    row("p2", "2026-11-18T23:40:00+00:00", "Plank", "counted", 5, { seconds: 51, videoDeleted: true }),
  ];
  const week2 = [row("s1", "2026-11-10T12:00:00+00:00", "Squat", "counted", 60), row("s2", "2026-11-12T12:00:00+00:00", "Squat", "counted", 40)];
  const mount = (props: Partial<React.ComponentProps<typeof ConsistencyWeekTable>> = {}) =>
    render(
      <MemoryRouter>
        <ConsistencyWeekTable weeks={weeks} liveIndex={3} uploads={{ 1: [], 2: week2, 3: week3 }} tz={TZ} onLoadWeek={jest.fn()} {...props} />
      </MemoryRouter>,
    );

  it("opens the live week with the athlete: rows link to the video page, a deleted video keeps its count and does not link", () => {
    const onLoadWeek = jest.fn();
    mount({ onLoadWeek });
    const panel = screen.getByTestId("week-uploads");
    expect(panel).toHaveAttribute("id", "week-uploads-3");
    expect(screen.getByTestId("week-toggle-3")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same");
    expect(screen.getByTestId("week-check-3")).toHaveTextContent("Uploads add up to 10, same as the board");
    const live = within(panel).getByTestId("week-upload-p1");
    expect(live.closest("a")).toHaveAttribute("href", href("p1"));
    expect(live).toHaveTextContent("Plank52.4 s8:05 am+5");
    const gone = within(panel).getByTestId("week-upload-p2");
    expect(gone).toHaveAttribute("data-link", "false");
    expect(gone.closest("a")).toBeNull();
    expect(gone).toHaveTextContent("6:40 pm · video deleted+5");
    expect(onLoadWeek).toHaveBeenCalledTimes(1);
    expect(onLoadWeek).toHaveBeenCalledWith(["p1", "p2"]);
  });

  it("opens nothing by itself when there is no live week (an ended board)", () => {
    mount({ liveIndex: null });
    expect(screen.queryByTestId("week-uploads")).toBeNull();
    expect(screen.getByTestId("week-toggle-3")).toHaveAttribute("aria-expanded", "false");
  });

  it("is one week at a time, and a week with no uploads and no lifts has no chevron and no click", () => {
    const onLoadWeek = jest.fn();
    mount({ onLoadWeek });
    expect(screen.queryByTestId("week-toggle-1")).toBeNull();
    fireEvent.click(screen.getByTestId("week-row-1"));
    expect(screen.getByTestId("week-uploads")).toHaveAttribute("id", "week-uploads-3");
    fireEvent.click(screen.getByTestId("week-toggle-2"));
    expect(screen.getAllByTestId("week-uploads")).toHaveLength(1);
    expect(screen.getByTestId("week-uploads")).toHaveAttribute("id", "week-uploads-2");
    expect(onLoadWeek).toHaveBeenLastCalledWith(["s1", "s2"]);
    fireEvent.click(screen.getByTestId("week-row-2"));
    expect(screen.queryByTestId("week-uploads")).toBeNull();
  });

  it("says what is still loading and analysing instead of a verdict", () => {
    mount({
      uploads: { 3: [week3[0], row("p3", "2026-11-19T12:00:00+00:00", "Situp", "analysing", null), row("p4", "2026-11-19T13:00:00+00:00", "Plank", "loading", null)] },
    });
    const line = screen.getByTestId("week-check-3");
    expect(line).toHaveAttribute("data-state", "loading");
    expect(line).toHaveTextContent("Adding up… 2 of 3 loaded1 still analysing");
    expect(within(screen.getByTestId("week-upload-p4")).getByText("loading…")).toBeInTheDocument();
  });

  it("refetches the board once before saying the numbers differ", async () => {
    let finish: (ok: boolean) => void = () => {};
    const onRefetchBoard = jest.fn(() => new Promise<boolean>((r) => { finish = r; }));
    mount({ onRefetchBoard, uploads: { 3: [week3[0], row("p5", "2026-11-19T12:00:00+00:00", "Pushup", "pick-lift", null)] } });
    expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "loading");
    expect(onRefetchBoard).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    const line = screen.getByTestId("week-check-3");
    expect(line).toHaveAttribute("data-state", "differs");
    expect(line).toHaveTextContent("Board says 10, uploads add up to 51 upload not counted here: pick lift type");
    expect(onRefetchBoard).toHaveBeenCalledTimes(1);
  });

  it("can't compare when the board refetch fails, and Try again refetches it", async () => {
    const onRefetchBoard = jest.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(true);
    const onRetry = jest.fn();
    mount({ onRefetchBoard, onRetry, uploads: { 3: [week3[0], row("p5", "2026-11-19T12:00:00+00:00", "Pushup", "pick-lift", null)] } });
    await act(async () => {});
    const line = () => screen.getByTestId("week-check-3");
    expect(line()).toHaveAttribute("data-state", "unknown");
    expect(line()).toHaveTextContent("Can’t compare yetThe board couldn’t reload");
    fireEvent.click(screen.getByTestId("week-retry-3"));
    await act(async () => {});
    expect(line()).toHaveAttribute("data-state", "unknown");
    fireEvent.click(screen.getByTestId("week-retry-3"));
    await act(async () => {});
    expect(line()).toHaveAttribute("data-state", "differs");
    expect(onRefetchBoard).toHaveBeenCalledTimes(3);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("can't compare, without a spinner or a button, while a row is still analysing after the refetch", async () => {
    const onRefetchBoard = jest.fn(() => Promise.resolve(true));
    mount({ onRefetchBoard, uploads: { 3: [week3[0], row("p3", "2026-11-19T12:00:00+00:00", "Situp", "analysing", null)] } });
    await act(async () => {});
    const line = screen.getByTestId("week-check-3");
    expect(line).toHaveAttribute("data-state", "unknown");
    expect(line).toHaveTextContent("Can’t compare yet1 still analysing");
    expect(line).not.toHaveTextContent("Adding up");
    expect(line.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("week-retry-3")).toBeNull();
    expect(onRefetchBoard).toHaveBeenCalledTimes(1);
  });

  it("says the board counts a week with no uploads on the page", () => {
    mount({ uploads: { 3: [] } });
    const line = screen.getByTestId("week-check-3");
    expect(line).toHaveAttribute("data-state", "differs");
    expect(line).toHaveTextContent("Board says 10, uploads add up to 0No uploads with a video on this page for this week");
  });

  it("can't compare while results failed to load, and Try again re-requests only those", () => {
    const onRetry = jest.fn();
    mount({ onRetry, uploads: { 3: [week3[0], row("p6", "2026-11-19T12:00:00+00:00", "Plank", "error", null)] } });
    const line = screen.getByTestId("week-check-3");
    expect(line).toHaveAttribute("data-state", "unknown");
    expect(line).toHaveTextContent("Can’t compare yet1 couldn’t load");
    fireEvent.click(screen.getByTestId("week-retry-3"));
    expect(onRetry).toHaveBeenCalledWith(["p6"]);
  });

  it("asks only for new uploads when the list grows while the week is open", () => {
    const onLoadWeek = jest.fn();
    const view = (uploads: Record<number, ClubUpload[]>) => (
      <MemoryRouter>
        <ConsistencyWeekTable weeks={weeks} liveIndex={3} uploads={uploads} tz={TZ} onLoadWeek={onLoadWeek} />
      </MemoryRouter>
    );
    const { rerender } = render(view({ 3: week3 }));
    rerender(view({ 3: [...week3, row("p7", "2026-11-20T12:00:00+00:00", "Situp", "loading", null)] }));
    expect(onLoadWeek.mock.calls).toEqual([[["p1", "p2"]], [["p7"]]]);
  });

  it("refetches the board once per opening even when the sums disagree again", async () => {
    const onRefetchBoard = jest.fn(() => Promise.resolve(true));
    const off = { 3: [week3[0], row("p5", "2026-11-19T12:00:00+00:00", "Pushup", "pick-lift", null)] };
    const view = (uploads: Record<number, ClubUpload[]>) => (
      <MemoryRouter>
        <ConsistencyWeekTable weeks={weeks} liveIndex={3} uploads={uploads} tz={TZ} onLoadWeek={jest.fn()} onRefetchBoard={onRefetchBoard} />
      </MemoryRouter>
    );
    const { rerender } = render(view(off));
    await act(async () => {});
    rerender(view({ 3: week3 }));
    expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same");
    rerender(view(off));
    await act(async () => {});
    expect(onRefetchBoard).toHaveBeenCalledTimes(1);
  });

  it("has no expanders and no extra column without uploads (no change for callers that pass none)", () => {
    render(<ConsistencyWeekTable weeks={weeks} liveIndex={3} />);
    expect(screen.queryByTestId("week-toggle-3")).toBeNull();
    expect(screen.queryByTestId("week-uploads")).toBeNull();
    expect(screen.getByTestId("week-types-3")).toHaveAttribute("colspan", "6");
  });
});

describe("ConsistencyWeekTable first week and the missed-week sentence", () => {
  const wk = (index: number, quota: number, lifts: number, met: boolean): ConsistencyWeek => ({
    index,
    start: new Date(Date.UTC(2026, 10, 2 + 7 * (index - 1))).toISOString().slice(0, 10),
    quota,
    lifts,
    met,
    points: lifts,
    bonuses: [],
    by_type: { Situp: 0, Pushup: 0, Squat: lifts, Plank: 0 },
    plank_seconds: 0,
    pending: 0,
  });
  const jordanWeeks = [wk(1, 100, 0, false), wk(2, 100, 0, false), wk(3, 100, 0, false), wk(4, 100, 0, false), wk(5, 100, 58.5, false), wk(6, 100, 9, false), wk(7, 100, 0, false)];
  const jordanHistory = [{ date: "2026-12-06", score: 58.5 }, { date: "2026-12-08", score: 9 }];
  const met = (w: number) => within(screen.getByTestId(`week-row-${w}`)).getAllByRole("cell")[3];

  it("on the viewer's own row: not in yet, first week, then a reset spelled out with the new bar", () => {
    render(<ConsistencyWeekTable weeks={jordanWeeks} liveIndex={7} isViewer history={jordanHistory} warmupLifts={0} />);
    for (const w of [1, 2, 3, 4]) expect(within(met(w)).getByRole("img", { name: "not in yet" })).toBeInTheDocument();
    expect(screen.getByTestId("week-first-5")).toHaveTextContent(/^first week$/);
    expect(met(6)).toHaveTextContent(/^reset$/);
    expect(screen.getByTestId("week-reset-6")).toHaveTextContent(/^Week 6 wasn’t yours\. Sheet’s open again, at 100\.$/);
    expect(within(met(7)).getByRole("img", { name: "in progress" })).toHaveTextContent("…");
    expect(screen.queryByRole("img", { name: "missed" })).toBeNull();
  });

  it("on anyone else's row: first week shows, the miss stays a dash and is never spelled out", () => {
    render(<ConsistencyWeekTable weeks={jordanWeeks} liveIndex={7} isViewer={false} history={jordanHistory} warmupLifts={0} />);
    expect(screen.getByTestId("week-first-5")).toBeInTheDocument();
    expect(within(met(6)).getByRole("img", { name: "missed" })).toHaveTextContent("—");
    expect(screen.queryByTestId("week-reset-6")).toBeNull();
    expect(screen.queryByText(/wasn’t yours/)).toBeNull();
  });

  it("the last week of an ended club resets with no next bar, and a live first week stays in progress", () => {
    const ended = [wk(6, 100, 40, false), wk(7, 100, 0, false), wk(8, 100, 0, false)];
    render(<ConsistencyWeekTable weeks={ended} isViewer history={[{ date: "2026-12-08", score: 40 }]} />);
    expect(screen.getByTestId("week-first-6")).toBeInTheDocument();
    expect(screen.getByTestId("week-reset-7")).toHaveTextContent(/^Week 7 wasn’t yours\. Sheet’s open again, at 100\.$/);
    expect(screen.getByTestId("week-reset-8")).toHaveTextContent(/^Week 8 wasn’t yours\.$/);
  });

  it("a newcomer in the live week has no first-week label yet", () => {
    render(<ConsistencyWeekTable weeks={[wk(5, 100, 0, false), wk(6, 100, 39, false)]} liveIndex={6} isViewer history={[{ date: "2026-12-12", score: 39 }]} />);
    expect(screen.queryByTestId("week-first-6")).toBeNull();
    expect(within(met(6)).getByRole("img", { name: "in progress" })).toBeInTheDocument();
    expect(within(met(5)).getByRole("img", { name: "not in yet" })).toBeInTheDocument();
  });

  it("warm-up lifts make week 1 the first week", () => {
    render(<ConsistencyWeekTable weeks={jordanWeeks.slice(0, 2)} history={[{ date: "2026-11-10", score: 5 }]} warmupLifts={12} isViewer />);
    expect(screen.getByTestId("week-first-1")).toBeInTheDocument();
    expect(screen.getByTestId("week-reset-2")).toBeInTheDocument();
  });
});
