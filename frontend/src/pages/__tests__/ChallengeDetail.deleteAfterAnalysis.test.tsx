import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import ChallengeDetail from "../ChallengeDetail";
import * as api from "../../lib/api";
import { uploadVideo } from "../../lib/resumableUpload";
import { CONSISTENCY_COMPETITION_ID, consistencyRules } from "../../__fixtures__/consistencyLeaderboard";
import { liveClubBoard } from "../../__fixtures__/liveClubBoard";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: "test" }));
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

const ID = CONSISTENCY_COMPETITION_ID;
const club = {
  id: ID,
  name: "The 100 Club",
  start_date: "2026-01-01",
  end_date: "2099-12-27",
  description: "100 lifts a week.",
  lifttypes: ["Situp", "Pushup", "Squat", "Plank"],
  mode: "consistency",
  rules: consistencyRules,
};

const store = new Map<string, string>();
const ls = window.localStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock };
const mockUpload = uploadVideo as jest.Mock;

const setup = (stored: Record<string, string> = {}, lifts: object[] = [], board: object = liveClubBoard) => {
  store.clear();
  store.set("userEmail", "sam@example.com");
  Object.entries(stored).forEach(([k, v]) => store.set(k, v));
  ls.getItem.mockImplementation((k: string) => store.get(k) ?? null);
  ls.setItem.mockImplementation((k: string, v: string) => {
    store.set(k, String(v));
  });
  mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(board);
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
  (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition: club } });
    if (url.endsWith("/participants")) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith("/lifts")) return Promise.resolve({ data: { lifts } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  render(
    <MemoryRouter initialEntries={[`/challenges/${ID}?upload=1`]}>
      <Routes>
        <Route path="/challenges/:id" element={<ChallengeDetail />} />
      </Routes>
    </MemoryRouter>,
  );
};

const settledForm = async () => {
  const form = (await screen.findByText("Lift Type")).closest("form")!;
  const select = form.querySelector("select") as HTMLSelectElement;
  await waitFor(() => expect(select.value).toBe("Squat"));
  return {
    form,
    camera: form.querySelector("#challenge-video-camera") as HTMLInputElement,
    checkbox: screen.getByTestId("delete-after-analysis") as HTMLInputElement,
  };
};

const record = async (camera: HTMLInputElement) => {
  fireEvent.change(camera, { target: { files: [new File(["x"], "squats.mp4", { type: "video/mp4" })] } });
  await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
  return mockUpload.mock.calls[0][1];
};

describe("ChallengeDetail capture form: delete-after-analysis option", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the checkbox unchecked inside the form, before Record now", async () => {
    setup();
    const f = await settledForm();
    expect(f.checkbox).not.toBeChecked();
    expect(f.form).toContainElement(f.checkbox);
    expect(screen.getByLabelText("Delete my video after analysis")).toBe(f.checkbox);
    expect(f.checkbox.compareDocumentPosition(f.camera) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Record now with the box unticked sends false", async () => {
    setup();
    const f = await settledForm();
    expect(await record(f.camera)).toMatchObject({ delete_video_after_analysis: false });
  });

  it("ticking the box before Record now sends true and remembers it", async () => {
    setup();
    const f = await settledForm();
    fireEvent.click(f.checkbox);
    expect(store.get("deleteVideoAfterAnalysis")).toBe("true");
    expect(await record(f.camera)).toMatchObject({ delete_video_after_analysis: true });
  });

  it("keeps the viewer's deleted lift in the feed so its result (metrics) is still fetched", async () => {
    setup({ userId: "u-1" }, [
      { id: "gone-1", participant_id: "u-1", lift_type: "Plank", weight: 0, status: "completed", video_url: null, video_deleted: true },
      { id: "never-1", participant_id: "u-1", lift_type: "Plank", weight: 0, status: "completed", video_url: null },
    ]);
    await settledForm();
    await waitFor(() => expect(api.getLiftingResult).toHaveBeenCalledWith("gone-1"));
    expect(api.getLiftingResult).not.toHaveBeenCalledWith("never-1");
  });

  it("a deleted leaderboard row (no clip) still links to its result page", async () => {
    const [first, ...rest] = liveClubBoard.rows;
    const gone = { ...first, clip_url: null, video_deleted: true };
    setup({}, [], { ...liveClubBoard, rows: [gone, ...rest] });
    await settledForm();
    const href = `/challenges/${ID}/participants/${first.user_id}/video/${first.attempt_id}`;
    await waitFor(() => expect(document.querySelector(`a[href="${href}"]`)).not.toBeNull());
  });

  it("a remembered choice is pre-ticked and sent by the auto-upload", async () => {
    setup({ deleteVideoAfterAnalysis: "true" });
    const f = await settledForm();
    expect(f.checkbox).toBeChecked();
    expect(await record(f.camera)).toMatchObject({ delete_video_after_analysis: true });
  });
});
