"""The Monday sheet: pure rules (services/week_sheet.py) and the PNG (og_card.render_sheet_png).

DB-free. Vectors follow the step 3 spec section 5.5 walkthrough, with mock names.
"""
import io
import json
import shutil
from datetime import date, timedelta

import pytest
from PIL import Image

from toms_gym.integrations import og_card
from toms_gym.services.week_sheet import build_week_sheet, first_week

WEEK1 = date(2026, 11, 2)


def _start(w):
    return (WEEK1 + timedelta(days=7 * (w - 1))).isoformat()


def _row(uid, name, weeks, history, warmup=0):
    """weeks: [(quota, lifts, met, pending)] from week 1; history: [(iso date, score)]."""
    return {
        "user_id": uid,
        "name": name,
        "warmup_lifts": warmup,
        "weeks": [{"index": i + 1, "start": _start(i + 1), "quota": q, "lifts": l, "met": m, "pending": p}
                  for i, (q, l, m, p) in enumerate(weeks)],
        "history": [{"date": d, "score": s} for d, s in history],
    }


def _block(status="live", week_index=7, weeks_total=8):
    return {"status": status, "week_index": week_index, "weeks_total": weeks_total}


RILEY = _row("b7bb417c", "riley.jordan.77", [
    (100, 107.5, True, 0), (125, 263.5, True, 0), (150, 492, True, 0), (175, 191, True, 0),
    (200, 468, True, 0), (225, 497, True, 0), (250, 0, False, 0)], [
    ("2026-11-02", 15), ("2026-11-02", 31.5), ("2026-11-02", 5), ("2026-11-03", 21), ("2026-11-03", 6),
    ("2026-11-05", 29), ("2026-12-07", 26), ("2026-12-07", 38.5), ("2026-12-07", 43), ("2026-12-07", 8),
    ("2026-12-07", 16), ("2026-12-07", 37.5), ("2026-12-07", 40), ("2026-12-07", 6), ("2026-12-07", 20),
    ("2026-12-08", 31), ("2026-12-08", 35), ("2026-12-12", 40)])
MORGAN = _row("7844e26d", "Morgan Lee", [
    (100, 100, True, 0), (125, 162.5, True, 0), (150, 285, True, 0), (175, 227, True, 0),
    (200, 330, True, 0), (225, 360, True, 0), (250, 0, False, 0)], [
    ("2026-11-02", 24), ("2026-12-07", 30.5), ("2026-12-07", 7), ("2026-12-07", 9), ("2026-12-08", 33.5),
    ("2026-12-08", 6), ("2026-12-08", 24), ("2026-12-10", 29.5), ("2026-12-10", 7), ("2026-12-10", 5),
    ("2026-12-11", 24), ("2026-12-11", 5), ("2026-12-11", 15), ("2026-12-12", 34), ("2026-12-12", 8),
    ("2026-12-12", 24), ("2026-12-13", 34.5)])
CASEY = _row("076d5ee7", "Casey", [(100, 0, False, 0)] * 5 + [(100, 104, True, 0), (125, 0, False, 0)], [
    ("2026-12-12", 6), ("2026-12-12", 21), ("2026-12-12", 12), ("2026-12-12", 21), ("2026-12-12", 4),
    ("2026-12-12", 8), ("2026-12-12", 20), ("2026-12-12", 12)])
JORDAN = _row("f98ae820", "Jordan", [(100, 0, False, 0)] * 4 + [(100, 58.5, False, 0), (100, 9, False, 0),
                                                                (100, 0, False, 0)], [
    ("2026-12-06", 42), ("2026-12-06", 3), ("2026-12-06", 10), ("2026-12-06", 3.5), ("2026-12-08", 9)])
AVERY = _row("7ce22b2e", "Avery", [(100, 0, False, 0)] * 5 + [(100, 39, False, 0), (100, 0, False, 0)], [
    ("2026-12-12", 18), ("2026-12-12", 21)])
MONDAY_ROWS = [RILEY, MORGAN, CASEY, JORDAN, AVERY]


# --- rules ------------------------------------------------------------------

def test_walkthrough_monday_sheet_names_who_met_in_the_order_they_met():
    sheet = build_week_sheet(MONDAY_ROWS, _block(), 6)
    assert [(m["user_id"], m["name"], m["lifts"], m["quota"], m["met_day"], m["first_week"])
            for m in sheet["met"]] == [
        ("b7bb417c", "riley.jordan.77", 497, 225, "Monday", False),
        ("7844e26d", "Morgan", 360, 225, "Saturday", False),
        ("076d5ee7", "Casey", 104, 100, "Saturday", True),
    ]
    assert sheet["others_in"] == 2
    assert (sheet["week"], sheet["weeks_total"], sheet["final"], sheet["ended"], sheet["past"],
            sheet["pending"]) == (6, 8, False, False, False, 0)


def test_a_member_who_missed_never_appears_on_the_sheet():
    sheet = json.dumps(build_week_sheet(MONDAY_ROWS, _block(), 6))
    assert "Casey" in sheet and "076d5ee7" in sheet
    for missed in ("Jordan", "f98ae820", "Avery", "7ce22b2e"):
        assert missed not in sheet


