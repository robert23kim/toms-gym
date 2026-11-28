import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import UploadVideo from "../UploadVideo";
import { uploadVideo } from "../../lib/resumableUpload";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../lib/resumableUpload", () => ({ uploadVideo: jest.fn() }));
jest.mock("../../lib/telemetry", () => ({ reportUploadError: jest.fn() }));
jest.mock("../../lib/api", () => ({ triggerLiftingAnalysis: jest.fn().mockResolvedValue({}) }));
jest.mock("../../components/ui/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn().mockRejectedValue(new Error("no GET expected")), post: jest.fn(), isAxiosError: () => false },
}));

const store = new Map<string, string>();
const ls = window.localStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock };
const mockUpload = uploadVideo as jest.Mock;

const setup = (stored: Record<string, string> = {}) => {
  store.clear();
  store.set("userEmail", "sam@example.com");
  Object.entries(stored).forEach(([k, v]) => store.set(k, v));
  ls.getItem.mockImplementation((k: string) => store.get(k) ?? null);
  ls.setItem.mockImplementation((k: string, v: string) => {
    store.set(k, String(v));
  });
  mockUpload.mockResolvedValue({ url: "https://storage.example/a.mp4", attempt_id: "a-1", user_id: "u-1" });
  render(
    <MemoryRouter initialEntries={["/lift/upload"]}>
      <Routes>
        <Route path="/lift/upload" element={<UploadVideo />} />
        <Route path="/lift/status/:attemptId" element={<div>status page</div>} />
      </Routes>
    </MemoryRouter>,
  );
};

const checkbox = () => screen.getByTestId("delete-after-analysis") as HTMLInputElement;

const submitClip = async () => {
  const input = document.querySelector("#video-upload") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "squat.mp4", { type: "video/mp4" })] } });
  fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));
  await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
  return mockUpload.mock.calls[0][1];
};

describe("UploadVideo delete-after-analysis option", () => {
  beforeEach(() => jest.clearAllMocks());

  it("renders the labelled checkbox unchecked by default", () => {
    setup();
    expect(checkbox()).not.toBeChecked();
    expect(screen.getByLabelText("Delete my video after analysis")).toBe(checkbox());
    expect(
      screen.getByText("We'll analyse it, keep only your score, and email you when the video is gone."),
    ).toBeInTheDocument();
  });

  it("sends false when left unchecked", async () => {
    setup();
    expect(await submitClip()).toMatchObject({ delete_video_after_analysis: false });
  });

  it("sends true once ticked, and remembers the choice", async () => {
    setup();
    fireEvent.click(checkbox());
    expect(checkbox()).toBeChecked();
    expect(store.get("deleteVideoAfterAnalysis")).toBe("true");
    expect(await submitClip()).toMatchObject({ delete_video_after_analysis: true });
  });

  it("starts ticked when the device remembered the choice", async () => {
    setup({ deleteVideoAfterAnalysis: "true" });
    expect(checkbox()).toBeChecked();
    fireEvent.click(checkbox());
    expect(await submitClip()).toMatchObject({ delete_video_after_analysis: false });
  });

  it("stays unchecked when the stored value is garbage", () => {
    setup({ deleteVideoAfterAnalysis: "yes please" });
    expect(checkbox()).not.toBeChecked();
  });
});
