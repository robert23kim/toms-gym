import React from "react";
import { createRoot } from "react-dom/client";
import InAppRecorder from "/Users/toka/code/toms_gym/frontend/src/components/InAppRecorder";

class FakeRecorder {
  static isTypeSupported(): boolean {
    return true;
  }
  state = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start(): void {
    this.state = "recording";
  }
  stop(): void {
    this.state = "inactive";
  }
}
(window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;

const canvas = document.createElement("canvas");
canvas.width = 720;
canvas.height = 1280;
const ctx = canvas.getContext("2d")!;
const bands = ["#ffffff", "#d4fc4a", "#8f8a52", "#22c55e", "#57f75a", "#6db04f", "#fffd9a"];
bands.forEach((c, i) => {
  ctx.fillStyle = c;
  ctx.fillRect(0, (i * 1280) / bands.length, 720, 1280 / bands.length);
});
const stream = canvas.captureStream(5);
Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => Promise.resolve(stream) } });

const params = new URLSearchParams(location.search);
const context = params.get("ctx") ? { title: "The 100 Club", lift: "Automatic", note: params.get("ctx") === "2" ? "Video deleted after analysis" : undefined } : undefined;
void document.fonts.load("700 100px Roboto").then(() =>
  createRoot(document.getElementById("root")!).render(
    <InAppRecorder onCapture={() => {}} onClose={() => {}} onUseCameraApp={() => {}} context={context} />,
  ),
);
