"""DB-free unit tests for OG share-card generation + meta rendering (T13).

Runs under run_ci_tests.sh with --noconftest: no live DB, no GCS. Only the pure
renderers (og_card) and the pure crawler-detection helper are exercised here;
the DB/GCS-touching /s/<code> route path is covered separately with a database.
"""

from toms_gym.integrations import og_card
from toms_gym.routes.short_link_routes import _is_crawler


# --- card image ------------------------------------------------------------

def test_render_card_png_is_valid_png():
    png = og_card.render_card_png("lift", "Tom's Squat", "A", "3 reps · 225 lbs")
    assert isinstance(png, (bytes, bytearray))
    assert png[:8] == b"\x89PNG\r\n\x1a\n"  # PNG magic
    assert len(png) > 1000  # non-trivial image


def test_render_card_png_all_kinds():
    for kind in ("lift", "bowling", "golf", "default", "nonsense"):
        png = og_card.render_card_png(kind, "Title", "42", "desc")
        assert png[:8] == b"\x89PNG\r\n\x1a\n"


def test_render_card_png_handles_empty_and_long():
    # No stat, no description, and an overlong stat that must shrink to fit.
    png = og_card.render_card_png("golf", "A Very Long Golf Course Name That Wraps", "", "")
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    png2 = og_card.render_card_png("bowling", "x", "Straightaway", "")
    assert png2[:8] == b"\x89PNG\r\n\x1a\n"


# --- kind inference --------------------------------------------------------

def test_infer_kind():
    assert og_card.infer_kind("https://f/bowling/result/1") == "bowling"
    assert og_card.infer_kind("https://f/golf/round/1") == "golf"
    assert og_card.infer_kind("https://f/challenges/c/participants/p/video/v") == "lift"
    assert og_card.infer_kind("https://f/something/else") == "default"
    assert og_card.infer_kind("") == "default"


# --- meta HTML -------------------------------------------------------------

def test_render_meta_html_has_og_tags():
    html_doc = og_card.render_meta_html(
        "Tom's Squat", "3 reps · 225 lbs",
        "https://storage.googleapis.com/b/og-cards/abc.png",
        "https://frontend/challenges/c/participants/p/video/v",
        "lift",
    )
    assert 'property="og:title"' in html_doc
    assert 'property="og:description"' in html_doc
    assert 'property="og:image"' in html_doc
    assert 'og-cards/abc.png' in html_doc
    assert 'name="twitter:card" content="summary_large_image"' in html_doc
    # Human fallback: refresh + JS redirect to the target.
    assert "http-equiv=\"refresh\"" in html_doc
    assert "video/v" in html_doc


def test_render_meta_html_without_image_omits_image_tag():
    html_doc = og_card.render_meta_html("T", "D", None, "https://f/x", "golf")
    assert 'property="og:image"' not in html_doc
    assert 'property="og:title"' in html_doc


def test_render_meta_html_escapes_title():
    html_doc = og_card.render_meta_html(
        '<script>alert(1)</script>', "d & more", None, "https://f/x", "lift"
    )
    # The attacker-supplied title must be HTML-escaped, not reflected raw.
    assert "<script>alert(1)</script>" not in html_doc
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html_doc
    assert "d &amp; more" in html_doc


# --- crawler detection (pure helper on the route module) -------------------

def test_is_crawler_matches_known_bots():
    assert _is_crawler("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)")
    assert _is_crawler("facebookexternalhit/1.1")
    assert _is_crawler("Twitterbot/1.0")
    assert _is_crawler("Mozilla/5.0 (compatible; Discordbot/2.0)")


def test_is_crawler_ignores_humans_and_empty():
    assert not _is_crawler("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15")
    assert not _is_crawler("")
    assert not _is_crawler(None)


# --- brand faces (docs/plans/2026-12-13-see-you-at-toms-steps-1-2.md section 8) ---

import io as _io

import pytest
from PIL import Image, ImageFont

MARK = (0xC4, 0x34, 0x1D)


@pytest.mark.parametrize("file,name", [
    (og_card.BLACK, ("Fraunces Brand", "Black")),
    (og_card.SEMI, ("Fraunces Brand", "SemiBold")),
    (og_card.NOTE, ("Caveat Brand", "Bold")),
])
def test_brand_font_is_the_brand_face_not_a_fallback(file, name):
    assert og_card._brand_font(file, 40).getname() == name
    assert ImageFont.load_default(size=40).getname() != name


@pytest.mark.parametrize("file", [og_card.BLACK, og_card.SEMI, og_card.NOTE])
def test_brand_width_differs_from_pillow_default(file):
    text = "iiiillll"
    brand = og_card._brand_font(file, 40).getlength(text)
    default = ImageFont.load_default(size=40).getlength(text)
    assert abs(brand / default - 1) > 0.1


