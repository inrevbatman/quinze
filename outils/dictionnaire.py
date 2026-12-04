"""Fabrique lex.dat à partir du lexique des formes fléchies de Grammalecte (MPL 2.0).

Usage : python3 outils/dictionnaire.py lexique-grammalecte-fr-vX.Y.txt
        python3 outils/dictionnaire.py --ajouts   (ajoute seulement la liste AJOUTS au lex.dat existant)
Le lexique se télécharge sur https://grammalecte.net/ (« Lexique des formes fléchies »).

On garde les formes fléchies (conjugaisons, pluriels, féminins) des sous-dictionnaires commun,
classique, moderne et réforme 1990 ; on écarte le sous-dictionnaire étendu (X : néologismes rares),
les noms propres, prénoms, titres, sigles et symboles, les chiffres romains, les locutions,
et tout ce qui contient une majuscule, un trait d'union, une apostrophe ou un chiffre.
Les accents sont retirés (É → E, Ç → C, Œ → OE), comme sur les tuiles.
"""
import gzip, sys, unicodedata
from pathlib import Path

SOUS_DICOS = {"*", "C", "M", "R", "*/R", "*/M", "M/M", "R/R", "C/C", "*/C"}
NATURES_EXCLUES = {"npr", "prn", "patr", "titr", "nbro", "err", "pfx", "sfx", "ponc", "sign", "div"}
NOTES_EXCLUES = {"symb", "abr", "abty", "sig"}  # symboles, abréviations, sigles
# Mots de deux lettres : liste habituelle des jeux de lettres, qui remplace celle du lexique
# (le lexique en a d'autres, surtout des abréviations, et il lui en manque).
DEUX_LETTRES = """AA AH AI AN AS AU AY BA BE BI BU CA CE CI DA DE DO DU EH EN ES ET EU EX FA FI GO HA HE HI
HO IF IL IN JA JE KA LA LE LI LU MA ME MI MU NA NE NI NO NU OC OH OM ON OR OS OU PA PE PI PU QI RA RE RU SA
SE SI SU TA TE TO TU UN US UT VA VE VS VU WU XI YA YE YO ZA ZE ZO""".split()
LONGUEUR_MAX = 15
# Mots ajoutés à la demande de Bruno (absents du lexique Grammalecte), sans accents, en majuscules.
AJOUTS = """EWE""".split()


def sans_accents(mot):
    mot = mot.replace("œ", "oe").replace("æ", "ae")
    return "".join(c for c in unicodedata.normalize("NFD", mot) if not unicodedata.combining(c)).upper()


def mots(chemin):
    garde = set()
    entete = True
    for ligne in open(chemin, encoding="utf-8"):
        champs = ligne.rstrip("\n").split("\t")
        if entete:
            entete = champs[0] != "id"
            continue
        if len(champs) < 11:
            continue
        flexion, etiquettes, notes, sous_dico = champs[2], champs[4], champs[7], champs[10]
        nature = etiquettes.split(" ")[0] if etiquettes else ""
        if sous_dico not in SOUS_DICOS or nature in NATURES_EXCLUES or nature.startswith("loc"):
            continue
        if "err" in etiquettes.split() or any(n in NOTES_EXCLUES for n in notes.split()):
            continue
        if not flexion.isalpha() or not flexion.islower():
            continue
        m = sans_accents(flexion)
        if m.isascii() and m.isalpha() and 3 <= len(m) <= LONGUEUR_MAX:
            garde.add(m)
    return garde


def decode(texte):
    out, prec = [], ""
    for l in texte.split("\n"):
        if l:
            prec = prec[:ord(l[0]) - 48] + l[1:]
            out.append(prec)
    return out


def encode(liste):
    """Un mot par ligne : caractère (48 + préfixe commun avec le mot précédent), puis la fin du mot."""
    lignes, prec = [], ""
    for m in liste:
        p = 0
        while p < min(len(m), len(prec)) and m[p] == prec[p]:
            p += 1
        lignes.append(chr(48 + p) + m[p:])
        prec = m
    return "\n".join(lignes) + "\n"


if __name__ == "__main__":
    sortie = Path(__file__).resolve().parent.parent / "lex.dat"
    if sys.argv[1] == "--ajouts":
        ens = set(decode(gzip.decompress(sortie.read_bytes()).decode("ascii")))
    else:
        ens = mots(sys.argv[1]) | set(DEUX_LETTRES)
    avant = len(ens)
    ens |= set(AJOUTS)
    liste = sorted(ens)
    print(f"{len(liste) - avant} mot(s) ajouté(s)")
    with gzip.GzipFile(sortie, "wb", compresslevel=9, mtime=0) as f:
        f.write(encode(liste).encode("ascii"))
    print(f"{len(liste)} mots, {sortie.stat().st_size // 1024} Ko -> {sortie}")
