"""Icônes et écran de démarrage de l'application (Android, et iPhone s'il existe), à partir de outils/icones.py."""
import sys
from pathlib import Path
from PIL import Image

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI.parent.parent / "outils"))
from icones import icone, ACIER  # noqa: E402

RES = ICI.parent / "android/app/src/main/res"
DENSITES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def premier_plan(taille):
    """Tuile seule sur fond transparent, dans la zone sûre des icônes adaptatives (66/108)."""
    im = icone(taille, 0.56).convert("RGBA")
    px = im.load()
    for y in range(taille):
        for x in range(taille):
            if px[x, y][:3] == ACIER:
                px[x, y] = (0, 0, 0, 0)
    return im


def demarrage(l, h):
    fond = Image.new("RGB", (l, h), ACIER)
    t = int(min(l, h) * 0.32)
    fond.paste(icone(t, 0.9), ((l - t) // 2, (h - t) // 2))
    return fond


if RES.exists():
    for nom, k in DENSITES.items():
        d = RES / f"mipmap-{nom}"
        icone(round(48 * k), 0.78).save(d / "ic_launcher.png")
        icone(round(48 * k), 0.78).save(d / "ic_launcher_round.png")
        premier_plan(round(108 * k)).save(d / "ic_launcher_foreground.png")
    (RES / "values/ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#14171A</color>\n</resources>\n')
    for f in RES.glob("drawable*/splash.png"):
        l, h = Image.open(f).size
        demarrage(l, h).save(f)
    print("icônes Android faites")

IOS = ICI.parent / "ios/App/App/Assets.xcassets"
if IOS.exists():
    for f in IOS.glob("AppIcon.appiconset/*.png"):
        n = Image.open(f).size[0]
        icone(n, 0.78).save(f)
    for f in IOS.glob("Splash.imageset/*.png"):
        l, h = Image.open(f).size
        demarrage(l, h).save(f)
    print("icônes iPhone faites")
