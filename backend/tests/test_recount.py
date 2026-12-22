"""Pure recount rules (services/recount.py). DB-free."""
import datetime as dt
import pathlib
import re
from decimal import Decimal

import pytest

from toms_gym.services import recount as rc

NOW = dt.datetime(2026, 12, 13, 17, 0, tzinfo=dt.timezone.utc)


@pytest.mark.parametrize("lift_type, report, expected", [
    ("Situp", {"total_reps": 26}, "reps"),
    ("Bench Press", {"total_reps": 5}, "reps"),
    ("Plank", {"total_in_plank_s": 41.2}, "hold_s"),
    ("Plank", {"total_reps": 3}, None),
    ("Pushup", {}, None),
    ("Auto", {"total_reps": 9}, None),
    ("Bowling", {"total_reps": 9}, None),
    (None, {"total_reps": 9}, None),
])
def test_metric_from_lift_type(lift_type, report, expected):
    assert rc.metric_for(lift_type, report) == expected


@pytest.mark.parametrize("metric, raw, expected", [
    ("reps", 33, 33), ("reps", 33.0, 33), ("reps", 0, 0), ("reps", 500, 500),
    ("reps", 501, None), ("reps", -1, None), ("reps", 3.5, None), ("reps", "33", None), ("reps", True, None),
    ("reps", None, None),
    ("hold_s", 79.1, 79.1), ("hold_s", 80, 80.0), ("hold_s", 1800, 1800.0),
    ("hold_s", 79.15, None), ("hold_s", 1800.1, None), ("hold_s", -0.1, None), ("hold_s", float("nan"), None),
])
def test_value_validation(metric, raw, expected):
    value, error = rc.parse_value(metric, raw)
    if expected is None:
        assert error == "bad_value" and value is None
    else:
        assert error is None and value == expected


def test_note_validation():
    assert rc.parse_note(None) == (None, None)
    assert rc.parse_note("  ") == (None, None)
    assert rc.parse_note(" missed two ") == ("missed two", None)
    assert rc.parse_note("x" * 280) == ("x" * 280, None)
    assert rc.parse_note("x" * 281) == (None, "bad_value")
    assert rc.parse_note(5) == (None, "bad_value")


@pytest.mark.parametrize("value, refused", [(25, True), (26, True), (27, True), (28, False), (24, False)])
def test_rep_tolerance_gate(value, refused):
    assert rc.within_tolerance("reps", value, 26) is refused


def test_plank_tolerance_gate_crosses_the_ten_second_line():
    assert rc.within_tolerance("hold_s", 79.1, 79.9) is True
    assert rc.within_tolerance("hold_s", 80.1, 79.1) is False
    assert rc.within_tolerance("hold_s", 79.1, 80.1) is False
    assert rc.within_tolerance("hold_s", 75.0, 79.1) is False


@pytest.mark.parametrize("count, applied", [(13, 12), (12, 12), (11, 11), (10, 10), (9, 10)])
def test_clamp_claim_above_machine(count, applied):
    assert rc.clamp_applied(count, 10, 12) == applied


@pytest.mark.parametrize("count, applied", [(30, 26), (24, 24), (20, 22), (26, 26)])
def test_clamp_claim_below_machine(count, applied):
    assert rc.clamp_applied(count, 26, 22) == applied


def test_lapse_is_computed_on_read():
    by = NOW + dt.timedelta(days=1)
    assert rc.is_lapsed("open", by, NOW) is False
    assert rc.is_lapsed("open", by, by + dt.timedelta(seconds=1)) is True
    assert rc.is_lapsed("accepted", by, by + dt.timedelta(days=9)) is False


def test_lock_status_for_each_state():
    by = NOW + dt.timedelta(days=1)
    late = NOW - dt.timedelta(days=1)
    assert rc.lock_status("open", by, NOW) == "open"
    assert rc.lock_status("open", late, NOW) is None
    assert rc.lock_status("accepted", late, NOW) == "accepted"
    for status in ("kept", "reverted", "void", "unverifiable"):
        assert rc.lock_status(status, by, NOW) is None


