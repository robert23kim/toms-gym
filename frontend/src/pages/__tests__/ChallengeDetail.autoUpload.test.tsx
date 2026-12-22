import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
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

const mockInApp = jest.fn(() => false);
jest.mock("../../lib/inAppRecorder", () => ({
  ...jest.requireActual("../../lib/inAppRecorder"),
  canRecordInApp: () => mockInApp(),
}));
jest.mock("../../components/InAppRecorder", () => {
  const { markRecorderTake } = jest.requireActual("../../lib/inAppRecorder");
  const Stub = ({
    onCapture,
    onClose,
    onUseCameraApp,
    context,
  }: {
    onCapture: (f: File) => void;
    onClose: () => void;
    onUseCameraApp: () => void;
    context?: { title: string; lift: string; note?: string };
  }) => (
    <div data-testid="in-app-recorder">
      {context && <p data-testid="recorder-context">{`${context.title} · ${context.lift}${context.note ? ` / ${context.note}` : ""}`}</p>}
      <button
        data-testid="stub-capture"
        onClick={() => onCapture(markRecorderTake(new File(["frames"], "recording-20261213-101500.mp4", { type: "video/mp4" }), 90))}
      />
      <button data-testid="stub-close" onClick={onClose} />
      <button data-testid="stub-camera-app" onClick={onUseCameraApp} />
    </div>
  );
  return { __esModule: true, default: Stub };
});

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

const LocationProbe = () => <div data-testid="location">{useLocation().search}</div>;

