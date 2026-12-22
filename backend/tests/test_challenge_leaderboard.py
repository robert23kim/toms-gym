"""Unit tests for the pure `rank_challenge` helper.

DB-free — run with:
    venv/bin/python -m pytest tests/test_challenge_leaderboard.py --noconftest
"""
from toms_gym.services.challenge_leaderboard import rank_challenge


def _plank(attempt_id, held_s, created_at, *, status="completed",
           form_score=None, video_url=None, annotated_video_url=None,
           steadiness=None):
    return {
        "attempt_id": attempt_id,
        "lift_type": "Plank",
        "weight_kg": 0.0,
        "status": status,
        "created_at": created_at,
        "video_url": video_url,
        "annotated_video_url": annotated_video_url,
        "held_s": held_s,
        "form_score": form_score,
        "steadiness": steadiness,
    }


def _lift(attempt_id, lift_type, weight_kg, created_at, *, status="completed",
          video_url=None, annotated_video_url=None):
    return {
        "attempt_id": attempt_id,
        "lift_type": lift_type,
        "weight_kg": weight_kg,
        "status": status,
        "created_at": created_at,
        "video_url": video_url,
        "annotated_video_url": annotated_video_url,
        "held_s": None,
        "form_score": None,
    }


def _participant(user_id, name, attempts, **kw):
    return {
        "user_id": user_id,
        "name": name,
        "weight_class": kw.get("weight_class", "83kg"),
        "gender": kw.get("gender", "male"),
        "attempts": attempts,
    }


# --------------------------------------------------------------------------- #
# time metric
# --------------------------------------------------------------------------- #