def _ctx(**kw):
    base = dict(admin_email="admin@example.com", found=True, user_id="u1", owner_id="u1",
                processing_status="completed", lift_type="Situp", metric="reps", machine_value=26,
                challenge_ended=False, too_late=False, has_live_row=False, value=33, value_error=None,
                note_error=None, claimant_open=0, total_open=0)
    base.update(kw)
    return base


@pytest.mark.parametrize("overrides, status, error", [
    ({"admin_email": None}, 503, "not_configured"),
    ({"found": False}, 404, "not_found"),
    ({"user_id": None}, 400, "user_id_required"),
    ({"user_id": "someone-else"}, 403, "not_owner"),
    ({"processing_status": "processing"}, 409, "not_ready"),
    ({"lift_type": "Auto"}, 409, "not_ready"),
    ({"lift_type": "Bowling"}, 409, "not_ready"),
    ({"metric": None}, 409, "not_ready"),
    ({"challenge_ended": True}, 409, "challenge_ended"),
    ({"too_late": True}, 409, "too_late"),
    ({"has_live_row": True}, 409, "already_asked"),
    ({"value_error": "bad_value"}, 400, "bad_value"),
    ({"note_error": "bad_value"}, 400, "bad_value"),
    ({"value": 27}, 422, "within_tolerance"),
    ({"value": 20}, 422, "claim_below_first"),
    ({"value": 25}, 422, "claim_below_first"),
    ({"value": 0}, 422, "claim_below_first"),
    ({"claimant_open": 3}, 429, "rate_limited"),
    ({"total_open": 25}, 429, "rate_limited"),
])
def test_ask_refusals(overrides, status, error):
    got = rc.ask_refusal(_ctx(**overrides))
    assert got is not None
    assert got[0] == status and got[1]["error"] == error


def test_ask_passes_and_order_is_the_designs():
    assert rc.ask_refusal(_ctx()) is None
    assert rc.ask_refusal(_ctx(claimant_open=2, total_open=24)) is None
    assert rc.ask_refusal(_ctx(user_id="x", processing_status="queued"))[1]["error"] == "not_owner"
    assert rc.ask_refusal(_ctx(has_live_row=True, value=26))[1]["error"] == "already_asked"
    assert rc.ask_refusal(_ctx(value=27))[1]["machine_value"] == 26
    assert rc.ask_refusal(_ctx(value=25))[1] == {"error": "claim_below_first", "machine_value": 26}
    assert rc.ask_refusal(_ctx(value=26))[1]["error"] == "within_tolerance"


def _row(**kw):
    base = dict(id="r1", attempt_id="a1", claimant_is_admin=False, metric="reps",
                machine_value=Decimal("26.00"), claimed_value=Decimal("33.00"), note="missed the middle",
                reviewer_value=None, final_value=None, status="open",
                decide_by=NOW + dt.timedelta(days=7), created_at=NOW, decided_at=None, reopened_at=None,
                reverted_at=None, void_reason=None, reader_status="not_offered", reader_value=None,
                reader_annotated_video_url=None)
    base.update(kw)
    return base


def test_public_view_hides_claim_before_the_count():
    view = rc.recount_view(_row(), now=NOW)
    assert "claimed_value" not in view and "note" not in view and "reader" not in view
    assert view["machine_value"] == 26 and isinstance(view["machine_value"], int)
    assert view["status"] == "open" and view["lapsed"] is False


def test_owner_view_always_has_claim_note_and_reader():
    view = rc.recount_view(_row(), now=NOW, view="owner")
    assert view["claimed_value"] == 33 and view["note"] == "missed the middle"
    assert view["reader"]["status"] == "not_offered"


def test_admin_view_shows_the_claim_before_any_count():
    view = rc.recount_view(_row(), now=NOW, view="admin")
    assert view["claimed_value"] == 33 and view["note"] == "missed the middle"
    assert view["reader"]["status"] == "not_offered" and view["reviewer_value"] is None
    assert "will_apply" not in view
    counted = rc.recount_view(_row(reviewer_value=Decimal("12")), now=NOW, view="admin")
    assert counted["claimed_value"] == 33 and counted["note"] == "missed the middle"
    assert counted["reviewer_value"] == 12 and counted["will_apply"] == 26


