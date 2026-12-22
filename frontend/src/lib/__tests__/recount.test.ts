import { askErrorCopy, athleteRecountState, boardEffectLines, clampApplied, recountLocksRerun, validRecountValue } from "../recount";
import { boardReps } from "../cleanReps";
import { finishedWeekEffect, recount } from "../../__fixtures__/recount";

describe("clampApplied", () => {
  test.each([
    [13, 10, 12, 12],
    [11, 10, 12, 11],
    [10, 10, 12, 10],
    [5, 10, 7, 7],
    [8, 10, 7, 8],
  ])("count %p, machine %p, claim %p -> %p", (count, machine, claim, out) => {
    expect(clampApplied(count, machine, claim)).toBe(out);
  });
});

describe("validRecountValue", () => {
  test.each([
    ["reps", 33, true],
    ["reps", 30.5, false],
    ["reps", -1, false],
    ["reps", 501, false],
    ["hold_s", 85.5, true],
    ["hold_s", 85.55, false],
    ["hold_s", 1801, false],
  ] as const)("%s %p -> %p", (m, v, ok) => expect(validRecountValue(m, v)).toBe(ok));
});

describe("athleteRecountState", () => {
  const base = { isOwner: false, viewerId: null, eligible: false, hintAllowed: false };
  test("entry only for an eligible owner", () => {
    expect(athleteRecountState({ ...base, recount: null, isOwner: true, viewerId: "u", eligible: true })).toBe("entry");
    expect(athleteRecountState({ ...base, recount: null, isOwner: true, viewerId: "u", eligible: false })).toBe("none");
    expect(athleteRecountState({ ...base, recount: null, viewerId: "x", eligible: true })).toBe("none");
  });
  test("find-profile only with no device id", () => {
    expect(athleteRecountState({ ...base, recount: null, hintAllowed: true })).toBe("find-profile");
    expect(athleteRecountState({ ...base, recount: null, viewerId: "x", hintAllowed: true })).toBe("none");
  });
  test("lapsed and unverifiable are owner-only", () => {
    expect(athleteRecountState({ ...base, recount: recount({ lapsed: true }) })).toBe("none");
    expect(athleteRecountState({ ...base, isOwner: true, recount: recount({ lapsed: true }) })).toBe("lapsed");
    expect(athleteRecountState({ ...base, recount: recount({ status: "unverifiable" }) })).toBe("none");
    expect(athleteRecountState({ ...base, isOwner: true, recount: recount({ status: "unverifiable" }) })).toBe("unverifiable");
  });
});

describe("recountLocksRerun", () => {
  test.each([
    [recount(), true],
    [recount({ lapsed: true }), false],
    [recount({ status: "accepted" }), true],
    [recount({ status: "kept" }), false],
    [recount({ status: "reverted" }), false],
    [null, false],
  ])("%#", (r, locked) => expect(recountLocksRerun(r)).toBe(locked));
});

test("boardEffectLines", () => {
  expect(boardEffectLines(finishedWeekEffect)).toEqual([
    "Week 6: 92 -> 101 lifts, quota met",
    "Week 7 quota: 100 -> 125",
    "Points: 92 -> 151",
  ]);
  expect(boardEffectLines(null)).toEqual([]);
});

test("askErrorCopy plank tolerance", () => {
  expect(askErrorCopy({ response: { status: 422, data: { error: "within_tolerance", machine_value: 79.9 } } }, "hold_s", 79.9)).toBe(
    "That's within a second of 79.9 s, so nothing would change.",
  );
});

describe("boardReps min(clean, reps)", () => {
  const report = (total: number, clean: number, measured: number) => ({
    lift_type: "situp",
    total_reps: total,
    rep_metrics: Array.from({ length: measured }, (_, i) => ({ form_score: i < clean ? 90 : 40 })),
  });
  test("30 clean, recount 28 gives 28, not 30", () => expect(boardReps(report(28, 30, 32))).toBe(28));
  test("22 clean of 26 gives 24", () => expect(boardReps(report(26, 22, 26))).toBe(24));
  test("22 clean, recounted to 33 gives 27.5", () => expect(boardReps(report(33, 22, 26))).toBe(27.5));
});

test("askErrorCopy no_video (N1)", () => {
  expect(askErrorCopy({ response: { status: 409, data: { error: "no_video" } } }, "reps", 26)).toBe("There's no video to recount.");
});
