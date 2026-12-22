import { AUTO_LIFT_TYPE } from "./autoLiftType";

export type ChallengeStatus = "upcoming" | "ongoing" | "completed";
export type QuickTake = "idle" | "uploading" | "failed";
export type CtaMode = "record" | "form" | "uploading" | "retry";

export const isBodyweightLift = (liftType: string): boolean =>
  liftType === "Plank" || liftType === "Pushup" || liftType === "Situp" || liftType === AUTO_LIFT_TYPE;

export const uploadsOpen = (status: ChallengeStatus): boolean => status === "upcoming" || status === "ongoing";

export const isValidEmail = (value: string): boolean => {
  const input = document.createElement("input");
  input.type = "email";
  input.required = true;
  input.value = value;
  return input.checkValidity();
};

export const emailReady = (email: string, remembered: string | null): boolean => {
  const typed = email.trim();
  if (!typed) return false;
  return typed === (remembered ?? "").trim() || isValidEmail(typed);
};

export interface QuickRecordInput {
  inApp: boolean;
  status: ChallengeStatus;
  email: string;
  rememberedEmail: string | null;
  liftType: string;
  allowedLiftTypes: string[];
}

export const canQuickRecord = (i: QuickRecordInput): boolean =>
  i.inApp &&
  uploadsOpen(i.status) &&
  emailReady(i.email, i.rememberedEmail) &&
  (i.liftType === AUTO_LIFT_TYPE ||
    (i.allowedLiftTypes.length === 1 && i.allowedLiftTypes[0] === i.liftType && isBodyweightLift(i.liftType)));

export const ctaMode = (i: { inApp: boolean; quickTake: QuickTake; hasTake: boolean; ready: boolean }): CtaMode | null => {
  if (!i.inApp) return null;
  if (i.quickTake === "uploading") return "uploading";
  if (i.quickTake === "failed" && i.hasTake) return "retry";
  return i.ready ? "record" : "form";
};

interface ErrorShape {
  response?: { status?: number; data?: { error?: unknown } };
}

export const quickFailReason = (err: unknown): string => {
  const response = typeof err === "object" && err !== null ? (err as ErrorShape).response : undefined;
  if (!response) return "no connection";
  if (response.status === 413) return "video too large";
  const message = response.data?.error;
  return typeof message === "string" && message.trim() ? message.trim().slice(0, 60) : "server error";
};
