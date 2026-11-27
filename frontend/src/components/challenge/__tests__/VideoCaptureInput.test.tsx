import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import VideoCaptureInput from "../VideoCaptureInput";

describe("VideoCaptureInput", () => {
  const noop = () => {};

  it("asks for the front camera on the record input and leaves the library input without capture", () => {
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={noop} />);
    const camera = document.getElementById("challenge-video-camera");
    const library = document.getElementById("challenge-video-upload");
    expect(camera!.getAttribute("capture")).toBe("user");
    expect(camera!.getAttribute("accept")).toBe("video/*");
    expect(library!.hasAttribute("capture")).toBe(false);
    expect(library!.getAttribute("accept")).toBe("video/*");
  });

  it("shows both affordances and the selected file name", () => {
    render(<VideoCaptureInput selectedFileName="plank.mp4" onFileSelect={noop} />);
    expect(screen.getByText(/record now/i)).toBeInTheDocument();
    expect(screen.getByText(/choose existing video/i)).toBeInTheDocument();
    expect(screen.getByText("plank.mp4")).toBeInTheDocument();
  });

  it.each([
    ["challenge-video-camera", "camera"],
    ["challenge-video-upload", "library"],
  ])("%s hands the picked File to the page tagged as %s", (inputId, source) => {
    const onFileSelect = jest.fn();
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={onFileSelect} />);
    const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
    fireEvent.change(document.getElementById(inputId)!, { target: { files: [file] } });
    expect(onFileSelect).toHaveBeenCalledTimes(1);
    expect(onFileSelect.mock.calls[0][0]).toBe(file);
    expect(onFileSelect.mock.calls[0][1]).toBe(source);
  });

  it("ignores a cancelled picker", () => {
    const onFileSelect = jest.fn();
    render(<VideoCaptureInput selectedFileName={null} onFileSelect={onFileSelect} />);
    fireEvent.change(document.getElementById("challenge-video-camera")!, { target: { files: [] } });
    expect(onFileSelect).not.toHaveBeenCalled();
  });

  it("disables both pickers while an upload runs", () => {
    render(<VideoCaptureInput selectedFileName="plank.mp4" onFileSelect={noop} disabled />);
    expect(document.getElementById("challenge-video-camera")).toBeDisabled();
    expect(document.getElementById("challenge-video-upload")).toBeDisabled();
  });
});