def test_own_request_is_revealed_and_named():
    view = rc.recount_view(_row(claimant_is_admin=True), now=NOW, claimant_name="Tom")
    assert view["own"] is True and view["claimant_name"] == "Tom"
    assert view["claimed_value"] == 33
    assert "note" not in view


def test_decided_rows_reveal_the_claim_publicly_but_never_the_note():
    for status in ("accepted", "kept", "reverted"):
        view = rc.recount_view(_row(status=status, final_value=Decimal("33")), now=NOW)
        assert view["claimed_value"] == 33 and "note" not in view and "reviewer_value" not in view


def test_unverifiable_and_lapsed_are_owner_only():
    assert rc.recount_view(_row(status="unverifiable"), now=NOW) is None
    assert rc.recount_view(_row(status="unverifiable"), now=NOW, view="owner")["status"] == "unverifiable"
    lapsed = _row(decide_by=NOW - dt.timedelta(minutes=1))
    assert rc.recount_view(lapsed, now=NOW) is None
    assert rc.recount_view(lapsed, now=NOW, view="owner")["lapsed"] is True


def test_void_shows_nothing_outside_admin():
    assert rc.recount_view(_row(status="void"), now=NOW, view="owner") is None
    assert rc.recount_view(_row(status="void", void_reason="typed by the admin"), now=NOW, view="owner") is None
    assert rc.recount_view(_row(status="void"), now=NOW, view="admin")["status"] == "void"


@pytest.mark.parametrize("reason", sorted(rc.SYSTEM_VOID_REASONS))
def test_a_void_the_system_closed_is_shown_to_the_owner_only(reason):
    row = _row(status="void", void_reason=reason, reader_status="failed")
    view = rc.recount_view(row, now=NOW, view="owner")
    assert (view["status"], view["void_reason"]) == ("void", reason)
    assert rc.recount_view(row, now=NOW) is None
    assert rc.recount_view(row, now=NOW, view="admin")["void_reason"] == reason


@pytest.mark.parametrize("kw, expected", [
    (dict(video_gone=True), ("unverifiable", "not_offered", "video_unavailable")),
    (dict(video_url=None), ("unverifiable", "not_offered", "video_unavailable")),
    (dict(lift_type="Bench Press"), ("unverifiable", "not_offered", "lift_not_measured")),
    (dict(lift_type="Bench Press", reader_on=False), ("unverifiable", "not_offered", "lift_not_measured")),
    (dict(reader_on=False), ("void", "not_offered", "reader_off")),
    (dict(reader_on=False, dispatch_on=False), ("void", "not_offered", "reader_off")),
    (dict(dispatch_on=False), ("void", "not_offered", "dispatch_off")),
    (dict(), ("open", "queued", None)),
])
def test_ask_outcome_never_leaves_a_request_for_a_person(kw, expected):
    args = dict(lift_type="Pushup", video_gone=False, video_url="v.mp4", reader_on=True, dispatch_on=True)
    args.update(kw)
    assert rc.ask_outcome(**args) == expected


def test_void_line_and_reasons():
    assert rc.void_line("reps", 26) == "We couldn't re-check this one right now. 26 stands. You can ask again."
    assert rc.void_line("hold_s", 39.5) == "We couldn't re-check this one right now. 39.5 s stands. You can ask again."
    assert rc.void_reason_for("RuntimeError: reader returned 401", None, False) == "reader_failed"
    assert rc.void_reason_for("engine read a different lift: situp", None, True) == "reader_other_lift"
    assert rc.void_reason_for(None, "engine count out of range: 1e9", False) == "reader_bad_count"
    assert rc.void_reason_for(None, None, False) == "reader_failed"


def test_reader_video_link_is_nulled_when_video_deleted():
    row = _row(claimant_is_admin=True, reader_status="completed", reader_value=Decimal("19.00"),
               reader_annotated_video_url="https://x/lifting/a1/opinion2/annotated.mp4")
    assert rc.recount_view(row, now=NOW)["reader"]["annotated_video_url"].endswith("annotated.mp4")
    view = rc.recount_view(row, now=NOW, video_deleted=True)
    assert view["reader"] == {"status": "completed", "value": 19, "annotated_video_url": None}


