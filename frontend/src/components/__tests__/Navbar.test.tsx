import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Navbar from "../Navbar";
import { useIsOwner } from "../../hooks/useIsOwner";

jest.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: false, user: null, logout: jest.fn() }),
}));
jest.mock("../../hooks/useIsOwner", () => ({ useIsOwner: jest.fn(() => false) }));

const labels = () =>
  screen
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"))
    .filter((h): h is string => Boolean(h));

describe("Navbar verticals", () => {
  beforeEach(() => (localStorage.getItem as jest.Mock).mockReturnValue(null));
  afterEach(() => {
    (localStorage.getItem as jest.Mock).mockReset();
    (useIsOwner as jest.Mock).mockReturnValue(false);
  });

  it("hides Bowl and Golf for anyone but the owner", () => {
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    );
    const hrefs = labels();
    expect(hrefs).toContain("/lift");
    expect(hrefs).toContain("/challenges");
    expect(hrefs).not.toContain("/bowl");
    expect(hrefs).not.toContain("/golf");
  });

  it("shows Bowl and Golf to the owner", () => {
    (useIsOwner as jest.Mock).mockReturnValue(true);
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    );
    const hrefs = labels();
    expect(hrefs).toContain("/bowl");
    expect(hrefs).toContain("/golf");
  });
});

describe("Navbar wordmark", () => {
  beforeEach(() => (localStorage.getItem as jest.Mock).mockReturnValue(null));
  afterEach(() => (localStorage.getItem as jest.Mock).mockReset());

  it("links home with the one wordmark at 26 px, and no dumbbell beside it", () => {
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    );
    const marks = screen.getAllByTestId("brand-wordmark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("Tom’s Gym");
    expect(marks[0]).toHaveClass("text-[26px]");
    const home = marks[0].closest("a");
    expect(home).toHaveAttribute("href", "/");
    expect(home?.querySelector("svg")).toBeNull();
    expect(screen.queryByText("Tom’s Gym")).toBeNull();
  });
});
