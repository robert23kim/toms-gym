import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BottomTabBar from "../BottomTabBar";
import { useIsOwner } from "../../hooks/useIsOwner";

jest.mock("../../hooks/useIsOwner", () => ({ useIsOwner: jest.fn(() => false) }));

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <BottomTabBar />
    </MemoryRouter>,
  );

describe("BottomTabBar", () => {
  afterEach(() => {
    (localStorage.getItem as jest.Mock).mockReset();
    (useIsOwner as jest.Mock).mockReturnValue(false);
  });

  it("renders four tabs for anyone but the owner, with an anonymous Me target", () => {
    renderAt("/terms");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/lift", "/champions", "/find-profile"]);
    expect(screen.queryByRole("link", { current: "page" })).toBeNull();
    expect(screen.getByRole("navigation").firstChild).toHaveClass("grid-cols-4");
  });

  it("adds the Bowl and Golf tabs for the owner", () => {
    (useIsOwner as jest.Mock).mockReturnValue(true);
    renderAt("/terms");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/lift", "/bowl", "/golf", "/champions", "/find-profile"]);
    expect(screen.getByRole("navigation").firstChild).toHaveClass("grid-cols-6");
  });

  it("marks only the Bowl tab current on a bowling route", () => {
    (useIsOwner as jest.Mock).mockReturnValue(true);
    renderAt("/bowling/insights/me");
    const current = screen.getAllByRole("link", { current: "page" });
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Bowl");
  });

  it("marks Champions current in the hall, not Lift", () => {
    renderAt("/champions");
    const current = screen.getAllByRole("link", { current: "page" });
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Champions");
  });

  describe("the active tab differs by more than lightness", () => {
    const BAR = ["relative", "before:absolute", "before:top-0", "before:h-[3px]", "before:w-7", "before:bg-highlighter"];
    const stroke = (link: HTMLElement) => link.querySelector("svg")?.getAttribute("stroke-width");

    it.each([
      ["four tabs", false, "/lift", "Lift"],
      ["six tabs", true, "/champions", "Champions"],
    ])("marks the active tab with a heavier icon and a Highlighter bar (%s)", (_, owner, path, label) => {
      (useIsOwner as jest.Mock).mockReturnValue(owner);
      renderAt(path);
      const links = screen.getAllByRole("link");
      const active = screen.getByRole("link", { current: "page" });
      expect(active).toHaveTextContent(label);
      expect(stroke(active)).toBe("2.5");
      expect(active).toHaveClass(...BAR);
      expect(active).toHaveClass("font-medium");
      for (const link of links.filter((l) => l !== active)) {
        expect(stroke(link)).toBe("2");
        expect(link).not.toHaveClass("before:bg-highlighter");
        expect(link).toHaveClass("font-medium");
      }
    });

    it("draws no bar and no heavy icon when no tab is current", () => {
      renderAt("/terms");
      for (const link of screen.getAllByRole("link")) {
        expect(stroke(link)).toBe("2");
        expect(link).not.toHaveClass("before:bg-highlighter");
      }
    });
  });

  it("points Me at the saved profile", () => {
    (localStorage.getItem as jest.Mock).mockReturnValue("u1");
    renderAt("/");
    expect(screen.getByRole("link", { name: /^me$/i })).toHaveAttribute("href", "/profile/u1");
    expect(screen.getByRole("link", { name: /home/i })).toHaveAttribute("aria-current", "page");
  });
});
