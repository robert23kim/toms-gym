"""Build the brand font files from the google/fonts OFL variable sources.

Usage: python -I tools/brand/build_fonts.py <src_dir> <out_dir>
       python -I tools/brand/build_fonts.py --codepoints <ttf_dir>
Needs fonttools and brotli (a throwaway venv; never the backend venv).
src_dir holds Fraunces-VF.ttf (Fraunces[SOFT,WONK,opsz,wght].ttf) and Caveat-VF.ttf (Caveat[wght].ttf).
Each TTF also gets <name>.codepoints.txt (one hex code point per line) for the share card's glyph filter.
"""
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

INSTANCES = {
    "Fraunces-Black": ("Fraunces-VF.ttf", {"wght": 900, "opsz": 144, "SOFT": 100, "WONK": 1}),
    "Fraunces-SemiBold": ("Fraunces-VF.ttf", {"wght": 600, "opsz": 24, "SOFT": 50, "WONK": 0}),
    "Caveat-Bold": ("Caveat-VF.ttf", {"wght": 700}),
}
WEB = ["Fraunces-Black", "Caveat-Bold"]
UNICODES = (
    list(range(0x20, 0x7F))
    + list(range(0xA0, 0x100))
    + [0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2022, 0x2032, 0x2212, 0x00D7, 0x2190, 0x2192]
)


def _bake_rvrn(font: TTFont) -> int:
    if "GSUB" not in font:
        return 0
    gsub = font["GSUB"].table
    idx = {i for i, r in enumerate(gsub.FeatureList.FeatureRecord) if r.FeatureTag == "rvrn"}
    lookups = {li for i, r in enumerate(gsub.FeatureList.FeatureRecord) if i in idx for li in r.Feature.LookupListIndex}
    mapping: dict[str, str] = {}
    for li in sorted(lookups):
        for st in gsub.LookupList.Lookup[li].SubTable:
            if st.LookupType == 7:
                st = st.ExtSubTable
            if st.LookupType == 1:
                mapping.update(st.mapping)
    changed = 0
    for table in font["cmap"].tables:
        for cp, g in list(table.cmap.items()):
            if g in mapping:
                table.cmap[cp] = mapping[g]
                changed += 1
    return changed


def _subset(font: TTFont, flavor: str | None) -> TTFont:
    opts = subset.Options()
    opts.layout_features = ["kern", "liga", "calt", "lnum", "tnum", "onum", "pnum", "case"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.flavor = flavor
    opts.desubroutinize = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=UNICODES)
    s.subset(font)
    font.flavor = flavor
    return font


def write_codepoints(ttf: Path) -> int:
    cps = sorted(TTFont(ttf).getBestCmap())
    ttf.with_suffix(".codepoints.txt").write_text("".join(f"{cp:04X}\n" for cp in cps))
    return len(cps)


def main(src: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, (file, axes) in INSTANCES.items():
        vf = TTFont(src / file)
        inst = instancer.instantiateVariableFont(vf, axes, updateFontNames=False)
        print(name, "rvrn baked", _bake_rvrn(inst))
        family, style = name.split("-")
        names = inst["name"]
        for nid, val in ((1, f"{family} Brand {style}"), (2, "Regular"), (4, f"{family} Brand {style}"), (6, f"{family}Brand-{style}"), (16, f"{family} Brand"), (17, style)):
            names.setName(val, nid, 3, 1, 0x409)
            names.setName(val, nid, 1, 0, 0)
        if "DSIG" in inst:
            del inst["DSIG"]
        inst.save(out / f"{name}.ttf")
        print(name, "code points", write_codepoints(out / f"{name}.ttf"))
        if name in WEB:
            web = _subset(TTFont(out / f"{name}.ttf"), "woff2")
            web.save(out / f"{name}.woff2")


if __name__ == "__main__":
    if sys.argv[1] == "--codepoints":
        for ttf in sorted(Path(sys.argv[2]).glob("*.ttf")):
            print(ttf.name, "code points", write_codepoints(ttf))
    else:
        main(Path(sys.argv[1]), Path(sys.argv[2]))
