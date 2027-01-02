"""Fabrique lex.dat, le dictionnaire du jeu (refait de zéro le 02/01/2027).

Usage : python3 outils/dictionnaire.py Lexique383.tsv lexique-grammalecte-fr-vX.Y.txt
        python3 outils/dictionnaire.py --apercu Lexique383.tsv lexique-grammalecte-fr-vX.Y.txt
                (ne fabrique rien : nombre de mots et exemples gardés / écartés selon le seuil)
Sources :
- Lexique 3.83 (New, Pallier et al., http://www.lexique.org, licence CC BY-SA 4.0) : les mots réellement employés
  en français, avec la fréquence de chaque lemme dans un corpus de livres et un corpus de sous-titres de films ;
- lexique des formes fléchies de Grammalecte (Olivier R., https://grammalecte.net, licence MPL 2.0) : toutes les
  formes (conjugaisons, pluriels, féminins) de chaque lemme.

Règles :
1. Un lemme est admis s'il est dans Lexique avec une fréquence d'au moins SEUIL (par million de mots, le plus fort
   des deux corpus) ET dans Grammalecte comme mot commun (pas nom propre, sigle, abréviation…) : le croisement
   écarte ce que les sous-titres ont de bruit (mots anglais, noms propres écrits en minuscules).
   Les lemmes de REPRISES (mots récents, absents de Lexique qui date de 2019) sont admis d'office.
2. Toutes les formes que Grammalecte donne pour un lemme admis entrent au dictionnaire (3 à 15 lettres).
3. Mots de deux lettres : exactement DEUX_LETTRES (liste des jeux de lettres donnée par Bruno), rien d'autre.
4. AJOUTS : mots ajoutés à la main.
5. Mots courants : une forme dont un lemme a une fréquence d'au moins SEUIL_IA est « courante » ; l'ordinateur ne
   joue que des mots courants (les joueurs ont droit à tout le dictionnaire). Dans lex.dat, un mot qui n'est pas
   courant finit par « * ». Les mots de deux lettres, REPRISES et AJOUTS sont courants.
Les accents sont retirés (É → E, Ç → C, Œ → OE), comme sur les tuiles.
Le dictionnaire produit (lex.dat) est sous licence CC BY-SA 4.0, comme Lexique.
"""
import csv, gzip, random, sys, unicodedata
from pathlib import Path

SEUIL = 0.1       # fréquence minimale d'un lemme pour être admis (par million de mots)
SEUIL_IA = 2.0    # fréquence minimale pour que l'ordinateur joue le mot
LONGUEUR_MAX = 15
DEUX_LETTRES = """AA AH AI AN AS AU AY BA BE BI BU CA CE CI DA DE DO DU EH EN ES ET EU EX FA FI GO HA HE HI
HO IF IL IN JE KA LA LE LI LU MA ME MI MU NA NE NI NO NU OC OH OM ON OR OS OU PI PU QI RA RE RI RU SA SE SI
SU TA TE TO TU UD UN US UT VA VE VS VU WU XI""".split()
AJOUTS = """EWE""".split()
# Lemmes admis d'office : mots récents ou empruntés courants, absents de Lexique (2019) ou trop rares dans ses corpus.
REPRISES = """blog bloguer blogueur manga weekend bug buguer spam spammer fitness coaching quiz webcam smiley buzz
streaming slam slameur snowboard checklist burnout showroom wiki selfie wifi geek podcast hashtag tweet tweeter
courriel émoticône vapoter vapoteur kiffer wok sushi tofu quinoa smoothie emoji texto textoter googler liker
startup youtubeur influenceur covid confiner déconfiner reconfiner confinement déconfinement télétravail
télétravailler visio""".split()

# Grammalecte : sous-dictionnaires commun, classique, moderne, réforme 1990 (pas « étendu ») ; natures et notes exclues
SOUS_DICOS = {"*", "C", "M", "R", "*/R", "*/M", "M/M", "R/R", "C/C", "*/C"}
NATURES_EXCLUES = {"npr", "prn", "patr", "titr", "nbro", "err", "pfx", "sfx", "ponc", "sign", "div"}
NOTES_EXCLUES = {"symb", "abr", "abty", "sig"}