def test_only_the_first_word_of_a_name_and_someone_without_one():
    rows = [dict(RILEY, name="  Riley   Q. Public "), dict(MORGAN, name=None), dict(CASEY, name="   ")]
    assert [m["name"] for m in build_week_sheet(rows, _block(), 6)["met"]] == ["Riley", "Someone", "Someone"]


@pytest.mark.parametrize("block,week", [
    (_block(week_index=6), 6),
    (_block(week_index=6), 7),
    (_block(), 0),
    (_block(), 9),
    (_block(), "5"),
    (_block(), True),
    (_block(status="upcoming", week_index=0), 1),
    (_block(status="ended", week_index=9), 9),
    ({}, 5),
])
def test_no_sheet_for_a_week_that_has_not_closed(block, week):
    assert build_week_sheet(MONDAY_ROWS, block, week) is None


def test_the_last_week_before_the_turn_is_a_sheet():
    assert build_week_sheet(MONDAY_ROWS, _block(week_index=6), 5) is not None


def test_pending_sums_every_row_including_members_who_missed():
    rows = [RILEY, dict(JORDAN, weeks=[dict(w, pending=2 if w["index"] == 6 else 0) for w in JORDAN["weeks"]])]
    sheet = build_week_sheet(rows, _block(), 6)
    assert sheet["pending"] == 2
    assert [m["user_id"] for m in sheet["met"]] == ["b7bb417c"]


def test_half_lifts_and_a_thursday_meet_in_week_one():
    sheet = build_week_sheet(MONDAY_ROWS, _block(), 1)
    assert [(m["user_id"], m["lifts"], m["met_day"]) for m in sheet["met"]] == [
        ("b7bb417c", 107.5, "Thursday"), ("7844e26d", 100, None)]
    assert sheet["others_in"] == 0
    assert sheet["past"] is True


def test_met_without_history_reaching_the_quota_says_met_it_and_sorts_last():
    sheet = build_week_sheet([MORGAN, RILEY], _block(), 1)
    assert sheet["met"][-1]["user_id"] == "7844e26d" and sheet["met"][-1]["met_day"] is None


def _late_rows():
    ana = _row("a1", "Riley", [(100, 120, True, 0)] * 0 + [(100, 0, False, 0)] * 6
               + [(100, 130, True, 0), (125, 140, True, 0)],
               [("2026-12-15", 60), ("2026-12-16", 70), ("2026-12-21", 140)])
    ben = _row("b1", "Jordan", [(100, 0, False, 0)] * 6 + [(100, 40, False, 0), (100, 101, True, 0)],
               [("2026-12-14", 40), ("2026-12-27", 101)])
    return [ana, ben]


def test_week_seven_sheet_in_the_final_week():
    sheet = build_week_sheet(_late_rows(), _block(week_index=8), 7)
    assert [(m["name"], m["met_day"], m["first_week"]) for m in sheet["met"]] == [("Riley", "Wednesday", True)]
    assert sheet["others_in"] == 1
    assert (sheet["final"], sheet["ended"], sheet["past"]) == (True, False, False)


def test_week_eight_sheet_once_the_club_has_ended():
    sheet = build_week_sheet(_late_rows(), _block(status="ended", week_index=9), 8)
    assert [(m["name"], m["met_day"], m["lifts"], m["quota"]) for m in sheet["met"]] == [
        ("Riley", "Monday", 140, 125), ("Jordan", "Sunday", 101, 100)]
    assert (sheet["final"], sheet["ended"], sheet["past"]) == (False, True, False)
    assert build_week_sheet(_late_rows(), _block(status="ended", week_index=9), 7)["past"] is True


def test_first_week_rules():
    assert first_week(JORDAN) == 5
    assert first_week(CASEY) == 6
    assert first_week(RILEY) == 1
    assert first_week(dict(CASEY, warmup_lifts=12)) == 1
    assert first_week(dict(CASEY, history=[], warmup_lifts=12)) is None


def test_a_first_week_that_closed_unmet_is_not_named():
    sheet = build_week_sheet(MONDAY_ROWS, _block(), 5)
    assert "f98ae820" not in json.dumps(sheet)
    assert sheet["others_in"] == 1


# --- image ------------------------------------------------------------------

def _sheet(**kw):
    base = build_week_sheet(MONDAY_ROWS, _block(), 6)
    base.update(kw)
    return base


def _img(sheet, name="The 100 Club"):
    png = og_card.render_sheet_png(sheet, name)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    img = Image.open(io.BytesIO(png)).convert("RGB")
    assert img.size == (1200, 630)
    return img


def _is_mark(p):
    return all(abs(a - b) <= 6 for a, b in zip(p, og_card.MARK))


def _count(img, x0, x1, y0, y1, pred):
    px = img.load()
    return sum(1 for y in range(y0, y1) for x in range(x0, x1) if pred(px[x, y]))


