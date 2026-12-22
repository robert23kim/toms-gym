import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NotFound from "../NotFound";
import About from "../About";

// The red apostrophe is its own span, so the accessible name splits; match the h1's text instead.
const h1Text = (text: string) => (_: string, el: Element | null) => el?.tagName === "H1" && el.textContent === text;

jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="layout">{children}</div>,
}));

describe("NotFound", () => {
  it("says nobody's in this room, names the path and goes home", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <MemoryRouter initialEntries={["/no-such-room"]}>
        <NotFound />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("layout")).toBeInTheDocument();
    const h1 = screen.getByText(h1Text("Nobody’s in this room."));
    expect(h1).toHaveClass("font-display", "font-black");
    expect(h1.querySelector(".text-mark")?.textContent).toBe("’");
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByText("There’s no page at /no-such-room.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(/Oops/)).toBeNull();
    expect(container.innerHTML).not.toMatch(/bg-gray-100|text-gray-600|text-blue-/);
  });
});

describe("About", () => {
  it("tells the hobby story and has no team block or old pitch", () => {
    const { container } = render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    );
    expect(screen.getByText(h1Text("About Tom’s Gym"))).toHaveClass("font-display");
    expect(screen.getByText(/a friend’s place on your phone/)).toBeInTheDocument();
    expect(screen.getByText("It’s a hobby project, run for the people who lift here.")).toBeInTheDocument();
    expect(screen.getByText(/Keep your whole body in the frame\./)).toBeInTheDocument();
    expect(screen.queryByText("Our Team")).toBeNull();
    expect(screen.queryByText("Founder & CEO")).toBeNull();
    expect(screen.queryByText("Chief Strategy Officer")).toBeNull();
    expect(container.textContent).not.toMatch(/global lifting|lifters worldwide|athletes worldwide|multiple camera|geographical/);
  });
});
