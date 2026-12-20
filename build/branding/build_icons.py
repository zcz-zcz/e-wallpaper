# -*- coding: utf-8 -*-
"""
Wallwhisper app icon builder — "aurora frame" edition.

Design: a deep midnight-blue rounded tile, a glowing neon window frame, and
a flowing aurora ribbon (cyan -> violet -> pink) with star sparkles inside —
"the wallpaper whispers back".

The AI-generated master already contains the complete finished artwork
(frame, ribbon, sparkles), so unlike the earlier procedural edition this
builder simply resamples the master to every shipped size. For tiny tray
sizes (<=32px) it crops to the frame+ribbon core so the motif stays legible
instead of dissolving into sparkles.

Outputs:
  public/512x512.png                 electron-builder win.icon / exe icon
  public/favicon.png                 source for electron:generate-icons
  public/favicon.ico                 16/24/32/48/64/128/256, tray + browser
  build/branding/icon-clean-1024.png full-size master
  build/branding/preview.png          multi-size contact sheet
"""
import os
import shutil

from PIL import Image, ImageDraw

BRAND = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(BRAND))
PUBLIC = os.path.join(ROOT, "public")
MASTER = os.path.join(BRAND, "icon-master.png")
S = 1024

# Focused crop: the neon frame + aurora ribbon, dropping most of the empty
# outer glow. Used only for <=32px tray icons so the motif reads at that size.
# Expressed as fractions of the master so any master resolution works.
MOTIF_FRAC = (0.16, 0.20, 0.84, 0.80)
SMALL_MOTIF_MAX = 32


def motif_box(size):
    f = MOTIF_FRAC
    return (int(size * f[0]), int(size * f[1]),
            int(size * f[2]), int(size * f[3]))


def build():
    if not os.path.isfile(MASTER):
        raise SystemExit("missing master: " + MASTER)
    os.makedirs(PUBLIC, exist_ok=True)
    os.makedirs(os.path.join(BRAND, "legacy"), exist_ok=True)

    # Keep the first previous copy of each shipped icon for rollback.
    for name in ("512x512.png", "favicon.png", "favicon.ico"):
        src = os.path.join(PUBLIC, name)
        dst = os.path.join(BRAND, "legacy", name)
        if os.path.isfile(src) and not os.path.isfile(dst):
            shutil.copy2(src, dst)

    im = Image.open(MASTER).convert("RGBA")
    # Square-crop the master just in case, then work at 1024.
    w, h = im.size
    side = min(w, h)
    im = im.crop(((w - side) // 2, (h - side) // 2,
                  (w + side) // 2, (h + side) // 2))
    im = im.resize((S, S), Image.LANCZOS)
    im.save(os.path.join(BRAND, "icon-clean-1024.png"), "PNG", optimize=True)

    im.resize((512, 512), Image.LANCZOS).save(
        os.path.join(PUBLIC, "512x512.png"), "PNG", optimize=True)
    im.resize((256, 256), Image.LANCZOS).save(
        os.path.join(PUBLIC, "favicon.png"), "PNG", optimize=True)

    sizes = [16, 24, 32, 48, 64, 128, 256]
    motif = im.crop(motif_box(S))
    frames = []
    for s in sizes:
        src = motif if s <= SMALL_MOTIF_MAX else im
        frames.append(src.resize((s, s), Image.LANCZOS))
    frames[-1].save(
        os.path.join(PUBLIC, "favicon.ico"), format="ICO",
        sizes=[(s, s) for s in sizes], append_images=frames[:-1])

    # Multi-size contact sheet for eyeballing.
    sheet = Image.new("RGB", (980, 330), (30, 30, 44))
    draw = ImageDraw.Draw(sheet)
    x = 24
    for s in (256, 128, 64, 32, 16):
        f = (motif if s <= SMALL_MOTIF_MAX else im).resize((s, s), Image.LANCZOS)
        sheet.paste(f, (x, 40 + (256 - s) // 2), f)
        draw.text((x, 306), "%d px" % s, fill=(205, 205, 220))
        x += 276 if s == 256 else 170
    sheet.save(os.path.join(BRAND, "preview.png"), "PNG", optimize=True)

    print("clean 1024  :", os.path.join(BRAND, "icon-clean-1024.png"))
    print("public png  : 512x512.png, favicon.png")
    print("favicon.ico :", ", ".join(str(s) for s in sizes))
    print("preview     :", os.path.join(BRAND, "preview.png"))


if __name__ == "__main__":
    build()
