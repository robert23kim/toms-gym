import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Wordmark, Marked } from "../Wordmark";

describe("Wordmark", () => {
  it("reads Tom’s Gym with the apostrophe in Mark", () => {
    render(<Wordmark className="text-[26px]" />);
    const mark = screen.getByTestId("brand-wordmark");
    expect(mark.textContent).toBe("Tom’s Gym");
    expect(mark.className).toContain("font-display");
    expect(mark.className).toContain("text-[26px]");
    expect(screen.getByTestId("brand-mark")).toHaveClass("text-mark");
    expect(screen.getByTestId("brand-mark").textContent).toBe("’");
  });

  it("Marked keeps the text whole and puts each U+2019 in Mark", () => {
    const { container } = render(<h1><Marked text="Nobody’s in this room." /></h1>);
    expect(container.textContent).toBe("Nobody’s in this room.");
    const marks = container.querySelectorAll(".text-mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("’");
  });
});
