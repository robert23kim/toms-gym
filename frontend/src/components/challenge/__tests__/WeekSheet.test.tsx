import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import WeekSheet from "../WeekSheet";
import type { WeekSheetView } from "../../../lib/weekSheet";

jest.mock("../../../config", () => ({
  API_URL: "https://test-api.example",
  PUBLIC_FRONTEND_URL: "https://my-frontend-quyiiugyoq-ue.a.run.app",
}));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

const view: WeekSheetView = {
  week: 6,
  turn: 7,
  variant: "live",
  kicker: "The 100 Club · Week 7 of 8",
  headline: "Sheet’s open.",
  subLine: "Week 6 closed Sunday. Week 7 runs to Sun 20 Dec.",
  head: "Week 6’s sheet",
  met: [
    { userId: "b7", name: "riley.jordan.77", you: false, note: "met it Monday", lifts: "497", quota: 225 },
    { userId: "78", name: "You", you: true, note: "met it Saturday", lifts: "360", quota: 225 },
  ],
  nobody: null,
  othersLine: "2 more were in.",
  viewer: { lead: "Week 6’s yours.", strong: "360 of 225.", tail: null },
  bar: { label: "Your bar for week 7", value: 250 },
  primary: "On to week 7",
  shareTitle: "Week 6’s sheet",
  shareText: "Week 6’s sheet at Tom’s: riley.jordan.77 and Morgan met it. Week 7’s open.",
};

type Nav = Navigator & { share?: jest.Mock; canShare?: jest.Mock; clipboard: { writeText: jest.Mock } };
const nav = navigator as Nav;
const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

const setVisibility = (v: "visible" | "hidden") =>
  Object.defineProperty(document, "visibilityState", { value: v, configurable: true });

const mount = (over: Partial<React.ComponentProps<typeof WeekSheet>> = {}) => {
  const props = { onPrimary: jest.fn(), onClose: jest.fn(), onShown: jest.fn(), onToast: jest.fn(), ...over };
  render(<button>opener</button>);
  screen.getByText("opener").focus();
  const utils = render(<WeekSheet view={view} competitionId="club" {...props} />);
  return { ...utils, ...props };
};

const fileReady = async () => {
  await waitFor(() => expect(axios.get).toHaveBeenCalled());
  await act(async () => {});
};

describe("WeekSheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setVisibility("visible");
    (axios.get as jest.Mock).mockResolvedValue({ data: png });
    (axios.post as jest.Mock).mockResolvedValue({ data: { short_code: "abc123" } });
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
    delete nav.share;
    delete nav.canShare;
  });

  it("is a labelled modal over the page with the sheet, the viewer's line and bar", async () => {
    mount();
    const dialog = screen.getByTestId("week-sheet");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveClass("fixed", "inset-0", "z-[60]");
    expect(dialog.parentElement).toBe(document.body);
    const title = screen.getByRole("heading", { level: 2 });
    expect(dialog).toHaveAttribute("aria-labelledby", title.id);
    expect(title.textContent).toBe("Sheet’s open.");
    expect(document.activeElement).toBe(title);
    expect(screen.getAllByTestId("week-sheet-row").map((r) => r.textContent)).toEqual([
      "’riley.jordan.77met it Monday497 of 225",
      "’Youmet it Saturday360 of 225",
    ]);
    expect(screen.getByTestId("week-sheet-yours")).toHaveTextContent("Week 6’s yours. 360 of 225.");
    expect(screen.getByTestId("week-sheet-bar")).toHaveTextContent("Your bar for week 7250");
    expect(screen.getByText("2 more were in.")).toBeInTheDocument();
    await waitFor(() =>
      expect(axios.get).toHaveBeenCalledWith("https://test-api.example/competitions/club/week-sheet.png?week=6", { responseType: "blob" }),
    );
  });

  it("counts as seen once it is on top of a visible page, and only then", () => {
    setVisibility("hidden");
    const { onShown } = mount();
    expect(onShown).not.toHaveBeenCalled();
    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(onShown).toHaveBeenCalledTimes(1);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and the close button, and returns focus to the opener", () => {
    const { onClose, unmount } = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close the sheet" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();
    expect(document.activeElement).toBe(screen.getByText("opener"));
  });

  it("shares the image file straight from the tap where the browser can share files", async () => {
    nav.canShare = jest.fn().mockReturnValue(true);
    nav.share = jest.fn().mockResolvedValue(undefined);
    const { onToast } = mount();
    await fileReady();
    fireEvent.click(screen.getByTestId("week-sheet-share"));
    expect(nav.share).toHaveBeenCalledTimes(1);
    const arg = nav.share.mock.calls[0][0] as { files: File[]; text: string };
    expect(arg.files[0].name).toBe("week-6-sheet.png");
    expect(arg.files[0].type).toBe("image/png");
    expect(arg.text).toBe(view.shareText);
    await waitFor(() => expect(screen.getByTestId("week-sheet-share")).not.toBeDisabled());
    expect(axios.post).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();
  });

  it("falls back to the link when the file share is refused, and says it copied a link", async () => {
    nav.canShare = jest.fn().mockReturnValue(true);
    nav.share = jest.fn().mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    const { onToast } = mount();
    await fileReady();
    fireEvent.click(screen.getByTestId("week-sheet-share"));
    await waitFor(() => expect(onToast).toHaveBeenCalledWith("Copied a link to the sheet. Paste it in the chat."));
    expect((axios.post as jest.Mock).mock.calls[0][1]).toMatchObject({
      target_url: "https://my-frontend-quyiiugyoq-ue.a.run.app/challenges/club?sheet=6",
      og_title: "Week 6’s sheet",
    });
    expect(nav.clipboard.writeText).toHaveBeenCalledWith(`${view.shareText} https://test-api.example/s/abc123`);
  });

  it("in the app (no share, image fetch failed) copies the text and link; a failed link says so", async () => {
    (axios.get as jest.Mock).mockRejectedValue(new Error("offline"));
    const { onToast } = mount();
    await fileReady();
    fireEvent.click(screen.getByTestId("week-sheet-share"));
    await waitFor(() => expect(onToast).toHaveBeenCalledWith("Copied a link to the sheet. Paste it in the chat."));
    await waitFor(() => expect(screen.getByTestId("week-sheet-share")).not.toBeDisabled());
    (axios.post as jest.Mock).mockRejectedValue(new Error("down"));
    fireEvent.click(screen.getByTestId("week-sheet-share"));
    await waitFor(() => expect(onToast).toHaveBeenLastCalledWith("Couldn’t share the sheet. Try again."));
  });

  it("a dismissed share sheet is not an error", async () => {
    nav.canShare = jest.fn().mockReturnValue(true);
    nav.share = jest.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "AbortError" }));
    const { onToast } = mount();
    await fileReady();
    fireEvent.click(screen.getByTestId("week-sheet-share"));
    await waitFor(() => expect(screen.getByTestId("week-sheet-share")).not.toBeDisabled());
    expect(onToast).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });
});
