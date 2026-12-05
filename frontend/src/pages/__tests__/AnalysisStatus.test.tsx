import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import AnalysisStatus from "../AnalysisStatus";
import { consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";

// config.ts uses import.meta (Vite), which jest can't parse; mock it as the
// repo's other tests do (see src/lib/__tests__/queries.test.tsx).
jest.mock("../../config", () => ({ API_URL: "https://test-api.example" }));

// Layout pulls in the Navbar/auth tree; stub it so the test stays focused on
// the status card.
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  const mocked = { ...actual, get: jest.fn(), post: jest.fn(), isAxiosError: actual.isAxiosError };
  return { ...mocked, default: mocked };
});

const mkRow = (rank: number, user_id: string, name: string, score: number, history: number[]) => ({
  rank, user_id, name, score, best_by_lift: { Pushup: score }, form_score: null, steadiness: null,
  attempt_id: `${user_id}-best`, clip_url: null, thumbnail_url: null, date: "2026-08-28",
  weight_class: null, gender: null, attempt_count: history.length,
  history: history.map((s, i) => ({ score: s, date: `2026-08-0${i + 1}` })),
});
const board = {
  competition_id: "c1", metric: "reps", lift_types: ["Pushup"], momentum: { joined: 3, uploaded_today: 1 },
  rows: [mkRow(1, "rob", "rob", 39, [39]), mkRow(2, "toka", "Toka", 35, [28, 35]), mkRow(3, "caleb", "caleb", 20, [20])],
};
const routeGet = (result: object) =>
  (axios.get as jest.Mock).mockImplementation((url: string) =>
    url.includes("/leaderboard") ? Promise.resolve({ data: board }) : Promise.resolve({ data: result }),
  );

const renderAt = (kind: "lifting" | "bowling", id: string, search = "") =>
  render(
    <MemoryRouter initialEntries={[`/status/${id}${search}`]}>
      <Routes>
        <Route path="/status/:attemptId" element={<AnalysisStatus kind={kind} />} />
      </Routes>
    </MemoryRouter>
  );