def test_plank_values_keep_their_decimal():
    row = _row(metric="hold_s", machine_value=Decimal("39.57"), claimed_value=Decimal("16.30"))
    view = rc.recount_view(row, now=NOW, view="owner")
    assert view["machine_value"] == 39.57 and view["claimed_value"] == 16.3


def test_quiet_gaps_on_a_fixed_list():
    reps = [{"peak_s": s} for s in (2.0, 4.0, 6.0, 8.0, 10.0, 25.9, 32.9, 40.9, 43.0, 45.0)]
    assert rc.quiet_gaps(reps) == [[10.0, 25.9], [25.9, 32.9], [32.9, 40.9]]
    assert rc.quiet_gaps([{"peak_s": 1.0}, {"peak_s": 3.0}]) == []
    assert rc.quiet_gaps(None) == []
    assert rc.quiet_gaps([{"peak_s": s} for s in (1, 3, 5, 7)]) == []


def test_finished_week_only_for_consistency_boards():
    meta = {"mode": "consistency", "rules": {"week_start": "2026-11-02", "tz": "America/New_York"}}
    assert rc.finished_week(meta, NOW - dt.timedelta(days=8), NOW) is True
    assert rc.finished_week(meta, NOW - dt.timedelta(hours=2), NOW) is False
    assert rc.finished_week({"lifttypes": ["Pushup"]}, NOW - dt.timedelta(days=8), NOW) is False


def test_reader_offer_rules():
    on = {"SECOND_READER_URL": "https://opinion2.example"}
    assert rc.reader_offer(lift_type="Situp", video_available=True, env={}) == ("not_offered", "disabled")
    assert rc.reader_offer(lift_type="Bench Press", video_available=True, env=on) == \
        ("not_offered", "lift_not_measured")
    assert rc.reader_offer(lift_type="Situp", video_available=False, env=on) == ("not_offered", "video_unavailable")
    assert rc.reader_offer(lift_type="Situp", video_available=True, env=on) == ("queued", None)
    leftover = {**on, "SECOND_READER_PRIMARY_UNTIL": "2026-12-13T19:30:30Z"}
    assert rc.reader_offer(lift_type="Plank", video_available=True, env=leftover) == ("queued", None)


def test_13_9_reader_lifts_from_the_env():
    assert rc.reader_lifts({}) == rc.READER_LIFT_TYPES
    assert rc.reader_lifts({"SECOND_READER_LIFTS": " "}) == rc.READER_LIFT_TYPES
    trusted = frozenset({"Situp", "Pushup", "Squat"})
    assert rc.reader_lifts({"SECOND_READER_LIFTS": "situp;pushup;squat"}) == trusted
    assert rc.reader_lifts({"SECOND_READER_LIFTS": "Situp, PUSHUP ,squat"}) == trusted
    on = {"SECOND_READER_URL": "https://opinion2.example", "SECOND_READER_LIFTS": "situp;pushup;squat"}
    assert rc.reader_offer(lift_type="Plank", video_available=True, env=on) == ("not_offered", "lift_not_measured")
    assert rc.reader_offer(lift_type="Squat", video_available=True, env=on) == ("queued", None)
    args = dict(video_gone=False, video_url="v.mp4", dispatch_on=True, env=on)
    assert rc.ask_outcome(lift_type="Plank", reader_on=True, **args) == \
        ("unverifiable", "not_offered", "lift_not_measured")
    assert rc.ask_outcome(lift_type="Plank", reader_on=False, **args) == \
        ("unverifiable", "not_offered", "lift_not_measured")
    assert rc.ask_outcome(lift_type="Pushup", reader_on=True, **args) == ("open", "queued", None)
    unset = {"SECOND_READER_URL": "https://opinion2.example"}
    assert rc.ask_outcome(lift_type="Plank", reader_on=True, video_gone=False, video_url="v.mp4", dispatch_on=True,
                          env=unset) == ("open", "queued", None)


