import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import AttemptHistory from "../../challenge/AttemptHistory";
import LiftHistoryList from "../../profile/LiftHistoryList";
import ConsistencyHero from "../../challenge/ConsistencyHero";
import LeaderboardRow from "../../challenge/LeaderboardRow";
import Podium from "../../challenge/Podium";
import YouRow from "../../challenge/YouRow";
import { isRecounted, type ClubUpload } from "../../challenge/clubBreakdown";
import { consistencyLeaderboard } from "../../../__fixtures__/consistencyLeaderboard";
import { liftsRow, provenance, RECOUNT_COMPETITION_ID, RECOUNT_OWNER_ID, situpReport } from "../../../__fixtures__/recount";

jest.mock("../../../config", () => ({ API_URL: "https://test-api.example" }));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn() } }));

const lifts = (rows: object[]) => (axios.get as jest.Mock).mockResolvedValue({ data: { lifts: rows, total: rows.length } });

describe("S21 attempt history", () => {
  test("rep board: '33 reps · recounted, was 26'", async () => {
    lifts([liftsRow()]);
    render(
      <MemoryRouter>
        <AttemptHistory userId={RECOUNT_OWNER_ID} competitionId={RECOUNT_COMPETITION_ID} metric="reps" />
      </MemoryRouter>,
    );
    const mark = await screen.findByTestId("recount-history-mark");
    expect(mark.parentElement).toHaveTextContent(/33 reps.*· recounted, was 26/);
  });

  test("time board: 'recounted, was 1:19'", async () => {
    lifts([liftsRow({ lift_type: "plank", total_reps: null, hold_s: 85.5, recount: provenance({ metric: "hold_s", first_value: 79.1, final_value: 85.5 }) })]);
    render(
      <MemoryRouter>
        <AttemptHistory userId={RECOUNT_OWNER_ID} competitionId={RECOUNT_COMPETITION_ID} metric="time" />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("recount-history-mark")).toHaveTextContent("· recounted, was 1:19");
  });

  test("no recount, no mark", async () => {
    lifts([liftsRow({ recount: null, total_reps: 26 })]);
    render(
      <MemoryRouter>
        <AttemptHistory userId={RECOUNT_OWNER_ID} competitionId={RECOUNT_COMPETITION_ID} metric="reps" />
      </MemoryRouter>,
    );
    expect(await screen.findByText("26 reps")).toBeInTheDocument();
    expect(screen.queryByTestId("recount-history-mark")).toBeNull();
  });
});

describe("S21 profile lift history", () => {
  test("rep lift: a 'recounted' mark beside the grade, no rep count added", async () => {
    lifts([liftsRow()]);
    render(
      <MemoryRouter>
        <LiftHistoryList userId={RECOUNT_OWNER_ID} />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("recount-history-mark")).toHaveTextContent(/^recounted$/);
    expect(screen.queryByText(/33 reps/)).toBeNull();
  });

  test("plank: 'recounted, was 79.1 s'", async () => {
    lifts([liftsRow({ lift_type: "plank", hold_s: 85.5, recount: provenance({ metric: "hold_s", first_value: 79.1, final_value: 85.5 }) })]);
    render(
      <MemoryRouter>
        <LiftHistoryList userId={RECOUNT_OWNER_ID} />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("recount-history-mark")).toHaveTextContent("recounted, was 79.1 s");
  });

  test("no recount, no mark", async () => {
    lifts([liftsRow({ recount: null })]);
    render(
      <MemoryRouter>
        <LiftHistoryList userId={RECOUNT_OWNER_ID} />
      </MemoryRouter>,
    );
    await screen.findByText("B");
    expect(screen.queryByTestId("recount-history-mark")).toBeNull();
  });
});

describe("S21 100 Club upload row", () => {
  const upload = (over: Partial<ClubUpload> = {}): ClubUpload => ({
    id: "a-1",
    liftType: "Situp",
    at: new Date().toISOString(),
    lifts: 27.5,
    seconds: null,
    status: "counted",
    action: null,
    href: "/x",
    ...over,
  });
  const hero = (uploads: ClubUpload[]) => {
    render(
      <MemoryRouter>
        <ConsistencyHero
          block={consistencyLeaderboard.consistency!}
          liftTypes={consistencyLeaderboard.lift_types}
          viewerRow={consistencyLeaderboard.rows[0]}
          uploads={uploads}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("consistency-uploads-toggle"));
  };

  test("'+27.5 · recounted' in the status slot", () => {
    hero([upload({ recounted: true })]);
    expect(screen.getByTestId("recount-upload-chip").parentElement).toHaveTextContent(/\+27\.5\s*· recounted/);
  });

  test("no chip when not recounted", () => {
    hero([upload()]);
    expect(screen.queryByTestId("recount-upload-chip")).toBeNull();
  });

  test("isRecounted reads report.recount", () => {
    expect(isRecounted({ report: situpReport({ recount: provenance() }) })).toBe(true);
    expect(isRecounted({ report: situpReport() })).toBe(false);
    expect(isRecounted(undefined)).toBe(false);
  });
});

describe("S21 leaderboard row", () => {
  const row = consistencyLeaderboard.rows[0];
  test("a 'recounted' tag when the row's total includes one", () => {
    render(
      <MemoryRouter>
        <LeaderboardRow row={{ ...row, recounted: true }} metric="reps" clipHref={null} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("recount-row-tag")).toHaveTextContent("recounted");
  });
  test("no tag otherwise", () => {
    render(
      <MemoryRouter>
        <LeaderboardRow row={row} metric="reps" clipHref={null} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("recount-row-tag")).toBeNull();
  });
  test("podium card carries the tag", () => {
    render(
      <MemoryRouter>
        <Podium rows={[{ ...row, rank: 1, recounted: true }]} metric="reps" getClipHref={() => null} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("recount-row-tag")).toHaveTextContent("recounted");
  });
  test("the viewer's own row carries the tag", () => {
    render(
      <MemoryRouter>
        <YouRow entered row={{ ...row, recounted: true }} metric="reps" clipHref={null} attemptCount={1} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("recount-row-tag")).toHaveTextContent("recounted");
  });
});
