import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import VideoPlayer from "../VideoPlayer";
import AnalysisStatus from "../AnalysisStatus";
import * as api from "../../lib/api";
import type { LiftingResult } from "../../lib/types";
import { consistencyLeaderboard } from "../../__fixtures__/consistencyLeaderboard";
import {
  RECOUNT_ATTEMPT_ID as A,
  RECOUNT_COMPETITION_ID as C,
  RECOUNT_OWNER_ID as OWNER,
  acceptDecision,
  adminRecount,
  apiError,
  askCreated,
  ENGINE_VIDEO,
  engineAcceptedResult,
  engineKeptResult,
  finishedWeekEffect,
  liftingResult,
  plankReport,
  provenance,
  publicRecount,
  recount,
  situpReport,
  askUnverifiable,
  askVoided,
  voidedRecount,
} from "../../__fixtures__/recount";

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
  askRecount: jest.fn(),
  fetchRecounts: jest.fn(),
  countRecount: jest.fn(),
  decideRecount: jest.fn(),
}));
jest.mock("../../lib/share", () => ({ shareResult: jest.fn() }));

const repsBoard = { ...consistencyLeaderboard, competition_id: C, metric: "reps" as const, consistency: undefined, lift_types: ["Situp"] };

const route = (res: LiftingResult, board: object = repsBoard, auto = false, participant = "Tom") => {
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  (api.getLiftingResult as jest.Mock).mockResolvedValue(res);
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${C}`))
      return Promise.resolve({ data: { competition: { id: C, name: "Practice: Recount", start_date: "2026-01-01", end_date: "2099-12-27", auto_lift_type_enabled: auto } } });
    if (url.includes(`/attempts/${A}`))
      return Promise.resolve({ data: { id: A, lift_type: "Situp", weight: 0, participant_name: participant, status: "completed", video_url: null } });
    if (url.includes(`/lifting/result/${A}`)) return Promise.resolve({ data: res });
    return Promise.resolve({ data: { lifts: [] } });
  });
};

const device = ({ userId = null, adminToken = null }: { userId?: string | null; adminToken?: string | null }) =>
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) =>
    k === "userId" ? userId : k === "adminToken" ? adminToken : null,
  );

const openVideo = (search = "") =>
  render(
    <MemoryRouter initialEntries={[`/challenges/${C}/participants/${OWNER}/video/${A}${search}`]}>
      <Routes>
        <Route path="/challenges/:id/participants/:participantId/video/:videoId" element={<VideoPlayer />} />
      </Routes>
    </MemoryRouter>,
  );

const settle = async () => {
  await screen.findByText(/reps (detected|\(recounted\))|Total time held/);
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.fetchRecounts as jest.Mock).mockResolvedValue([]);
});

describe("S1-S3: the entry under the score", () => {
  test("S1 owner, eligible: 'Not right? Count it yourself', fetched with the owner's id", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo();
    expect(await screen.findByTestId("recount-entry")).toHaveTextContent("Not right? Count it yourself");
    expect(api.getLiftingResult).toHaveBeenCalledWith(A, OWNER);
  });

  test("S3 owner but not eligible: nothing", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount_eligible: false }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-entry")).toBeNull();
    expect(screen.queryByTestId("recount-mark")).toBeNull();
  });

  test("S2 device remembers nobody: find-profile hint that comes back with the sheet open", async () => {
    device({});
    route(liftingResult({ recount_eligible: undefined }));
    openVideo();
    const hint = await screen.findByRole("link", { name: "Yours? Find your profile to recount" });
    expect(hint.getAttribute("href")).toBe(
      `/find-profile?next=${encodeURIComponent(`/challenges/${C}/participants/${OWNER}/video/${A}?recount=1`)}`,
    );
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("S2 hint is not offered once the 7-day window has passed", async () => {
    device({});
    route(liftingResult({ recount_eligible: undefined, attempt_created_at: new Date(Date.now() - 8 * 864e5).toISOString() }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-find-profile")).toBeNull();
  });

  test("13.5 S2 hint is not offered on a lift the second engine does not measure", async () => {
    device({});
    route(liftingResult({ recount_eligible: undefined, lift_type: "Bench Press", report: situpReport({ lift_type: "bench press" }) }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-find-profile")).toBeNull();
  });

  test("S3 another athlete's device: no entry and no hint", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount_eligible: undefined }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-entry")).toBeNull();
    expect(screen.queryByTestId("recount-find-profile")).toBeNull();
  });
});

describe("S4-S5: the sheet", () => {
  const openSheet = async () => {
    fireEvent.click(await screen.findByTestId("recount-entry"));
    return screen.getByTestId("recount-sheet");
  };

  test("S4 reps: question, machine count, the second-engine rule, Send disabled at the machine's number; sends and shows S6/S7", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    (api.askRecount as jest.Mock).mockResolvedValue(askCreated({ reader: { status: "queued", value: null, annotated_video_url: null } }));
    openVideo();
    const sheet = await openSheet();
    expect(sheet).toHaveTextContent("How many situps did you do?");
    expect(sheet).toHaveTextContent("We counted 26.");
    expect(within(sheet).getByTestId("recount-sheet-rule")).toHaveTextContent(
      /^A second engine counts it again\. If it counts closer to your number, that count is used, up to your number\. One recount per video\.$/,
    );
    expect(sheet).not.toHaveTextContent("This board scores the weight");
    const send = within(sheet).getByRole("button", { name: "Send" });
    expect(send).toBeDisabled();
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "33" } });
    fireEvent.change(within(sheet).getByRole("textbox", { name: /Note/ }), { target: { value: "missed the middle ones" } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(screen.queryByTestId("recount-sheet")).toBeNull());
    expect(api.askRecount).toHaveBeenCalledWith(A, { user_id: OWNER, value: 33, note: "missed the middle ones" });
    const mark = screen.getByTestId("recount-mark");
    expect(mark).toHaveTextContent("Recount requested · you said 33");
    expect(mark).toHaveTextContent("Second engine is counting. About a minute.");
    expect(mark).toHaveTextContent("26 counts until then.");
    expect(mark).not.toHaveTextContent(/will check|can check|take a look|waiting for a decision/);
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("13.3 a count below the first one: the engine can't lower a count, Send disabled, nothing sent", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo();
    const sheet = await openSheet();
    const rule = within(sheet).getByTestId("recount-sheet-rule");
    const send = within(sheet).getByRole("button", { name: "Send" });
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "33" } });
    expect(rule).toHaveTextContent(/^A second engine counts it again\./);
    expect(send).toBeEnabled();
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "20" } });
    expect(rule).toHaveTextContent(/^The second engine can only add what it finds\. It can't lower a count\.$/);
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(api.askRecount).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Less" }));
    expect(within(sheet).getByLabelText("Your count")).toHaveValue("19");
    expect(send).toBeDisabled();
  });

  test("13.5 the reader is off on the server (recount_engine false): the entry still shows, with the engine rule", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount_engine: false }));
    openVideo();
    const sheet = await openSheet();
    expect(within(sheet).getByTestId("recount-sheet-rule")).toHaveTextContent(
      /^A second engine counts it again\. If it counts closer to your number, that count is used, up to your number\. One recount per video\.$/,
    );
  });

  test("13.5 a lift the second engine does not measure: no entry (eligible by lift type)", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: situpReport({ lift_type: "situp" }), lift_type: "Bench Press" }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-entry")).toBeNull();
    expect(screen.queryByTestId("recount-mark")).toBeNull();
  });

  test("13.5 a new upload (stored today, any engine) shows the entry", async () => {
    device({ userId: OWNER });
    const now = new Date().toISOString();
    route(liftingResult({ attempt_created_at: now, created_at: now, updated_at: now }));
    openVideo();
    expect(await screen.findByTestId("recount-entry")).toBeInTheDocument();
  });

  test("S4 Escape closes the sheet and the count field has focus", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo();
    const sheet = await openSheet();
    expect(within(sheet).getByLabelText("Your count")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("recount-sheet")).toBeNull();
  });

  test("S1 the entry is a 44 px tap target", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo();
    expect((await screen.findByTestId("recount-entry")).className).toMatch(/min-h-\[44px\]/);
  });

  test("S5 already asked (another tab): the sheet closes and the page takes the request over", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    (api.askRecount as jest.Mock).mockRejectedValue(apiError(409, "already_asked", { recount: publicRecount() }));
    openVideo();
    const sheet = await openSheet();
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "33" } });
    (api.getLiftingResult as jest.Mock).mockResolvedValue(liftingResult({ recount: recount(), recount_eligible: false }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.queryByTestId("recount-sheet")).toBeNull());
    expect(await screen.findByText("Recount requested · you said 33")).toBeInTheDocument();
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("S4 a non-integer rep count keeps Send disabled", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo();
    const sheet = await openSheet();
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "30.5" } });
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeDisabled();
  });

  test("13.3 plank stored at 39.04 s: the sheet starts at 39.0 with no lower-count line, and Send waits for a change", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: plankReport({ total_in_plank_s: 39.04 }), lift_type: "Plank" }));
    openVideo();
    const sheet = await openSheet();
    expect(within(sheet).getByLabelText("Seconds held")).toHaveValue("39.0");
    expect(within(sheet).getByTestId("recount-sheet-rule")).not.toHaveTextContent("It can't lower a count.");
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.change(within(sheet).getByLabelText("Seconds held"), { target: { value: "38.9" } });
    expect(within(sheet).getByTestId("recount-sheet-rule")).toHaveTextContent("It can't lower a count.");
    fireEvent.change(within(sheet).getByLabelText("Seconds held"), { target: { value: "41" } });
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeEnabled();
  });

  test("13.9 a plank the server answers unverifiable at once: the sheet promises no engine and says the request is used", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: plankReport({ total_in_plank_s: 38.99 }), lift_type: "Plank", recount_engine: false, recount_unverifiable: true }));
    openVideo();
    expect(await screen.findByTestId("recount-entry")).toBeInTheDocument();
    const sheet = await openSheet();
    const rule = within(sheet).getByTestId("recount-sheet-rule");
    expect(rule).toHaveTextContent(
      /^The second engine doesn't re-check planks yet, so 39\.0 s will stand\. Sending records your number and uses this video's one recount\.$/,
    );
    expect(sheet).not.toHaveTextContent(/counts it again|that count is used|Tom/);
    fireEvent.change(within(sheet).getByLabelText("Seconds held"), { target: { value: "38.9" } });
    expect(rule).toHaveTextContent(/^The second engine can only add what it finds\. It can't lower a count\.$/);
    fireEvent.change(within(sheet).getByLabelText("Seconds held"), { target: { value: "54" } });
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeEnabled();
  });

  test("13.9 a plank with the field absent (an older backend) keeps the engine rule", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: plankReport(), lift_type: "Plank" }));
    openVideo();
    const sheet = await openSheet();
    expect(within(sheet).getByTestId("recount-sheet-rule")).toHaveTextContent(/^A second engine counts it again\./);
  });

  test("S4 plank: seconds with one decimal", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: plankReport(), lift_type: "Plank" }));
    (api.askRecount as jest.Mock).mockResolvedValue(askCreated({ metric: "hold_s", machine_value: 79.1, claimed_value: 85.5 }));
    openVideo();
    const sheet = await openSheet();
    expect(sheet).toHaveTextContent("How long did you hold?");
    expect(sheet).toHaveTextContent("We counted 79.1 s.");
    fireEvent.change(within(sheet).getByLabelText("Seconds held"), { target: { value: "85.5" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.askRecount).toHaveBeenCalledWith(A, { user_id: OWNER, value: 85.5 }));
  });

  test("S4 weight board adds the rank line", async () => {
    device({ userId: OWNER });
    route(liftingResult(), { ...repsBoard, metric: "weight" });
    openVideo();
    expect(await openSheet()).toHaveTextContent("This board scores the weight you entered, so your rank will not change.");
  });

  test.each([
    [apiError(422, "within_tolerance", { machine_value: 26 }), "That's within a rep of 26, so nothing would change."],
    [apiError(409, "not_ready"), "Still analysing, try when it ends."],
    [apiError(409, "too_late"), "Too late: recounts are open for 7 days after upload."],
    [apiError(409, "challenge_ended"), "This challenge has ended."],
    [apiError(429, "rate_limited"), "You have 3 recounts waiting. Try again after one is answered."],
    [apiError(429, "rate_limited", { scope: "overall" }), "Too many recounts are waiting right now. Try again tomorrow."],
    [apiError(403, "not_owner"), "This isn't your lift on this device."],
    [apiError(422, "claim_below_first"), "The second engine can only add what it finds. It can't lower a count."],
    [apiError(503, "not_configured"), "Recounts aren't switched on yet."],
    [new Error("Network Error"), "Couldn't send. Check your connection and try again."],
  ])("S5 error %#: shown inside the sheet", async (err, copy) => {
    device({ userId: OWNER });
    route(liftingResult());
    (api.askRecount as jest.Mock).mockRejectedValue(err);
    openVideo();
    const sheet = await openSheet();
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "27" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Send" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(copy);
    expect(screen.getByTestId("recount-sheet")).toBeInTheDocument();
  });

  test("?recount=1 opens the sheet on arrival", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openVideo("?recount=1");
    expect(await screen.findByTestId("recount-sheet")).toBeInTheDocument();
  });
});

describe("public view when the server reveals the claim (counted, decided, own)", () => {
  test("S6 a visitor sees 'Recount requested' without the claim even when the object carries it", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount: recount({ note: undefined }), recount_eligible: undefined }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Recount requested$/);
  });

  test("S15 a visitor sees no 'You said' on a kept request that carries the claim", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount: recount({ status: "kept", final_value: 26, note: undefined }), recount_eligible: undefined }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Checked from the video: 26 stands\.$/);
  });
});

describe("S6/S7 sent (section 12.1, 12.4)", () => {
  test("S6 public view of an open request: 'Recount requested' only", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount: publicRecount(), recount_eligible: undefined }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Recount requested$/);
  });

  test("S6/S7 engine running, owner view: three lines and no 'check by' line (13.5 copy)", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: situpReport({ total_reps: 5 }), recount: recount({ machine_value: 5, claimed_value: 19, reader: { status: "processing", value: null, annotated_video_url: null } }) }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Recount requested · you said 19Second engine is counting\. About a minute\.5 counts until then\.$/);
  });

  test("12.1.3 the engine failed or an apply guard refused (reader failed): 'couldn't read', the request stays open", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ reader: { status: "failed", value: null, annotated_video_url: null } }) }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent("Second engine couldn't read this video.");
    expect(mark).toHaveTextContent("26 counts until then.");
    expect(mark).not.toHaveTextContent(/Second engine counted/);
  });

  test("13.5 an open row the engine was not offered (made before revision 2): no person named, no date", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: recount() }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Recount requested · you said 33No second engine for this one yet\.26 counts until then\.$/);
  });

  test("12.2 reopened after an engine keep (decided_by cleared, reader completed): the engine's count, no person named", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ decided_by: null, reader: { status: "completed", value: 26, annotated_video_url: null } }), recount_eligible: false }));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Recount requested · you said 33Second engine counted 26\.26 counts until then\.$/);
  });

  test("F3 the admin's own open request: the public sees 'Recount requested' only, no own-recount disclosure", async () => {
    device({});
    route(liftingResult({ recount: publicRecount({ own: true, claimant_name: "Tom", claimed_value: 19 }), recount_eligible: undefined }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Recount requested$/);
  });
});

describe("S7 polling", () => {
  afterEach(() => jest.useRealTimers());

  test("a request closed on a timeout (reader still 'queued', as the backend returns it) is not polled", async () => {
    jest.useFakeTimers();
    device({ userId: OWNER });
    route(liftingResult({ recount: voidedRecount("reader_timeout"), recount_eligible: true }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^We couldn't re-check this one right now\. 26 stands\. You can ask again\.$/);
    const base = (api.getLiftingResult as jest.Mock).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(20000);
    });
    expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(base);
  });

  test("an engine-kept row being re-read keeps its earlier reading on the line and is not polled", async () => {
    jest.useFakeTimers();
    device({ userId: OWNER });
    route(engineKeptResult("owner", { reader: { status: "queued", value: 24, annotated_video_url: null } }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent("Second engine counted 24. 26 stands. You said 33.");
    const base = (api.getLiftingResult as jest.Mock).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(20000);
    });
    expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(base);
  });

  test("polls every 4 s while the reader runs and stops after 15 minutes", async () => {
    jest.useFakeTimers();
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ reader: { status: "processing", value: null, annotated_video_url: null } }) }));
    openVideo();
    await screen.findByText("Second engine is counting. About a minute.");
    const base = (api.getLiftingResult as jest.Mock).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(4100);
    });
    expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(base + 1);
    expect((api.getLiftingResult as jest.Mock).mock.calls.at(-1)).toEqual([A, OWNER]);
    await act(async () => {
      jest.advanceTimersByTime(16 * 60 * 1000);
    });
    const after = (api.getLiftingResult as jest.Mock).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(60 * 1000);
    });
    expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(after);
    expect(after).toBeLessThan(base + 240);
    expect(screen.getByText("Second engine hasn't finished yet. We'll email you the result.")).toBeInTheDocument();
    expect(screen.queryByText("Second engine is counting. About a minute.")).toBeNull();
  });

  test("a finished reader stops the polling", async () => {
    jest.useFakeTimers();
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ reader: { status: "processing", value: null, annotated_video_url: null } }) }));
    openVideo();
    await screen.findByText("Second engine is counting. About a minute.");
    (api.getLiftingResult as jest.Mock).mockResolvedValue(engineAcceptedResult({}, "owner"));
    await act(async () => {
      jest.advanceTimersByTime(4100);
    });
    expect(await screen.findByText("Second engine counted 19")).toBeInTheDocument();
    expect(screen.getByText("19 reps (recounted)")).toBeInTheDocument();
    const n = (api.getLiftingResult as jest.Mock).mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(20000);
    });
    expect((api.getLiftingResult as jest.Mock).mock.calls.length).toBe(n);
  });
});

describe("S9-S12: admin on the result page", () => {
  test("S9 the admin's own request: final count prefilled, Use and Keep", async () => {
    device({ userId: OWNER, adminToken: "tok" });
    const own = { own: true, claimed_value: 19, machine_value: 5 };
    route(liftingResult({ report: situpReport({ total_reps: 5 }), recount: recount(own) }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ ...own, note: null })]);
    (api.decideRecount as jest.Mock).mockResolvedValue(acceptDecision({ own: true, final_value: 19, machine_value: 5 }));
    openVideo();
    const row = await screen.findByTestId("recount-admin-row");
    expect(api.fetchRecounts).toHaveBeenCalledWith({ attemptId: A, status: "all" });
    expect(within(row).getByLabelText("Final count")).toHaveValue("19");
    expect(within(row).getByRole("button", { name: "Use 19" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Keep 5" })).toBeInTheDocument();
    expect(screen.getByTestId("recount-mark")).toHaveTextContent("Recount requested · you said 19");
    fireEvent.click(within(row).getByRole("button", { name: "Use 19" }));
    await waitFor(() =>
      expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "accept", final_value: 19, confirm_finished_week: false }),
    );
  });

  test("12.2 no blind step: S11 at once with claim, note and engine; a typed count goes with Use in one call", async () => {
    device({ userId: OWNER, adminToken: "tok" });
    const full = { claimed_value: 33, note: "missed the middle ones", reader: { status: "failed" as const, value: null, annotated_video_url: null } };
    route(liftingResult({ recount: recount(full) }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(full)]);
    (api.decideRecount as jest.Mock).mockResolvedValue(acceptDecision({ final_value: 30, reviewer_value: 30 }));
    openVideo();
    const row = await screen.findByTestId("recount-admin-row");
    expect(row).toHaveTextContent("They said 33");
    expect(row).toHaveTextContent("We counted 26 · second engine couldn't read it");
    expect(row).toHaveTextContent("missed the middle ones");
    expect(row).not.toHaveTextContent("Count it from the video first");
    expect(within(row).queryByRole("button", { name: "Save my count" })).toBeNull();
    expect(screen.getByTestId("recount-mark")).toHaveTextContent("Recount requested · you said 33");
    expect(within(row).getByLabelText("Your count")).toHaveValue("");
    expect(within(row).queryByRole("button", { name: /^Use/ })).toBeNull();
    fireEvent.change(within(row).getByLabelText("Your count"), { target: { value: "30" } });
    expect(row).toHaveTextContent("Will apply 30 (held between 26 and 33).");
    fireEvent.click(within(row).getByRole("button", { name: "Use 30" }));
    await waitFor(() =>
      expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "accept", final_value: 30, confirm_finished_week: false }),
    );
    expect(api.countRecount).not.toHaveBeenCalled();
  });

  test("12.2 Keep needs no count", async () => {
    device({ adminToken: "tok" });
    route(liftingResult({ recount: publicRecount(), recount_eligible: undefined }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount()]);
    (api.decideRecount as jest.Mock).mockResolvedValue({ outcome: "kept", recount: adminRecount({ status: "kept", final_value: 26 }) });
    openVideo();
    const row = await screen.findByTestId("recount-admin-row");
    fireEvent.click(within(row).getByRole("button", { name: "Keep 26" }));
    await waitFor(() => expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "keep" }));
    expect(api.countRecount).not.toHaveBeenCalled();
  });

  test("S11 when the clamp lands on the machine's number only Keep is shown", async () => {
    device({ adminToken: "tok" });
    route(liftingResult({ recount: publicRecount(), recount_eligible: undefined }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ claimed_value: 33, reviewer_value: 20 })]);
    openVideo();
    const row = await screen.findByTestId("recount-admin-row");
    expect(row).toHaveTextContent("Will apply 26 (held between 26 and 33).");
    expect(within(row).queryByRole("button", { name: /^Use/ })).toBeNull();
    expect(within(row).getByRole("button", { name: "Keep 26" })).toBeInTheDocument();
  });

  test("S12 a finished 100 Club week asks for confirmation with the board effect, then applies", async () => {
    device({ adminToken: "tok" });
    route(liftingResult({ recount: publicRecount(), recount_eligible: undefined }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ claimed_value: 33, reviewer_value: 33, week_finished: true })]);
    (api.decideRecount as jest.Mock)
      .mockRejectedValueOnce(apiError(409, "confirm_needed", { board_effect: finishedWeekEffect }))
      .mockRejectedValueOnce(apiError(409, "confirm_needed", { board_effect: finishedWeekEffect }))
      .mockResolvedValueOnce(acceptDecision());
    openVideo();
    const row = await screen.findByTestId("recount-admin-row");
    fireEvent.click(within(row).getByRole("button", { name: "Use 33" }));
    const dialog = await screen.findByRole("dialog", { name: "This changes a finished week" });
    expect(within(dialog).getByRole("button", { name: "Apply" })).toHaveFocus();
    expect(dialog).toHaveTextContent("Week 6: 92 -> 101 lifts, quota met");
    expect(dialog).toHaveTextContent("Week 7 quota: 100 -> 125");
    expect(dialog).toHaveTextContent("Points: 92 -> 151");
    expect(api.decideRecount).toHaveBeenLastCalledWith("r-1", { decision: "accept", confirm_finished_week: false });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "This changes a finished week" })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Use 33" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "This changes a finished week" })).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(api.decideRecount).toHaveBeenLastCalledWith("r-1", { decision: "accept", confirm_finished_week: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("a decided request shows no inline admin controls", async () => {
    device({ userId: OWNER, adminToken: "tok" });
    route(liftingResult({ recount: recount({ status: "accepted", final_value: 33 }), recount_eligible: false }));
    (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ status: "accepted", final_value: 33, claimed_value: 33, reviewer_value: 33 })]);
    openVideo();
    await screen.findByTestId("recount-mark");
    await waitFor(() => expect(api.fetchRecounts).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("recount-admin-row")).toBeNull();
  });

  test("no admin token: no admin row is fetched", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: recount() }));
    openVideo();
    await screen.findByTestId("recount-mark");
    expect(api.fetchRecounts).not.toHaveBeenCalled();
    expect(screen.queryByTestId("recount-admin-row")).toBeNull();
  });
});

describe("S13-S19: decided", () => {
  const accepted = (over: object = {}) =>
    liftingResult({
      report: situpReport({ total_reps: 33, recount: provenance() }),
      recount: recount({ status: "accepted", final_value: 33, decided_at: "2026-12-14T17:00:00Z", reader: { status: "completed", value: 26, annotated_video_url: null } }),
      recount_eligible: false,
      ...over,
    });

  test("S13 public: '(recounted)', the first count, the engine line, relabels and the video note", async () => {
    device({});
    route(accepted());
    openVideo();
    expect(await screen.findByText("33 reps (recounted)")).toBeInTheDocument();
    const mark = screen.getByTestId("recount-mark");
    expect(mark).toHaveTextContent("Recounted from the video: 33");
    expect(mark).toHaveTextContent("(first count 26)");
    expect(mark).toHaveTextContent("Second engine counted 26.");
    expect(screen.getByText("Whole set · 26 reps measured")).toBeInTheDocument();
    expect(screen.getByText("Focus on form — 4 of 26 reps measured were flagged.")).toBeInTheDocument();
    expect(screen.getByTestId("board-score")).toHaveTextContent("Board score 27.5 · added reps count half");
    expect(screen.getByTestId("recount-video-note")).toHaveTextContent("The video’s own counter shows the first count.");
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("S13 a recount below the clean count shows min(clean, total)", async () => {
    device({});
    route(
      liftingResult({
        report: situpReport({ total_reps: 20, recount: provenance({ final_value: 20 }) }),
        recount: recount({ status: "accepted", final_value: 20 }),
      }),
    );
    openVideo();
    expect(await screen.findByTestId("board-score")).toHaveTextContent("Board score 20 · 20 clean of 20 · sloppy reps count half");
  });

  test("S13 accepted by the second engine (public): its count, the first count, its video; no 'agrees'", async () => {
    device({});
    route(engineAcceptedResult());
    openVideo();
    expect(await screen.findByText("19 reps (recounted)")).toBeInTheDocument();
    const mark = screen.getByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Second engine counted 19\(first count 5\)Watch its video$/);
    expect(within(mark).getByRole("link", { name: "Watch its video" })).toHaveAttribute("href", ENGINE_VIDEO);
    expect(mark).not.toHaveTextContent(/agree|confirm|Recounted from the video/i);
  });

  test("S13 the clamp held the number at the athlete's count", async () => {
    device({});
    route(engineAcceptedResult({ engine: 21, claim: 19 }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent("Second engine counted 21. 19 used, the count given(first count 5)");
  });

  test("12.2 the admin's own request decided by the engine carries no own-recount disclosure", async () => {
    device({});
    const res = engineAcceptedResult();
    route({ ...res, recount: { ...res.recount!, own: true, claimant_name: "Tom" } });
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent(/^Second engine counted 19\(first count 5\)Watch its video$/);
  });

  test("S13 engine decision read from report.recount.by when the row has no decided_by", async () => {
    device({});
    const res = engineAcceptedResult();
    route({ ...res, recount: { ...res.recount!, decided_by: undefined } });
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Second engine counted 19\(first count 5\)Watch its video$/);
  });

  test("S15 kept by the engine: public line, the owner adds their claim", async () => {
    device({ userId: "someone-else" });
    route(engineKeptResult());
    const { unmount } = openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Second engine counted 26\. 26 stands\.$/);
    unmount();
    device({ userId: OWNER });
    route(engineKeptResult("owner"));
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent("Second engine counted 26. 26 stands. You said 33.");
    expect(mark).not.toHaveTextContent(/agree|confirm/i);
  });

  test("R8 a plank kept mark compares the shown value, not raw floats", async () => {
    device({});
    route(
      liftingResult({
        report: plankReport({ total_in_plank_s: 79.134 }),
        lift_type: "Plank",
        recount: recount({ metric: "hold_s", status: "kept", decided_by: "second_engine", machine_value: 79.13, final_value: 79.13, claimed_value: 95, note: undefined, reader: { status: "completed", value: 80.2, annotated_video_url: null } }),
        recount_eligible: undefined,
      }),
    );
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Second engine counted 80\.2 s\. 79\.1 s stands\.$/);
  });

  test("S13 plank engine accept within float noise reads as an exact count, not 'held'", async () => {
    device({});
    route(
      liftingResult({
        report: plankReport({ total_in_plank_s: 85.5, recount: provenance({ metric: "hold_s", first_value: 79.1, final_value: 85.5, by: "second_engine" }) }),
        lift_type: "Plank",
        recount: recount({ metric: "hold_s", status: "accepted", decided_by: "second_engine", machine_value: 79.1, final_value: 85.5, claimed_value: 90, note: undefined, reader: { status: "completed", value: 85.5000001, annotated_video_url: null } }),
        recount_eligible: undefined,
      }),
    );
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Second engine counted 85\.5 s\(first count 79\.1 s\)$/);
  });

  test("R8 a kept mark hides once a later analysis changed the count", async () => {
    device({});
    route({ ...engineKeptResult(), report: situpReport({ total_reps: 24 }) });
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-mark")).toBeNull();
  });

  test("S14 the admin's own recount is disclosed with the claimant's name", async () => {
    device({});
    route(
      accepted({
        report: situpReport({ total_reps: 19, recount: provenance({ own: true, first_value: 5, final_value: 19 }) }),
        recount: recount({ status: "accepted", own: true, machine_value: 5, final_value: 19 }),
      }),
    );
    openVideo();
    const mark = await screen.findByTestId("recount-mark");
    expect(mark).toHaveTextContent("Tom's own recount: 19");
    expect(mark).toHaveTextContent("(first count 5)");
  });

  test("S15 kept: public line; the owner also sees their claim", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount: publicRecount({ status: "kept", final_value: 26 }), recount_eligible: undefined }));
    const { unmount } = openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^Checked from the video: 26 stands\.$/);
    unmount();
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ status: "kept", final_value: 26 }), recount_eligible: false }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent("Checked from the video: 26 stands. You said 33.");
  });

  test("13.3 S16 unverifiable, owner view: we can't re-check, the first count stands", async () => {
    device({ userId: OWNER });
    route(
      liftingResult({
        report: situpReport({ total_reps: 5 }),
        recount: recount({ status: "unverifiable", machine_value: 5, claimed_value: 19 }),
        recount_eligible: false,
      }),
    );
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^We can't re-check this one\. 5 stands\.$/);
  });

  test("S17 lapsed: owner sees it, a visitor does not", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: recount({ lapsed: true }), recount_eligible: false }));
    const { unmount } = openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent("Not checked in time. 26 stands.");
    unmount();
    device({ userId: "someone-else" });
    route(liftingResult({ recount: publicRecount({ lapsed: true }), recount_eligible: undefined }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-mark")).toBeNull();
  });

  test("S18 reverted", async () => {
    device({});
    route(liftingResult({ recount: publicRecount({ status: "reverted" }), recount_eligible: undefined }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent("Recount undone: 26 stands.");
  });

  test("13.3 S19 a void row in the owner view: couldn't re-check, the first count stands, and the entry is back", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: voidedRecount("reader_timeout"), recount_eligible: true }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(
      /^We couldn't re-check this one right now\. 26 stands\. You can ask again\.$/,
    );
    expect(screen.getByTestId("recount-entry")).toBeInTheDocument();
  });

  test("13.3 a void row after a re-analysis: the live count stands, and the sheet starts from it", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: situpReport({ total_reps: 20 }), recount: voidedRecount("reader_timeout"), recount_eligible: true }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^We couldn't re-check this one right now\. 20 stands\. You can ask again\.$/);
    fireEvent.click(screen.getByTestId("recount-entry"));
    const sheet = screen.getByTestId("recount-sheet");
    expect(sheet).toHaveTextContent("We counted 20.");
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "24" } });
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeEnabled();
  });

  test("13.3 a void row the owner can no longer ask on (challenge ended): no 'ask again', no entry", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: voidedRecount("challenge_ended"), recount_eligible: false }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toHaveTextContent(/^We couldn't re-check this one right now\. 26 stands\.$/);
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("13.3 a void row is not shown to a visitor", async () => {
    device({ userId: "someone-else" });
    route(liftingResult({ recount: voidedRecount("reader_timeout"), recount_eligible: undefined }));
    openVideo();
    await settle();
    expect(screen.queryByTestId("recount-mark")).toBeNull();
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });
});

describe("13.3 every request ends decided", () => {
  const askWith = async (reply: () => Promise<unknown>, value = "33") => {
    device({ userId: OWNER });
    route(liftingResult());
    (api.askRecount as jest.Mock).mockImplementation(reply);
    openVideo();
    fireEvent.click(await screen.findByTestId("recount-entry"));
    const sheet = screen.getByTestId("recount-sheet");
    fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.queryByTestId("recount-sheet")).toBeNull());
  };

  test("the ask comes back void (reader off, dispatch off, enqueue failed): the line, and the entry stays", async () => {
    await askWith(() => Promise.resolve(askVoided("dispatch_off")));
    expect(screen.getByTestId("recount-mark")).toHaveTextContent(/^We couldn't re-check this one right now\. 26 stands\. You can ask again\.$/);
    expect(screen.getByTestId("recount-entry")).toBeInTheDocument();
  });

  test("the ask comes back 201 with no recount object (void hidden by the owner view): the same line, the entry stays", async () => {
    await askWith(() => Promise.resolve({ recount: null }));
    expect(screen.getByTestId("recount-mark")).toHaveTextContent(/^We couldn't re-check this one right now\. 26 stands\. You can ask again\.$/);
    expect(screen.getByTestId("recount-entry")).toBeInTheDocument();
  });

  test("the ask comes back unverifiable: we can't re-check, the first count stands, no entry", async () => {
    await askWith(() => Promise.resolve(askUnverifiable()));
    expect(screen.getByTestId("recount-mark")).toHaveTextContent(/^We can't re-check this one\. 26 stands\.$/);
    expect(screen.queryByTestId("recount-entry")).toBeNull();
  });

  test("the reader fails or times out while the page polls: the line, and the entry is back", async () => {
    jest.useFakeTimers();
    try {
      device({ userId: OWNER });
      route(liftingResult({ recount: recount({ reader: { status: "processing", value: null, annotated_video_url: null } }), recount_eligible: false }));
      openVideo();
      await screen.findByText("Second engine is counting. About a minute.");
      (api.getLiftingResult as jest.Mock).mockResolvedValue(liftingResult({ recount: null, recount_eligible: true }));
      await act(async () => {
        jest.advanceTimersByTime(4100);
      });
      expect(await screen.findByTestId("recount-entry")).toBeInTheDocument();
      expect(screen.getByTestId("recount-mark")).toHaveTextContent(
        /^We couldn't re-check this one right now\. 26 stands\. You can ask again\.$/,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  test("a fresh load with no request shows the entry and no failure line", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount: null, recount_eligible: true }));
    openVideo();
    await screen.findByTestId("recount-entry");
    expect(screen.queryByTestId("recount-mark")).toBeNull();
  });
});

describe("13.5 no person is named on any athlete screen", () => {
  const athleteStates: [string, Partial<LiftingResult>][] = [
    ["entry", {}],
    ["running", { recount: recount({ reader: { status: "queued", value: null, annotated_video_url: null } }), recount_eligible: false }],
    ["not offered (old row)", { recount: recount(), recount_eligible: false }],
    ["failed (old row)", { recount: recount({ reader: { status: "failed", value: null, annotated_video_url: null } }), recount_eligible: false }],
    ["reopened", { recount: recount({ reader: { status: "completed", value: 26, annotated_video_url: null } }), recount_eligible: false }],
    ["engine accepted", engineAcceptedResult({}, "owner")],
    ["engine kept", engineKeptResult("owner")],
    ["unverifiable", { recount: recount({ status: "unverifiable" }), recount_eligible: false }],
    ["void", { recount: voidedRecount("reader_timeout"), recount_eligible: true }],
    ["lapsed", { recount: recount({ lapsed: true }), recount_eligible: false }],
    ["reverted", { recount: recount({ status: "reverted" }), recount_eligible: false }],
  ];

  test.each(athleteStates)("owner view, %s: the page text has no 'Tom'", async (_name, over) => {
    device({ userId: OWNER });
    route(liftingResult(over), repsBoard, false, "Jess");
    openVideo();
    await settle();
    await waitFor(() => expect(screen.queryByTestId("recount-entry") ?? screen.queryByTestId("recount-mark")).not.toBeNull());
    expect(document.body.textContent).not.toMatch(/\bTom\b/);
    const entry = screen.queryByTestId("recount-entry");
    if (entry) {
      fireEvent.click(entry);
      const sheet = screen.getByTestId("recount-sheet");
      expect(document.body.textContent).not.toMatch(/\bTom\b/);
      fireEvent.change(within(sheet).getByLabelText("Your count"), { target: { value: "20" } });
      expect(document.body.textContent).not.toMatch(/\bTom\b/);
    }
  });
});

describe("re-run lock on the result page", () => {
  test.each([
    ["open", recount(), false],
    ["accepted", recount({ status: "accepted", final_value: 33 }), false],
    ["lapsed", recount({ lapsed: true }), true],
    ["kept", recount({ status: "kept" }), true],
    ["none", null, true],
  ])("%s request: Re-analyze shown = %p", async (_n, r, shown) => {
    device({ userId: OWNER });
    route(liftingResult({ recount: r, recount_eligible: false }));
    openVideo();
    await settle();
    expect(!!screen.queryByRole("button", { name: "Re-analyze" })).toBe(shown);
  });

  test("the lift-type Change is withdrawn while a request is open (it would be refused)", async () => {
    device({ userId: OWNER });
    const club = { ...consistencyLeaderboard, competition_id: C, lift_types: ["Situp", "Pushup"] };
    route(liftingResult({ lift_type_source: "auto", lift_type_confidence: 0.95, recount: recount(), recount_eligible: false }), club, true);
    openVideo();
    const line = await screen.findByTestId("lift-type-line");
    expect(within(line).queryByRole("button", { name: "Change" })).toBeNull();
  });

  test("the lift-type Change stays without a request", async () => {
    device({ userId: OWNER });
    const club = { ...consistencyLeaderboard, competition_id: C, lift_types: ["Situp", "Pushup"] };
    route(liftingResult({ lift_type_source: "auto", lift_type_confidence: 0.95 }), club, true);
    openVideo();
    const line = await screen.findByTestId("lift-type-line");
    expect(within(line).getByRole("button", { name: "Change" })).toBeInTheDocument();
  });

  test("plank card hides Re-analyze while a request is open", async () => {
    device({ userId: OWNER });
    route(liftingResult({ report: plankReport(), recount: recount({ metric: "hold_s", machine_value: 79.1 }), recount_eligible: false }));
    openVideo();
    expect(await screen.findByTestId("recount-mark")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Re-analyze" })).toBeNull();
  });
});

describe("status page", () => {
  const openStatus = () =>
    render(
      <MemoryRouter initialEntries={[`/status/${A}?challenge=${C}`]}>
        <Routes>
          <Route path="/status/:attemptId" element={<AnalysisStatus kind="lifting" />} />
        </Routes>
      </MemoryRouter>,
    );

  test("the owner gets 'Not right?' to the result page with the sheet open", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openStatus();
    const link = await screen.findByTestId("recount-status-link");
    expect(link).toHaveTextContent("Not right?");
    expect(link).toHaveClass("min-h-[44px]");
    expect(link.getAttribute("href")).toBe(`/challenges/${C}/participants/${OWNER}/video/${A}?recount=1`);
  });

  test("R6 no link when the server says the owner may not ask (asked, late, ended, deleted)", async () => {
    device({ userId: OWNER });
    route(liftingResult({ recount_eligible: false }));
    openStatus();
    await screen.findByText(/situp/i);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("recount-status-link")).toBeNull();
  });

  test("R6 the status page asks for the owner view", async () => {
    device({ userId: OWNER });
    route(liftingResult());
    openStatus();
    await screen.findByTestId("recount-status-link");
    expect(axios.get).toHaveBeenCalledWith(`https://test-api.example/lifting/result/${A}?user_id=${OWNER}`);
  });

  test.each([
    [20, null],
    [26, "22 clean of 26 · sloppy reps count half"],
  ])("R9 the clean line never reads more clean reps than counted (total %i)", async (total, line) => {
    device({ userId: OWNER });
    const club = { ...consistencyLeaderboard, competition_id: C, lift_types: ["Situp"] };
    route(liftingResult({ report: situpReport({ total_reps: total }) }), club);
    openStatus();
    await screen.findByText((_, el) => el?.tagName === "H1" && el.textContent === `That’s ${total} reps.`);
    if (line) expect(screen.getByText(line)).toBeInTheDocument();
    else expect(screen.queryByText(/clean of/)).toBeNull();
  });

  test("13.5 no link for a lift the second engine does not measure", async () => {
    device({ userId: OWNER });
    route(liftingResult({ lift_type: "Bench Press", report: situpReport({ lift_type: "bench press" }) }));
    openStatus();
    await screen.findByText(/bench press/i);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("recount-status-link")).toBeNull();
  });

  test("a visitor gets no link", async () => {
    device({ userId: "someone-else" });
    route(liftingResult());
    openStatus();
    await screen.findByText(/situp/i);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("recount-status-link")).toBeNull();
  });
});