def test_13_9_the_sheet_is_told_when_an_ask_would_be_answered_unverifiable_at_once():
    on = {"SECOND_READER_URL": "https://opinion2.example", "SECOND_READER_LIFTS": "situp;pushup;squat"}
    assert rc.answered_unverifiable(lift_type="Plank", video_available=True, env=on) is True
    assert rc.answered_unverifiable(lift_type="Situp", video_available=True, env=on) is False
    assert rc.answered_unverifiable(lift_type="Squat", video_available=True, env=on) is False
    assert rc.answered_unverifiable(lift_type="Plank", video_available=False, env=on) is True
    reader_off = {"SECOND_READER_LIFTS": "situp;pushup;squat"}
    assert rc.answered_unverifiable(lift_type="Pushup", video_available=True, env=reader_off) is False
    assert rc.answered_unverifiable(lift_type="Plank", video_available=True, env=reader_off) is True
    every_lift = {"SECOND_READER_URL": "https://opinion2.example"}
    assert rc.answered_unverifiable(lift_type="Plank", video_available=True, env=every_lift) is False


def test_a_hold_claim_is_compared_with_the_first_count_as_shown():
    ctx = dict(admin_email="a@x", found=True, user_id="u", owner_id="u", processing_status="completed",
               lift_type="Plank", metric="hold_s", machine_value=39.04)
    assert rc.ask_refusal({**ctx, "value": 39.0})[1]["error"] == "within_tolerance"
    assert rc.ask_refusal({**ctx, "value": 38.9})[1]["error"] == "claim_below_first"
    reps = dict(ctx, lift_type="Situp", metric="reps", machine_value=26.5)
    assert rc.ask_refusal({**reps, "value": 26})[1]["error"] == "claim_below_first"


def test_the_void_line_offers_another_ask_only_when_one_is_possible():
    assert rc.void_line("reps", 5).endswith("5 stands. You can ask again.")
    assert rc.void_line("reps", 5, can_ask=False) == "We couldn't re-check this one right now. 5 stands."


def _deploy_env():
    text = (pathlib.Path(__file__).resolve().parents[2] / "deploy.py").read_text()
    return dict(m.groups() for m in re.finditer(r'"(SECOND_READER_[A-Z_]+)=([^"]*)"', text))


def test_deploy_py_has_no_cutoff_and_keeps_the_reader_and_admin_env():
    text = (pathlib.Path(__file__).resolve().parents[2] / "deploy.py").read_text()
    assert "SECOND_READER_PRIMARY_UNTIL" not in text
    assert '"RECOUNT_ADMIN_EMAIL=toka778@gmail.com"' in text
    env = _deploy_env()
    assert env.get("SECOND_READER_URL") == "https://opinion2---bowling-service-quyiiugyoq-ue.a.run.app"
    assert (env.get("SECOND_READER_REVISION") or "").startswith("bowling-service-")
    assert rc.reader_offer(lift_type="Pushup", video_available=True, env=env) == ("queued", None)
    assert env.get("SECOND_READER_LIFTS") == "situp;pushup;squat"
    assert rc.reader_offer(lift_type="Plank", video_available=True, env=env) == ("not_offered", "lift_not_measured")
    block = text[text.index("env_vars = ["):text.index("secret_refs = [")]
    values = re.findall(r'^\s*"[A-Z_]+=([^"]*)",', block, flags=re.M)
    assert len(values) > 10 and [v for v in values if "," in v] == []


def test_no_admin_recount_email_is_left_in_the_code():
    from toms_gym.integrations import analysis_notify
    assert not hasattr(analysis_notify, "notify_recount_ask")
    assert not hasattr(rc, "_parse_instant")
    root = pathlib.Path(__file__).resolve().parents[1] / "toms_gym"
    hits = [str(p) for p in root.rglob("*.py") if "recount-ask" in p.read_text() or "notify_recount_ask" in p.read_text()]
    assert hits == []


def test_reader_request_shapes():
    auto = rc.reader_request(video_url="v", attempt_id="a1", first_report={"lift_type_scores": {"situp": 0.9}},
                             lift_type="Situp", board_lift_types=["Situp", "Pushup", "Squat", "Plank"],
                             video_rotation=90)
    assert auto == {"video_url": "v", "attempt_id": "a1/opinion2", "lift_type": "auto",
                    "candidates": ["situp", "pushup", "squat", "plank"], "video_rotation": 90}
    explicit = rc.reader_request(video_url="v", attempt_id="a1", first_report={"total_reps": 5},
                                 lift_type="Pushup", board_lift_types=["Pushup"], video_rotation=0)
    assert explicit == {"video_url": "v", "attempt_id": "a1/opinion2", "lift_type": "pushup", "video_rotation": 0}
    none = rc.reader_request(video_url="v", attempt_id="a1", first_report={}, lift_type="Plank",
                             board_lift_types=[], video_rotation=None)
    assert "video_rotation" not in none and none["lift_type"] == "plank"


