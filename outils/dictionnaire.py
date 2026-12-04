"""Fabrique lex.dat à partir du lexique des formes fléchies de Grammalecte (MPL 2.0),
filtré par Morphalou 3.1 (ATILF-CNRS, LGPL-LR) pour ne garder que des mots de dictionnaire.

Usage : python3 outils/dictionnaire.py lexique-grammalecte-fr-vX.Y.txt Morphalou3.1_CSV.csv
        python3 outils/dictionnaire.py --ajouts   (ajoute seulement la liste AJOUTS au lex.dat existant)
Le lexique Grammalecte se télécharge sur https://grammalecte.net/ (« Lexique des formes fléchies »),
Morphalou sur https://www.ortolang.fr/market/lexicons/morphalou (format CSV « tout en un »).

1. Dans Grammalecte, on garde les formes fléchies (conjugaisons, pluriels, féminins) des sous-dictionnaires
   commun, classique, moderne et réforme 1990 ; on écarte le sous-dictionnaire étendu (néologismes rares),
   les noms propres, prénoms, titres, sigles et symboles, les chiffres romains, les locutions,
   et tout ce qui contient une majuscule, un trait d'union, une apostrophe ou un chiffre.
2. Grammalecte est un correcteur : il connaît aussi des mots étrangers cités (GOOD, SAME, MADE…),
   des morceaux de locutions, des mots d'argot Internet. On ne garde un mot que si :
   - la forme ou son lemme vient, dans Morphalou, d'un vrai dictionnaire : le TLF (Trésor de la langue
     française, source « morphalou2 ») ou le DELA (dictionnaires électroniques du LADL) ;
   - ou, pour les mots récents absents de ces dictionnaires, si le mot est d'origine française
     (pas d'étymologie étrangère dans Grammalecte), sans marque particulière (néologisme, rare, vieux,
     régional, onomatopée…) et assez courant (lemme vu au moins SEUIL_RECENT fois dans les corpus) ;
   - ou si son lemme est dans REPRISES (mots empruntés courants, présents dans les dictionnaires usuels).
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
# Lemmes repris tels quels (avec toutes leurs formes) bien qu'absents du TLF et du DELA : emprunts et mots
# récents des dictionnaires usuels, que le filtre « origine française » écarterait.
REPRISES = """blog manga weekend bug buguer spam spammer baseball basketball volleyball fitness coaching quiz
webcam smiley buzz streaming slam slameur tuning snowboard checklist bestseller burnout showroom wiki fatwa
chakra haram marimba capoeira taekwondo kanji samsara queer newsletter téléréalité islamophobie islamophobe
djihadiste jihadiste gentrification bioaccumulation métadonnée dollarisation labellisation réseautage
scénarisation hyperlien présentiel débriefing debriefing chili saudade iroko bondage widget manta oups wax hub
quad trail mainstream sweat remix dub sampling sampler gimmick boost raft bodega cachaça ristretto tanga
maloya alfalfa narcotrafic téléservice autopromotion mercato alien strike mix login loguer selfie wifi geek
podcast hashtag tweet courriel émoticône vapoter vapoteur kiffer""".split()
SEUIL_RECENT = 2000
MARQUES_ADMISES = {"hm", "pel", "fam"}  # h muet, h aspiré, familier
SOURCES_DICTIONNAIRE = {"morphalou2", "dela"}


def sans_accents(mot):
    mot = mot.replace("œ", "oe").replace("æ", "ae")
    return "".join(c for c in unicodedata.normalize("NFD", mot) if not unicodedata.combining(c)).upper()


def entrees(chemin):
    """(forme sans accents, lemme, notes, étymologie, occurrences) des entrées retenues de Grammalecte."""
    entete = True
    for ligne in open(chemin, encoding="utf-8"):
        champs = ligne.rstrip("\n").split("\t")
        if entete:
            entete = champs[0] != "id"
            continue
        if len(champs) < 16:
            continue
        flexion, lemme, etiquettes, notes, sous_dico = champs[2], champs[3], champs[4], champs[7], champs[10]
        nature = etiquettes.split(" ")[0] if etiquettes else ""
        if sous_dico not in SOUS_DICOS or nature in NATURES_EXCLUES or nature.startswith("loc"):
            continue
        if "err" in etiquettes.split() or any(n in NOTES_EXCLUES for n in notes.split()):
            continue
        if not flexion.isalpha() or not flexion.islower():
            continue
        m = sans_accents(flexion)
        if m.isascii() and m.isalpha() and 3 <= len(m) <= LONGUEUR_MAX:
            yield m, lemme, set(notes.split()), set(champs[9].split()), int(float(champs[15] or 0))


def morphalou(chemin):
    """Formes et lemmes (sans accents) que Morphalou tient du TLF ou du DELA."""
    formes, lemmes = set(), set()
    for ligne in open(chemin, encoding="utf-8"):
        c = ligne.rstrip("\n").split(";")
        if len(c) < 18 or not c[10].isdigit():  # en-têtes
            continue
        if c[0] and set(c[8].split()) & SOURCES_DICTIONNAIRE:  # ligne qui ouvre un lemme
            lemmes.add(sans_accents(c[0]))
        if set(c[17].split()) & SOURCES_DICTIONNAIRE:
            formes.add(sans_accents(c[9]))
    return formes, lemmes


def mots(chemin_grammalecte, chemin_morphalou):
    formes_dico, lemmes_dico = morphalou(chemin_morphalou)
    liste = list(entrees(chemin_grammalecte))
    occ, notes, etym = {}, {}, {}
    for m, lem, n, e, o in liste:
        occ[lem] = max(occ.get(lem, 0), o)
        notes.setdefault(lem, set()).update(n)
        etym.setdefault(lem, set()).update(e)
    reprises = set(REPRISES)

    def recent(lem):
        return not etym[lem] and not notes[lem] - MARQUES_ADMISES and occ[lem] >= SEUIL_RECENT

    garde = set()
    for m, lem, *_ in liste:
        if m in formes_dico or sans_accents(lem) in lemmes_dico or lem in reprises or recent(lem):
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
        ens = mots(sys.argv[1], sys.argv[2]) | set(DEUX_LETTRES)
    avant = len(ens)
    ens |= set(AJOUTS)
    liste = sorted(ens)
    print(f"{len(liste) - avant} mot(s) ajouté(s)")
    with gzip.GzipFile(sortie, "wb", compresslevel=9, mtime=0) as f:
        f.write(encode(liste).encode("ascii"))
    print(f"{len(liste)} mots, {sortie.stat().st_size // 1024} Ko -> {sortie}")
