import { uploadErrorMessage, UPLOAD_LOST, UPLOAD_NO_RESPONSE } from "../uploadError";

describe("uploadErrorMessage", () => {
  it("shows the server's text alone", () => {
    expect(uploadErrorMessage({ response: { status: 400, data: { error: "Pick a lift type." } } })).toBe("Pick a lift type.");
  });
  it("treats a blank server string as no text", () => {
    expect(uploadErrorMessage({ response: { status: 500, data: { error: "   " } } })).toBe(UPLOAD_LOST);
  });
  it("asks to check the connection when nothing answered", () => {
    expect(uploadErrorMessage({ request: {} })).toBe(UPLOAD_NO_RESPONSE);
  });
  it("keeps the error's own message when there was neither a response nor a request", () => {
    expect(uploadErrorMessage({ message: "Network setup failed" })).toBe("Error: Network setup failed");
  });
});
