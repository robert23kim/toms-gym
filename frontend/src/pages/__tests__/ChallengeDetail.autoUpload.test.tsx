import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import ChallengeDetail from "../ChallengeDetail";
import * as api from "../../lib/api";
import { uploadVideo } from "../../lib/resumableUpload";
import { markRecorderTake } from "../../lib/inAppRecorder";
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

const setup = (savedEmail: string | null) => {
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userEmail" ? savedEmail : null));
  (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(liveClubBoard);
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
  (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition: club } });
    if (url.endsWith("/participants")) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith("/lifts")) return Promise.resolve({ data: { lifts: [] } });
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
    select,
    email: form.querySelector('input[type="email"]') as HTMLInputElement,
    weight: form.querySelector('input[type="number"]') as HTMLInputElement,
    camera: form.querySelector("#challenge-video-camera") as HTMLInputElement,
    library: form.querySelector("#challenge-video-upload") as HTMLInputElement,
    submit: form.querySelector('button[type="submit"]') as HTMLButtonElement,
  };
};

const clip = () => new File(["x"], "squats.mp4", { type: "video/mp4" });
const mockUpload = uploadVideo as jest.Mock;

describe("Record now uploads the clip as soon as it is captured", () => {
  beforeEach(() => jest.clearAllMocks());

  it("starts the upload with the captured File and the form's values, without pressing Submit", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    const file = clip();
    fireEvent.change(f.camera, { target: { files: [file] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][0]).toBe(file);
    expect(mockUpload.mock.calls[0][1]).toEqual({
      competition_id: ID,
      lift_type: f.select.value,
      weight: f.weight.value,
      email: "sam@example.com",
      delete_video_after_analysis: false,
    });
    await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("a-1"));
  });

  it("skips compression for a take from the in-app recorder, and only for that", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.camera, { target: { files: [markRecorderTake(clip())] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][3]).toEqual({ compression: "off" });
  });

  it("sends the recorder's video_rotation with the take, and nothing for a take with no reading", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.camera, { target: { files: [markRecorderTake(clip(), 90)] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][1]).toEqual({
      competition_id: ID,
      lift_type: f.select.value,
      weight: f.weight.value,
      email: "sam@example.com",
      delete_video_after_analysis: false,
      video_rotation: 90,
    });
  });

  it("sends no video_rotation for a recorder take whose orientation is not known", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.camera, { target: { files: [markRecorderTake(clip(), null)] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect("video_rotation" in mockUpload.mock.calls[0][1]).toBe(false);
    expect(mockUpload.mock.calls[0][3]).toEqual({ compression: "off" });
  });

  it("keeps the compressor on for a clip from the camera app", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.camera, { target: { files: [clip()] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][3].compression).not.toBe("off");
  });

  it("does not upload a clip picked with Choose existing video until Submit", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    const file = clip();
    fireEvent.change(f.library, { target: { files: [file] } });
    expect(await screen.findByText("squats.mp4")).toBeInTheDocument();
    await waitFor(() => expect(f.submit).toBeEnabled());
    expect(mockUpload).not.toHaveBeenCalled();
    fireEvent.click(f.submit);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][0]).toBe(file);
  });

  it("keeps the clip and says the email is missing, then uploads that clip once it is filled in", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
    setup(null);
    const f = await settledForm();
    expect(f.email.value).toBe("");
    const file = clip();
    fireEvent.change(f.camera, { target: { files: [file] } });
    expect(await screen.findByText(/enter your email address/i)).toBeInTheDocument();
    expect(screen.getByText("squats.mp4")).toBeInTheDocument();
    expect(f.submit).toBeEnabled();
    expect(mockUpload).not.toHaveBeenCalled();
    fireEvent.change(f.email, { target: { value: "new@example.com" } });
    fireEvent.click(f.submit);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][0]).toBe(file);
    expect(mockUpload.mock.calls[0][1]).toMatchObject({ email: "new@example.com" });
  });

  it("keeps the clip and asks for the weight when a weighted lift has none", async () => {
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.weight, { target: { value: "" } });
    expect(f.weight.value).toBe("");
    fireEvent.change(f.camera, { target: { files: [clip()] } });
    expect(await screen.findByText(/enter the weight/i)).toBeInTheDocument();
    expect(screen.getByText("squats.mp4")).toBeInTheDocument();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("does not auto-upload past an email the form itself would reject", async () => {
    setup(null);
    const f = await settledForm();
    fireEvent.change(f.email, { target: { value: "sam@" } });
    expect(f.email.value).toBe("sam@");
    fireEvent.change(f.camera, { target: { files: [clip()] } });
    expect(await screen.findByText(/fix the highlighted field/i)).toBeInTheDocument();
    expect(screen.getByText("squats.mp4")).toBeInTheDocument();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("keeps the clip after a failed auto-upload and Submit retries the same File", async () => {
    mockUpload
      .mockRejectedValueOnce({ response: { data: { error: "network went away" } } })
      .mockResolvedValueOnce({ url: "https://storage.example/a.mp4", attempt_id: "a-2", user_id: "u-1" });
    setup("sam@example.com");
    const f = await settledForm();
    const file = clip();
    fireEvent.change(f.camera, { target: { files: [file] } });
    expect(await screen.findByText(/network went away/)).toBeInTheDocument();
    expect(screen.getByText("squats.mp4")).toBeInTheDocument();
    await waitFor(() => expect(f.submit).toBeEnabled());
    expect(mockUpload).toHaveBeenCalledTimes(1);
    fireEvent.click(f.submit);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    expect(mockUpload.mock.calls[0][0]).toBe(file);
    expect(mockUpload.mock.calls[1][0]).toBe(file);
    await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("a-2"));
  });

  it("never starts a second upload while the auto-upload is still running", async () => {
    mockUpload.mockReturnValue(new Promise(() => {}));
    setup("sam@example.com");
    const f = await settledForm();
    fireEvent.change(f.camera, { target: { files: [clip()] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    fireEvent.submit(f.form);
    fireEvent.change(f.camera, { target: { files: [clip()] } });
    expect(f.camera).toBeDisabled();
    expect(f.library).toBeDisabled();
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });
});
