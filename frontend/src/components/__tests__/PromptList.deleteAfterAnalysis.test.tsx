/**
 * The home record row has no form, so it must read the remembered preference.
 * Real upload client; only axios is mocked, so the assertion is on the
 * finalize body the server would receive.
 */
import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import PromptList from "../home/PromptList";
import { buildPrompts } from "../../lib/prompts";
import * as api from "../../lib/api";

jest.mock("axios");
jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_BUILD: 1 }));
const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  triggerLiftingAnalysis: jest.fn(),
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const ls = window.localStorage as unknown as { getItem: jest.Mock };
const prompts = buildPrompts([{ id: "c1", title: "Situp challenge", categories: ["Situp"] }]);

const finalizeBodies = () =>
  mockedAxios.post.mock.calls
    .filter(([url]) => String(url).endsWith("/upload/finalize"))
    .map(([, body]) => body as Record<string, unknown>);

const recordWith = async (stored: string | null) => {
  ls.getItem.mockImplementation((k: string) => (k === "deleteVideoAfterAnalysis" ? stored : null));
  mockedAxios.post.mockImplementation((url: string) => {
    if (url.endsWith("/upload/signed-url")) {
      return Promise.resolve({
        data: {
          upload_url: "https://storage.example/signed",
          object_name: "videos/x.mp4",
          public_url: "https://storage.example/videos/x.mp4",
          content_type: "video/mp4",
        },
      });
    }
    if (url.endsWith("/upload/finalize")) {
      return Promise.resolve({ data: { url: "https://storage.example/videos/x.mp4", attempt_id: "a9" } });
    }
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });
  mockedAxios.put.mockResolvedValue({ status: 200 });
  render(
    <MemoryRouter>
      <PromptList prompts={prompts} userId="u1" />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByTestId("home-challenge-c1-record"), {
    target: { files: [new File(["mp4"], "situps.mp4", { type: "video/mp4" })] },
  });
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/lift/status/a9?challenge=c1"));
  return finalizeBodies();
};

describe("home record row honours the remembered delete-after-analysis choice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true });
    (api.triggerLiftingAnalysis as jest.Mock).mockResolvedValue({});
  });

  it("remembered true reaches finalize as true", async () => {
    expect(await recordWith("true")).toEqual([
      expect.objectContaining({ competition_id: "c1", delete_video_after_analysis: true }),
    ]);
  });

  it("shows that the remembered choice is on before Record fires", () => {
    ls.getItem.mockImplementation((k: string) => (k === "deleteVideoAfterAnalysis" ? "true" : null));
    render(
      <MemoryRouter>
        <PromptList prompts={prompts} userId="u1" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("delete-after-analysis-on")).toHaveTextContent("Delete my video after analysis: on");
  });

  it("shows nothing when the choice is off", () => {
    ls.getItem.mockImplementation(() => null);
    render(
      <MemoryRouter>
        <PromptList prompts={prompts} userId="u1" />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("delete-after-analysis-on")).toBeNull();
  });

  it("nothing remembered reaches finalize as false", async () => {
    expect(await recordWith(null)).toEqual([expect.objectContaining({ delete_video_after_analysis: false })]);
  });
});
