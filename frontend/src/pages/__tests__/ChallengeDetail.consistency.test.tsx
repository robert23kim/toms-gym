import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import ChallengeDetail from "../ChallengeDetail";
import * as api from "../../lib/api";
import { uploadVideo } from "../../lib/resumableUpload";
import { reportUploadError } from "../../lib/telemetry";
import type { ChallengeLeaderboard } from "../../lib/types";
import {
  CONSISTENCY_COMPETITION_ID,
  consistencyLeaderboard,
  consistencyRules,
  upcomingConsistencyLeaderboard,
} from "../../__fixtures__/consistencyLeaderboard";
import { provenance } from "../../__fixtures__/recount";
import { liveClubBoard, REPORTER_ID } from "../../__fixtures__/liveClubBoard";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: "test" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../lib/resumableUpload", () => ({ uploadVideo: jest.fn() }));
jest.mock("../../lib/telemetry", () => ({ reportUploadError: jest.fn() }));
const mockToast = jest.fn();
jest.mock("../../components/ui/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));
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

// jsdom has no scrollIntoView; the upload form scrolls itself into view on a timer.
Element.prototype.scrollIntoView = jest.fn();

const ID = CONSISTENCY_COMPETITION_ID;
const LIFTS = ["Situp", "Pushup", "Squat", "Plank"];
const description = `100 lifts a week. Situps, pushups, squats or planks. Hit it and the bar rises. - ${JSON.stringify({
  lifttypes: LIFTS,
  weightclasses: [],
  gender: "",
  mode: "consistency",
  rules: consistencyRules,
})}`;

const competition = {
  id: ID,
  name: "The 100 Club",
  start_date: "2026-01-01",
  end_date: "2099-12-27",
  description,
  lifttypes: LIFTS,
  mode: "consistency",
  rules: consistencyRules,
};

const mockGet = axios.get as jest.Mock;

type LiftRow = {
  id: string;
  participant_id: string;
  lift_type: string;
  created_at: string;
  video_url: string | null;
  status: string;
  video_deleted?: boolean;
  competition_id?: string;
  weight?: string;
};

const setup = (
  board: ChallengeLeaderboard | null,
  viewer: string | null | Error,
  comp: object = competition,
  lifts: LiftRow[] = [],
  path = `/challenges/${ID}`,
) => {
  (localStorage.getItem as jest.Mock).mockImplementation((key: string) => {
    if (viewer instanceof Error) throw viewer;
    return key === "userId" ? viewer : null;
  });
  if (board) (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  else (api.getChallengeLeaderboard as jest.Mock).mockReturnValue(new Promise(() => {}));
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  mockGet.mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition: comp } });
    if (url.endsWith(`/competitions/${ID}/participants`))
      return Promise.resolve({ data: { participants: [{ id: "a1" }, { id: "b1" }, { id: "c1" }] } });
    if (url.endsWith(`/competitions/${ID}/lifts`)) return Promise.resolve({ data: { lifts } });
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

