import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import TicketList from "../TicketList";
import * as api from "../../lib/api";
import { acceptDecision, adminRecount, adminWrite, apiError, keptDecision, midday, notCheckedSource } from "../../__fixtures__/recount";

jest.mock("../../config", () => ({ API_URL: "https://test-api.example" }));
jest.mock("../../components/Layout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("../../lib/api", () => ({
  ...jest.requireActual("../../lib/api"),
  fetchTickets: jest.fn(),
  fetchRecounts: jest.fn(),
  countRecount: jest.fn(),
  decideRecount: jest.fn(),
  revertRecount: jest.fn(),
  voidRecount: jest.fn(),
  reopenRecount: jest.fn(),
}));

const token = (t: string | null) =>
  (localStorage.getItem as jest.Mock).mockImplementation((k: string) => (k === "adminToken" ? t : null));

const openRecounts = async () => {
  render(
    <MemoryRouter>
      <TicketList />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Recounts (2)" }));
  return screen.findByTestId("recounts-panel");
};

beforeEach(() => {
  jest.clearAllMocks();
  token("tok");
  (api.fetchTickets as jest.Mock).mockResolvedValue([]);
});

test("S20 tab shows the open count, and a row with the claim visible (12.2): lift, athlete, date, week, decide-by, quiet gaps, video link, count field", async () => {
  const rows = [adminRecount(), adminRecount({ id: "r-2", athlete_name: "Caleb" })];
  (api.fetchRecounts as jest.Mock).mockResolvedValue(rows);
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(api.fetchRecounts).toHaveBeenCalledWith({ status: "open" });
  expect(row).toHaveTextContent("Situp · Jess · 11 Dec · week open");
  expect(row).toHaveTextContent("decide by 20 Dec");
  expect(row).toHaveTextContent("No reps counted 25.9-32.9 s, 32.9-40.9 s (hint)");
  expect(within(row).getByRole("link", { name: "Open the video" })).toHaveAttribute("href", rows[0].result_path);
  expect(row).toHaveTextContent("They said 33");
  expect(row).toHaveTextContent("missed the middle ones");
  expect(within(row).queryByRole("button", { name: "Count" })).toBeNull();
  expect(within(row).getByLabelText("Your count")).toHaveValue("");
});

test("tabs Open, Decided, All fetch their status", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  await openRecounts();
  fireEvent.click(screen.getByRole("button", { name: "Decided" }));
  await waitFor(() => expect(api.fetchRecounts).toHaveBeenCalledWith({ status: "decided" }));
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  await waitFor(() => expect(api.fetchRecounts).toHaveBeenCalledWith({ status: "all" }));
});

test("a count on the machine's number offers only Keep", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  (api.decideRecount as jest.Mock).mockResolvedValue(keptDecision());
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  fireEvent.change(within(row).getByLabelText("Your count"), { target: { value: "26" } });
  expect(row).toHaveTextContent("Will apply 26 (held between 26 and 33).");
  expect(within(row).queryByRole("button", { name: /^Use/ })).toBeNull();
  fireEvent.click(within(row).getByRole("button", { name: "Keep 26" }));
  await waitFor(() => expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "keep" }));
  expect(await within(row).findByText("Kept: 26 stands")).toBeInTheDocument();
});

test("accepted row offers Revert and no Void", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ status: "accepted", final_value: 33, claimed_value: 33, reviewer_value: 33 }),
    adminRecount({ id: "r-2" }),
  ]);
  (api.revertRecount as jest.Mock).mockResolvedValue(adminWrite({ status: "reverted", final_value: 33 }));
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Recounted: 33 (first count 26)");
  expect(within(row).queryByRole("button", { name: "Void" })).toBeNull();
  fireEvent.click(within(row).getByRole("button", { name: "Revert" }));
  await waitFor(() => expect(api.revertRecount).toHaveBeenCalledWith("r-1"));
  expect(await within(row).findByText("Undone: 26 stands")).toBeInTheDocument();
});

