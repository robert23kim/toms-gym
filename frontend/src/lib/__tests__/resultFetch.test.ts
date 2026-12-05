import { createResultLoader, fetchResults, isSettled, mergeOutcomes, type ResultOutcome } from "../resultFetch";
import type { LiftingResult } from "../types";

const done = (id: string): LiftingResult => ({ id: `r-${id}`, attempt_id: id, processing_status: "completed" });
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

describe("fetchResults", () => {
  it("never has more than the cap in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const fetcher = async (id: string) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return done(id);
    };
    const ids = Array.from({ length: 30 }, (_, i) => `a${i}`);
    const out = await fetchResults(ids, fetcher, { concurrency: 4, delays: [0, 0] });
    expect(Object.keys(out)).toHaveLength(30);
    expect(peak).toBe(4);
  });

  it("retries a 5xx with backoff and keeps the result once it lands", async () => {
    const calls: string[] = [];
    const fetcher = async (id: string) => {
      calls.push(id);
      if (calls.length < 3) throw httpError(500);
      return done(id);
    };
    const out = await fetchResults(["a1"], fetcher, { delays: [0, 0] });
    expect(calls).toEqual(["a1", "a1", "a1"]);
    expect(out.a1).toEqual({ state: "ok", result: done("a1") });
  });

  it("reports error after the retries run out, and missing on a 404 without retrying", async () => {
    const calls: string[] = [];
    const fetcher = async (id: string): Promise<LiftingResult> => {
      calls.push(id);
      throw httpError(id === "gone" ? 404 : 503);
    };
    const out = await fetchResults(["busy", "gone"], fetcher, { delays: [0, 0] });
    expect(out).toEqual({ busy: { state: "error" }, gone: { state: "missing" } });
    expect(calls.filter((c) => c === "busy")).toHaveLength(3);
    expect(calls.filter((c) => c === "gone")).toHaveLength(1);
  });
});

describe("createResultLoader", () => {
  it("overlapping loads share one cap and one request per id", async () => {
    let inFlight = 0;
    let peak = 0;
    const calls: string[] = [];
    const fetcher = async (id: string) => {
      calls.push(id);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return done(id);
    };
    const load = createResultLoader(fetcher, { concurrency: 4, delays: [] });
    const ids = Array.from({ length: 12 }, (_, i) => `a${i}`);
    const [x, y, z] = await Promise.all([load(ids), load([...ids].reverse()), load(ids.slice(0, 3))]);
    expect(peak).toBeLessThanOrEqual(4);
    expect(calls.sort()).toEqual([...ids].sort());
    expect(Object.keys(x)).toHaveLength(12);
    expect(y.a0).toEqual({ state: "ok", result: done("a0") });
    expect(z.a2).toEqual({ state: "ok", result: done("a2") });
  });

  it("refetches an id once its earlier load has finished", async () => {
    const calls: string[] = [];
    const load = createResultLoader(async (id: string) => { calls.push(id); return done(id); }, { delays: [] });
    await load(["a"]);
    await load(["a"]);
    expect(calls).toEqual(["a", "a"]);
  });
});

describe("mergeOutcomes", () => {
  it("keeps a good result when a re-pull fails, and takes newer good results", () => {
    const prev: Record<string, ResultOutcome> = { a: { state: "ok", result: done("a") }, b: { state: "error" } };
    const merged = mergeOutcomes(prev, { a: { state: "error" }, b: { state: "ok", result: done("b") }, c: { state: "missing" } });
    expect(merged).toEqual({ a: { state: "ok", result: done("a") }, b: { state: "ok", result: done("b") }, c: { state: "missing" } });
  });
});

describe("isSettled", () => {
  it("re-pulls errors and in-flight analyses only", () => {
    expect(isSettled({ state: "ok", result: done("a") })).toBe(true);
    expect(isSettled({ state: "missing" })).toBe(true);
    expect(isSettled({ state: "error" })).toBe(false);
    expect(isSettled({ state: "ok", result: { ...done("a"), processing_status: "processing" } })).toBe(false);
    expect(isSettled(undefined)).toBe(false);
  });
});
