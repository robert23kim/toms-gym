import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import AnalysisStatus from "../AnalysisStatus";
import * as standing from "../../lib/standing";
import { consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";

// The red apostrophe is its own span, so the accessible name splits; match the h1's text instead.
const h1Text = (text: string) => (_: string, el: Element | null) => el?.tagName === "H1" && el.textContent === text;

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
      expect(screen.getByText(h1Text("We’re counting."))).toBeInTheDocument()
    );
    expect(screen.getByText("No arguing till it’s in.")).toHaveClass("font-note");
    expect(screen.queryByText(/breaking down your video/)).toBeNull();
    expect(screen.getByText(/up to 10 minutes/i)).toBeInTheDocument();
    expect(
      screen.getByText(/We’ll email you a link when it’s ready/i)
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
      expect(screen.getByText(h1Text("You’re in line."))).toBeInTheDocument()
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

  describe("next set follows the result's own board", () => {
    const BOARD_A = "11111111-2222-4333-8444-555555555555";
    const BOARD_B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const routeWith = (result: object, competition: object = {}, lb: object = board) =>
      (axios.get as jest.Mock).mockImplementation((url: string) =>
        url.includes("/leaderboard")
          ? Promise.resolve({ data: lb })
          : url.includes("/competitions/")
            ? Promise.resolve({ data: { competition } })
            : Promise.resolve({ data: result }),
      );
    const settle = async (url: string) => {
      await waitFor(() => expect(axios.get).toHaveBeenCalledWith(expect.stringContaining(url)));
      await act(async () => {});
    };
    afterEach(() => (localStorage.getItem as jest.Mock).mockReset());

    it("offers Record another set to the result's board when opened with ?challenge=", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A });
      renderAt("lifting", "a10", `?challenge=${BOARD_A}`);
      const link = await screen.findByTestId("next-set");
      expect(link).toHaveTextContent("Record another set");
      expect(link).toHaveAttribute("href", `/challenges/${BOARD_A}?upload=1`);
    });

    it("offers Record another set to the result's board without ?challenge= in the address", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A });
      renderAt("lifting", "a14");
      expect(await screen.findByTestId("next-set")).toHaveAttribute("href", `/challenges/${BOARD_A}?upload=1`);
      expect(screen.getByTestId("next-set")).toHaveTextContent("Record another set");
    });

    it("prefers the result's competition_id over a different ?challenge=", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_B });
      renderAt("lifting", "a15", `?challenge=${BOARD_A}`);
      expect(await screen.findByTestId("next-set")).toHaveAttribute("href", `/challenges/${BOARD_B}?upload=1`);
    });

    it("says Record a set on someone else's result", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("someone-else");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A });
      renderAt("lifting", "a16");
      expect(await screen.findByTestId("next-set")).toHaveTextContent(/^Record a set$/);
    });

    it("renders no next set until the result has a user_id", async () => {
      routeWith({ processing_status: "completed", competition_id: BOARD_A });
      renderAt("lifting", "a17");
      await screen.findByRole("link", { name: /View Your Profile/i });
      await settle("/leaderboard");
      expect(screen.queryByTestId("next-set")).toBeNull();
    });

    it("has no next set for the general upload's competition '1', and no Upload another lift", async () => {
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: "1" });
      renderAt("lifting", "a12");
      await screen.findByRole("link", { name: /See your result/i });
      await settle("/leaderboard");
      expect(screen.queryByTestId("next-set")).toBeNull();
      expect(screen.queryByRole("link", { name: "Upload another lift" })).toBeNull();
      expect(screen.queryByRole("link", { name: /Record/ })).toBeNull();
    });

    it("has no next set once the club board says it has ended", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      const ended = {
        ...consistencyLeaderboard,
        competition_id: BOARD_A,
        consistency: { ...consistencyLeaderboard.consistency!, status: "ended" as const },
      };
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A }, {}, ended);
      renderAt("lifting", "a18");
      await screen.findByRole("link", { name: /See your result/i });
      await settle("/leaderboard");
      expect(screen.queryByTestId("next-set")).toBeNull();
    });

    it("has no next set once the competition's end_date has passed", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A }, { end_date: "2020-01-05T00:00:00Z" });
      renderAt("lifting", "a19");
      await screen.findByRole("link", { name: /See your result/i });
      await settle(`/competitions/${BOARD_A}`);
      expect(screen.queryByTestId("next-set")).toBeNull();
    });

    it("keeps the next set while the competition's end_date is in the future", async () => {
      (localStorage.getItem as jest.Mock).mockReturnValue("u9");
      routeWith({ processing_status: "completed", user_id: "u9", competition_id: BOARD_A }, { end_date: "2999-01-05T00:00:00Z" });
      renderAt("lifting", "a20");
      await settle(`/competitions/${BOARD_A}`);
      expect(await screen.findByTestId("next-set")).toHaveAttribute("href", `/challenges/${BOARD_A}?upload=1`);
    });

    it("sends Upload Again on a failed challenge upload back to that board's form", async () => {
      routeWith({ processing_status: "failed", error_message: "pose model crashed" });
      renderAt("lifting", "a11", `?challenge=${BOARD_A}`);
      expect(await screen.findByRole("link", { name: /Upload Again/i })).toHaveAttribute(
        "href",
        `/challenges/${BOARD_A}?upload=1`,
      );
    });

    it("sends Upload Again to the result's board without ?challenge=", async () => {
      routeWith({ processing_status: "failed", error_message: "pose model crashed", competition_id: BOARD_A });
      renderAt("lifting", "a21");
      expect(await screen.findByRole("link", { name: /Upload Again/i })).toHaveAttribute("href", `/challenges/${BOARD_A}?upload=1`);
    });

    it("keeps Upload Again on the general upload for a failed lift with no board", async () => {
      routeWith({ processing_status: "failed", error_message: "pose model crashed", competition_id: "1" });
      renderAt("lifting", "a22");
      expect(await screen.findByRole("link", { name: /Upload Again/i })).toHaveAttribute("href", "/lift/upload");
    });

    it("keeps bowling's Upload Another to the bowling upload", async () => {
      (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "completed" } });
      renderAt("bowling", "b9");
      expect(await screen.findByRole("link", { name: "Upload Another" })).toHaveAttribute("href", "/bowling/upload");
      expect(screen.queryByTestId("next-set")).toBeNull();
    });
  });

  it("reveals the number, the grade and the ladder when a lift completes", async () => {
    routeGet({
      processing_status: "completed",
      user_id: "toka",
      competition_id: "c1",
      report: { total_reps: 35, overall_grade: "C", lift_type: "pushup" },
    });
    renderAt("lifting", "a6");

    expect(await screen.findByText(h1Text("That’s 35 reps."))).toBeInTheDocument();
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
    expect(screen.getByText(h1Text("That’s 4 reps."))).toBeInTheDocument();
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
    expect(screen.getByText(h1Text("That’s 13 reps."))).toBeInTheDocument();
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
      expect(screen.queryByText(h1Text("You’re in line."))).toBeNull();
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
      expect(await screen.findByText(h1Text("You’re in line."))).toBeInTheDocument();
    });

    it("says it couldn't reach the server on a 5xx instead of queued, and Refresh re-pulls", async () => {
      (axios.get as jest.Mock).mockRejectedValue(http(500));
      renderAt("lifting", "a5");
      expect(await screen.findByText("Couldn’t reach the server")).toBeInTheDocument();
      expect(screen.queryByText(h1Text("You’re in line."))).toBeNull();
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
      await waitFor(() => expect(screen.getByTestId("status-refresh")).toHaveTextContent("Couldn’t refresh"));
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

describe("AnalysisStatus brand copy", () => {
  beforeEach(() => {
    (axios.get as jest.Mock).mockReset();
  });

  const clubGet = (report: object) =>
    (axios.get as jest.Mock).mockImplementation((url: string) =>
      url.includes("/leaderboard")
        ? Promise.resolve({ data: consistencyLeaderboard })
        : Promise.resolve({
            data: { processing_status: "completed", user_id: "b1", competition_id: consistencyLeaderboard.competition_id, report },
          }),
    );

  it("reveals That’s 24 reps. in the display face, the apostrophe in Mark, the number unwrapped", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c1", report: { total_reps: 24, overall_grade: "C", lift_type: "pushup" } });
    // jsdom drops a min(…cqi) font-size, so the wiring is checked through the helper call.
    const fitSpy = jest.spyOn(standing, "revealFontSize");
    renderAt("lifting", "r1");
    const h1 = await screen.findByText(h1Text("That’s 24 reps."));
    expect(h1).toHaveClass("font-display", "font-black");
    expect(h1.querySelectorAll(".text-mark")).toHaveLength(1);
    const number = screen.getByTestId("reveal-number");
    expect(number.textContent).toBe("24 reps.");
    expect(number).toHaveClass("whitespace-nowrap", "text-5xl");
    expect(fitSpy).toHaveBeenCalledWith("24 reps.");
    fitSpy.mockRestore();
    expect(h1.closest(".\\[container-type\\:inline-size\\]")).not.toBeNull();
  });

  it("reveals a three-digit club count and a club plank as the engine scored them", async () => {
    clubGet({ total_reps: 124, overall_grade: "C", lift_type: "Squat" });
    const { unmount } = renderAt("lifting", "r2");
    expect(await screen.findByText(h1Text("That’s 124 reps."))).toBeInTheDocument();
    unmount();
    clubGet({ total_in_plank_s: 120.5, overall_grade: "B", lift_type: "Plank" });
    renderAt("lifting", "r3");
    expect(await screen.findByText(h1Text("That’s 120.5s."))).toBeInTheDocument();
  });

  it("keeps today's headline for a zero count and for a weighted lift with no number", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c1", report: { total_reps: 0, overall_grade: "D", lift_type: "pushup" } });
    const { unmount } = renderAt("lifting", "r4");
    expect(await screen.findByRole("heading", { name: "0 reps" })).toBeInTheDocument();
    expect(screen.queryByText(/That’s/)).toBeNull();
    unmount();
    (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "completed", report: { total_reps: 5, overall_grade: "B", lift_type: "Squat" } } });
    renderAt("lifting", "r5");
    expect(await screen.findByRole("heading", { name: "Grade B" })).toBeInTheDocument();
    expect(screen.queryByText(/That’s/)).toBeNull();
  });

  it("keeps today's headline for a club plank that reads 0.0s", async () => {
    clubGet({ total_in_plank_s: 0.04, overall_grade: "D", lift_type: "Plank" });
    renderAt("lifting", "r7");
    expect(await screen.findByRole("heading", { name: "0.0s" })).toBeInTheDocument();
    expect(screen.queryByText(/That’s/)).toBeNull();
  });

  it("puts the clean-of-total line in the note face", async () => {
    clubGet({ total_reps: 4, overall_grade: "C", lift_type: "Situp", rep_metrics: [{ form_score: 90 }, { form_score: 80 }, { form_score: 40 }, { form_score: 30 }] });
    renderAt("lifting", "r6");
    expect(await screen.findByText("2 clean of 4 · sloppy reps count half")).toHaveClass("font-note");
  });

  it("leaves bowling's queued and completed copy as it was", async () => {
    (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "queued" } });
    const { unmount } = renderAt("bowling", "b8");
    expect(await screen.findByRole("heading", { name: "Queued for analysis" })).toBeInTheDocument();
    expect(screen.queryByText(h1Text("You’re in line."))).toBeNull();
    unmount();
    (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "completed" } });
    renderAt("bowling", "b9");
    expect(await screen.findByRole("link", { name: "Upload Another" })).toHaveAttribute("href", "/bowling/upload");
  });

  it("leaves bowling's processing copy as it was", async () => {
    (axios.get as jest.Mock).mockResolvedValue({ data: { processing_status: "processing" } });
    renderAt("bowling", "b10");
    expect(await screen.findByRole("heading", { name: /^Analyzing / })).toBeInTheDocument();
    expect(screen.getByText("Our AI is breaking down your video frame by frame.")).toBeInTheDocument();
    expect(screen.queryByText("No arguing till it’s in.")).toBeNull();
  });
});

