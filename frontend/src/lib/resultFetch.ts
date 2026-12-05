import type { LiftingResult } from "./types";

export type ResultOutcome =
  | { state: "ok"; result: LiftingResult }
  | { state: "missing" }
  | { state: "error" };

export const RESULT_FETCH_CONCURRENCY = 4;
export const RESULT_RETRY_DELAYS_MS = [400, 1200];
export const STUCK_AFTER_MS = 30 * 60 * 1000;

const HAS_OFFSET = /([zZ]|[+-]\d\d:?\d\d)$/;

export const instantMs = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = new Date(HAS_OFFSET.test(iso) ? iso : `${iso}Z`).getTime();
  return Number.isNaN(t) ? null : t;
};

export const isOlderThan = (iso: string | null | undefined, ms: number, now: number): boolean => {
  const t = instantMs(iso);
  return t != null && now - t >= ms;
};

export const httpStatusOf = (err: unknown): number | undefined =>
  (err as { response?: { status?: number } } | null)?.response?.status;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchOneResult(
  attemptId: string,
  fetcher: (id: string) => Promise<LiftingResult | undefined>,
  delays: number[] = RESULT_RETRY_DELAYS_MS,
): Promise<ResultOutcome> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fetcher(attemptId);
      return result ? { state: "ok", result } : { state: "missing" };
    } catch (err) {
      if (httpStatusOf(err) === 404) return { state: "missing" };
      if (attempt >= delays.length) return { state: "error" };
      await pause(delays[attempt]);
    }
  }
}

/** Results for the ids, at most `concurrency` requests in flight; 5xx and network errors retry with backoff. */
export async function fetchResults(
  ids: string[],
  fetcher: (id: string) => Promise<LiftingResult | undefined>,
  {
    concurrency = RESULT_FETCH_CONCURRENCY,
    delays = RESULT_RETRY_DELAYS_MS,
  }: {
    concurrency?: number;
    delays?: number[];
  } = {},
): Promise<Record<string, ResultOutcome>> {
  const queue = [...new Set(ids)];
  const out: Record<string, ResultOutcome> = {};
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      out[id] = await fetchOneResult(id, fetcher, delays);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return out;
}

/** One pool per page: at most `concurrency` fetches in flight across overlapping loads; an id already queued or in flight is joined, not refetched. */
export function createResultLoader(
  fetcher: (id: string) => Promise<LiftingResult | undefined>,
  {
    concurrency = RESULT_FETCH_CONCURRENCY,
    delays = RESULT_RETRY_DELAYS_MS,
  }: {
    concurrency?: number;
    delays?: number[];
  } = {},
): (ids: string[]) => Promise<Record<string, ResultOutcome>> {
  const pending = new Map<string, Promise<ResultOutcome>>();
  const waiting: Array<() => void> = [];
  let active = 0;
  const acquire = (): Promise<void> => {
    if (active < concurrency) {
      active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active--;
  };
  const one = (id: string): Promise<ResultOutcome> => {
    const existing = pending.get(id);
    if (existing) return existing;
    const p = (async () => {
      await acquire();
      try {
        return await fetchOneResult(id, fetcher, delays);
      } finally {
        release();
        pending.delete(id);
      }
    })();
    pending.set(id, p);
    return p;
  };
  return async (ids) => {
    const unique = [...new Set(ids)];
    const outcomes = await Promise.all(unique.map(one));
    return Object.fromEntries(unique.map((id, i) => [id, outcomes[i]]));
  };
}

/** A failed or missing re-pull never replaces a result we already have. */
export function mergeOutcomes(
  prev: Record<string, ResultOutcome>,
  next: Record<string, ResultOutcome>,
): Record<string, ResultOutcome> {
  const merged = { ...prev };
  for (const [id, outcome] of Object.entries(next)) {
    if (outcome.state !== "ok" && prev[id]?.state === "ok") continue;
    merged[id] = outcome;
  }
  return merged;
}

/** Terminal on the server (completed/failed) or known to have no result: no need to re-pull on resume. */
export const isSettled = (o: ResultOutcome | undefined): boolean =>
  !!o &&
  (o.state === "missing" ||
    (o.state === "ok" && (o.result.processing_status === "completed" || o.result.processing_status === "failed")));