describe("AnalysisStatus", () => {
  beforeEach(() => {
    (axios.get as jest.Mock).mockReset();
  });

  it("shows honest ETA + email copy while processing", async () => {
    (axios.get as jest.Mock).mockResolvedValue({
      data: { processing_status: "processing" },
    });
    renderAt("lifting", "a1");

    await waitFor(() =>
      expect(screen.getByText(/Analyzing your lift/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/up to 10 minutes/i)).toBeInTheDocument();
    expect(
      screen.getByText(/We'll email you a link when it's ready/i)
    ).toBeInTheDocument();
  });

  it("treats a 404 (result not created yet) as queued, not an error", async () => {
    const notFound = Object.assign(new Error("Not Found"), {
      isAxiosError: true,
      response: { status: 404 },
    });
    (axios.get as jest.Mock).mockRejectedValue(notFound);
    renderAt("lifting", "a2");

    await waitFor(() =>
      expect(screen.getByText(/Queued for analysis/i)).toBeInTheDocument()
    );
  });

  it("links to the full result page when bowling completes", async () => {
    (axios.get as jest.Mock).mockResolvedValue({
      data: { processing_status: "completed" },
    });
    renderAt("bowling", "b1");

    const link = await screen.findByRole("link", { name: /See your result/i });
    expect(link).toHaveAttribute("href", "/bowling/result/b1");
  });

  it("surfaces the error message when analysis fails", async () => {
    (axios.get as jest.Mock).mockResolvedValue({
      data: { processing_status: "failed", error_message: "pose model crashed" },
    });
    renderAt("lifting", "a3");

    await waitFor(() =>
      expect(screen.getByText(/Analysis failed/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/pose model crashed/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Upload Again/i })
    ).toHaveAttribute("href", "/lift/upload");
  });

  it("deep-links a completed lift to its result page when the ids are known", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c3" });
    renderAt("lifting", "a9");

    const link = await screen.findByRole("link", { name: /See your result/i });
    expect(link).toHaveAttribute("href", "/challenges/c3/participants/u9/video/a9");
    expect(screen.queryByRole("link", { name: /View Your Profile/i })).toBeNull();
  });

  it("falls back to the profile for a completed lift without competition ids", async () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("u1");
    (axios.get as jest.Mock).mockResolvedValue({
      data: { processing_status: "completed" },
    });
    renderAt("lifting", "a8");

    const link = await screen.findByRole("link", { name: /View Your Profile/i });
    expect(link).toHaveAttribute("href", "/profile/u1");
    (localStorage.getItem as jest.Mock).mockReset();
  });

  it("names the leader as a target while a challenge upload is analyzing", async () => {
    routeGet({ processing_status: "processing" });
    renderAt("lifting", "a5", "?challenge=c1");

    expect(await screen.findByText("rob")).toBeInTheDocument();
    expect(screen.getByText("39 reps")).toBeInTheDocument();
    expect(screen.getByText(/3 athletes on the board/)).toBeInTheDocument();
  });

  it("says 1 athlete, not 1 athletes, when one athlete is on the board", async () => {
    (axios.get as jest.Mock).mockImplementation((url: string) =>
      url.includes("/leaderboard")
        ? Promise.resolve({ data: { ...board, rows: board.rows.slice(0, 1) } })
        : Promise.resolve({ data: { processing_status: "processing" } }),
    );
    renderAt("lifting", "a13", "?challenge=c1");
    expect(await screen.findByText(/1 athlete on the board/)).toBeInTheDocument();
  });

  it("sends Upload Another on a challenge result back to that board's form, not the generic upload page", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c1" });
    renderAt("lifting", "a10", "?challenge=c1");
    expect(await screen.findByRole("link", { name: /Upload Another/i })).toHaveAttribute(
      "href",
      "/challenges/c1?upload=1",
    );
  });

  it("sends Upload Again on a failed challenge upload back to that board's form", async () => {
    routeGet({ processing_status: "failed", error_message: "pose model crashed" });
    renderAt("lifting", "a11", "?challenge=c1");
    expect(await screen.findByRole("link", { name: /Upload Again/i })).toHaveAttribute(
      "href",
      "/challenges/c1?upload=1",
    );
  });

  it("keeps Upload Another on the generic page for a lift uploaded outside a challenge", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c3" });
    renderAt("lifting", "a12");
    expect(await screen.findByRole("link", { name: /Upload Another/i })).toHaveAttribute("href", "/lift/upload");
  });

  it("reveals the number, the grade and the ladder when a lift completes", async () => {
    routeGet({
      processing_status: "completed",
      user_id: "toka",
      competition_id: "c1",
      report: { total_reps: 35, overall_grade: "C", lift_type: "pushup" },
    });
    renderAt("lifting", "a6");

    expect(await screen.findByRole("heading", { name: "35 reps" })).toBeInTheDocument();
    expect(screen.getByText("C")).toBeInTheDocument();
    expect(await screen.findByText("#2")).toBeInTheDocument();
    expect(screen.getByText("4 reps to pass rob")).toBeInTheDocument();
    expect(screen.getByText(/New best · up from 28 reps/)).toBeInTheDocument();
    expect(screen.queryByTestId("consistency-result")).toBeNull();
    expect(screen.queryByText(/clean of/)).toBeNull();
    expect(screen.getByRole("link", { name: /See your result/i })).toHaveAttribute(
      "href",
      "/challenges/c1/participants/toka/video/a6",
    );
    expect(screen.queryByText(/Analysis complete!/)).toBeNull();
  });

  it("keeps the plain completion card for bowling", async () => {
    (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "completed" } });
    renderAt("bowling", "b7");
    expect(await screen.findByText(/Analysis complete!/)).toBeInTheDocument();
  });
  it("shows the club result, not a rank ladder, on a 100 Club board", async () => {
    const club = {
      ...consistencyLeaderboard,
      rows: consistencyLeaderboard.rows.map((r) => ({ ...r, history: [{ score: r.score, date: "2026-11-02" }] })),
    };
    (axios.get as jest.Mock).mockImplementation((url: string) =>
      url.includes("/leaderboard")
        ? Promise.resolve({ data: club })
        : Promise.resolve({
            data: {
              processing_status: "completed",
              user_id: "b1",
              competition_id: club.competition_id,
              report: {
                total_reps: 4,
                overall_grade: "C",
                lift_type: "Situp",
                rep_metrics: [{ form_score: 90 }, { form_score: 80 }, { form_score: 40 }, { form_score: 30 }],
              },
            },
          }),
    );
    renderAt("lifting", "a9");

    const result = await screen.findByTestId("consistency-result");
    expect(result).toHaveTextContent("+3 lifts banked");
    expect(result).toHaveTextContent("10 / 125 this week · 4 days left");
    expect(screen.getByRole("heading", { name: "4 reps" })).toBeInTheDocument();
    expect(screen.getByText("C")).toBeInTheDocument();
    expect(screen.getByText("2 clean of 4 · sloppy reps count half")).toBeInTheDocument();
    expect(result).not.toHaveTextContent("Ben:");
    expect(screen.queryByText(/to pass/)).toBeNull();
    expect(screen.queryByText(/Where you stand/i)).toBeNull();
  });

  it("names the athlete and keeps an older attempt in its own week for another viewer", async () => {
    const club = {
      ...consistencyLeaderboard,
      rows: consistencyLeaderboard.rows.map((r) => ({ ...r, history: [{ score: r.score, date: "2026-11-02" }] })),
    };
    const report = {
      total_reps: 13,
      overall_grade: "B",
      lift_type: "Situp",
      rep_metrics: [...Array(10).fill({ form_score: 85 }), ...Array(3).fill({ form_score: 40 })],
    };
    const respond = (attempt_created_at: string | null) =>
      (axios.get as jest.Mock).mockImplementation((url: string) =>
        url.includes("/leaderboard")
          ? Promise.resolve({ data: club })
          : Promise.resolve({
              data: { processing_status: "completed", user_id: "b1", competition_id: club.competition_id, attempt_created_at, report },
            }),
      );
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) => (key === "userId" ? "a1" : null));

    respond("2026-11-18T15:00:00+00:00");
    const { unmount } = renderAt("lifting", "a10");
    const live = await screen.findByTestId("consistency-result");
    expect(screen.getByRole("heading", { name: "13 reps" })).toBeInTheDocument();
    expect(screen.getByText("10 clean of 13 · sloppy reps count half")).toBeInTheDocument();
    expect(live).toHaveTextContent("+11.5 lifts banked");
    expect(live).toHaveTextContent("Ben: 10 / 125 this week · 4 days left");
    unmount();

    respond("2026-11-04T17:00:00+00:00");
    renderAt("lifting", "a11");
    const old = await screen.findByTestId("consistency-result");
    expect(old).toHaveTextContent("+11.5 lifts banked in week 1");
    expect(old).not.toHaveTextContent("this week");
    (localStorage.getItem as jest.Mock).mockReset();
  });

  describe("when the result cannot be read", () => {
    const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });
    afterEach(() => jest.useRealTimers());

    it("stops saying queued after repeated 404s and offers analyse and refresh", async () => {
      jest.useFakeTimers();
      (axios.get as jest.Mock).mockRejectedValue(http(404));
      (axios.post as jest.Mock).mockResolvedValue({ data: { lifting_result_id: "r1", status: "queued" } });
      renderAt("lifting", "old-1");
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          jest.advanceTimersByTime(4000);
        });
      }
      expect(screen.getByText("No analysis found")).toBeInTheDocument();
      expect(screen.queryByText(/Queued for analysis/i)).toBeNull();
      const getsWhenStopped = (axios.get as jest.Mock).mock.calls.length;
      await act(async () => {
        jest.advanceTimersByTime(20000);
      });
      expect((axios.get as jest.Mock).mock.calls.length).toBe(getsWhenStopped);
      expect(screen.getByTestId("status-refresh")).toBeInTheDocument();
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "queued", updated_at: new Date().toISOString() } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("status-reanalyse"));
      });
      expect(axios.post).toHaveBeenCalledWith("https://test-api.example/lifting/analyze/old-1");
      expect(await screen.findByText(/Queued for analysis/i)).toBeInTheDocument();
    });

    it("says it couldn't reach the server on a 5xx instead of queued, and Refresh re-pulls", async () => {
      (axios.get as jest.Mock).mockRejectedValue(http(500));
      renderAt("lifting", "a5");
      expect(await screen.findByText("Couldn't reach the server")).toBeInTheDocument();
      expect(screen.queryByText(/Queued for analysis/i)).toBeNull();
      expect(screen.queryByTestId("status-reanalyse")).toBeNull();
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "completed" } });
      fireEvent.click(screen.getByTestId("status-refresh"));
      expect(await screen.findByText(/Analysis complete/i)).toBeInTheDocument();
    });

    it("calls a long-queued analysis stuck and handles a deleted video on re-analyse", async () => {
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "queued", updated_at: "2026-01-30T12:00:00+00:00" } });
      (axios.post as jest.Mock).mockRejectedValue(http(409));
      renderAt("lifting", "a6");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("status-reanalyse"));
      expect(await screen.findByRole("alert")).toHaveTextContent("deleted after analysis");
    });

    it("does not claim a re-analyse when the server says the job is still in progress", async () => {
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "queued", updated_at: "2026-01-30T12:00:00+00:00" } });
      (axios.post as jest.Mock).mockResolvedValue({ data: { lifting_result_id: "r1", status: "queued", message: "Analysis already in progress" } });
      renderAt("lifting", "a7");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("status-reanalyse"));
      expect(await screen.findByRole("alert")).toHaveTextContent("still working");
      expect(screen.getByText("This analysis looks stuck")).toBeInTheDocument();
    });

    it("never offers re-analyse for bowling", async () => {
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "processing", updated_at: "2026-01-30T12:00:00+00:00" } });
      renderAt("bowling", "b1");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      expect(screen.queryByTestId("status-reanalyse")).toBeNull();
      expect(screen.getByTestId("status-refresh")).toBeInTheDocument();
    });

    const stuckFor = (extra: object) => ({ data: { processing_status: "queued", updated_at: "2026-01-30T12:00:00+00:00", ...extra } });

    it("says Couldn't refresh when the Refresh pull fails", async () => {
      (axios.get as jest.Mock).mockResolvedValue(stuckFor({}));
      renderAt("lifting", "a8");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      (axios.get as jest.Mock).mockRejectedValue(http(500));
      fireEvent.click(screen.getByTestId("status-refresh"));
      await waitFor(() => expect(screen.getByTestId("status-refresh")).toHaveTextContent("Couldn't refresh"));
      expect(screen.getByTestId("status-refresh")).not.toHaveTextContent("Updated");
      (axios.get as jest.Mock).mockResolvedValue(stuckFor({}));
      fireEvent.click(screen.getByTestId("status-refresh"));
      await waitFor(() => expect(screen.getByTestId("status-refresh")).toHaveTextContent("Updated"));
    });

    it("offers re-analyse on a stuck job to its owner, not to a visitor", async () => {
      (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userId" ? "visitor" : null));
      (axios.get as jest.Mock).mockResolvedValue(stuckFor({ user_id: "owner" }));
      const { unmount } = renderAt("lifting", "a9");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      expect(screen.queryByTestId("status-reanalyse")).toBeNull();
      unmount();
      (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userId" ? "owner" : null));
      renderAt("lifting", "a9");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      expect(screen.getByTestId("status-reanalyse")).toBeInTheDocument();
      (localStorage.getItem as jest.Mock).mockReset();
    });

    it("never offers re-analyse on a stuck job whose video was deleted", async () => {
      (axios.get as jest.Mock).mockResolvedValue(stuckFor({ video_deleted: true }));
      renderAt("lifting", "a10");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      expect(screen.queryByTestId("status-reanalyse")).toBeNull();
      expect(screen.getByTestId("status-refresh")).toBeInTheDocument();
    });
  });
});
