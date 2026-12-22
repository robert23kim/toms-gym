"""OG (Open Graph) share-card image generation for T13.

Pure Pillow-only renderer plus the server-side meta HTML for crawler unfurls.
Everything here is DB-free and network-free so it can be unit tested without a
database or GCS. `render_card_png` returns PNG bytes for a 1200x630 paper card
in the brand faces (kicker, "That's N." headline, description, footer).
`render_meta_html` returns the HTML a crawler receives.
"""

import functools
import html
import io
import json
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw, ImageFont

from toms_gym import config

CARD_W, CARD_H = 1200, 630

_FONT_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
BLACK = "Fraunces-Black.ttf"
SEMI = "Fraunces-SemiBold.ttf"
NOTE = "Caveat-Bold.ttf"

PAPER = (0xF3, 0xEB, 0xDD)
INK = (0x1B, 0x23, 0x40)
PENCIL = (0x5B, 0x61, 0x73)
MARK = (0xC4, 0x34, 0x1D)

APOS = "\u2019"
ELLIPSIS = "\u2026"
PAD = 72
MAX_W = CARD_W - 2 * PAD
KICKER_TRACKING = 4
RULE_Y = 490
LINE1_BASELINE = 208
KICKER_BASELINE = 94
HEADLINE_SIZE, HEADLINE_STEP, HEADLINE_FLOOR = 176, 12, 80

_KIND_LABEL = {
    "lift": "LIFT ANALYSIS",
    "bowling": "BOWLING ANALYSIS",
    "golf": "GOLF ROUND",
    "default": "TOM'S GYM",
}


def sheet_target(target_url: str):
    """(competition_id, week) for a club board's ?sheet=<n> link on the production frontend, else None."""
    try:
        parts = urlsplit(target_url or "")
    except ValueError:
        return None
    if parts.scheme != "https" or parts.netloc.lower() != config.PUBLIC_FRONTEND_HOST.lower():
        return None
    segments = parts.path.split("/")
    if len(segments) != 3 or segments[:2] != ["", "challenges"]:
        return None
    try:
        competition_id = str(uuid.UUID(segments[2]))
    except ValueError:
        return None
    if competition_id != segments[2].lower():
        return None
    weeks = parse_qs(parts.query).get("sheet", [])
    if len(weeks) != 1 or not weeks[0] or not set(weeks[0]) <= set("0123456789") or len(weeks[0]) > 3:
        return None
    week = int(weeks[0])
    return (competition_id, week) if week >= 1 else None


def sheet_image_url(competition_id: str, week: int) -> str:
    return f"{config.PUBLIC_BACKEND_URL.rstrip('/')}/competitions/{competition_id}/week-sheet.png?week={week}"


def infer_kind(target_url: str) -> str:
    """Best-effort sport classification from a result URL path."""
    if sheet_target(target_url):
        return "sheet"
    u = (target_url or "").lower()
    if "/bowling/" in u:
        return "bowling"
    if "/golf/" in u:
        return "golf"
    if "/video/" in u or "/lift" in u or "/challenges/" in u:
        return "lift"
    return "default"


@functools.lru_cache(maxsize=64)
def _load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size, layout_engine=ImageFont.Layout.BASIC)


def _brand_font(file: str, size: int) -> ImageFont.FreeTypeFont:
    return _load_font(str(_FONT_DIR / file), size)


@functools.lru_cache(maxsize=8)
def _load_codepoints(path: str) -> frozenset:
    return frozenset(int(line, 16) for line in Path(path).read_text().split())


def _codepoints(file: str) -> frozenset:
    return _load_codepoints(str((_FONT_DIR / file).with_suffix(".codepoints.txt")))


def _card_text(s: str, font_file: str) -> str:
    """Typographic apostrophes; characters the font has no glyph for dropped; spaces collapsed."""
    allowed = _codepoints(font_file)
    kept = "".join(ch for ch in (s or "").replace("'", APOS) if ord(ch) in allowed)
    return " ".join(kept.split())