test("void with a reason", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  (api.voidRecount as jest.Mock).mockResolvedValue(adminWrite({ status: "void", void_reason: "forged" }));
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  fireEvent.click(within(row).getByRole("button", { name: "Void" }));
  fireEvent.change(within(row).getByLabelText("Void reason"), { target: { value: "forged" } });
  fireEvent.click(within(row).getByRole("button", { name: "Confirm void" }));
  await waitFor(() => expect(api.voidRecount).toHaveBeenCalledWith("r-1", "forged"));
  expect(await within(row).findByText("Voided: forged")).toBeInTheDocument();
});

test("13.4 Not checked asks the server for unverifiable and void rows and shows each with its reason", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  await openRecounts();
  (api.fetchRecounts as jest.Mock).mockResolvedValue(notCheckedSource());
  fireEvent.click(screen.getByRole("button", { name: "Not checked" }));
  await waitFor(() => expect(api.fetchRecounts).toHaveBeenLastCalledWith({ status: "not_checked" }));
  await waitFor(() => expect(screen.getAllByTestId("recount-admin-row")).toHaveLength(4));
  const rows = screen.getAllByTestId("recount-admin-row");
  expect(rows.map((r) => r.getAttribute("data-status"))).toEqual(["void", "void", "unverifiable", "unverifiable"]);
  expect(rows[0]).toHaveTextContent("Situp · Caleb · 11 Dec");
  expect(rows[0]).toHaveTextContent("Voided: reader timeout · no reading 30 minutes after the ask");
  expect(rows[1]).toHaveTextContent("Voided: reader bad count · no count in the response");
  expect(rows[2]).toHaveTextContent("Unverifiable: the video was deleted");
  expect(rows[3]).toHaveTextContent("Unverifiable: the second engine doesn't measure this lift");
});

test("13.4 Not checked, empty: says so", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  await openRecounts();
  (api.fetchRecounts as jest.Mock).mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Not checked" }));
  expect(await screen.findByText("No recounts here.")).toBeInTheDocument();
  expect(screen.queryByTestId("recount-admin-row")).toBeNull();
});

test("lapsed row offers Reopen; a refusal shows inside the row", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ lapsed: true }), adminRecount({ id: "r-2" })]);
  (api.reopenRecount as jest.Mock).mockRejectedValue(apiError(409, "not_reopenable"));
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Not checked by 20 Dec.");
  fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
  expect(await within(row).findByRole("alert")).toHaveTextContent("This one can't be reopened.");
});

test("a reopened lapsed row offers no second Reopen", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ lapsed: true, reopened_at: "2026-12-12T17:00:00Z" }),
    adminRecount({ id: "r-2" }),
  ]);
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Not checked by 20 Dec.");
  expect(within(row).queryByRole("button", { name: "Reopen" })).toBeNull();
});

test("an accept refused as lapsed shows the reason", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ claimed_value: 33, reviewer_value: 33 }),
    adminRecount({ id: "r-2" }),
  ]);
  (api.decideRecount as jest.Mock).mockRejectedValueOnce(apiError(409, "lapsed")).mockResolvedValueOnce(acceptDecision());
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  fireEvent.click(within(row).getByRole("button", { name: "Use 33" }));
  expect(await within(row).findByRole("alert")).toHaveTextContent("This request lapsed. Reopen it first.");
});