def test_time_longest_hold_wins():
    participants = [
        _participant("u1", "alice", [_plank("a1", 40.0, "2026-07-01")]),
        _participant("u2", "bob", [_plank("b1", 65.8, "2026-07-01")]),
        _participant("u3", "carol", [_plank("c1", 52.0, "2026-07-01")]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert [r["name"] for r in rows] == ["bob", "carol", "alice"]
    assert [r["rank"] for r in rows] == [1, 2, 3]
    assert rows[0]["score"] == 65.8
    assert rows[0]["best_by_lift"] == {"Plank": 65.8}


def test_time_null_held_excluded():
    """A completed plank with no hold time is not scored; if it's the athlete's
    only attempt they fall to score 0 and sort last."""
    participants = [
        _participant("u1", "alice", [_plank("a1", 30.0, "2026-07-01")]),
        _participant("u2", "bob", [_plank("b1", None, "2026-07-01")]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["name"] == "alice"
    assert rows[1]["name"] == "bob"
    assert rows[1]["score"] == 0
    assert rows[1]["attempt_count"] == 0
    assert rows[1]["history"] == []
    assert rows[1]["clip_url"] is None
    assert rows[1]["date"] is None


def test_time_best_of_multiple_attempts():
    participants = [
        _participant("u1", "alice", [
            _plank("a1", 20.0, "2026-06-28"),
            _plank("a2", 45.0, "2026-06-30"),
            _plank("a3", 33.0, "2026-07-02"),
        ]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["score"] == 45.0
    assert rows[0]["attempt_count"] == 3
    # history is chronological by created_at.
    assert rows[0]["history"] == [
        {"score": 20.0, "date": "2026-06-28"},
        {"score": 45.0, "date": "2026-06-30"},
        {"score": 33.0, "date": "2026-07-02"},
    ]


def test_time_tiebreak_form_then_created():
    """Equal hold: higher form score wins; equal form: earliest created_at."""
    # Equal held, different form -> higher form first.
    p_form = [
        _participant("u1", "low_form", [_plank("a1", 50.0, "2026-07-01", form_score=0.70)]),
        _participant("u2", "high_form", [_plank("b1", 50.0, "2026-07-01", form_score=0.95)]),
    ]
    rows = rank_challenge(p_form, metric="time")
    assert [r["name"] for r in rows] == ["high_form", "low_form"]

    # Equal held, equal form -> earliest created_at first.
    p_date = [
        _participant("u1", "later", [_plank("a1", 50.0, "2026-07-05", form_score=0.90)]),
        _participant("u2", "earlier", [_plank("b1", 50.0, "2026-07-01", form_score=0.90)]),
    ]
    rows = rank_challenge(p_date, metric="time")
    assert [r["name"] for r in rows] == ["earlier", "later"]


def test_time_zero_hold_athletes_last():
    participants = [
        _participant("u1", "no_score", [_plank("a1", None, "2026-07-01")]),
        _participant("u2", "joined_only", []),
        _participant("u3", "scored", [_plank("c1", 60.0, "2026-07-01")]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["name"] == "scored"
    assert {r["name"] for r in rows[1:]} == {"no_score", "joined_only"}
    assert all(r["score"] == 0 for r in rows[1:])


def test_time_clip_and_date_from_best_attempt():
    """clip_url prefers the annotated video and comes from the score-setting
    attempt; date is that attempt's created_at."""
    participants = [
        _participant("u1", "alice", [
            _plank("a1", 20.0, "2026-06-28", video_url="v1", annotated_video_url="ann1"),
            _plank("a2", 66.0, "2026-07-01", video_url="v2", annotated_video_url="ann2"),
        ]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["clip_url"] == "ann2"
    assert rows[0]["attempt_id"] == "a2"
    assert rows[0]["date"] == "2026-07-01"
    assert rows[0]["form_score"] is None


def test_time_clip_falls_back_to_raw_video():
    participants = [
        _participant("u1", "alice", [
            _plank("a1", 66.0, "2026-07-01", video_url="raw", annotated_video_url=None),
        ]),
    ]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["clip_url"] == "raw"


# --------------------------------------------------------------------------- #
# weight metric
# --------------------------------------------------------------------------- #

def test_weight_per_lift_rollup():
    """Score = sum of the max weight per lift type across completed attempts."""
    participants = [
        _participant("u1", "alice", [
            _lift("a1", "Squat", 100.0, "2026-07-01"),
            _lift("a2", "Squat", 120.0, "2026-07-02"),   # best squat
            _lift("a3", "Bench Press", 80.0, "2026-07-01"),
            _lift("a4", "Deadlift", 140.0, "2026-07-01"),
        ]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert rows[0]["best_by_lift"] == {
        "Squat": 120.0, "Bench Press": 80.0, "Deadlift": 140.0,
    }
    assert rows[0]["score"] == 340.0
    assert rows[0]["attempt_count"] == 4


def test_weight_single_lift_reduces_to_best_single():
    participants = [
        _participant("u1", "alice", [
            _lift("a1", "Deadlift", 150.0, "2026-07-01"),
            _lift("a2", "Deadlift", 170.0, "2026-07-02"),
        ]),
        _participant("u2", "bob", [
            _lift("b1", "Deadlift", 160.0, "2026-07-01"),
        ]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert [r["name"] for r in rows] == ["alice", "bob"]
    assert rows[0]["score"] == 170.0
    assert rows[1]["score"] == 160.0


def test_weight_pending_counts_failed_excluded():
    """A pending (uploaded but not-yet-analyzed) lift still scores by its
    declared weight — analysis grades form, not the load, so the podium must
    not wait on it. Only 'failed' attempts are dropped."""
    participants = [
        _participant("u1", "alice", [
            _lift("a1", "Squat", 200.0, "2026-07-01", status="pending"),
            _lift("a2", "Squat", 90.0, "2026-07-02", status="completed"),
            _lift("a3", "Squat", 300.0, "2026-07-03", status="failed"),
        ]),
    ]
    rows = rank_challenge(participants, metric="weight")
    # Best of the two non-failed squats (pending 200 vs completed 90) = 200.
    assert rows[0]["score"] == 200.0
    assert rows[0]["attempt_count"] == 2


def test_weight_all_pending_still_forms_podium():
    """Regression (T2): a challenge whose entrants have only uploaded — nothing
    analyzed yet — still produces scored rows so the podium renders instead of
    'No entries yet'."""
    participants = [
        _participant("u1", "alice", [_lift("a1", "Deadlift", 140.0, "2026-07-01", status="pending")]),
        _participant("u2", "bob", [_lift("b1", "Deadlift", 160.0, "2026-07-01", status="pending")]),
        _participant("u3", "carol", [_lift("c1", "Deadlift", 120.0, "2026-07-01", status="pending")]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert [r["name"] for r in rows] == ["bob", "alice", "carol"]
    assert [r["score"] for r in rows] == [160.0, 140.0, 120.0]
    # The frontend podium keeps rows with score > 0; all three qualify.
    assert all(r["score"] > 0 for r in rows)


def test_weight_tiebreak_by_created_at():
    participants = [
        _participant("u1", "later", [_lift("a1", "Squat", 100.0, "2026-07-05")]),
        _participant("u2", "earlier", [_lift("b1", "Squat", 100.0, "2026-07-01")]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert [r["name"] for r in rows] == ["earlier", "later"]


def test_weight_planks_excluded_from_weight_board():
    """A mixed board ranks by weight and never scores planks."""
    participants = [
        _participant("u1", "alice", [
            _lift("a1", "Squat", 100.0, "2026-07-01"),
            _plank("a2", 90.0, "2026-07-02"),   # ignored on a weight board
        ]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert rows[0]["best_by_lift"] == {"Squat": 100.0}
    assert rows[0]["score"] == 100.0
    assert rows[0]["attempt_count"] == 1


def test_weight_zero_score_and_clip_from_heaviest():
    participants = [
        _participant("u1", "joined", []),
        _participant("u2", "alice", [
            _lift("a1", "Squat", 100.0, "2026-07-01", annotated_video_url="ann_sq"),
            _lift("a2", "Deadlift", 150.0, "2026-07-02", annotated_video_url="ann_dl"),
        ]),
    ]
    rows = rank_challenge(participants, metric="weight")
    assert rows[0]["name"] == "alice"
    assert rows[0]["clip_url"] == "ann_dl"   # heaviest single attempt
    assert rows[0]["attempt_id"] == "a2"
    assert rows[0]["date"] == "2026-07-02"
    assert rows[0]["form_score"] is None
    assert rows[1]["name"] == "joined"
    assert rows[1]["score"] == 0
    assert rows[1]["clip_url"] is None
    assert rows[1]["attempt_id"] is None


def test_unknown_metric_raises():
    import pytest
    with pytest.raises(ValueError):
        rank_challenge([], metric="bogus")


def test_time_row_carries_best_attempt_steadiness():
    participants = [{
        "user_id": "u1", "name": "Ann", "weight_class": None, "gender": None,
        "attempts": [
            _plank("a1", 30.0, "2026-07-01", form_score=0.9, steadiness=1.5),
            _plank("a2", 60.0, "2026-07-02", form_score=0.8, steadiness=3.2),
        ],
    }]
    rows = rank_challenge(participants, metric="time")
    # best attempt is a2 (longer hold) -> its steadiness carries through
    assert rows[0]["steadiness"] == 3.2


def test_time_zero_score_row_has_null_steadiness():
    participants = [{
        "user_id": "u1", "name": "Ann", "weight_class": None, "gender": None,
        "attempts": [],
    }]
    rows = rank_challenge(participants, metric="time")
    assert rows[0]["steadiness"] is None


# --- reps metric (pushup challenges) ----------------------------------------

def _pushup(attempt_id, reps, created_at, *, status="completed", form_score=None,
            video_url=None, annotated_video_url=None, lift_type="Pushup"):
    return {
        "attempt_id": attempt_id,
        "lift_type": lift_type,
        "weight_kg": None,
        "status": status,
        "created_at": created_at,
        "video_url": video_url,
        "annotated_video_url": annotated_video_url,
        "held_s": None,
        "form_score": form_score,
        "steadiness": None,
        "reps": reps,
    }


def test_reps_board_ranks_by_best_single_attempt():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 12, "2026-08-01T10:00:00"),
            _pushup("a2", 30, "2026-08-02T10:00:00"),
        ]),
        _participant("u2", "Bo", [_pushup("b1", 25, "2026-08-01T10:00:00")]),
    ], metric="reps")

    assert [r["user_id"] for r in rows] == ["u1", "u2"]
    assert rows[0]["score"] == 30
    assert rows[0]["rank"] == 1
    assert rows[0]["best_by_lift"] == {"Pushup": 30}
    assert rows[0]["attempt_count"] == 2
    assert [h["score"] for h in rows[0]["history"]] == [12, 30]


def test_reps_board_tiebreak_form_then_earliest():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 20, "2026-08-02T10:00:00", form_score=80.0)]),
        _participant("u2", "Bo", [
            _pushup("b1", 20, "2026-08-03T10:00:00", form_score=90.0)]),
    ], metric="reps")

    assert [r["user_id"] for r in rows] == ["u2", "u1"]


def test_reps_board_excludes_failed_pending_and_other_lifts():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 15, "2026-08-01T10:00:00", status="failed"),
            _pushup("a2", None, "2026-08-02T10:00:00"),
            _pushup("a3", 10, "2026-08-03T10:00:00", lift_type="Squat"),
        ]),
    ], metric="reps")

    assert rows[0]["score"] == 0
    assert rows[0]["attempt_count"] == 0
    assert rows[0]["clip_url"] is None
    assert rows[0]["rank"] == 1


def test_reps_board_zero_rep_athletes_rank_last():
    rows = rank_challenge([
        _participant("u1", "Amy", [_pushup("a1", 0, "2026-08-01T10:00:00")]),
        _participant("u2", "Bo", [_pushup("b1", 5, "2026-08-02T10:00:00")]),
    ], metric="reps")

    assert [r["user_id"] for r in rows] == ["u2", "u1"]


def test_reps_board_clip_and_date_from_best_attempt():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 12, "2026-08-01T10:00:00", video_url="raw1.mp4"),
            _pushup("a2", 30, "2026-08-02T10:00:00", video_url="raw2.mp4",
                    annotated_video_url="ann2.mp4"),
        ]),
    ], metric="reps")

    assert rows[0]["attempt_id"] == "a2"
    assert rows[0]["clip_url"] == "ann2.mp4"
    assert rows[0]["date"] == "2026-08-02"


