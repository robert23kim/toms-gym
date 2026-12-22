import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "fs";
import { join } from "path";
import Layout from "../Layout";
import NotFound from "../../pages/NotFound";

// config.ts uses import.meta (Vite), which jest can't parse; mock it as the
// repo's other tests do.
jest.mock("../../config", () => ({ API_URL: "https://test-api.example", APP_VERSION: "test" }));

// Navbar pulls in the auth tree; stub it so the test stays on the footer.
jest.mock("../Navbar", () => ({
  __esModule: true,
  default: () => <nav />,
}));

describe("Layout footer", () => {
  it("links Report a bug to /feedback and Request a feature to /feedback?type=feature", () => {
    render(
      <MemoryRouter>
        <Layout>content</Layout>
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: /report a bug/i })).toHaveAttribute("href", "/feedback");
    expect(screen.getByRole("link", { name: /request a feature/i })).toHaveAttribute("href", "/feedback?type=feature");
    expect(screen.getByRole("link", { name: /terms/i })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: /privacy/i })).toHaveAttribute("href", "/privacy");
  });
});

describe("Layout on a short page with the phone tab bar", () => {
  it("fills the phone viewport with main and pads the footer clear of the tab bar on the 404", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={["/no-such-room"]}>
        <NotFound />
      </MemoryRouter>,
    );
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(main).toHaveClass("phone-fill", "py-6");
    expect(main).not.toHaveClass("pb-24");
    const footer = screen.getByTestId("site-footer");
    expect(footer).toHaveClass("footer-clear-tabs", "pt-6", "md:py-6");
    expect(footer).not.toHaveClass("py-6");
    expect(footer).not.toHaveClass("footer-clear-cta");
  });

  it("pads the footer clear of the tab bar and the board's fixed bar when asked", () => {
    render(
      <MemoryRouter>
        <Layout phoneClearance="tabs-and-cta">short</Layout>
      </MemoryRouter>,
    );
    const footer = screen.getByTestId("site-footer");
    expect(footer).toHaveClass("footer-clear-cta");
    expect(footer).not.toHaveClass("footer-clear-tabs");
  });

  it("defines the phone-only fill and paddings in index.css", () => {
    const css = readFileSync(join(__dirname, "../../index.css"), "utf8");
    const block = css.match(/@media \(max-width: 767px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(block).toMatch(/\.phone-fill \{ min-height: 100vh; min-height: 100svh; \}/);
    expect(block).toMatch(/\.footer-clear-tabs \{ padding-bottom: calc\(5\.5rem \+ env\(safe-area-inset-bottom\)\); \}/);
    expect(block).toMatch(/\.footer-clear-cta \{ padding-bottom: calc\(12rem \+ env\(safe-area-inset-bottom\)\); \}/);
  });
});
