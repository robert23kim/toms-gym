"""Brand raster assets (T' launcher icon, favicon, PWA icons, splash, social image): one HTML page per asset.

Rebuild, from frontend/:
  python3 -I scripts/brand/make_sources.py --work <tmp dir> [--fonts <dir with the three TTFs>]
  node scripts/brand/render.mjs <tmp dir>/jobs.json
  <backend venv>/bin/python -I scripts/brand/pack_ico.py <tmp dir>
"""
import argparse
import json
from pathlib import Path

FRONTEND = Path(__file__).resolve().parent.parent.parent
DEFAULT_FONTS = FRONTEND.parent / "backend" / "toms_gym" / "assets" / "fonts"
RES = FRONTEND / "android" / "app" / "src" / "main" / "res"
PUBLIC = FRONTEND / "public"

FONT_FILES = {"black": "Fraunces-Black.ttf", "semi": "Fraunces-SemiBold.ttf", "note": "Caveat-Bold.ttf"}
FACES = {"black": "900 Fraunces Brand", "semi": "600 Fraunces Brand", "note": "700 Caveat Brand"}

DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
SPLASH_SIZES = {
    "drawable": (480, 320),
    "drawable-port-mdpi": (320, 480), "drawable-port-hdpi": (480, 800), "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600), "drawable-port-xxxhdpi": (1280, 1920),
    "drawable-land-mdpi": (480, 320), "drawable-land-hdpi": (800, 480), "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960), "drawable-land-xxxhdpi": (1920, 1280),
}


def css(fonts: Path) -> str:
    black, semi, note = (fonts / FONT_FILES[k] for k in ("black", "semi", "note"))
    return (
        f'@font-face{{font-family:"Fraunces Brand";src:url("{black.as_uri()}");font-weight:900}}'
        f'@font-face{{font-family:"Fraunces Brand";src:url("{semi.as_uri()}");font-weight:600}}'
        f'@font-face{{font-family:"Caveat Brand";src:url("{note.as_uri()}");font-weight:700}}'
        ":root{--night:#1C1A17;--sheet:#FCF8F0;--ink:#1B2340;--pencil:#5B6173;--mark:#C4341D;--paper:#F3EBDD}"
        "*{margin:0;padding:0;box-sizing:border-box}"
        'body{font-family:"Fraunces Brand";-webkit-font-smoothing:antialiased;background:transparent}'
        '.black{font-weight:900} .semi{font-weight:600} .note{font-family:"Caveat Brand";font-weight:700}'
        ".mark{color:var(--mark)}"
    )


def glyph(px: float) -> str:
    return (f'<span class="black" style="font-size:{px:.1f}px;line-height:1;color:var(--ink);letter-spacing:-.02em;'
            f'transform:translate({-px*0.01:.1f}px,{px*0.03:.1f}px)">T<span class="mark">’</span></span>')


def tile(size: int, shape: str, scale: float) -> str:
    r = {"sq": size * 0.22, "circle": size / 2, "none": 0}[shape]
    return (f'<div style="width:{size}px;height:{size}px;border-radius:{r}px;background:var(--paper);'
            f'display:flex;align-items:center;justify-content:center;overflow:hidden">{glyph(size*scale)}</div>')


def foreground(size: int, ground: str = "transparent") -> str:
    return (f'<div style="width:{size}px;height:{size}px;background:{ground};display:flex;align-items:center;'
            f'justify-content:center">{glyph(size*0.34)}</div>')


def splash(w: int, h: int) -> str:
    fs = min(w, h) * 150 / 1280
    return (f'<div style="width:{w}px;height:{h}px;background:var(--night);display:flex;align-items:center;justify-content:center">'
            f'<span class="black" style="font-size:{fs:.1f}px;color:var(--sheet);letter-spacing:-.01em;white-space:nowrap">'
            'Tom<span class="mark">’</span>s Gym</span></div>')


SOCIAL = """<div style="width:1200px;height:630px;background:var(--paper);padding:84px 96px;position:relative">
<p class="semi" style="font-size:28px;letter-spacing:.16em;color:var(--pencil)">A GYM BETWEEN FRIENDS</p>
<h1 class="black" style="font-size:176px;line-height:1;color:var(--ink);margin-top:22px;letter-spacing:-.015em">Tom<span class="mark">’</span>s Gym</h1>
<p class="note" style="font-size:72px;color:var(--ink);margin-top:18px">See you at Tom’s.</p>
<div style="position:absolute;left:96px;right:96px;bottom:84px;border-top:3px solid var(--ink);padding-top:18px;display:flex;justify-content:space-between">
<span class="semi" style="font-size:30px;color:var(--pencil)">Record a set. We’ll count it.</span></div></div>"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True, type=Path)
    ap.add_argument("--fonts", type=Path, default=DEFAULT_FONTS)
    a = ap.parse_args()
    fonts = a.fonts.resolve()
    for f in FONT_FILES.values():
        if not (fonts / f).is_file():
            raise SystemExit(f"missing font {fonts / f}")
    work = a.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    style = css(fonts)
    jobs = []

    def add(name: str, w: int, h: int, body: str, out: list[Path], faces: tuple[str, ...] = ("black",), clear: bool = False) -> None:
        html = work / f"{name}.html"
        html.write_text(f'<!doctype html><html><head><meta charset="utf-8"><style>{style}'
                        f"html,body{{width:{w}px;height:{h}px;overflow:hidden}}</style></head><body>{body}</body></html>")
        jobs.append({"html": str(html), "width": w, "height": h, "out": [str(p) for p in out],
                     "faces": [FACES[f] for f in faces], "omitBackground": clear})

    for s in (16, 32):
        out = PUBLIC / "favicon-32-v1.png" if s == 32 else work / "favicon-16.png"
        add(f"favicon-{s}", s, s, tile(s, "none", 0.86), [out])
    add("favicon-48", 48, 48, tile(48, "sq", 0.56), [work / "favicon-48.png"], clear=True)
    add("apple-touch-icon", 180, 180, tile(180, "none", 0.56), [PUBLIC / "apple-touch-icon-v1.png"])
    for s in (192, 512):
        add(f"icon-{s}", s, s, tile(s, "sq", 0.56), [PUBLIC / f"icon-{s}-v1.png"], clear=True)
    add("icon-maskable-512", 512, 512, foreground(512, "var(--paper)"), [PUBLIC / "icon-maskable-512-v1.png"])
    add("social", 1200, 630, SOCIAL, [PUBLIC / "og" / "see-you-at-toms-v1.png", PUBLIC / "opengraph-image.png"],
        faces=("black", "semi", "note"))

    for d, k in DENSITIES.items():
        mip = RES / f"mipmap-{d}"
        fg, icon = round(108 * k), round(48 * k)
        add(f"fg-{d}", fg, fg, foreground(fg), [mip / "ic_launcher_foreground.png"], clear=True)
        add(f"launcher-{d}", icon, icon, tile(icon, "sq", 0.56), [mip / "ic_launcher.png"], clear=True)
        add(f"launcher-round-{d}", icon, icon, tile(icon, "circle", 0.56), [mip / "ic_launcher_round.png"], clear=True)
        sp = round(240 * k)
        add(f"splash-icon-{d}", sp, sp, foreground(sp), [mip / "splash_icon.png"], clear=True)
    for folder, (w, h) in SPLASH_SIZES.items():
        add(f"splash-{folder}", w, h, splash(w, h), [RES / folder / "splash.png"])

    (work / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print(f"{len(jobs)} jobs -> {work / 'jobs.json'}")


if __name__ == "__main__":
    main()
