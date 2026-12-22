export const UPLOAD_LOST = "That one didn’t reach us. Nothing’s counted yet: send it again.";
export const UPLOAD_NO_RESPONSE = "That one didn’t reach us. Check your connection and send it again.";

type UploadFailure = {
  response?: { data?: { error?: unknown } | null; status?: number };
  request?: unknown;
  message?: string;
};

export function uploadErrorMessage(err: UploadFailure): string {
  if (err.response) {
    const server = err.response.data?.error;
    return typeof server === "string" && server.trim() ? server : UPLOAD_LOST;
  }
  if (err.request) return UPLOAD_NO_RESPONSE;
  return `Error: ${err.message}`;
}
