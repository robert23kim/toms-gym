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

const submitFailing = async (err: unknown) => {
  setup();
  mockUpload.mockRejectedValueOnce(err);
  const input = document.querySelector("#video-upload") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "squat.mp4", { type: "video/mp4" })] } });
  fireEvent.click(screen.getByRole("button", { name: "Upload Video" }));
  await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
};

describe("UploadVideo upload errors", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the server's text alone", async () => {
    await submitFailing(Object.assign(new Error("x"), { response: { status: 413, data: { error: "Video is too large." } } }));
    expect(await screen.findByText("Video is too large.")).toBeInTheDocument();
    expect(screen.queryByText(/Upload failed/)).toBeNull();
  });

  it("shows one whole sentence for a 500 with no body, with no status glued on", async () => {
    await submitFailing(Object.assign(new Error("x"), { response: { status: 500, data: "" } }));
    expect(await screen.findByText("That one didn’t reach us. Nothing’s counted yet: send it again.")).toBeInTheDocument();
    expect(screen.queryByText(/500/)).toBeNull();
  });

  it("asks to check the connection when nothing answered", async () => {
    await submitFailing(Object.assign(new Error("Network Error"), { request: {} }));
    expect(await screen.findByText("That one didn’t reach us. Check your connection and send it again.")).toBeInTheDocument();
  });
});
