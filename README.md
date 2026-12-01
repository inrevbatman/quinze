# 15 — jeu de lettres

Jeu de lettres à deux sur un plateau 15×15, en application web installable (PWA) :
iPhone et Android, plein écran, fonctionne sans réseau une fois installée.

- **2 joueurs** sur un seul téléphone posé à plat (le jeu se retourne pour Nord, écran de passage entre les tours) ;
- **Interne** : contre l'ordinateur ;
- mots absents du dictionnaire acceptables d'un commun accord ;
- partie reprise automatiquement, et exportable / importable en JSON.

En ligne : https://inrevbatman.github.io/quinze/

## Installer sur le téléphone
- **iPhone** (Safari) : ouvrir le lien, bouton Partager, « Sur l'écran d'accueil ».
- **Android** (Chrome) : ouvrir le lien, menu ⋮, « Installer l'application ».

L'application installée a son propre stockage, séparé du navigateur : pour y reprendre une partie
commencée ailleurs, « sauvegarder » → partager/télécharger, puis « ouvrir un fichier » dans l'application.

## Fichiers
| Fichier | Rôle |
|---|---|
| `index.html` | Page et fenêtres de dialogue |
| `style.css` | Présentation |
| `moteur.js` | Règles, score, génération des coups, ordinateur (sans interface) |
| `jeu.js` | Interface, tours de jeu, sauvegarde |
| `lex.txt.gz` | Dictionnaire (133 520 mots), gzip ; une ligne par mot : 1er caractère = nombre de lettres communes avec le mot précédent (+48), puis la fin du mot |
| `sw.js` | Service worker : met tout en cache pour le jeu hors connexion |
| `manifest.webmanifest`, `icones/` | Installation sur l'écran d'accueil ; icônes refaites par `python3 outils/icones.py` |

## Publier une nouvelle version
1. Modifier les fichiers, essayer en local : `python3 -m http.server 8765` puis http://127.0.0.1:8765/
2. **Changer `VERSION` dans `sw.js`** (sinon les téléphones gardent l'ancienne version en cache).
3. `git commit` puis `git push` : GitHub Pages republie en une minute environ.
   Sur le téléphone, la nouvelle version arrive au lancement suivant (parfois au deuxième).
