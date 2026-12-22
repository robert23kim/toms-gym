export const DELETE_AFTER_ANALYSIS_KEY = "deleteVideoAfterAnalysis";

export const DELETE_AFTER_ANALYSIS_LABEL = "Delete my video after analysis";
export const DELETE_AFTER_ANALYSIS_HELPER =
  "We’ll analyse it, keep only your score, and email you when the video is gone.";
export const VIDEO_DELETED_LABEL = "Video deleted at your request";

export const getDeleteAfterAnalysis = (): boolean => {
  try {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem(DELETE_AFTER_ANALYSIS_KEY) === "true";
  } catch {
    return false;
  }
};

export const setDeleteAfterAnalysis = (value: boolean): void => {
  try {
    localStorage.setItem(DELETE_AFTER_ANALYSIS_KEY, value ? "true" : "false");
  } catch {
    // Storage blocked: the checkbox state still drives this upload.
  }
};