const appPage = ({
  path = `/challenges/${ID}`,
  savedEmail = "sam@example.com",
  comp = club,
  autoOn = true,
  deleteAfter = false,
  boardFails = false,
}: {
  path?: string;
  savedEmail?: string | null;
  comp?: Record<string, unknown>;
  autoOn?: boolean;
  deleteAfter?: boolean;
  boardFails?: boolean;
} = {}) => {
  mockInApp.mockReturnValue(true);
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) =>
    k === "userEmail" ? savedEmail : k === "deleteVideoAfterAnalysis" && deleteAfter ? "true" : null,
  );
  if (boardFails) (api.getChallengeLeaderboard as jest.Mock).mockRejectedValue(new Error("board down"));
  else (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(liveClubBoard);
  (api.fetchChampions as jest.Mock).mockResolvedValue([]);
  (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
  (api.getLiftingResult as jest.Mock).mockResolvedValue({ processing_status: "processing" });
  (axios.get as jest.Mock).mockImplementation((url: string) => {
    if (url.endsWith(`/competitions/${ID}`)) {
      return Promise.resolve({ data: { competition: comp, ...(autoOn ? { auto_lift_type_enabled: true } : {}) } });
    }
    if (url.endsWith("/participants")) return Promise.resolve({ data: { participants: [] } });
    if (url.endsWith("/lifts")) return Promise.resolve({ data: { lifts: [] } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  const tree = (at: string) => (
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/challenges/:id" element={<><ChallengeDetail /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  );
  return { ...render(tree(path)), tree };
};

const stickyButton = async (mode: string) => {
  await waitFor(() => expect(screen.getByTestId("mobile-upload-cta-button")).toHaveAttribute("data-mode", mode));
  return screen.getByTestId("mobile-upload-cta-button");
};

const weighted = { ...club, name: "Squat-off", lifttypes: ["Squat"], mode: undefined, rules: undefined };
const ended = { ...club, end_date: "2026-01-02" };

describe("One tap to the recorder in the Android app", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpload.mockReset();
    mockInApp.mockReturnValue(false);
  });

  it("opens the recorder with one tap and no form when the page has an email and Automatic", async () => {
    appPage();
    const record = await stickyButton("record");
    expect(record).toHaveTextContent("Record now");
    expect(screen.getByTestId("upload-more-options")).toHaveTextContent("More options");
    expect(screen.getByTestId("header-upload-cta")).toHaveAttribute("data-mode", "record");
    fireEvent.click(record);
    expect(screen.getByTestId("in-app-recorder")).toBeInTheDocument();
    expect(screen.getByTestId("recorder-context")).toHaveTextContent("The 100 Club · Automatic");
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
  });

  it("names delete-after on the recorder when it is on, and sends it with the take", async () => {
    mockUpload.mockReturnValue(new Promise(() => {}));
    appPage({ deleteAfter: true });
    fireEvent.click(await stickyButton("record"));
    expect(screen.getByTestId("recorder-context")).toHaveTextContent("The 100 Club · Automatic / Video deleted after analysis");
    fireEvent.click(screen.getByTestId("stub-capture"));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][1]).toMatchObject({ delete_video_after_analysis: true });
  });

  it("More options opens the full form instead", async () => {
    appPage();
    await stickyButton("record");
    fireEvent.click(screen.getByTestId("upload-more-options"));
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("opens the form, with the one-time email hint, when no email is stored", async () => {
    appPage({ savedEmail: null });
    const cta = await stickyButton("form");
    expect(cta).toHaveTextContent("Record a set");
    expect(screen.queryByTestId("upload-more-options")).toBeNull();
    fireEvent.click(cta);
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.getByTestId("quick-record-email-hint")).toHaveTextContent(
      "Add your email once. After that, Record now opens the camera in one tap.",
    );
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("opens the form for a lift that needs a weight", async () => {
    appPage({ comp: weighted, autoOn: false });
    fireEvent.click(await stickyButton("form"));
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("opens the form on a multi-type board without Automatic: the default type was never picked", async () => {
    appPage({ comp: { ...club, lifttypes: ["Plank", "Pushup"] }, autoOn: false });
    await stickyButton("form");
    expect((await screen.findAllByText("Record a set")).length).toBeGreaterThan(0);
  });

  it("drops to the form while the typed email would not pass, and comes back with the remembered one", async () => {
    appPage();
    await stickyButton("record");
    fireEvent.click(screen.getByTestId("upload-more-options"));
    const email = (await screen.findByText("Lift Type")).closest("form")!.querySelector('input[type="email"]') as HTMLInputElement;
    fireEvent.change(email, { target: { value: "tom@" } });
    await stickyButton("form");
    expect(screen.getByTestId("quick-record-email-hint")).toBeInTheDocument();
    fireEvent.change(email, { target: { value: "sam@example.com" } });
    await stickyButton("record");
    expect(screen.queryByTestId("quick-record-email-hint")).toBeNull();
  });

  it("uploads the take with the same fields as the form's Record now and shows progress in the button", async () => {
    mockUpload.mockImplementation((_f: File, _fields: object, onProgress: (p: number) => void) => {
      onProgress(42);
      return new Promise(() => {});
    });
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][1]).toEqual({
      competition_id: ID,
      lift_type: "Auto",
      weight: "0",
      email: "sam@example.com",
      delete_video_after_analysis: false,
      video_rotation: 90,
    });
    expect(mockUpload.mock.calls[0][3]).toEqual({ compression: "off" });
    const bar = await stickyButton("uploading");
    expect(bar).toBeDisabled();
    expect(bar).toHaveTextContent("Uploading 42% · keep this page open");
    expect(screen.getByTestId("quick-upload-progress")).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByTestId("header-upload-cta")).toBeDisabled();
    expect(screen.queryByTestId("upload-more-options")).toBeNull();
    expect(screen.getByTestId("mobile-upload-cta").className).not.toMatch(/sm:hidden/);
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
  });

  it("returns to Record now after a successful take", async () => {
    mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-9", user_id: "u-1" });
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("a-9"));
    await stickyButton("record");
    expect(screen.queryByTestId("quick-upload-error")).toBeNull();
  });

  it("keeps a failed take, says why, and Try again sends the same file", async () => {
    mockUpload
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValueOnce({ url: "https://storage.example/a.mp4", attempt_id: "a-2", user_id: "u-1" });
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    const retry = await stickyButton("retry");
    expect(retry).toHaveTextContent("Try again");
    expect(retry).toContainElement(screen.getByTestId("quick-upload-retry"));
    expect(screen.getByTestId("quick-upload-error")).toHaveTextContent("Upload failed · no connection. Your take is kept.");
    expect(screen.getByRole("alert")).toBe(screen.getByTestId("quick-upload-error"));
    expect(screen.getByTestId("header-upload-cta")).toHaveAttribute("data-mode", "retry");
    const sticky = screen.getByTestId("mobile-upload-cta");
    expect(sticky.className).not.toMatch(/sm:hidden/);
    expect(sticky).toContainElement(screen.getByTestId("quick-upload-error"));
    fireEvent.click(retry);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    expect(mockUpload.mock.calls[1][0]).toBe(mockUpload.mock.calls[0][0]);
    await waitFor(() => expect(api.triggerLiftingAnalysis).toHaveBeenCalledWith("a-2"));
    await stickyButton("record");
  });

  it("says Finishing up once the bytes are all sent", async () => {
    let progress: (p: number) => void = () => {};
    mockUpload.mockImplementation((_f: File, _fields: object, onProgress: (p: number) => void) => {
      progress = onProgress;
      return new Promise(() => {});
    });
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    act(() => progress(99));
    expect(await stickyButton("uploading")).toHaveTextContent("Uploading 99% · keep this page open");
    act(() => progress(100));
    expect(screen.getByTestId("mobile-upload-cta-button")).toHaveTextContent("Finishing up…");
    expect(screen.getByTestId("mobile-upload-cta-button")).not.toHaveTextContent("Uploading");
    expect(screen.getByTestId("quick-upload-progress")).toHaveAttribute("aria-valuenow", "100");
  });

  it("the header's More options opens the form from Record now", async () => {
    appPage();
    await stickyButton("record");
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
    fireEvent.click(screen.getByTestId("header-upload-more-options"));
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("the header's More options after a failed take opens the form with the kept file and leaves Try again", async () => {
    mockUpload.mockRejectedValueOnce(new Error("Network Error"));
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await stickyButton("retry");
    expect(screen.getByTestId("header-upload-cta")).toHaveAttribute("data-mode", "retry");
    fireEvent.click(screen.getByTestId("header-upload-more-options"));
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.getByText("recording-20261213-101500.mp4")).toBeInTheDocument();
    await stickyButton("record");
    expect(screen.getByTestId("header-upload-cta")).toHaveAttribute("data-mode", "record");
    expect(screen.queryByTestId("quick-upload-error")).toBeNull();
  });

  it("submitting the kept take from an open form clears Upload failed and cannot start a second upload", async () => {
    mockUpload.mockRejectedValueOnce(new Error("Network Error")).mockReturnValueOnce(new Promise(() => {}));
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("upload-more-options"));
    const form = (await screen.findByText("Lift Type")).closest("form")!;
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await stickyButton("retry");
    fireEvent.click(form.querySelector('button[type="submit"]') as HTMLButtonElement);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    expect(mockUpload.mock.calls[1][0]).toBe(mockUpload.mock.calls[0][0]);
    await waitFor(() => expect(screen.queryByTestId("quick-upload-error")).toBeNull());
    const button = screen.getByTestId("mobile-upload-cta-button");
    expect(button).toHaveAttribute("data-mode", "record");
    expect(button).toBeDisabled();
    expect(screen.getByTestId("header-upload-cta")).toBeDisabled();
  });

  it("picking another file in the form drops the failed take's Try again and its reason", async () => {
    mockUpload.mockRejectedValueOnce(new Error("Network Error"));
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("upload-more-options"));
    const form = (await screen.findByText("Lift Type")).closest("form")!;
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await stickyButton("retry");
    const library = form.querySelector("#challenge-video-upload") as HTMLInputElement;
    fireEvent.change(library, { target: { files: [new File(["y"], "other.mp4", { type: "video/mp4" })] } });
    await stickyButton("record");
    expect(screen.queryByTestId("quick-upload-error")).toBeNull();
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("More options after a failed take opens the form with the kept file and the full error", async () => {
    mockUpload.mockRejectedValueOnce({ response: { status: 500, data: { error: "Database is busy, try again" } } });
    appPage();
    fireEvent.click(await stickyButton("record"));
    fireEvent.click(screen.getByTestId("stub-capture"));
    await stickyButton("retry");
    expect(screen.getByTestId("quick-upload-error")).toHaveTextContent("Upload failed · Database is busy, try again.");
    fireEvent.click(screen.getByTestId("upload-more-options"));
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.getByText("recording-20261213-101500.mp4")).toBeInTheDocument();
    expect(screen.getAllByText("Database is busy, try again").length).toBeGreaterThan(0);
    await stickyButton("record");
  });

  it("a take stopped by the form's own checks opens the form, never Try again", async () => {
    appPage({ savedEmail: null });
    await stickyButton("form");
    fireEvent.change(screen.getByTestId("challenge-quick-camera"), {
      target: { files: [new File(["x"], "VID_1.mp4", { type: "video/mp4" })] },
    });
    expect(await screen.findByText(/enter your email address/i)).toBeInTheDocument();
    expect(screen.queryByTestId("quick-upload-retry")).toBeNull();
    expect(screen.queryByTestId("quick-upload-error")).toBeNull();
    await stickyButton("form");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("'Use the camera app' in the one-tap recorder reaches a capture input while the form is closed", async () => {
    appPage();
    fireEvent.click(await stickyButton("record"));
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
    const input = screen.getByTestId("challenge-quick-camera") as HTMLInputElement;
    expect(input).toHaveAttribute("capture", "user");
    const click = jest.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByTestId("stub-camera-app"));
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("disables Record now while a form upload is running", async () => {
    mockUpload.mockReturnValue(new Promise(() => {}));
    appPage({ path: `/challenges/${ID}?upload=1` });
    const camera = (await screen.findByText("Lift Type")).closest("form")!.querySelector("#challenge-video-camera") as HTMLInputElement;
    expect(await stickyButton("record")).toBeEnabled();
    fireEvent.change(camera, { target: { files: [new File(["x"], "VID_2.mp4", { type: "video/mp4" })] } });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("mobile-upload-cta-button")).toBeDisabled());
    expect(screen.getByTestId("mobile-upload-cta-button")).toHaveAttribute("data-mode", "record");
    expect(screen.getByTestId("header-upload-cta")).toBeDisabled();
  });
});

describe("?record=1 from Home and the Lift tab", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInApp.mockReturnValue(false);
  });

  it("opens the recorder, not the form, once the lift type is seeded, and drops record from the URL", async () => {
    const { unmount, tree } = appPage({ path: `/challenges/${ID}?record=1&from=home` });
    expect(await screen.findByTestId("in-app-recorder")).toBeInTheDocument();
    expect(screen.getByTestId("recorder-context")).toHaveTextContent("The 100 Club · Automatic");
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("?from=home"));
    const search = screen.getByTestId("location").textContent;
    unmount();
    render(tree(`/challenges/${ID}${search}`));
    await stickyButton("record");
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("opens the form when no email is stored", async () => {
    appPage({ path: `/challenges/${ID}?record=1`, savedEmail: null });
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^$/));
  });

  it("opens the form for a weighted lift", async () => {
    appPage({ path: `/challenges/${ID}?record=1`, comp: weighted, autoOn: false });
    expect(await screen.findByRole("heading", { name: "Record a set" })).toBeInTheDocument();
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
  });

  it("opens neither on an ended challenge", async () => {
    appPage({ path: `/challenges/${ID}?record=1`, comp: ended });
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^$/));
    expect(screen.queryByTestId("in-app-recorder")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Record a set" })).toBeNull();
  });

  it("replaces the history entry: one step back leaves the board, it does not return to ?record=1", async () => {
    mockInApp.mockReturnValue(true);
    (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "userEmail" ? "sam@example.com" : null));
    (api.getChallengeLeaderboard as jest.Mock).mockResolvedValue(liveClubBoard);
    (api.fetchChampions as jest.Mock).mockResolvedValue([]);
    (axios.get as jest.Mock).mockImplementation((url: string) => {
      if (url.endsWith(`/competitions/${ID}`)) return Promise.resolve({ data: { competition: club, auto_lift_type_enabled: true } });
      if (url.endsWith("/participants")) return Promise.resolve({ data: { participants: [] } });
      if (url.endsWith("/lifts")) return Promise.resolve({ data: { lifts: [] } });
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    const Back = () => {
      const navigate = useNavigate();
      return <button data-testid="back" onClick={() => navigate(-1)} />;
    };
    render(
      <MemoryRouter initialEntries={["/", `/challenges/${ID}?record=1`]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p data-testid="home-marker" />} />
          <Route path="/challenges/:id" element={<><ChallengeDetail /><LocationProbe /><Back /></>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("in-app-recorder")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^$/));
    fireEvent.click(screen.getByTestId("back"));
    expect(await screen.findByTestId("home-marker")).toBeInTheDocument();
  });
});

describe("One tap on a single bodyweight board without Automatic", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInApp.mockReturnValue(false);
  });

  it("records in one tap and sends the board's lift type", async () => {
    mockUpload.mockReturnValue(new Promise(() => {}));
    appPage({
      comp: { ...club, name: "Plank challenge", lifttypes: ["Plank"], mode: undefined, rules: undefined },
      autoOn: false,
      boardFails: true,
    });
    const record = await stickyButton("record");
    fireEvent.click(record);
    expect(screen.getByTestId("recorder-context")).toHaveTextContent("Plank challenge · Plank");
    fireEvent.click(screen.getByTestId("stub-capture"));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0][1]).toEqual({
      competition_id: ID,
      lift_type: "Plank",
      weight: "60",
      email: "sam@example.com",
      delete_video_after_analysis: false,
      video_rotation: 90,
    });
  });
});