test("a rejected token on the recounts tab returns to the token form", async () => {
  (api.fetchRecounts as jest.Mock)
    .mockResolvedValueOnce([adminRecount(), adminRecount({ id: "r-2" })])
    .mockRejectedValue(apiError(401, "unauthorized"));
  render(
    <MemoryRouter>
      <TicketList />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Recounts (2)" }));
  expect(await screen.findByText("That admin token was rejected.")).toBeInTheDocument();
});

test("12.2 a row the second engine kept: its count, the claim, and Reopen once", async () => {
  const engineKept = { status: "kept" as const, decided_by: "second_engine" as const, final_value: 26, decided_at: midday(2026, 12, 13), reader: { status: "completed" as const, value: 26, annotated_video_url: null } };
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(engineKept), adminRecount({ id: "r-2" })]);
  (api.reopenRecount as jest.Mock).mockResolvedValue(adminWrite({ status: "open", decided_by: null, reopened_at: midday(2026, 12, 13), reviewer_value: null }));
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Second engine counted 26: 26 stands · they said 33");
  fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
  await waitFor(() => expect(api.reopenRecount).toHaveBeenCalledWith("r-1"));
  expect(await within(row).findByLabelText("Your count")).toBeInTheDocument();
});

test("12.2 an engine-kept row already reopened once offers no second Reopen", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ status: "kept", decided_by: "second_engine", final_value: 26, reopened_at: midday(2026, 12, 12) }),
    adminRecount({ id: "r-2" }),
  ]);
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("26 stands");
  expect(within(row).queryByRole("button", { name: "Reopen" })).toBeNull();
});

test("an admin-kept row offers no Reopen", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ status: "kept", decided_by: "admin", final_value: 26, reviewer_value: 26 }),
    adminRecount({ id: "r-2" }),
  ]);
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Kept: 26 stands");
  expect(within(row).queryByRole("button", { name: "Reopen" })).toBeNull();
});

test("12.2 Revert on a row the second engine accepted", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ status: "accepted", decided_by: "second_engine", machine_value: 5, claimed_value: 19, final_value: 19, reader: { status: "completed", value: 19, annotated_video_url: null } }),
    adminRecount({ id: "r-2" }),
  ]);
  (api.revertRecount as jest.Mock).mockResolvedValue(adminWrite({ status: "reverted", decided_by: "second_engine", machine_value: 5, final_value: 19 }));
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("Second engine counted 19: 19 now counts (first count 5)");
  fireEvent.click(within(row).getByRole("button", { name: "Revert" }));
  await waitFor(() => expect(api.revertRecount).toHaveBeenCalledWith("r-1"));
  expect(await within(row).findByText("Undone: 5 stands")).toBeInTheDocument();
});

test("12.2 an engine count refused by an apply guard is still shown to the admin", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([
    adminRecount({ reader: { status: "failed", value: 31, annotated_video_url: null }, reader_error: "apply refused: result_changed" }),
    adminRecount({ id: "r-2" }),
  ]);
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  expect(row).toHaveTextContent("We counted 26 · second engine 31, not applied");
});

test("N9 Use on a row with no stored count sends the count with the accept, in one call", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount(), adminRecount({ id: "r-2" })]);
  (api.decideRecount as jest.Mock).mockResolvedValue(acceptDecision());
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  fireEvent.change(within(row).getByLabelText("Your count"), { target: { value: "33" } });
  fireEvent.click(within(row).getByRole("button", { name: "Use 33" }));
  await waitFor(() =>
    expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "accept", final_value: 33, confirm_finished_week: false }),
  );
  expect(api.decideRecount).toHaveBeenCalledTimes(1);
  expect(api.countRecount).not.toHaveBeenCalled();
});

test("N9 Use on a row with a stored count sends no count", async () => {
  (api.fetchRecounts as jest.Mock).mockResolvedValue([adminRecount({ reviewer_value: 33 }), adminRecount({ id: "r-2" })]);
  (api.decideRecount as jest.Mock).mockResolvedValue(acceptDecision());
  await openRecounts();
  const [row] = await screen.findAllByTestId("recount-admin-row");
  fireEvent.click(within(row).getByRole("button", { name: "Use 33" }));
  await waitFor(() => expect(api.decideRecount).toHaveBeenCalledWith("r-1", { decision: "accept", confirm_finished_week: false }));
});