describe("ChallengeDetail on a 100 Club board", () => {
  beforeEach(() => jest.clearAllMocks());

  it("labels the action Record a set while the board is still loading", async () => {
    setup(null, "a1");
    expect((await screen.findAllByText("Record a set")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Upload Lift")).toBeNull();
    expect(api.getChallengeLeaderboard).toHaveBeenCalled();
    expect(screen.queryByTestId("consistency-hero")).toBeNull();
  });

  it("renders the hero, the rules line, points rows and the week table", async () => {
    setup(consistencyLeaderboard, "a1");
    const hero = await screen.findByTestId("consistency-hero");
    expect(within(hero).getByTestId("consistency-week-line")).toHaveTextContent("Week 3 of 8 · 4 days left");
    expect(within(hero).getByTestId("consistency-ring-count")).toHaveTextContent("42 / 150");
    expect(within(hero).getByTestId("consistency-streak")).toHaveTextContent("2-week streak");
    expect(within(hero).getByTestId("consistency-leader-Situp")).toHaveTextContent(/leading/i);

    expect(screen.getByTestId("status-pill")).toHaveTextContent(/^Ongoing · ends Sun 27 Dec$/);
    expect(screen.getByTestId("scoring-note")).toHaveTextContent(/10 s of plank/);
    expect(screen.getByTestId("podium-score-1")).toHaveTextContent("467pts");
    expect(screen.getByTestId("podium-score-2")).toHaveTextContent("330pts");
    expect(screen.queryByTestId("standing-card")).toBeNull();

    // Cy has zero points and still lists, with this week's quota.
    const cyRow = screen.getAllByTestId("leaderboard-row").find((r) => r.textContent?.includes("Cy"));
    expect(cyRow).toBeDefined();
    expect(within(cyRow!).getByTestId("row-this-week")).toHaveTextContent("0/100 this week");

    expect(screen.getAllByText("Record a set").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Ana.*weeks/ }));
    const table = await screen.findByTestId("week-table");
    expect(within(table).getByTestId("week-row-1")).toHaveTextContent("Situp, Plank");
    expect(within(table).getByTestId("week-row-1")).toHaveTextContent("200");
    expect(within(table).getByTestId("week-row-2")).toHaveTextContent("225");
    expect(within(table).getByTestId("week-row-3")).toHaveTextContent("now");
    expect(within(table).getByTestId("week-bonus-3")).toHaveTextContent("Situp · locks Sun");
    expect(within(table).getByTestId("week-types-1")).toHaveTextContent("Situp 45 · Pushup 43 · Plank 24 (240 s)");
    expect(mockGet).not.toHaveBeenCalledWith(expect.stringContaining("/users/a1/lifts"));
  });

  it("shows anonymous visitors the week line and leaders without a ring", async () => {
    setup(consistencyLeaderboard, null);
    const hero = await screen.findByTestId("consistency-hero");
    expect(within(hero).getByTestId("consistency-week-line")).toHaveTextContent("Week 3 of 8");
    expect(within(hero).getByTestId("consistency-leader-Plank")).toHaveTextContent("Ben 100 s");
    expect(within(hero).queryByTestId("consistency-ring-count")).toBeNull();
    expect(screen.getByTestId("you-row-unknown")).toBeInTheDocument();
    expect(screen.queryByText("Not logged yet")).toBeNull();
  });

  it("on the live board with the reporter's row but no saved userId, asks who he is instead of saying nothing is logged", async () => {
    setup(liveClubBoard, null);
    await screen.findByTestId("podium");
    const unknown = screen.getByTestId("you-row-unknown");
    expect(screen.queryByText("Not logged yet")).toBeNull();
    expect(screen.queryByTestId("you-row")).toBeNull();
    expect(unknown.closest("a")).toHaveAttribute(
      "href",
      `/find-profile?next=${encodeURIComponent(`/challenges/${ID}`)}`,
    );
  });

  it("on the live board with the reporter's userId, shows his week and no empty-state row", async () => {
    setup(liveClubBoard, REPORTER_ID);
    const hero = await screen.findByTestId("consistency-hero");
    expect(within(hero).getByTestId("consistency-ring-count")).toHaveTextContent("147 / 125");
    expect(screen.queryByTestId("you-row-unknown")).toBeNull();
    expect(screen.queryByText("Not logged yet")).toBeNull();
  });

  it("keeps Not logged yet for a known viewer with no row and nothing analysing", async () => {
    setup(liveClubBoard, "someone-new");
    await screen.findByTestId("podium");
    expect(screen.getByTestId("you-row")).toHaveTextContent("Not logged yet");
    expect(screen.queryByTestId("you-row-unknown")).toBeNull();
  });

  it("says the upload is analysing for a known viewer with no row and a processing attempt", async () => {
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing", updated_at: new Date().toISOString() });
    const lifts: LiftRow[] = [
      { id: "new-1", participant_id: "someone-new", lift_type: "Squat", created_at: "2026-11-13T12:00:00+00:00", video_url: "https://storage.example/new-1.mp4", status: "pending" },
    ];
    setup(liveClubBoard, "someone-new", competition, lifts);
    await waitFor(() => expect(screen.getByTestId("you-row")).toHaveTextContent("Analysing your upload…"));
    expect(screen.getByTestId("you-row")).not.toHaveTextContent("Not logged yet");
  });

  it("remembers the uploader from the inline form's response when this browser had no userId", async () => {
    const lifts: LiftRow[] = [];
    (uploadVideo as jest.Mock).mockImplementation(async () => {
      lifts.push({ id: "new-1", participant_id: "u-new", lift_type: "Squat", created_at: "2026-11-13T12:00:00+00:00", video_url: "https://storage.example/new-1.mp4", status: "pending" });
      return { url: "https://storage.example/new-1.mp4", attempt_id: "new-1", user_id: "u-new" };
    });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing", updated_at: new Date().toISOString() });
    setup(liveClubBoard, null, competition, lifts);
    await screen.findByTestId("you-row-unknown");
    fireEvent.click(screen.getAllByText("Record a set")[0]);
    const form = (await screen.findByText("Lift Type")).closest("form")!;
    fireEvent.change(form.querySelector('input[type="email"]')!, { target: { value: "new@example.com" } });
    fireEvent.change(form.querySelector('#challenge-video-upload')!, { target: { files: [new File(["x"], "s.mp4", { type: "video/mp4" })] } });
    fireEvent.submit(form);
    await waitFor(() => expect(localStorage.setItem).toHaveBeenCalledWith("userId", "u-new"));
    await waitFor(() => expect(screen.getByTestId("you-row")).toHaveTextContent("Analysing your upload…"));
    expect(screen.queryByTestId("you-row-unknown")).toBeNull();
  });

  it("opens the upload form when Find Profile sends someone back to upload", async () => {
    setup(liveClubBoard, null, competition, [], `/challenges/${ID}?upload=1`);
    expect(await screen.findByText("Lift Type")).toBeInTheDocument();
    expect(screen.getByTestId("you-row-unknown")).toBeInTheDocument();
  });

  it("keeps the upload form closed on a plain visit", async () => {
    setup(liveClubBoard, null);
    await screen.findByTestId("you-row-unknown");
    expect(screen.queryByText("Lift Type")).toBeNull();
  });

  const submitInlineUpload = async (email: string) => {
    fireEvent.click(screen.getAllByText("Record a set")[0]);
    const form = (await screen.findByText("Lift Type")).closest("form")!;
    fireEvent.change(form.querySelector('input[type="email"]')!, { target: { value: email } });
    fireEvent.change(form.querySelector('#challenge-video-upload')!, { target: { files: [new File(["x"], "s.mp4", { type: "video/mp4" })] } });
    fireEvent.submit(form);
  };

  it("says this device now logs as the uploader, and Not me forgets them", async () => {
    (uploadVideo as jest.Mock).mockResolvedValue({ url: "https://storage.example/new-1.mp4", attempt_id: "new-1", user_id: "u-new" });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
    const store: Record<string, string> = {};
    setup(liveClubBoard, null);
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) => store[key] ?? null);
    (localStorage.setItem as jest.Mock).mockImplementation((key: string, value: string) => {
      store[key] = value;
    });
    (localStorage.removeItem as jest.Mock).mockImplementation((key: string) => {
      delete store[key];
    });
    try {
      await screen.findByTestId("you-row-unknown");
      await submitInlineUpload("friend@example.com");
      await waitFor(() => expect(mockToast).toHaveBeenCalled());
      const shown = mockToast.mock.calls[0][0];
      expect(shown.description).toMatch(/This device now logs as friend@example\.com\./);
      expect(shown.action.props.children).toBe("Not me");
      expect(store.userId).toBe("u-new");
      act(() => shown.action.props.onClick());
      expect(store.userId).toBeUndefined();
      expect(await screen.findByTestId("you-row-unknown")).toBeInTheDocument();
    } finally {
      (localStorage.setItem as jest.Mock).mockImplementation(() => undefined);
      (localStorage.removeItem as jest.Mock).mockImplementation(() => undefined);
    }
  });

  it("does not fail a finished upload when this browser cannot save the userId", async () => {
    (uploadVideo as jest.Mock).mockResolvedValue({ url: "https://storage.example/new-1.mp4", attempt_id: "new-1", user_id: "u-new" });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
    const setItem = localStorage.setItem as jest.Mock;
    setItem.mockImplementation((key: string) => {
      if (key === "userId") throw new DOMException("full", "QuotaExceededError");
    });
    try {
      setup(liveClubBoard, null);
      await screen.findByTestId("you-row-unknown");
      await submitInlineUpload("new@example.com");
      await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("new-1"));
      await waitFor(() => expect(mockToast).toHaveBeenCalled());
      expect(screen.queryByText("That one didn’t reach us. Nothing’s counted yet: send it again.")).toBeNull();
      expect(reportUploadError).not.toHaveBeenCalled();
    } finally {
      setItem.mockImplementation(() => undefined);
    }
  });

  it("says the set didn't reach us when the upload fails without server text", async () => {
    (uploadVideo as jest.Mock).mockRejectedValueOnce(Object.assign(new Error("Request failed"), { response: { status: 500, data: {} } }));
    setup(liveClubBoard, null);
    await screen.findByTestId("you-row-unknown");
    await submitInlineUpload("a1@example.com");
    expect(await screen.findByText("That one didn’t reach us. Nothing’s counted yet: send it again.")).toBeInTheDocument();
    expect(screen.queryByText(/Upload failed\. Please try again\./)).toBeNull();
  });

  it("tells a viewer who met the quota that the week is theirs and where the bar goes", async () => {
    setup(liveClubBoard, REPORTER_ID);
    expect(await screen.findByTestId("consistency-caption")).toHaveTextContent(/^Week 2’s yours\. Bar’s at 150 on Monday\.$/);
  });

  it("puts the club title in the display face", async () => {
    setup(liveClubBoard, "a1");
    expect(await screen.findByRole("heading", { name: "The 100 Club", level: 1 })).toHaveClass("font-display", "font-black");
  });

  it.each(["undefined", "null", ""])("treats a saved userId of %j as no userId and replaces it on upload", async (stored) => {
    (uploadVideo as jest.Mock).mockResolvedValue({ url: "https://storage.example/new-1.mp4", attempt_id: "new-1", user_id: "u-new" });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
    setup(liveClubBoard, stored);
    await screen.findByTestId("you-row-unknown");
    expect(screen.queryByText("Not logged yet")).toBeNull();
    await submitInlineUpload("new@example.com");
    await waitFor(() => expect(localStorage.setItem).toHaveBeenCalledWith("userId", "u-new"));
  });

  it("still renders the board when this browser's storage cannot be read", async () => {
    setup(liveClubBoard, new DOMException("denied", "SecurityError"));
    expect(await screen.findByTestId("you-row-unknown")).toBeInTheDocument();
  });

  it("does not replace a different saved userId with the uploader's", async () => {
    (uploadVideo as jest.Mock).mockResolvedValue({ url: "https://storage.example/new-1.mp4", attempt_id: "new-1", user_id: "u-other" });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
    (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
    setup(liveClubBoard, "someone-new");
    await screen.findByTestId("podium");
    fireEvent.click(screen.getAllByText("Record a set")[0]);
    const form = (await screen.findByText("Lift Type")).closest("form")!;
    fireEvent.change(form.querySelector('input[type="email"]')!, { target: { value: "other@example.com" } });
    fireEvent.change(form.querySelector('#challenge-video-upload')!, { target: { files: [new File(["x"], "s.mp4", { type: "video/mp4" })] } });
    fireEvent.submit(form);
    await waitFor(() => expect(uploadVideo).toHaveBeenCalled());
    await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalled());
    expect(localStorage.setItem).not.toHaveBeenCalledWith("userId", expect.anything());
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Logged to other@example.com’s profile. This device stays on its current profile." }),
    );
  });

  it("drops the Everyone else header when the podium holds everyone", async () => {
    setup({ ...consistencyLeaderboard, rows: consistencyLeaderboard.rows.slice(0, 2) }, null);
    await screen.findByTestId("consistency-hero");
    expect(await screen.findByTestId("you-row-unknown")).toBeInTheDocument();
    expect(screen.queryByText("Everyone else")).toBeNull();
    expect(screen.queryByTestId("leaderboard-header")).toBeNull();
  });

  it("shows the club's end day in the status pill before the leaderboard arrives", async () => {
    setup(null, null);
    expect(await screen.findByTestId("status-pill")).toHaveTextContent(/^Ongoing · ends Sun 27 Dec$/);
  });

  it("pins the phone upload button above the bottom tab bar", async () => {
    setup(null, null);
    const cta = await screen.findByTestId("mobile-upload-cta");
    expect(cta.className).toMatch(/\bfixed\b/);
    expect(cta.className).not.toMatch(/\bbottom-0\b/);
    expect(cta.className).toMatch(/\babove-tab-bar\b/);
  });

  it("keeps the day countdown on a legacy challenge", async () => {
    const legacyDescription = `Hold it. - ${JSON.stringify({ lifttypes: ["Plank"], weightclasses: [], gender: "" })}`;
    setup(null, null, { id: ID, name: "Plank Off", start_date: "2026-01-01", end_date: "2099-12-27", description: legacyDescription, lifttypes: ["Plank"] });
    expect(await screen.findByTestId("status-pill")).toHaveTextContent(/^Ongoing · \d+d left$/);
  });

  it("drops the Everyone else header on a legacy board whose podium holds everyone", async () => {
    const legacyDescription = `Hold it. - ${JSON.stringify({ lifttypes: ["Plank"], weightclasses: [], gender: "" })}`;
    const legacyBoard: ChallengeLeaderboard = {
      competition_id: ID,
      metric: "time",
      lift_types: ["Plank"],
      momentum: { joined: 1, uploaded_today: 0 },
      rows: [
        {
          rank: 1, user_id: "a1", name: "Ana", score: 61.2, best_by_lift: { Plank: 61.2 }, form_score: 88,
          steadiness: 2.1, attempt_id: "a1-best", clip_url: null, thumbnail_url: null, date: "2026-08-28",
          weight_class: null, gender: null, attempt_count: 1, history: [{ score: 61.2, date: "2026-08-28" }],
        },
      ],
    };
    setup(legacyBoard, null, { id: ID, name: "Plank Off", start_date: "2026-01-01", end_date: "2099-12-27", description: legacyDescription, lifttypes: ["Plank"] });
    await screen.findByTestId("podium");
    expect(await screen.findByTestId("you-row-unknown")).toBeInTheDocument();
    expect(screen.queryByText("Everyone else")).toBeNull();
    expect(screen.queryByTestId("leaderboard-header")).toBeNull();
    expect(screen.queryByTestId("consistency-hero")).toBeNull();
  });

  it("explains a points tie under the podium", async () => {
    const [ana, ben, cy] = consistencyLeaderboard.rows;
    setup({ ...consistencyLeaderboard, rows: [ana, { ...ben, score: ana.score, streak: 2, weeks_met: 2 }, cy] }, null);
    expect(await screen.findByTestId("consistency-tie")).toHaveTextContent(
      "Ana and Ben are tied on points; more lifts this week puts Ana ahead.",
    );
  });

  it("shows no tie line when points differ", async () => {
    setup(consistencyLeaderboard, null);
    await screen.findByTestId("podium");
    expect(screen.queryByTestId("consistency-tie")).toBeNull();
  });

  it("lists warm-up rows before week 1 instead of the empty podium state", async () => {
    setup(upcomingConsistencyLeaderboard, "a1");
    const hero = await screen.findByTestId("consistency-hero");
    expect(within(hero).getByTestId("consistency-week-line")).toHaveTextContent("Starts Monday 2 Nov");
    expect(screen.queryByText(/No entries yet/)).toBeNull();
    const you = screen.getByTestId("you-row");
    expect(within(you).getByTestId("row-this-week")).toHaveTextContent("0/100 this week · 20 warm-up");
    expect(screen.queryByTestId("podium")).toBeNull();
  });

  it("offers exactly the four lifts, hides weight for bodyweight and allows 0 for squats", async () => {
    setup(consistencyLeaderboard, "a1");
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getAllByText("Record a set")[0]);
    const select = (await screen.findByText("Lift Type")).parentElement!.querySelector("select")!;
    const options = Array.from(select.querySelectorAll("option")).map((o) => o.value);
    expect([...options].sort()).toEqual(["Plank", "Pushup", "Situp", "Squat"]);
    for (const lift of ["Situp", "Pushup", "Plank"]) {
      fireEvent.change(select, { target: { value: lift } });
      expect(screen.queryByText("Weight (lbs)")).toBeNull();
    }
    fireEvent.change(select, { target: { value: "Squat" } });
    const weight = screen.getByPlaceholderText("Enter weight") as HTMLInputElement;
    expect(weight.value).toBe("0");
    expect(weight.min).toBe("0");
    await waitFor(() => expect(api.getChallengeLeaderboard).toHaveBeenCalled());
  });

  it("opens on an air squat at weight 0 and posts 0 for a bodyweight lift", async () => {
    (uploadVideo as jest.Mock).mockRejectedValue(new Error("stop after the post"));
    setup(consistencyLeaderboard, "a1");
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getAllByText("Record a set")[0]);
    const select = (await screen.findByText("Lift Type")).parentElement!.querySelector("select")!;
    expect(select.value).toBe("Squat");
    expect((screen.getByPlaceholderText("Enter weight") as HTMLInputElement).value).toBe("0");

    fireEvent.change(select, { target: { value: "Situp" } });
    const form = select.closest("form")!;
    fireEvent.change(form.querySelector('input[type="email"]')!, { target: { value: "ana@example.com" } });
    const file = new File(["x"], "situps.mp4", { type: "video/mp4" });
    fireEvent.change(form.querySelector('#challenge-video-upload')!, { target: { files: [file] } });
    fireEvent.submit(form);
    await waitFor(() => expect(uploadVideo).toHaveBeenCalled());
    expect((uploadVideo as jest.Mock).mock.calls[0][1]).toMatchObject({ lift_type: "Situp", weight: "0" });
  });

  it("lists the viewer's uploads of the live week behind a tap, with lifts from their analysis", async () => {
    const lift = (id: string, created_at: string, lift_type: string, participant_id = "a1"): LiftRow => ({
      id,
      participant_id,
      lift_type,
      created_at,
      video_url: `https://storage.example/${id}.mp4`,
      status: "completed",
    });
    const lifts = [
      lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp"),
      lift("w3-plank", "2026-11-16T12:21:00+00:00", "Plank"),
      lift("w3-pending", "2026-11-18T12:00:00+00:00", "Pushup"),
      lift("w2-old", "2026-11-10T12:00:00+00:00", "Pushup"),
      lift("w3-ben", "2026-11-17T12:00:00+00:00", "Situp", "b1"),
    ];
    (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
      if (attemptId === "w3-situp")
        return { processing_status: "completed", report: { lift_type: "Situp", total_reps: 4, rep_metrics: [{ form_score: 90 }, { form_score: 80 }, { form_score: 40 }, { form_score: 30 }] } };
      if (attemptId === "w3-plank") return { processing_status: "completed", report: { lift_type: "Plank", total_in_plank_s: 82.79 } };
      if (attemptId === "w2-old") return { processing_status: "completed", report: { lift_type: "Pushup", total_reps: 30 } };
      return { processing_status: "processing", updated_at: new Date().toISOString() };
    });
    setup(consistencyLeaderboard, "a1", competition, lifts);
    const toggle = await screen.findByTestId("consistency-uploads-toggle");
    await waitFor(() => expect(toggle).toHaveTextContent("This week’s uploads · 3"));
    fireEvent.click(toggle);
    const list = await screen.findByTestId("consistency-uploads");
    await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+3"));
    expect(within(list).getByTestId("consistency-upload-w3-plank")).toHaveTextContent("Plank82.8 s7:21 am+8");
    expect(within(list).getByTestId("consistency-upload-w3-pending")).toHaveTextContent("analysing");
    expect(within(list).queryByTestId("consistency-upload-w2-old")).toBeNull();
    expect(within(list).queryByTestId("consistency-upload-w3-ben")).toBeNull();
    expect(within(list).getByTestId("consistency-upload-w3-situp").closest("a")).toHaveAttribute(
      "href",
      `/challenges/${ID}/participants/a1/video/w3-situp`,
    );
  });

  it("marks an upload whose count was recounted, and only that one", async () => {
    const lift = (id: string, created_at: string, lift_type: string): LiftRow => ({
      id,
      participant_id: "a1",
      lift_type,
      created_at,
      video_url: `https://storage.example/${id}.mp4`,
      status: "completed",
    });
    (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
      if (attemptId === "w3-situp")
        return {
          processing_status: "completed",
          report: {
            lift_type: "Situp",
            total_reps: 6,
            rep_metrics: [{ form_score: 90 }, { form_score: 80 }, { form_score: 40 }, { form_score: 30 }],
            recount: provenance({ first_value: 4, final_value: 6 }),
          },
        };
      return { processing_status: "completed", report: { lift_type: "Plank", total_in_plank_s: 82.79 } };
    });
    setup(consistencyLeaderboard, "a1", competition, [
      lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp"),
      lift("w3-plank", "2026-11-16T12:21:00+00:00", "Plank"),
    ]);
    fireEvent.click(await screen.findByTestId("consistency-uploads-toggle"));
    const list = await screen.findByTestId("consistency-uploads");
    await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+4"));
    expect(within(within(list).getByTestId("consistency-upload-w3-situp")).getByTestId("recount-upload-chip")).toHaveTextContent("· recounted");
    expect(within(within(list).getByTestId("consistency-upload-w3-plank")).queryByTestId("recount-upload-chip")).toBeNull();
  });

  describe("when result fetches fail", () => {
    const lift = (id: string, created_at: string, lift_type: string, participant_id = "a1"): LiftRow => ({
      id, participant_id, lift_type, created_at, video_url: `https://storage.example/${id}.mp4`, status: "completed",
    });
    const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });
    const situpDone = { processing_status: "completed", report: { lift_type: "Situp", total_reps: 2, rep_metrics: [{ form_score: 90 }, { form_score: 90 }] } };
    const openList = async () => {
      fireEvent.click(await screen.findByTestId("consistency-uploads-toggle"));
      return screen.findByTestId("consistency-uploads");
    };

    it("says couldn't load with a retry instead of analysing, and the retry brings the result back", async () => {
      let down = true;
      (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
        if (attemptId === "w3-situp" && down) throw http(500);
        return situpDone;
      });
      setup(consistencyLeaderboard, "a1", competition, [lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      const row = within(list).getByTestId("consistency-upload-w3-situp");
      await waitFor(() => expect(row).toHaveTextContent("couldn’t load"), { timeout: 5000 });
      expect(row).not.toHaveTextContent(/analysing/);
      expect((api.getLiftingResult as jest.Mock).mock.calls.filter(([a]) => a === "w3-situp")).toHaveLength(3);
      down = false;
      fireEvent.click(within(list).getByTestId("consistency-upload-action-w3-situp"));
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+2"));
    });

    it("fetches only the viewer's results, at most four at a time", async () => {
      let inFlight = 0;
      let peak = 0;
      (api.getLiftingResult as jest.Mock).mockImplementation(async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return situpDone;
      });
      const mine = Array.from({ length: 10 }, (_, i) => lift(`m${i}`, `2026-11-17T1${i}:00:00+00:00`, "Situp"));
      const others = Array.from({ length: 20 }, (_, i) => lift(`o${i}`, "2026-11-17T12:00:00+00:00", "Situp", "b1"));
      setup(consistencyLeaderboard, "a1", competition, [...mine, ...others]);
      await waitFor(() => expect(api.getLiftingResult).toHaveBeenCalledTimes(10));
      const asked = (api.getLiftingResult as jest.Mock).mock.calls.map(([a]) => a);
      expect(asked.every((a: string) => a.startsWith("m"))).toBe(true);
      expect(peak).toBeLessThanOrEqual(4);
    });

    it("Refresh re-pulls this week's rows and keeps a good result when a re-pull fails", async () => {
      let call = 0;
      (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
        call++;
        if (attemptId === "w3-plank") return { processing_status: "completed", report: { lift_type: "Plank", total_in_plank_s: 82.79 } };
        if (call <= 4) throw http(500);
        return situpDone;
      });
      setup(consistencyLeaderboard, "a1", competition, [
        lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp"),
        lift("w3-plank", "2026-11-16T12:21:00+00:00", "Plank"),
      ]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("couldn’t load"), { timeout: 5000 });
      expect(within(list).getByTestId("consistency-upload-w3-plank")).toHaveTextContent("+8");
      (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
        if (attemptId === "w3-plank") throw http(500);
        return situpDone;
      });
      const leaderboardCalls = (api.getChallengeLeaderboard as jest.Mock).mock.calls.length;
      (api.getLiftingResult as jest.Mock).mockClear();
      fireEvent.click(within(list).getByTestId("consistency-uploads-refresh"));
      expect(within(list).getByTestId("consistency-uploads-refresh")).toHaveTextContent("Refreshing…");
      await waitFor(() => expect(within(list).getByTestId("consistency-uploads-refresh")).toHaveTextContent("Couldn’t refresh"), { timeout: 5000 });
      expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+2");
      expect(within(list).getByTestId("consistency-upload-w3-plank")).toHaveTextContent("+8");
      expect((api.getChallengeLeaderboard as jest.Mock).mock.calls.length).toBeGreaterThan(leaderboardCalls);
      expect((api.getLiftingResult as jest.Mock).mock.calls.filter(([a]) => a === "w3-plank")).toHaveLength(3);
      (api.getLiftingResult as jest.Mock).mockImplementation(async () => situpDone);
      fireEvent.click(within(list).getByTestId("consistency-uploads-refresh"));
      await waitFor(() => expect(within(list).getByTestId("consistency-uploads-refresh")).toHaveTextContent("Updated"));
    }, 15000);

    it("Refresh says it couldn't refresh when the lifts list fails, not Updated", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue(situpDone);
      setup(consistencyLeaderboard, "a1", competition, [lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+2"));
      const ok = mockGet.getMockImplementation()!;
      mockGet.mockImplementation((url: string) =>
        url.endsWith(`/competitions/${ID}/lifts`) ? Promise.reject(http(500)) : ok(url),
      );
      fireEvent.click(within(list).getByTestId("consistency-uploads-refresh"));
      await waitFor(() => expect(within(list).getByTestId("consistency-uploads-refresh")).toHaveTextContent("Couldn’t refresh"));
      expect(within(list).getByTestId("consistency-uploads-refresh")).not.toHaveTextContent("Updated");
      expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+2");
    });

    it("does not claim a re-analyse when the server says the job is still in progress", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "queued", updated_at: "2026-11-17T18:30:00+00:00" });
      (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({ lifting_result_id: "r1", status: "queued", message: "Analysis already in progress" });
      setup(consistencyLeaderboard, "a1", competition, [lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("stuck"));
      fireEvent.click(within(list).getByTestId("consistency-upload-action-w3-situp"));
      await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Still analysing" })));
      expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("stuck");
    });

    it("re-pulls rows that are not settled when the app comes back to the foreground", async () => {
      let down = true;
      (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
        if (attemptId === "w3-situp" && down) throw http(503);
        return { processing_status: "completed", report: { lift_type: "Plank", total_in_plank_s: 82.79 } };
      });
      setup(consistencyLeaderboard, "a1", competition, [
        lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp"),
        lift("w3-plank", "2026-11-16T12:21:00+00:00", "Plank"),
      ]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("couldn’t load"), { timeout: 5000 });
      down = false;
      (api.getLiftingResult as jest.Mock).mockClear();
      (api.getLiftingResult as jest.Mock).mockImplementation(async () => situpDone);
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("+2"));
      expect((api.getLiftingResult as jest.Mock).mock.calls.map(([a]) => a)).toEqual(["w3-situp"]);
    });

    it("offers re-analyse on a stuck row and handles a deleted video", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing", updated_at: "2026-11-17T18:30:00+00:00" });
      (api.triggerLiftingAnalysis as jest.Mock).mockRejectedValue(http(409));
      setup(consistencyLeaderboard, "a1", competition, [lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("stuck"));
      fireEvent.click(within(list).getByTestId("consistency-upload-action-w3-situp"));
      await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Video was deleted" })));
      expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("w3-situp");
      expect(within(list).queryByTestId("consistency-upload-action-w3-situp")).toBeNull();
    });

    it("re-analyse of a stuck row requeues it and reads analysing again", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing", updated_at: "2026-11-17T18:30:00+00:00" });
      (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({ lifting_result_id: "r1", status: "queued" });
      setup(consistencyLeaderboard, "a1", competition, [lift("w3-situp", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("stuck"));
      fireEvent.click(within(list).getByTestId("consistency-upload-action-w3-situp"));
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-w3-situp")).toHaveTextContent("analysing"));
      expect(within(list).queryByTestId("consistency-upload-action-w3-situp")).toBeNull();
    });

    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

    it("a job stuck for days drops the being-analysed banner and links its status page instead", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing", updated_at: ago(3 * 86400e3) });
      setup(consistencyLeaderboard, "a1", competition, [lift("old", "2026-11-18T18:24:00+00:00", "Situp")]);
      const banner = await screen.findByTestId("stuck-banner");
      expect(banner).toHaveAttribute("href", `/lift/status/old?challenge=${ID}`);
      expect(screen.queryByTestId("processing-banner")).toBeNull();
    });

    it("a job queued 10 min ago keeps the being-analysed banner and no stuck banner", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "queued", updated_at: ago(10 * 60e3) });
      setup(consistencyLeaderboard, "a1", competition, [lift("new", "2026-11-18T18:24:00+00:00", "Situp")]);
      await screen.findByTestId("processing-banner");
      expect(screen.queryByTestId("stuck-banner")).toBeNull();
    });

    it("load, Refresh and app resume overlapping never put more than four result fetches in flight", async () => {
      let inFlight = 0;
      let peak = 0;
      const per: Record<string, number> = {};
      (api.getLiftingResult as jest.Mock).mockImplementation(async (a: string) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        per[a] = (per[a] ?? 0) + 1;
        await new Promise((r) => setTimeout(r, 30));
        inFlight--;
        return situpDone;
      });
      const mine = Array.from({ length: 24 }, (_, i) => lift(`m${i}`, `2026-11-17T${String(i).padStart(2, "0")}:00:00+00:00`, "Situp"));
      setup(consistencyLeaderboard, "a1", competition, mine);
      const list = await openList();
      fireEvent.click(within(list).getByTestId("consistency-uploads-refresh"));
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      await waitFor(() => expect(within(list).getByTestId("consistency-uploads-refresh")).toHaveTextContent("Updated"), { timeout: 8000 });
      await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
      expect(peak).toBeLessThanOrEqual(4);
      expect(Object.keys(per)).toHaveLength(24);
    }, 15000);

    it("an attempt with no video and not deleted is left out of the uploads list", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue(situpDone);
      const novideo = { ...lift("nov", "2026-11-17T18:24:00+00:00", "Situp"), video_url: null as unknown as string };
      setup(consistencyLeaderboard, "a1", competition, [novideo, lift("ok", "2026-11-17T19:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-ok")).toHaveTextContent("+2"));
      expect(within(list).queryByTestId("consistency-upload-nov")).toBeNull();
      expect(screen.getByTestId("consistency-uploads-toggle")).toHaveTextContent("· 1");
    });

    it("two app resumes within five seconds re-pull once", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue(situpDone);
      setup(consistencyLeaderboard, "a1", competition, [lift("v1", "2026-11-17T18:24:00+00:00", "Situp")]);
      await screen.findByTestId("consistency-hero");
      const liftsCalls = () => mockGet.mock.calls.filter(([u]) => String(u).endsWith("/lifts")).length;
      await waitFor(() => expect(liftsCalls()).toBe(1));
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      await waitFor(() => expect(liftsCalls()).toBe(2));
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      expect(liftsCalls()).toBe(2);
    });

    it("a second row action while one is running does nothing", async () => {
      (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "failed" });
      (api.triggerLiftingAnalysis as jest.Mock).mockReturnValue(new Promise(() => {}));
      setup(consistencyLeaderboard, "a1", competition, [lift("f1", "2026-11-17T18:24:00+00:00", "Situp"), lift("f2", "2026-11-17T19:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-action-f2")).toBeInTheDocument());
      fireEvent.click(within(list).getByTestId("consistency-upload-action-f1"));
      await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledTimes(1));
      fireEvent.click(within(list).getByTestId("consistency-upload-action-f2"));
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      expect(api.triggerLiftingAnalysis).toHaveBeenCalledTimes(1);
      expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("f1");
    });

    it("a row queued 29 min ago turns stuck a minute later without any refetch", async () => {
      jest.useFakeTimers({ now: Date.parse("2026-11-18T19:00:00Z"), doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
      try {
        (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "queued", updated_at: "2026-11-18T18:31:00Z" });
        setup(consistencyLeaderboard, "a1", competition, [lift("q29", "2026-11-17T18:24:00+00:00", "Situp")]);
        const list = await openList();
        await waitFor(() => expect(within(list).getByTestId("consistency-upload-q29")).toHaveTextContent("analysing"));
        const calls = (api.getLiftingResult as jest.Mock).mock.calls.length;
        act(() => { jest.advanceTimersByTime(61_000); });
        await waitFor(() => expect(within(list).getByTestId("consistency-upload-q29")).toHaveTextContent("stuck"));
        expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(calls);
      } finally {
        jest.useRealTimers();
      }
    });

    it("re-analyse re-reads the row first and never requeues a job that has since completed", async () => {
      let n = 0;
      (api.getLiftingResult as jest.Mock).mockImplementation(async () =>
        ++n === 1 ? { processing_status: "queued", updated_at: ago(3 * 86400e3) } : situpDone);
      setup(consistencyLeaderboard, "a1", competition, [lift("late", "2026-11-17T18:24:00+00:00", "Situp")]);
      const list = await openList();
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-late")).toHaveTextContent("stuck"));
      fireEvent.click(within(list).getByTestId("consistency-upload-action-late"));
      await waitFor(() => expect(within(list).getByTestId("consistency-upload-late")).toHaveTextContent("+2"));
      expect(api.triggerLiftingAnalysis).not.toHaveBeenCalled();
    });
  });
});