# --- reps metric: situps -----------------------------------------------------

def test_reps_board_counts_situp_attempts():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 20, "2026-09-01T10:00:00", lift_type="Situp"),
            _pushup("a2", 34, "2026-09-02T10:00:00", lift_type="Situp"),
        ]),
        _participant("u2", "Bo", [
            _pushup("b1", 28, "2026-09-01T10:00:00", lift_type="Situp"),
        ]),
    ], metric="reps")

    assert [r["user_id"] for r in rows] == ["u1", "u2"]
    assert rows[0]["score"] == 34
    assert rows[0]["best_by_lift"] == {"Situp": 34}
    assert rows[0]["attempt_count"] == 2


def test_situp_sloppy_reps_earn_half_credit():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            {**_pushup("a1", 10, "2026-09-01T10:00:00", lift_type="Situp"),
             "rep_form_scores": [90, 80, 75, 70, 69.9, 50, 20, 0, None, "x"]},
        ]),
    ], metric="reps")

    # 4 clean (>= 70) + 6 sloppy * 0.5 = 7.0
    assert rows[0]["score"] == 7.0
    assert rows[0]["reps_total"] == 10
    assert rows[0]["clean_reps"] == 4
    assert rows[0]["history"] == [{"score": 7.0, "date": "2026-09-01"}]