def test_missing_font_file_raises_instead_of_falling_back(tmp_path, monkeypatch):
    import shutil
    for cp in og_card._FONT_DIR.glob("*.codepoints.txt"):
        shutil.copy(cp, tmp_path / cp.name)
    monkeypatch.setattr(og_card, "_FONT_DIR", tmp_path)
    with pytest.raises(OSError):
        og_card.render_card_png("lift", "Riley's Situp", "That's 24 reps.", "Grade C")


def test_codepoints_cover_latin_and_the_apostrophe_but_not_emoji():
    for file in (og_card.BLACK, og_card.SEMI, og_card.NOTE):
        cps = og_card._codepoints(file)
        for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789’":
            assert ord(ch) in cps, (file, ch)
        assert 0x1F451 not in cps
    semi = og_card._codepoints(og_card.SEMI)
    for ch in "·°…—":
        assert ord(ch) in semi


def test_card_text_curls_apostrophes_and_drops_missing_glyphs():
    assert og_card._card_text("Riley's Situp", og_card.SEMI) == "Riley’s Situp"
    assert og_card._card_text("\U0001F451 Avery — Plank Off champion", og_card.SEMI) == \
        "Avery — Plank Off champion"
    assert og_card._card_text("Привет", og_card.SEMI) == ""


def _render(*args):
    png = og_card.render_card_png(*args)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    img = Image.open(_io.BytesIO(png)).convert("RGB")
    assert img.size == (1200, 630)
    return img


def _band(img, y0, y1, pred):
    px = img.load()
    return sum(1 for y in range(y0, y1) for x in range(img.width) if pred(px[x, y]))


def _is_mark(p):
    return all(abs(a - b) <= 6 for a, b in zip(p, MARK))


def test_that_card_has_mark_in_the_headline_only():
    img = _render("lift", "Riley's Situp", "That’s 24 reps.", "Grade C · Riley’s best")
    assert _band(img, 100, 420, _is_mark) > 50
    assert _band(img, 420, 488, _is_mark) == 0


def test_champion_title_with_crown_renders_with_its_kicker():
    img = _render("lift", "\U0001F451 Avery — Plank Off champion", "2:05", "by 12.5s")
    dark = _band(img, 60, 100, lambda p: sum(p) < 400)
    assert dark > 200


def test_empty_title_falls_back_to_the_kind_label():
    blank = _render("golf", "\U0001F451", "84", "")
    labelled = _render("golf", "GOLF ROUND", "84", "")
    assert blank.tobytes() == labelled.tobytes()


def test_no_ink_past_the_right_margin_or_on_the_rule_gap():
    img = _render("lift", "Morgan's Bicep Curl in a challenge with a very long name indeed",
                  "That’s 1234567890123456789012345678901.",
                  "3 reps · Grade B · a description that is far too long to fit on one line of this card at all")
    px = img.load()
    assert all(px[x, y] == og_card.PAPER for y in range(0, 488) for x in range(1130, 1200))
    weighted = _render("lift", "Casey's Squat", "That’s 225 lbs.", "3 reps · Grade B")
    wpx = weighted.load()
    assert all(wpx[x, 488] == og_card.PAPER and wpx[x, 489] == og_card.PAPER for x in range(1200))


def _near(p, q, tol=10):
    return all(abs(a - b) <= tol for a, b in zip(p, q))


def _box(img, x0, x1, y0, y1, pred):
    px = img.load()
    return sum(1 for y in range(y0, y1) for x in range(x0, x1) if pred(px[x, y]))


def test_that_card_draws_that_s_once_with_its_mark_on_line_one():
    img = _render("lift", "Riley's Situp", "That’s 24 reps.", "Grade C")
    assert _band(img, 100, 200, _is_mark) > 50
    assert _band(img, 200, 420, _is_mark) == 0


def test_plain_stat_draws_its_apostrophe_in_mark():
    img = _render("lift", "Avery's Plank", "Avery’s best", "")
    assert _band(img, 100, 420, _is_mark) > 20


def test_kicker_is_upper_case_whatever_the_title_case():
    lower = _render("lift", "riley's situp", "That’s 24 reps.", "Grade C")
    upper = _render("lift", "RILEY'S SITUP", "That’s 24 reps.", "Grade C")
    assert lower.tobytes() == upper.tobytes()


def test_footer_has_the_ink_rule_the_wordmark_and_the_note():
    img = _render("lift", "Riley's Situp", "That’s 24 reps.", "Grade C")
    px = img.load()
    assert all(px[x, y] == og_card.INK for y in range(490, 493) for x in range(72, 1129))
    assert _box(img, 0, 400, 495, 630, _is_mark) > 20
    assert _box(img, 0, 400, 495, 630, lambda p: p == og_card.INK) > 500
    assert _box(img, 800, 1200, 495, 630, lambda p: _near(p, og_card.PENCIL)) > 300