describe("AnalysisStatus card edge", () => {
  beforeEach(() => (axios.get as jest.Mock).mockReset());
  const edged = (el: HTMLElement) => {
    expect(el).toHaveClass("border-[1.5px]", "border-border", "shadow-[4px_4px_0_hsl(var(--border))]");
    expect(el).not.toHaveClass("shadow-lg");
  };

  it("draws a Pencil edge and offset shadow around the waiting card", async () => {
    routeGet({ processing_status: "processing" });
    renderAt("lifting", "e1");
    await screen.findByText(h1Text("We’re counting."));
    edged(screen.getByTestId("status-card"));
  });

  it("draws the same edge around the result card", async () => {
    routeGet({ processing_status: "completed", user_id: "u9", competition_id: "c3" });
    renderAt("lifting", "e2");
    await screen.findByRole("link", { name: /See your result/i });
    edged(screen.getByTestId("status-card"));
  });

  it("draws the same edge around the failed card", async () => {
    routeGet({ processing_status: "failed", error_message: "pose model crashed" });
    renderAt("lifting", "e3");
    await screen.findByText(/Analysis failed/i);
    edged(screen.getByTestId("status-card"));
  });
});

describe("AnalysisStatus sitting and next set", () => {
  const CLUB = "32ca7bad-0000-4000-8000-000000000001";
  const NOW = "2026-11-18T21:20:00Z";
  const SITUP = { score: 34.5, date: "2026-11-18", at: "2026-11-18T21:00:00+00:00", attempt_id: "s1" };
  const PLANK = { score: 5, date: "2026-11-18", at: "2026-11-18T21:05:00+00:00", attempt_id: "k1" };
  const clubWith = (history: object[], pending: number, status: "live" | "ended" = "live") => ({
    ...consistencyLeaderboard,
    competition_id: CLUB,
    consistency: { ...consistencyLeaderboard.consistency!, status },
    rows: consistencyLeaderboard.rows.map((r) =>
      r.user_id === "a1" ? { ...r, history, this_week: { ...r.this_week!, pending } } : r,
    ),
  });
  let lb: object = clubWith([], 0);
  let res: object = {};
  let competition: object = {};
  const urls = () => (axios.get as jest.Mock).mock.calls.map((c) => String(c[0]));
  const boardGets = () => urls().filter((u) => u.includes("/leaderboard")).length;
  const route = () =>
    (axios.get as jest.Mock).mockImplementation((url: string) =>
      url.includes("/leaderboard")
        ? Promise.resolve({ data: lb })
        : url.includes(`/competitions/${CLUB}`)
          ? Promise.resolve({ data: { competition } })
          : Promise.resolve({ data: res }),
    );
  const flush = async () => { await act(async () => {}); await act(async () => {}); };
  const waitingResult = (processing_status: "processing" | "queued") => ({
    processing_status, user_id: "a1", competition_id: CLUB, attempt_created_at: "2026-11-18T21:10:00+00:00",
  });
  const completed = (extra: object = {}) => ({
    processing_status: "completed", user_id: "a1", competition_id: CLUB,
    attempt_created_at: "2026-11-18T21:05:00+00:00",
    report: { lift_type: "Plank", total_in_plank_s: 52 },
    ...extra,
  });

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(NOW) });
    (axios.get as jest.Mock).mockReset();
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) => (key === "userId" ? "a1" : null));
    competition = {};
    route();
  });
  afterEach(() => {
    jest.useRealTimers();
    (localStorage.getItem as jest.Mock).mockReset();
  });

  it("puts the sitting and the next set as the main action on the waiting screen", async () => {
    lb = clubWith([SITUP, PLANK], 1);
    res = waitingResult("processing");
    renderAt("lifting", "new1");
    const line = await screen.findByTestId("sitting-total");
    expect(line).toHaveTextContent(/^This sitting so far: 2 sets, 39\.5 lifts, plus this one\.$/);
    const next = screen.getByTestId("next-set");
    expect(next).toHaveTextContent(/^Record another set$/);
    expect(next).toHaveAttribute("href", `/challenges/${CLUB}?upload=1`);
    expect(next).toHaveClass("bg-primary");
    const note = screen.getByText("No arguing till it’s in.");
    const usual = screen.getByText(/This usually takes about 2 minutes/);
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(note.nextElementSibling).toBe(line);
    expect(follows(line, next)).toBe(true);
    expect(follows(next, usual)).toBe(true);
    expect(follows(usual, screen.getByText(/You can safely close this page/))).toBe(true);
  });

  it("puts the queued line first, then the sitting", async () => {
    lb = clubWith([], 0);
    res = waitingResult("queued");
    renderAt("lifting", "new2");
    const line = await screen.findByTestId("sitting-total");
    expect(line).toHaveTextContent(/^First set this sitting\.$/);
    expect(screen.getByText("Your lift is in line to be analyzed.").nextElementSibling).toBe(line);
  });

  it("never says first set while another set is still being counted", async () => {
    lb = clubWith([], 2);
    res = waitingResult("processing");
    renderAt("lifting", "new3");
    expect(await screen.findByTestId("sitting-total")).toHaveTextContent(/^This sitting so far: 2 sets being counted\.$/);
  });

  it("shows the sitting on the result and makes the next set primary, See your result secondary", async () => {
    lb = clubWith([SITUP, PLANK], 0);
    res = completed({});
    renderAt("lifting", "k1");
    const line = await screen.findByTestId("sitting-total");
    expect(line).toHaveTextContent(/^This sitting: 2 sets, 39\.5 lifts\.$/);
    expect(screen.getByTestId("consistency-result")).toContainElement(line);
    const next = screen.getByTestId("next-set");
    const see = screen.getByRole("link", { name: "See your result" });
    expect(next).toHaveClass("bg-primary");
    expect(see).toHaveClass("bg-secondary");
    expect(see).not.toHaveClass("bg-primary");
    expect(next.compareDocumentPosition(see) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("adds how many more are being counted on the result", async () => {
    lb = clubWith([SITUP, PLANK], 1);
    res = completed({});
    renderAt("lifting", "k1");
    expect(await screen.findByTestId("sitting-total")).toHaveTextContent(
      /^This sitting: 2 sets, 39\.5 lifts, 1 more being counted\.$/,
    );
  });

  it("hides the sitting on a backend without upload instants, and on someone else's result", async () => {
    lb = clubWith([{ score: 34.5, date: "2026-11-18" }, { score: 5, date: "2026-11-18" }], 0);
    res = completed({});
    const { unmount } = renderAt("lifting", "k1");
    await screen.findByTestId("consistency-result");
    await flush();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
    unmount();

    lb = clubWith([SITUP, PLANK], 0);
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) => (key === "userId" ? "b1" : null));
    renderAt("lifting", "k1");
    await screen.findByTestId("consistency-result");
    await flush();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
    expect(screen.getByTestId("next-set")).toHaveTextContent(/^Record a set$/);
  });

  it("hides the sitting three hours after the upload", async () => {
    jest.setSystemTime(new Date("2026-11-19T00:05:00Z"));
    lb = clubWith([SITUP, PLANK], 0);
    res = completed({});
    renderAt("lifting", "k1");
    await screen.findByTestId("consistency-result");
    await flush();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
  });

  it("keeps See your result primary and renders no next set when the club has ended", async () => {
    lb = clubWith([SITUP, PLANK], 0, "ended");
    res = completed({});
    renderAt("lifting", "k1");
    const see = await screen.findByRole("link", { name: "See your result" });
    await flush();
    expect(screen.queryByTestId("next-set")).toBeNull();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
    expect(see).toHaveClass("bg-primary");
  });

  it("keeps the lift picker the only primary in the Which lift was this? state", async () => {
    competition = { auto_lift_type_enabled: true };
    lb = clubWith([SITUP], 0);
    res = completed({ lift_type: "Auto", needs_lift_type: true, lift_type_confidence: 0, report: { lift_type: "auto" } });
    renderAt("lifting", "auto1");
    await screen.findByText("Which lift was this?");
    await flush();
    const next = screen.getByTestId("next-set");
    const see = screen.getByRole("link", { name: "See your result" });
    expect(next).toHaveClass("bg-secondary");
    expect(next).not.toHaveClass("bg-primary");
    expect(see).toHaveClass("bg-secondary");
    expect(see.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
  });

  it("renders no next set on bowling's waiting screen", async () => {
    res = { processing_status: "processing" };
    renderAt("bowling", "bw1");
    await screen.findByText(/Analyzing your bowling video/);
    expect(screen.queryByTestId("next-set")).toBeNull();
    expect(screen.queryByTestId("sitting-total")).toBeNull();
  });

  describe("board reads", () => {
    const settle = async () => {
      await screen.findByTestId("sitting-total");
      await flush();
    };
    const after = async (ms: number) => {
      await act(async () => { jest.advanceTimersByTime(ms); });
      await flush();
    };

    it("adds no board read for a lone set on the waiting screen, and none for another athlete", async () => {
      lb = clubWith([SITUP], 1);
      res = waitingResult("processing");
      renderAt("lifting", "new4");
      await settle();
      const before = boardGets();
      expect(before).toBe(1);
      await after(60_000);
      expect(boardGets()).toBe(before);
      expect(urls().some((u) => u.includes("/users/"))).toBe(false);
    });

    it("re-reads the board every 15 s while another set is being counted, and stops after 40", async () => {
      lb = clubWith([SITUP], 2);
      res = waitingResult("processing");
      renderAt("lifting", "new5");
      await settle();
      const before = boardGets();
      await after(14_000);
      expect(boardGets()).toBe(before);
      await after(1_000);
      expect(boardGets()).toBe(before + 1);
      await after(45_000);
      expect(boardGets()).toBe(before + 4);
      for (let i = 0; i < 50; i++) await after(15_000);
      expect(boardGets()).toBe(before + 40);
      expect(urls().some((u) => u.includes("/users/"))).toBe(false);
    });

    it("keeps the 40-read cap for the page when the waiting screen turns into the result", async () => {
      lb = clubWith([SITUP], 2);
      res = waitingResult("processing");
      renderAt("lifting", "new7");
      await settle();
      const before = boardGets();
      for (let i = 0; i < 41; i++) await after(15_000);
      expect(boardGets()).toBe(before + 40);
      const banked = { score: 20, date: "2026-11-18", at: "2026-11-18T21:10:00+00:00", attempt_id: "new7" };
      lb = clubWith([SITUP, banked], 1);
      res = { ...completed({}), attempt_created_at: "2026-11-18T21:10:00+00:00", report: { lift_type: "Pushup", total_reps: 20 } };
      await after(4_000);
      expect(await screen.findByTestId("sitting-total")).toHaveTextContent(/1 more being counted/);
      const turned = boardGets();
      expect(turned).toBe(before + 41);
      await after(60_000);
      expect(boardGets()).toBe(turned);
    });

    it("stops re-reading once nothing else is pending", async () => {
      lb = clubWith([SITUP], 2);
      res = waitingResult("processing");
      renderAt("lifting", "new6");
      await settle();
      const before = boardGets();
      lb = clubWith([SITUP], 1);
      await after(15_000);
      expect(boardGets()).toBe(before + 1);
      await after(60_000);
      expect(boardGets()).toBe(before + 1);
    });

    it("re-reads on the result only while another set is pending", async () => {
      lb = clubWith([SITUP, PLANK], 0);
      res = completed({});
      const { unmount } = renderAt("lifting", "k1");
      await settle();
      const quiet = boardGets();
      await after(60_000);
      expect(boardGets()).toBe(quiet);
      unmount();

      (axios.get as jest.Mock).mockClear();
      lb = clubWith([SITUP, PLANK], 1);
      renderAt("lifting", "k1");
      await settle();
      const busy = boardGets();
      await after(30_000);
      expect(boardGets()).toBe(busy + 2);
    });

    it("shows no sitting or next set on a stuck analysis, and does not re-read the board", async () => {
      lb = clubWith([], 2);
      res = { ...waitingResult("queued"), attempt_created_at: "2026-11-18T20:40:00+00:00", created_at: "2026-11-18T20:40:00Z", updated_at: "2026-11-18T20:40:00Z" };
      renderAt("lifting", "stuck1");
      expect(await screen.findByText("This analysis looks stuck")).toBeInTheDocument();
      await flush();
      expect(screen.queryByTestId("sitting-total")).toBeNull();
      expect(screen.queryByTestId("next-set")).toBeNull();
      const before = boardGets();
      expect(before).toBe(1);
      await after(60_000);
      expect(boardGets()).toBe(before);
    });
  });
});
