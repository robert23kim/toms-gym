import axios from "axios";
import { API_URL, PUBLIC_FRONTEND_URL } from "../config";
import { shareResult } from "./share";

export type SheetShareOutcome = "shared" | "cancelled" | "copied" | "failed";

export const SHEET_COPIED = "Copied a link to the sheet. Paste it in the chat.";
export const SHEET_SHARE_FAILED = "Couldn’t share the sheet. Try again.";

export const sheetPngUrl = (competitionId: string, week: number): string =>
  `${API_URL}/competitions/${competitionId}/week-sheet.png?week=${week}`;

/** Fetched when the sheet opens, so the tap can share the file with no await before it. */
export async function prefetchSheetFile(competitionId: string, week: number): Promise<File | null> {
  try {
    const res = await axios.get<Blob>(sheetPngUrl(competitionId, week), { responseType: "blob" });
    return res?.data ? new File([res.data], `week-${week}-sheet.png`, { type: "image/png" }) : null;
  } catch {
    return null;
  }
}

/** The board link the chat opens; the Capacitor and localhost origins are not reachable from a phone in the group. */
export function sheetTargetUrl(competitionId: string, week: number, origin: string = window.location.origin): string {
  const reachable = origin.startsWith("https:") && !/^https:\/\/localhost(:|$)/.test(origin);
  return `${reachable ? origin : PUBLIC_FRONTEND_URL}/challenges/${competitionId}?sheet=${week}`;
}

type FileShareNavigator = Navigator & {
  canShare?: (data: { files?: File[] }) => boolean;
  share?: (data: { files?: File[]; text?: string }) => Promise<void>;
};

/**
 * The image where the browser can share a file (phone browsers), else the share
 * text with a link whose unfurl is the image (the app, desktop). Must be called
 * straight from the tap: nothing is awaited before `navigator.share`.
 */
export function shareWeekSheet(args: {
  file: File | null;
  text: string;
  title: string;
  competitionId: string;
  week: number;
}): Promise<SheetShareOutcome> {
  const { file, text, title, competitionId, week } = args;
  const viaLink = (): Promise<SheetShareOutcome> =>
    shareResult({ targetUrl: sheetTargetUrl(competitionId, week), ogTitle: title, ogDescription: text }, text).then(
      (r): SheetShareOutcome => (r.method === "copy" ? "copied" : r.method === "cancelled" ? "cancelled" : "shared"),
      (): SheetShareOutcome => "failed",
    );
  const nav = navigator as FileShareNavigator;
  let canShareFile = false;
  try {
    canShareFile = !!file && typeof nav.share === "function" && typeof nav.canShare === "function" && nav.canShare({ files: [file] });
  } catch {
    canShareFile = false;
  }
  if (!file || !canShareFile || !nav.share) return viaLink();
  let shared: Promise<void>;
  try {
    shared = nav.share({ files: [file], text });
  } catch {
    return viaLink();
  }
  return shared.then(
    (): SheetShareOutcome => "shared",
    (err: unknown) => ((err as { name?: unknown } | null)?.name === "AbortError" ? "cancelled" : viaLink()),
  );
}