def _met(n, name="Riley"):
    return [{"user_id": f"u{i}", "name": name, "lifts": 100 + i, "quota": 100, "met_day": "Monday",
             "first_week": i % 2 == 0} for i in range(n)]


def test_sheet_png_marks_one_apostrophe_per_named_row():
    three = _img(_sheet())
    one = _img(_sheet(met=_met(1)))
    rows_band = lambda img: _count(img, 60, 110, 200, 520, _is_mark)
    assert rows_band(one) > 20
    assert rows_band(three) > 2.5 * rows_band(one)


@pytest.mark.parametrize("met,others", [(_met(5), 2), (_met(8), 1), ([], 3), (_met(1, "abcdefghijklmno"), 0)])
def test_sheet_png_keeps_every_row_inside_the_margins_and_above_the_rule(met, others):
    img = _img(_sheet(met=met, others_in=others))
    assert _count(img, 1130, 1200, 0, 630, lambda p: p != og_card.PAPER) == 0
    assert _count(img, 72, 1129, 518, 532, lambda p: p != og_card.PAPER) == 0
    px = img.load()
    assert all(px[x, y] == og_card.INK for y in range(532, 535) for x in range(72, 1129))


def test_a_long_unbroken_name_is_cut_with_an_ellipsis_before_the_numbers():
    draw = og_card.ImageDraw.Draw(Image.new("RGB", (10, 10)))
    name_font = og_card._brand_font(og_card.BLACK, 38)
    note_font = og_card._brand_font(og_card.NOTE, 33)
    name, note = og_card._fit_row(draw, "abcdefghijklmnopqrstuvwxyzabcdefghijklmnop",
                                  "met it Thursday · first week", name_font, note_font, 700)
    assert name.endswith("…") and len(name) < 40
    assert draw.textlength(name, font=name_font) + og_card.SHEET_GAP + \
        draw.textlength(note, font=note_font) <= 700
    short, note2 = og_card._fit_row(draw, "abcdefghijklmno", "met it Monday · first week",
                                    name_font, note_font, 700)
    assert (short, note2) == ("abcdefghijklmno", "met it Monday · first week")


def test_rows_past_five_become_a_count():
    five = _img(_sheet(met=_met(5), others_in=1))
    seven = _img(_sheet(met=_met(5) + _met(2, "Avery"), others_in=1))
    assert seven.crop((0, 190, 1200, 460)).tobytes() == five.crop((0, 190, 1200, 460)).tobytes()
    summary = lambda img: _count(img, 72, 1129, 470, 518, lambda p: p != og_card.PAPER)
    assert summary(seven) > 1.5 * summary(five) > 0


def test_footer_names_the_open_week_only_for_the_latest_live_sheet():
    live = _img(_sheet())
    past = _img(_sheet(past=True))
    ended = _img(_sheet(ended=True))
    footer = lambda img: img.crop((500, 540, 1200, 630)).tobytes()
    assert footer(past) == footer(ended)
    assert footer(live) != footer(past)
    assert _count(live, 500, 1200, 540, 630, lambda p: p != og_card.PAPER) > \
        1.5 * _count(past, 500, 1200, 540, 630, lambda p: p != og_card.PAPER)


def test_kicker_drops_the_name_and_the_dot_without_a_name():
    with_name = _img(_sheet(), "The 100 Club")
    without = _img(_sheet(), "")
    kick = lambda img: _count(img, 72, 1129, 50, 90, lambda p: p != og_card.PAPER)
    assert kick(without) > 100
    assert kick(with_name) > 2 * kick(without)


def test_a_name_with_no_glyphs_in_the_face_renders_as_someone():
    assert _img(_sheet(met=_met(1, "Привет"))).tobytes() == _img(_sheet(met=_met(1, "Someone"))).tobytes()


def test_every_fixed_sheet_string_has_its_glyphs():
    for text, face in [
        ("WEEK 8 OF 8", og_card.SEMI), (" · ", og_card.SEMI), ("Week 8’s sheet.", og_card.BLACK),
        ("Nobody met week 8.", og_card.BLACK), ("met it Wednesday · first week", og_card.NOTE),
        ("+12 more met · 1 more was in. 2 more were in.", og_card.SEMI), ("127.5 of 125", og_card.SEMI),
        ("Week 8’s open. See you at Tom’s.", og_card.NOTE), ("Tom’s Gym", og_card.BLACK), ("…", og_card.BLACK),
    ]:
        assert og_card._card_text(text, face) == " ".join(text.split()), (face, text)


def test_sheet_png_raises_when_a_brand_font_is_missing(tmp_path, monkeypatch):
    for cp in og_card._FONT_DIR.glob("*.codepoints.txt"):
        shutil.copy(cp, tmp_path / cp.name)
    for f in (og_card.BLACK, og_card.SEMI):
        shutil.copy(og_card._FONT_DIR / f, tmp_path / f)
    monkeypatch.setattr(og_card, "_FONT_DIR", tmp_path)
    og_card._load_font.cache_clear()
    with pytest.raises(OSError):
        og_card.render_sheet_png(_sheet(), "The 100 Club")
    og_card._load_font.cache_clear()
