"""Fabrique les icônes de l'application (tuile ivoire « 15 » sur fond acier)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ACIER = (20, 23, 26)
IVOIRE_HAUT, IVOIRE_BAS = (242, 233, 216), (221, 208, 184)
ENCRE = (42, 35, 32)
CUIVRE = (185, 121, 61)
POLICE = "/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf"
DOSSIER = Path(__file__).resolve().parent.parent / "icones"


def icone(taille, part_tuile):
    """part_tuile : fraction de l'icône occupée par la tuile (0.62 pour « maskable »)."""
    f = 4  # dessin en grand puis réduction, pour des bords lisses
    n = taille * f
    img = Image.new("RGB", (n, n), ACIER)
    t = int(n * part_tuile)
    x0 = y0 = (n - t) // 2
    # dégradé ivoire de la tuile
    tuile = Image.new("RGB", (t, t))
    d = ImageDraw.Draw(tuile)
    for y in range(t):
        k = y / (t - 1)
        d.line([(0, y), (t, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(IVOIRE_HAUT, IVOIRE_BAS)))
    masque = Image.new("L", (t, t), 0)
    ImageDraw.Draw(masque).rounded_rectangle([0, 0, t - 1, t - 1], radius=int(t * 0.12), fill=255)
    img.paste(tuile, (x0, y0), masque)
    dr = ImageDraw.Draw(img)
    # liseré cuivre en bas de la tuile
    ep = max(1, int(t * 0.035))
    dr.rounded_rectangle([x0, y0, x0 + t - 1, y0 + t - 1], radius=int(t * 0.12), outline=CUIVRE, width=ep)
    police = ImageFont.truetype(POLICE, int(t * 0.56))
    dr.text((n / 2, y0 + t * 0.53), "15", font=police, fill=ENCRE, anchor="mm")
    return img.resize((taille, taille), Image.LANCZOS)


if __name__ == "__main__":
    DOSSIER.mkdir(exist_ok=True)
    icone(192, 0.78).save(DOSSIER / "icone-192.png")
    icone(512, 0.78).save(DOSSIER / "icone-512.png")
    icone(512, 0.62).save(DOSSIER / "icone-maskable-512.png")
    icone(180, 0.78).save(DOSSIER / "apple-touch-icon.png")
    icone(48, 0.86).save(DOSSIER / "favicon.png")