def test_provenance_and_email_text():
    p = rc.provenance(recount_id="r1", metric="reps", first_value=Decimal("26"), final_value=33, own=False,
                      at="2026-12-13T16:02:11Z")
    assert p == {"recount_id": "r1", "first_value": 26, "final_value": 33, "metric": "reps", "by": "admin",
                 "own": False, "at": "2026-12-13T16:02:11Z"}
    assert rc.decided_email_text("accepted", "reps", 10, 12) == \
        "Your recount was checked: 12 now counts (first count 10)."
    assert rc.decided_email_text("kept", "hold_s", 41.5, 41.5) == "Your recount was checked: 41.5 s stands."


def test_eligibility_for_the_result_page():
    base = dict(processing_status="completed", lift_type="Situp", report={"total_reps": 26}, video_deleted=False,
                delete_flag=False, within_window=True, challenge_ended=False, has_live_row=False,
                video_present=True)
    assert rc.recount_eligible(**base) is True
    for key, value in (("processing_status", "processing"), ("lift_type", "Auto"), ("video_deleted", True),
                       ("delete_flag", True), ("within_window", False), ("challenge_ended", True),
                       ("has_live_row", True)):
        assert rc.recount_eligible(**{**base, key: value}) is False, key


def test_claimant_is_admin_disclosure():
    assert rc.claimant_is_admin("Toka778@Gmail.com", "toka778@gmail.com") is True
    assert rc.claimant_is_admin("jess@example.com", "toka778@gmail.com") is False
    assert rc.claimant_is_admin(None, "toka778@gmail.com") is False
    assert rc.claimant_is_admin("toka778@gmail.com", "") is False


@pytest.mark.parametrize("machine, claimed, reader, expected", [
    (5, 19, 21, ("accept", 19)),
    (5, 19, 19, ("accept", 19)),
    (5, 19, 12, ("accept", 12)),
    (5, 19, 5, ("keep", 5)),
    (5, 19, 6, ("keep", 5)),
    (5, 19, 7, ("accept", 7)),
    (26, 33, 20, ("keep", 26)),
    (26, 33, 26, ("keep", 26)),
    (26, 33, 27, ("keep", 26)),
    (26, 33, 28, ("accept", 28)),
    (26, 20, 22, ("refer", None)),
    (26, 20, 30, ("refer", None)),
    (26, 20, 10, ("refer", None)),
    (26, 0, 20, ("refer", None)),
])
def test_engine_decision_clamps_toward_the_claim_and_respects_the_tolerance(machine, claimed, reader, expected):
    assert rc.engine_decision("reps", machine, claimed, reader) == expected


def test_engine_decision_on_a_plank_uses_the_ten_second_line():
    assert rc.engine_decision("hold_s", 79.1, 90.0, 80.1) == ("accept", 80.1)
    assert rc.engine_decision("hold_s", 75.0, 90.0, 75.9) == ("keep", 75.0)
    assert rc.engine_decision("hold_s", 41.0, 30.0, 35.5) == ("refer", None)


def test_engine_decision_needs_a_count():
    assert rc.engine_decision("reps", 5, 19, None) is None


def test_engine_provenance_names_the_engine_and_is_never_own():
    p = rc.provenance(recount_id="r1", metric="reps", first_value=5, final_value=19, own=True,
                      at="2026-12-13T18:00:00Z", by="second_engine", revision="bowling-service-00075-xuq")
    assert p == {"recount_id": "r1", "first_value": 5, "final_value": 19, "metric": "reps", "by": "second_engine",
                 "own": False, "at": "2026-12-13T18:00:00Z", "revision": "bowling-service-00075-xuq"}
    admin = rc.provenance(recount_id="r1", metric="reps", first_value=5, final_value=19, own=True, at="t")
    assert admin["by"] == "admin" and admin["own"] is True and "revision" not in admin


