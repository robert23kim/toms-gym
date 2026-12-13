import { canQuickRecord, ctaMode, emailReady, quickFailReason, type QuickRecordInput } from "../quickRecord";
import { AUTO_LIFT_TYPE } from "../autoLiftType";

const club: QuickRecordInput = {
  inApp: true,
  status: "ongoing",
  email: "sam@example.com",
  rememberedEmail: "sam@example.com",
  liftType: AUTO_LIFT_TYPE,
  allowedLiftTypes: ["Situp", "Pushup", "Squat", "Plank"],
};

describe("canQuickRecord: the one rule for Record now opening the recorder", () => {
  it("holds in the app on an open board with the remembered email and Automatic", () => {
    expect(canQuickRecord(club)).toBe(true);
    expect(canQuickRecord({ ...club, status: "upcoming" })).toBe(true);
  });

  it("never holds in a browser", () => {
    expect(canQuickRecord({ ...club, inApp: false })).toBe(false);
  });

  it("never holds once the challenge has ended", () => {
    expect(canQuickRecord({ ...club, status: "completed" })).toBe(false);
  });

  it("needs an email the upload will accept", () => {
    expect(canQuickRecord({ ...club, email: "", rememberedEmail: null })).toBe(false);
    expect(canQuickRecord({ ...club, email: "   ", rememberedEmail: null })).toBe(false);
    expect(canQuickRecord({ ...club, email: "tom@", rememberedEmail: "sam@example.com" })).toBe(false);
    expect(canQuickRecord({ ...club, email: "new@example.com", rememberedEmail: null })).toBe(true);
  });

  it("takes a single bodyweight board without Automatic, never a picked-for-you type on a multi-type board", () => {
    expect(canQuickRecord({ ...club, liftType: "Plank", allowedLiftTypes: ["Plank"] })).toBe(true);
    expect(canQuickRecord({ ...club, liftType: "Situp", allowedLiftTypes: ["Situp", "Pushup", "Squat", "Plank"] })).toBe(false);
    expect(canQuickRecord({ ...club, liftType: "Squat", allowedLiftTypes: ["Squat"] })).toBe(false);
    expect(canQuickRecord({ ...club, liftType: "Squat", allowedLiftTypes: ["Plank"] })).toBe(false);
  });
});

describe("emailReady", () => {
  it("accepts the remembered address as is, and a valid typed one", () => {
    expect(emailReady(" sam@example.com ", "sam@example.com")).toBe(true);
    expect(emailReady("a@b.co", null)).toBe(true);
    expect(emailReady("a@", null)).toBe(false);
    expect(emailReady("not an email", "sam@example.com")).toBe(false);
  });
});

describe("ctaMode", () => {
  it("is null in a browser whatever the take is doing", () => {
    expect(ctaMode({ inApp: false, quickTake: "uploading", hasTake: true, ready: true })).toBeNull();
    expect(ctaMode({ inApp: false, quickTake: "failed", hasTake: true, ready: true })).toBeNull();
  });

  it("shows the take's state before readiness, and retries only while the take is held", () => {
    expect(ctaMode({ inApp: true, quickTake: "uploading", hasTake: true, ready: false })).toBe("uploading");
    expect(ctaMode({ inApp: true, quickTake: "failed", hasTake: true, ready: true })).toBe("retry");
    expect(ctaMode({ inApp: true, quickTake: "failed", hasTake: false, ready: true })).toBe("record");
    expect(ctaMode({ inApp: true, quickTake: "idle", hasTake: true, ready: true })).toBe("record");
    expect(ctaMode({ inApp: true, quickTake: "idle", hasTake: false, ready: false })).toBe("form");
  });
});

describe("quickFailReason", () => {
  it("names the failure in a few words", () => {
    expect(quickFailReason(new Error("Network Error"))).toBe("no connection");
    expect(quickFailReason({ response: { status: 413, data: {} } })).toBe("video too large");
    expect(quickFailReason({ response: { status: 500, data: { error: "Database is busy" } } })).toBe("Database is busy");
    expect(quickFailReason({ response: { status: 500, data: {} } })).toBe("server error");
    expect(quickFailReason({ response: { status: 400, data: { error: "x".repeat(80) } } })).toHaveLength(60);
  });
});