def test_situp_best_attempt_is_chosen_by_board_score_not_raw_reps():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            {**_pushup("a1", 12, "2026-09-01T10:00:00", lift_type="Situp"),
             "rep_form_scores": [30] * 12},                    # 6.0
            {**_pushup("a2", 8, "2026-09-02T10:00:00", lift_type="Situp"),
             "rep_form_scores": [85] * 8},                     # 8.0
        ]),
    ], metric="reps")

    assert rows[0]["score"] == 8.0
    assert rows[0]["attempt_id"] == "a2"
    assert rows[0]["reps_total"] == 8


def test_situp_without_per_rep_scores_falls_back_to_raw_reps():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 9, "2026-09-01T10:00:00", lift_type="Situp"),
        ]),
    ], metric="reps")

    assert rows[0]["score"] == 9
    assert rows[0]["clean_reps"] is None


def test_pushup_scores_stay_raw_even_with_per_rep_scores():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            {**_pushup("a1", 5, "2026-09-01T10:00:00"), "rep_form_scores": [10] * 5},
        ]),
    ], metric="reps")

    assert rows[0]["score"] == 5


def test_reps_board_best_by_lift_is_keyed_by_the_best_attempts_lift():
    rows = rank_challenge([
        _participant("u1", "Amy", [
            _pushup("a1", 20, "2026-09-01T10:00:00", lift_type="Pushup"),
            _pushup("a2", 34, "2026-09-02T10:00:00", lift_type="Situp"),
        ]),
    ], metric="reps")

    assert rows[0]["score"] == 34
    assert rows[0]["best_by_lift"] == {"Situp": 34}
    assert rows[0]["attempt_count"] == 2


def test_recount_below_the_clean_count_scores_the_recount():
    from toms_gym.services.challenge_leaderboard import attempt_rep_score
    scores = [90] * 30
    assert attempt_rep_score({"lift_type": "Situp", "reps": 28, "rep_form_scores": scores}) == 28


def test_recount_above_the_count_adds_half_credit():
    from toms_gym.services.challenge_leaderboard import attempt_rep_score
    scores = [90] * 22 + [40] * 4
    assert attempt_rep_score({"lift_type": "Situp", "reps": 26, "rep_form_scores": scores}) == 24
    assert attempt_rep_score({"lift_type": "Situp", "reps": 33, "rep_form_scores": scores}) == 27.5