def _tracked_width(text: str, font, tracking: int) -> float:
    return sum(font.getlength(ch) + tracking for ch in text) - (tracking if text else 0)


def _truncate(text: str, fits) -> str:
    if fits(text):
        return text
    while text and not fits(text + ELLIPSIS):
        text = text[:-1].rstrip()
    return text + ELLIPSIS


def _draw_tracked(draw, x, baseline, text, font, fill, tracking):
    for ch in text:
        draw.text((x, baseline), ch, font=font, fill=fill, anchor="ls")
        x += font.getlength(ch) + tracking


def _draw_marked(draw, x, baseline, text, font, fill, anchor="ls"):
    """Draw text with every U+2019 in Mark red, segment by segment."""
    parts = text.split(APOS)
    for i, part in enumerate(parts):
        if part:
            draw.text((x, baseline), part, font=font, fill=fill, anchor=anchor)
            x += draw.textlength(part, font=font)
        if i < len(parts) - 1:
            draw.text((x, baseline), APOS, font=font, fill=MARK, anchor=anchor)
            x += draw.textlength(APOS, font=font)


def _fit_headline(draw, text: str):
    size = HEADLINE_SIZE
    font = _brand_font(BLACK, size)
    while draw.textlength(text, font=font) > MAX_W and size - HEADLINE_STEP >= HEADLINE_FLOOR:
        size -= HEADLINE_STEP
        font = _brand_font(BLACK, size)
    text = _truncate(text, lambda t: draw.textlength(t, font=font) <= MAX_W)
    return text, font


def render_card_png(kind: str, title: str, stat: str = "", description: str = "") -> bytes:
    """Render a 1200x630 share card as PNG bytes. Pure: no DB, no network. Raises if a brand font is missing."""
    kind = kind if kind in _KIND_LABEL else "default"

    img = Image.new("RGB", (CARD_W, CARD_H), PAPER)
    draw = ImageDraw.Draw(img)

    kicker_font = _brand_font(SEMI, 30)
    kicker = _card_text(title, SEMI).upper() or _card_text(_KIND_LABEL[kind], SEMI)
    kicker = _truncate(kicker, lambda t: _tracked_width(t, kicker_font, KICKER_TRACKING) <= MAX_W)
    _draw_tracked(draw, PAD, KICKER_BASELINE, kicker, kicker_font, PENCIL, KICKER_TRACKING)

    stat = _card_text(stat, BLACK)
    head_baseline = head_size = None
    if stat.startswith("That" + APOS + "s ") and stat[7:].strip():
        _draw_marked(draw, PAD, LINE1_BASELINE, "That" + APOS + "s", _brand_font(BLACK, 120), INK)
        rest, font = _fit_headline(draw, stat[7:].strip())
        head_size = font.size
        head_baseline = LINE1_BASELINE + round(head_size * 0.943)
        _draw_marked(draw, PAD, head_baseline, rest, font, INK)
    elif stat:
        text, font = _fit_headline(draw, stat)
        head_size = font.size
        head_baseline = KICKER_BASELINE + round(head_size * 0.9)
        _draw_marked(draw, PAD, head_baseline, text, font, INK)

    desc_font = _brand_font(SEMI, 36)
    desc = _card_text(description, SEMI)
    if desc:
        desc = _truncate(desc, lambda t: draw.textlength(t, font=desc_font) <= MAX_W)
        cap = -desc_font.getbbox("H", anchor="ls")[1]
        if head_baseline is None:
            desc_baseline = KICKER_BASELINE + 34 + cap
        else:
            descender = _brand_font(BLACK, head_size).getbbox("p", anchor="ls")[3]
            desc_baseline = head_baseline + descender + 34 + cap
        draw.text((PAD, desc_baseline), desc, font=desc_font, fill=PENCIL, anchor="ls")

    draw.rectangle([PAD, RULE_Y, CARD_W - PAD, RULE_Y + 2], fill=INK)
    mark_font = _brand_font(BLACK, 54)
    footer_baseline = 506 + mark_font.getmetrics()[0]
    _draw_marked(draw, PAD, footer_baseline, "Tom" + APOS + "s Gym", mark_font, INK)
    draw.text((CARD_W - PAD, footer_baseline), "See you at Tom" + APOS + "s.",
              font=_brand_font(NOTE, 46), fill=PENCIL, anchor="rs")

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