def sans_accents(mot):
    mot = mot.replace("œ", "oe").replace("æ", "ae")
    return "".join(c for c in unicodedata.normalize("NFD", mot) if not unicodedata.combining(c)).upper()


def lexique(chemin):
    """Fréquence de chaque lemme de Lexique (le plus fort des deux corpus, toutes catégories)."""
    freq = {}
    with open(chemin, encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            lem = r["lemme"]
            if lem.isalpha() and lem.islower():
                fr = max(float(r["freqlemfilms2"] or 0), float(r["freqlemlivres"] or 0))
                freq[lem] = max(freq.get(lem, 0), fr)
    return freq


def grammalecte(chemin):
    """Lemme -> formes (sans accents, 3 à 15 lettres) des mots communs de Grammalecte."""
    formes, entete = {}, True
    with open(chemin, encoding="utf-8") as f:
        for ligne in f:
            c = ligne.rstrip("\n").split("\t")
            if entete:
                entete = c[0] != "id"
                continue
            if len(c) < 16:
                continue
            flexion, lemme, etiquettes, notes, sous_dico = c[2], c[3], c[4], c[7], c[10]
            nature = etiquettes.split(" ")[0] if etiquettes else ""
            if sous_dico not in SOUS_DICOS or nature in NATURES_EXCLUES or nature.startswith("loc"):
                continue
            if "err" in etiquettes.split() or any(n in NOTES_EXCLUES for n in notes.split()):
                continue
            if not flexion.isalpha() or not flexion.islower():
                continue
            m = sans_accents(flexion)
            if m.isascii() and m.isalpha() and 3 <= len(m) <= LONGUEUR_MAX:
                formes.setdefault(lemme, set()).add(m)
    return formes


def mots(freq, formes, seuil=SEUIL, seuil_ia=SEUIL_IA):
    """Mot -> courant (True) ou non (False)."""
    reprises = set(REPRISES)
    d = {}
    for lem, fs in formes.items():
        f = float("inf") if lem in reprises else freq.get(lem, -1)
        if f < seuil:
            continue
        for m in fs:
            d[m] = d.get(m, False) or f >= seuil_ia
    for m in DEUX_LETTRES + AJOUTS:
        d[m] = True
    return d


def encode(d):
    """Un mot par ligne : caractère (48 + préfixe commun avec le mot précédent), puis la fin du mot ;
    « * » à la fin d'un mot qui n'est pas courant."""
    lignes, prec = [], ""
    for m in sorted(d):
        p = 0
        while p < min(len(m), len(prec)) and m[p] == prec[p]:
            p += 1
        lignes.append(chr(48 + p) + m[p:] + ("" if d[m] else "*"))
        prec = m
    return "\n".join(lignes) + "\n"


def apercu(freq, formes):
    random.seed(7)
    lemmes = [l for l in formes if l in freq]
    for s in (0, 0.05, 0.1, 0.2, 0.5, 1, 2):
        d = mots(freq, formes, s, s)
        print(f"seuil {s:>4} : {sum(1 for l in lemmes if freq[l] >= s):6} lemmes, {len(d):6} formes")
    for a, b in ((0, 0.05), (0.05, 0.1), (0.1, 0.2), (0.2, 0.5), (0.5, 1), (1, 2)):
        l = sorted(x for x in lemmes if a <= freq[x] < b)
        print(f"\nlemmes de fréquence {a} à {b} ({len(l)}) :\n  " + " ".join(random.sample(l, min(60, len(l)))))
    absents = sorted(l for l in formes if l not in freq and l.isalpha() and len(l) > 2)
    print(f"\nlemmes de Grammalecte absents de Lexique, donc écartés ({len(absents)}) :\n  " +
          " ".join(random.sample(absents, 80)))


if __name__ == "__main__":
    if sys.argv[1] == "--apercu":
        apercu(lexique(sys.argv[2]), grammalecte(sys.argv[3]))
        sys.exit()
    d = mots(lexique(sys.argv[1]), grammalecte(sys.argv[2]))
    sortie = Path(__file__).resolve().parent.parent / "lex.dat"
    with gzip.GzipFile(sortie, "wb", compresslevel=9, mtime=0) as f:
        f.write(encode(d).encode("ascii"))
    print(f"{len(d)} mots dont {sum(d.values())} courants, {sortie.stat().st_size // 1024} Ko -> {sortie}")