def test_engine_decided_email_text():
    assert rc.decided_email_text("accepted", "reps", 5, 19, by="second_engine", reader=19) == \
        "Second engine counted 19: 19 now counts (first count 5)."
    assert rc.decided_email_text("accepted", "reps", 5, 19, by="second_engine", reader=21) == \
        "Second engine counted 21: 19 now counts (first count 5)."
    assert rc.decided_email_text("kept", "reps", 26, 26, by="second_engine", reader=26) == \
        "Second engine counted 26: 26 stands."
    assert rc.decided_email_text("kept", "hold_s", 41.5, 41.5, by="second_engine", reader=41.9) == \
        "Second engine counted 41.9 s: 41.5 s stands."


def test_view_carries_who_decided():
    row = _row(status="kept", final_value=Decimal("26"), decided_by="second_engine")
    assert rc.recount_view(row, now=NOW)["decided_by"] == "second_engine"
    assert rc.recount_view(_row(), now=NOW)["decided_by"] is None


OWNER = "6f1c2b9e-0d7a-4c1e-9a55-2f3b4c5d6e7f"


@pytest.mark.parametrize("user_id, owner_id, refused", [
    (OWNER, OWNER, False),
    (OWNER.upper(), OWNER, False),
    ("None", None, True),
    (OWNER, None, True),
    ("6f1c2b9e-0d7a-4c1e-9a55-2f3b4c5d6e70", OWNER, True),
    ("not-a-uuid", OWNER, True),
])
def test_owner_check_compares_ids_not_strings(user_id, owner_id, refused):
    got = rc.ask_refusal(_ctx(user_id=user_id, owner_id=owner_id))
    assert (got is not None and got[1]["error"] == "not_owner") is refused


def test_ask_without_a_video_is_refused():
    assert rc.ask_refusal(_ctx(video_missing=True)) == (409, {"error": "no_video"})
    assert rc.ask_refusal(_ctx(video_missing=True, processing_status="queued"))[1]["error"] == "not_ready"


def test_rate_limit_says_which_cap_fired():
    assert rc.ask_refusal(_ctx(claimant_open=3)) == (429, {"error": "rate_limited", "scope": "claimant"})
    assert rc.ask_refusal(_ctx(total_open=25)) == (429, {"error": "rate_limited", "scope": "overall"})


def test_no_video_means_not_eligible():
    base = dict(processing_status="completed", lift_type="Situp", report={"total_reps": 26}, video_deleted=False,
                delete_flag=False, within_window=True, challenge_ended=False, has_live_row=False,
                video_present=True)
    assert rc.recount_eligible(**base) is True
    assert rc.recount_eligible(**{**base, "video_present": False}) is False


@pytest.mark.parametrize("metric, raw, expected", [
    ("reps", 19, (19, None)),
    ("reps", 19.0, (19, None)),
    ("reps", 0, (0, None)),
    ("reps", 500, (500, None)),
    ("hold_s", 80.05, (80.05, None)),
    ("reps", None, (None, "no count in the engine's report")),
    ("reps", True, (None, "engine count is not a number: bool")),
    ("reps", "19", (None, "engine count is not a number: str")),
    ("reps", [19], (None, "engine count is not a number: list")),
    ("reps", 501, (None, "engine count out of range: 501")),
    ("reps", 1e9, (None, "engine count out of range: 1000000000.0")),
    ("reps", -1, (None, "engine count out of range: -1")),
    ("reps", float("nan"), (None, "engine count out of range: nan")),
    ("hold_s", 1800.5, (None, "engine count out of range: 1800.5")),
])
def test_engine_count_takes_only_a_number_in_range(metric, raw, expected):
    assert rc.engine_count(raw, metric) == expected


@pytest.mark.parametrize("report, lift_type, expected", [
    ({"lift_type": "pushup"}, "Pushup", None),
    ({"lift_type": "Pushup "}, "Pushup", None),
    ({"total_reps": 19}, "Pushup", None),
    ({"lift_type": "situp"}, "Pushup", "situp"),
    ({"lift_type": "plank"}, "Squat", "plank"),
])
def test_engine_lift_mismatch(report, lift_type, expected):
    assert rc.engine_lift_mismatch(report, lift_type) == expected