HAIRLINE = (0xD9, 0xCF, 0xBF)
SHEET_ROWS = 5
SHEET_KICKER_BASELINE = 82
SHEET_HEAD_BASELINE = 184
SHEET_ROWS_TOP = 204
SHEET_ROWS_BOTTOM = 512
SHEET_RULE_Y = 532
SHEET_PITCH = 64
SHEET_NAME_X = PAD + 40
SHEET_GAP = 14


def _num_text(value) -> str:
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value if value is not None else 0)


def _fit_row(draw, name: str, note: str, name_font, note_font, avail: float):
    """Name and note truncated to share `avail` px; the note gives way first, the name keeps half."""
    note_w = draw.textlength(note, font=note_font) if note else 0
    name_budget = max(avail - (note_w + SHEET_GAP if note else 0), avail / 2)
    name = _truncate(name, lambda t: draw.textlength(t, font=name_font) <= name_budget)
    left = avail - draw.textlength(name, font=name_font) - SHEET_GAP
    if note and left >= draw.textlength("met it", font=note_font):
        note = _truncate(note, lambda t: draw.textlength(t, font=note_font) <= left)
    else:
        note = ""
    return name, note


def _dashed(draw, y, x0, x1, fill, dash=6, gap=5):
    x = x0
    while x < x1:
        draw.line([(x, y), (min(x + dash, x1), y)], fill=fill, width=1)
        x += dash + gap


