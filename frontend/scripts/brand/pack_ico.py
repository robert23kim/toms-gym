"""Pack frontend/public/favicon.ico from the rendered 16, 32 and 48 px PNGs (Pillow). Usage: pack_ico.py <work dir>."""
import sys
from pathlib import Path

from PIL import Image

PUBLIC = Path(__file__).resolve().parent.parent.parent / "public"


def main() -> None:
    work = Path(sys.argv[1]).resolve()
    images = [Image.open(p).convert("RGBA") for p in (work / "favicon-48.png", PUBLIC / "favicon-32-v1.png", work / "favicon-16.png")]
    for im, s in zip(images, (48, 32, 16)):
        if im.size != (s, s):
            raise SystemExit(f"expected {s}x{s}, got {im.size}")
    images[0].save(PUBLIC / "favicon.ico", format="ICO", sizes=[(48, 48), (32, 32), (16, 16)], append_images=images[1:])
    with Image.open(PUBLIC / "favicon.ico") as ico:
        print("favicon.ico", sorted(ico.info["sizes"]))


if __name__ == "__main__":
    main()