describe("another athlete's weeks on a 100 Club board", () => {
  type LiveLift = Required<LiftRow>;
  const lift = (id: string, participant_id: string, created_at: string, lift_type: string, extra: Partial<LiveLift> = {}): LiveLift => ({
    id,
    participant_id,
    competition_id: ID,
    lift_type,
    created_at,
    status: "completed",
    video_deleted: false,
    video_url: `https://storage.googleapis.com/test-bucket/videos/${id}.MOV`,
    weight: "0.00",
    ...extra,
  });
  const done = (report: Record<string, unknown>) => ({ processing_status: "completed", report });
  const results: Record<string, unknown> = {
    "a-w3-situp": done({ lift_type: "Situp", total_reps: 2, rep_metrics: [{ form_score: 90 }, { form_score: 90 }] }),
    "b-w3-plank1": done({ lift_type: "Plank", total_in_plank_s: 52.4 }),
    "b-w3-plank2": done({ lift_type: "Plank", total_in_plank_s: 51.0 }),
    "b-w2-squat1": done({ lift_type: "Squat", total_reps: 60 }),
    "b-w2-squat2": done({ lift_type: "Squat", total_reps: 40 }),
  };
  const lifts = [
    lift("a-w3-situp", "a1", "2026-11-17T15:00:00+00:00", "Situp"),
    lift("b-w3-plank1", "b1", "2026-11-17T13:05:00+00:00", "Plank"),
    lift("b-w3-plank2", "b1", "2026-11-18T23:40:00+00:00", "Plank", { video_deleted: true, video_url: null }),
    lift("b-w3-failed", "b1", "2026-11-18T12:00:00+00:00", "Plank", { status: "failed" }),
    lift("b-w2-squat1", "b1", "2026-11-10T14:00:00+00:00", "Squat"),
    lift("b-w2-squat2", "b1", "2026-11-12T22:00:00+00:00", "Squat"),
    lift("b-warmup", "b1", "2026-10-30T15:00:00+00:00", "Situp"),
  ];
  const asked = () => (api.getLiftingResult as jest.Mock).mock.calls.map(([a]) => a as string);
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const mountWith = (got: Record<string, unknown>, rows = lifts) => {
    (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
      const r = got[attemptId];
      if (r === "never") return new Promise(() => {});
      return r ?? undefined;
    });
    setup(consistencyLeaderboard, "a1", competition, rows);
  };

  beforeEach(() => jest.clearAllMocks());

  it("fetches nothing for other athletes on load, then only the opened week's results, and reopening is free", async () => {
    mountWith(results);
    await screen.findByTestId("consistency-hero");
    await waitFor(() => expect(asked()).toEqual(["a-w3-situp"]));
    await flush();
    expect(asked()).toEqual(["a-w3-situp"]);

    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const panel = await screen.findByTestId("week-uploads");
    expect(panel).toHaveAttribute("id", "week-uploads-3");
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same"));
    expect(screen.getByTestId("week-check-3")).toHaveTextContent("Uploads add up to 10, same as the board");
    expect(asked().slice(1).sort()).toEqual(["b-w3-plank1", "b-w3-plank2"]);

    expect(within(panel).getByTestId("week-upload-b-w3-plank1").closest("a")).toHaveAttribute(
      "href",
      `/challenges/${ID}/participants/b1/video/b-w3-plank1`,
    );
    expect(within(panel).getByTestId("week-upload-b-w3-plank1")).toHaveTextContent("+5");
    const deleted = within(panel).getByTestId("week-upload-b-w3-plank2");
    expect(deleted).toHaveAttribute("data-link", "false");
    expect(deleted.closest("a")).toBeNull();
    expect(deleted).toHaveTextContent("video deleted+5");
    expect(within(panel).queryByTestId("week-upload-b-w3-failed")).toBeNull();
    expect(within(panel).queryByTestId("consistency-upload-action-b-w3-plank1")).toBeNull();
    expect(within(panel).queryByRole("button", { name: /Retry|Re-analyse/ })).toBeNull();

    fireEvent.click(screen.getByTestId("week-toggle-2"));
    await waitFor(() => expect(screen.getByTestId("week-check-2")).toHaveTextContent("Uploads add up to 100, same as the board"));
    expect(asked().slice(3).sort()).toEqual(["b-w2-squat1", "b-w2-squat2"]);

    fireEvent.click(screen.getByTestId("week-toggle-3"));
    expect(await screen.findByTestId("week-check-3")).toHaveAttribute("data-state", "same");
    await flush();
    expect(asked()).toHaveLength(5);
    expect(asked()).not.toContain("b-warmup");
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(1);
  });

  it("goes amber only after one board refetch still disagrees, naming what is not counted", async () => {
    mountWith({
      ...results,
      "b-w3-plank2": { processing_status: "completed", needs_lift_type: true, report: { lift_type: "auto" } },
    });
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const line = await screen.findByTestId("week-check-3");
    await waitFor(() => expect(line).toHaveAttribute("data-state", "differs"));
    expect(line).toHaveTextContent("Board says 10, uploads add up to 5");
    expect(line).toHaveTextContent("1 upload not counted here: pick lift type");
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(2);
    await flush();
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(2);
  });

  it("can't compare when the board refetch fails, never amber, and Try again refetches it", async () => {
    mountWith({
      ...results,
      "b-w3-plank2": { processing_status: "completed", needs_lift_type: true, report: { lift_type: "auto" } },
    });
    await screen.findByTestId("consistency-hero");
    (api.getChallengeLeaderboard as jest.Mock).mockRejectedValueOnce(new Error("board down"));
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const line = await screen.findByTestId("week-check-3");
    await waitFor(() => expect(line).toHaveAttribute("data-state", "unknown"));
    expect(line).toHaveTextContent("Can’t compare yetThe board couldn’t reload");
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("week-retry-3"));
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "differs"));
    expect(api.getChallengeLeaderboard).toHaveBeenCalledTimes(3);
  });

  it("refetches the lifts list with the board before amber, so a stale list does not cry wolf", async () => {
    mountWith(results, lifts.filter((l) => l.id !== "b-w3-plank2"));
    await screen.findByTestId("consistency-hero");
    await flush();
    const base = mockGet.getMockImplementation()!;
    let freshGets = 0;
    mockGet.mockImplementation((url: string) => {
      if (!url.endsWith(`/competitions/${ID}/lifts`)) return base(url);
      freshGets++;
      return Promise.resolve({ data: { lifts } });
    });
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    await waitFor(() => expect(freshGets).toBe(1));
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same"));
    expect(screen.getByTestId("week-check-3")).toHaveTextContent("Uploads add up to 10, same as the board");
    expect(within(screen.getByTestId("week-uploads")).getByTestId("week-upload-b-w3-plank2")).toBeInTheDocument();
  });

  it("groups and times another athlete's uploads in the challenge's time zone", async () => {
    const lateNight = lifts.map((l) => (l.id === "b-w3-plank1" ? { ...l, created_at: "2026-11-18T03:30:00+00:00" } : l));
    mountWith(results, lateNight);
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const panel = await screen.findByTestId("week-uploads");
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same"));
    expect(within(panel).getByTestId("week-upload-b-w3-plank1")).toHaveTextContent("10:30 pm");
    expect(within(panel).getByText("Tue 17 Nov")).toBeInTheDocument();
  });

  it("says what is still loading or analysing instead of crying wolf", async () => {
    mountWith({
      ...results,
      "b-w3-plank2": { processing_status: "processing", updated_at: new Date().toISOString() },
      "b-w3-plank3": "never",
    }, [...lifts, lift("b-w3-plank3", "b1", "2026-11-19T12:00:00+00:00", "Plank")]);
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const line = await screen.findByTestId("week-check-3");
    await waitFor(() => expect(line).toHaveTextContent("Adding up… 2 of 3 loaded"));
    expect(line).toHaveTextContent("1 still analysing");
    await flush();
    expect(line).toHaveAttribute("data-state", "loading");
    expect(within(screen.getByTestId("week-uploads")).getByTestId("week-upload-b-w3-plank2")).toHaveTextContent("analysing");
  });

  it("can't compare while a result fails to load, asks once per opening, and Try again asks only for that row", async () => {
    let down = true;
    (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
      if (attemptId === "b-w3-plank1" && down) throw Object.assign(new Error("HTTP 500"), { response: { status: 500 } });
      return results[attemptId];
    });
    setup(consistencyLeaderboard, "a1", competition, lifts);
    await screen.findByTestId("consistency-hero");
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    const line = await screen.findByTestId("week-check-3");
    await waitFor(() => expect(line).toHaveAttribute("data-state", "unknown"), { timeout: 5000 });
    expect(line).toHaveTextContent("Can’t compare yet1 couldn’t load");
    const plank1 = () => asked().filter((a) => a === "b-w3-plank1").length;
    expect(plank1()).toBe(3);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(plank1()).toBe(3);
    down = false;
    const before = asked().length;
    fireEvent.click(screen.getByTestId("week-retry-3"));
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveAttribute("data-state", "same"));
    expect(asked().slice(before)).toEqual(["b-w3-plank1"]);
  });

  it("loads an opened week through the page's pool, at most four results at a time", async () => {
    let inFlight = 0;
    let peak = 0;
    (api.getLiftingResult as jest.Mock).mockImplementation(async (attemptId: string) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return results[attemptId] ?? done({ lift_type: "Plank", total_in_plank_s: 10.4 });
    });
    const many = Array.from({ length: 9 }, (_, i) => lift(`b-w3-many${i}`, "b1", `2026-11-19T1${i}:00:00+00:00`, "Plank"));
    setup(consistencyLeaderboard, "a1", competition, [...lifts, ...many]);
    await screen.findByTestId("consistency-hero");
    await waitFor(() => expect(asked()).toEqual(["a-w3-situp"]));
    await flush();
    peak = 0;
    fireEvent.click(screen.getByRole("button", { name: /Ben.*weeks/ }));
    await waitFor(() => expect(asked()).toHaveLength(12));
    await waitFor(() => expect(screen.getByTestId("week-check-3")).not.toHaveTextContent("Adding up… 0"));
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  it("opens the viewer's own weeks from results the page already has, without asking again", async () => {
    const mine = [
      lift("a-w3-big", "a1", "2026-11-17T15:00:00+00:00", "Situp"),
      lift("a-w1-situp", "a1", "2026-11-03T15:00:00+00:00", "Situp"),
      lift("a-w1-pushup", "a1", "2026-11-04T15:00:00+00:00", "Pushup"),
      lift("a-w1-plank", "a1", "2026-11-05T15:00:00+00:00", "Plank", { video_deleted: true, video_url: null }),
    ];
    mountWith(
      {
        "a-w3-big": done({ lift_type: "Situp", total_reps: 42 }),
        "a-w1-situp": done({ lift_type: "Situp", total_reps: 45 }),
        "a-w1-pushup": done({ lift_type: "Pushup", total_reps: 43 }),
        "a-w1-plank": done({ lift_type: "Plank", total_in_plank_s: 240.0 }),
      },
      mine,
    );
    await screen.findByTestId("consistency-hero");
    await waitFor(() => expect(asked()).toHaveLength(4));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: /Ana.*weeks/ }));
    await waitFor(() => expect(screen.getByTestId("week-check-3")).toHaveTextContent("Uploads add up to 42, same as the board"));
    expect(within(screen.getByTestId("week-uploads")).getByTestId("week-upload-a-w3-big").closest("a")).toHaveAttribute(
      "href",
      `/challenges/${ID}/participants/a1/video/a-w3-big`,
    );
    fireEvent.click(screen.getByTestId("week-toggle-1"));
    await waitFor(() => expect(screen.getByTestId("week-check-1")).toHaveTextContent("Uploads add up to 112, same as the board"));
    expect(screen.getByTestId("week-upload-a-w1-plank")).toHaveTextContent("video deleted+24");
    await flush();
    expect(asked()).toHaveLength(4);
  });

  it("an athlete with nothing this season has no week to open and costs no requests", async () => {
    mountWith(results);
    await screen.findByTestId("consistency-hero");
    await waitFor(() => expect(asked()).toEqual(["a-w3-situp"]));
    const cy = screen.getAllByTestId("leaderboard-row").find((r) => r.textContent?.includes("Cy"))!;
    fireEvent.click(within(cy).getByRole("button", { name: /Weeks/ }));
    await screen.findByTestId("week-table");
    expect(screen.queryByTestId("week-toggle-3")).toBeNull();
    expect(screen.queryByTestId("week-uploads")).toBeNull();
    await flush();
    expect(asked()).toEqual(["a-w3-situp"]);
  });

  it("leaves a legacy board's attempt history as it was: no week panel, no result requests for others", async () => {
    const legacyDescription = `Hold it. - ${JSON.stringify({ lifttypes: ["Plank"], weightclasses: [], gender: "" })}`;
    const legacyBoard: ChallengeLeaderboard = {
      competition_id: ID,
      metric: "time",
      lift_types: ["Plank"],
      momentum: { joined: 2, uploaded_today: 0 },
      rows: [
        {
          rank: 1, user_id: "a1", name: "Ana", score: 61.2, best_by_lift: { Plank: 61.2 }, form_score: 88,
          steadiness: 2.1, attempt_id: "a-w3-situp", clip_url: null, thumbnail_url: null, date: "2026-11-17",
          weight_class: null, gender: null, attempt_count: 1, history: [{ score: 61.2, date: "2026-11-17" }],
        },
        {
          rank: 2, user_id: "b1", name: "Ben", score: 52.4, best_by_lift: { Plank: 52.4 }, form_score: 80,
          steadiness: 3.0, attempt_id: "b-w3-plank1", clip_url: null, thumbnail_url: null, date: "2026-11-17",
          weight_class: null, gender: null, attempt_count: 2, history: [{ score: 52.4, date: "2026-11-17" }],
        },
      ],
    };
    (api.getLiftingResult as jest.Mock).mockResolvedValue(undefined);
    setup(legacyBoard, "a1", { id: ID, name: "Plank Off", start_date: "2026-01-01", end_date: "2099-12-27", description: legacyDescription, lifttypes: ["Plank"] }, lifts);
    const base = mockGet.getMockImplementation()!;
    mockGet.mockImplementation((url: string) =>
      url.includes("/users/b1/lifts") ? Promise.resolve({ data: { lifts: [] } }) : base(url),
    );
    fireEvent.click(await screen.findByRole("button", { name: /Ben.*2 attempts/ }));
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith(expect.stringContaining(`/users/b1/lifts?competition_id=${ID}`)));
    await flush();
    expect(screen.queryByTestId("week-table")).toBeNull();
    expect(screen.queryByTestId("week-uploads")).toBeNull();
    expect(asked().every((a) => a.startsWith("a-"))).toBe(true);
  });
});