def render_sheet_png(sheet: dict, competition_name: str = "") -> bytes:
    """Render the Monday sheet for one closed week (week_sheet.build_week_sheet) as 1200x630 PNG bytes."""
    c, total = sheet["week"], sheet["weeks_total"]
    img = Image.new("RGB", (CARD_W, CARD_H), PAPER)
    draw = ImageDraw.Draw(img)

    kicker_font = _brand_font(SEMI, 28)
    tail = f"WEEK {c} OF {total}"
    name = _card_text(competition_name, SEMI).upper()
    if name:
        room = MAX_W - _tracked_width(" · " + tail, kicker_font, KICKER_TRACKING)
        name = _truncate(name, lambda t: _tracked_width(t, kicker_font, KICKER_TRACKING) <= room)
        tail = f"{name} · {tail}"
    _draw_tracked(draw, PAD, SHEET_KICKER_BASELINE, tail, kicker_font, PENCIL, KICKER_TRACKING)

    head_font = _brand_font(BLACK, 104)
    _draw_marked(draw, PAD, SHEET_HEAD_BASELINE, f"Week {c}{APOS}s sheet.", head_font, INK)

    met = sheet.get("met") or []
    shown = met[:SHEET_ROWS]
    more_met = len(met) - len(shown)
    others = sheet.get("others_in") or 0
    summary = []
    if more_met:
        summary.append(f"+{more_met} more met")
    if others:
        summary.append("1 more was in." if others == 1 else f"{others} more were in.")
    summary_h = 46 if summary else 0

    lines = max(len(shown), 1)
    pitch = min(SHEET_PITCH, (SHEET_ROWS_BOTTOM - SHEET_ROWS_TOP - summary_h) // lines)
    name_font = _brand_font(BLACK, round(pitch * 0.6))
    note_font = _brand_font(NOTE, round(pitch * 0.52))
    num_font = _brand_font(SEMI, round(pitch * 0.5))
    tick_font = _brand_font(BLACK, round(pitch * 0.95))
    right = CARD_W - PAD

    y = SHEET_ROWS_TOP
    if not shown:
        y += pitch
        draw.text((PAD, y - round(pitch * 0.3)), f"Nobody met week {c}.", font=name_font, fill=INK, anchor="ls")
    for i, m in enumerate(shown):
        y += pitch
        base = y - round(pitch * 0.3)
        draw.text((PAD, base + round(pitch * 0.12)), APOS, font=tick_font, fill=MARK, anchor="ls")

        of = f" of {_num_text(m.get('quota'))}"
        lifts = _num_text(m.get("lifts"))
        of_w = draw.textlength(of, font=num_font)
        draw.text((right, base), of, font=num_font, fill=PENCIL, anchor="rs")
        draw.text((right - of_w, base), lifts, font=num_font, fill=INK, anchor="rs")
        num_left = right - of_w - draw.textlength(lifts, font=num_font)

        note = "met it" + (f" {m['met_day']}" if m.get("met_day") else "")
        if m.get("first_week"):
            note += " · first week"
        who = _card_text(m.get("name"), BLACK) or "Someone"
        who, note = _fit_row(draw, who, note, name_font, note_font, num_left - 28 - SHEET_NAME_X)
        draw.text((SHEET_NAME_X, base), who, font=name_font, fill=INK, anchor="ls")
        if note:
            x = SHEET_NAME_X + draw.textlength(who, font=name_font) + SHEET_GAP
            draw.text((x, base), note, font=note_font, fill=PENCIL, anchor="ls")
        if i < len(shown) - 1:
            draw.line([(PAD, y + 4), (right, y + 4)], fill=HAIRLINE, width=1)

    if summary:
        _dashed(draw, y + 4, PAD, right, HAIRLINE)
        draw.text((PAD, y + summary_h), " · ".join(summary),
                  font=_brand_font(SEMI, 28), fill=PENCIL, anchor="ls")

    draw.rectangle([PAD, SHEET_RULE_Y, right, SHEET_RULE_Y + 2], fill=INK)
    mark_font = _brand_font(BLACK, 46)
    footer_baseline = 592
    _draw_marked(draw, PAD, footer_baseline, "Tom" + APOS + "s Gym", mark_font, INK)
    note = "See you at Tom" + APOS + "s."
    if not sheet.get("past") and not sheet.get("ended"):
        note = f"Week {c + 1}{APOS}s open. " + note
    draw.text((right, footer_baseline), note, font=_brand_font(NOTE, 42), fill=PENCIL, anchor="rs")

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def render_meta_html(title: str, description: str, image_url: str, target_url: str, kind: str = "default") -> str:
    """Server-rendered HTML with OG/Twitter tags for crawler unfurls.

    Humans who land here (JS enabled) are bounced to `target_url` immediately;
    crawlers read the meta tags. Kept pure so it is unit-testable.
    """
    t = html.escape(title or "Tom's Gym")
    d = html.escape(description or "See the analysis on Tom's Gym.")
    tgt = html.escape(target_url or "/", quote=True)
    tags = [
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{t}</title>",
        f'<meta property="og:title" content="{t}">',
        f'<meta property="og:description" content="{d}">',
        '<meta property="og:type" content="website">',
        f'<meta property="og:url" content="{tgt}">',
        '<meta property="og:site_name" content="Tom\'s Gym">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{t}">',
        f'<meta name="twitter:description" content="{d}">',
    ]
    if image_url:
        iu = html.escape(image_url, quote=True)
        tags.append(f'<meta property="og:image" content="{iu}">')
        tags.append('<meta property="og:image:width" content="1200">')
        tags.append('<meta property="og:image:height" content="630">')
        tags.append(f'<meta name="twitter:image" content="{iu}">')

    head = "\n    ".join(tags)
    return (
        "<!doctype html>\n"
        '<html lang="en">\n  <head>\n    '
        f"{head}\n"
        f'    <meta http-equiv="refresh" content="0; url={tgt}">\n'
        "  </head>\n  <body>\n"
        f'    <p>Redirecting to <a href="{tgt}">your result</a>…</p>\n'
        f"    <script>window.location.replace({json.dumps(target_url or '/')});</script>\n"
        "  </body>\n</html>\n"
    )
