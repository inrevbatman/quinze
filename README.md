# 15 — jeu de lettres

Jeu de lettres à deux sur un plateau 15×15, en application web installable (PWA) :
iPhone et Android, plein écran, fonctionne sans réseau une fois installée.

- **2 joueurs** sur un seul téléphone posé à plat (le jeu se retourne pour Nord, écran de passage entre les tours) ;
- **vs iPhone** (« vs Android » sur Android ; mode `interne` dans le code) : contre l'ordinateur ;
- mots absents du dictionnaire acceptables d'un commun accord ;
- partie reprise automatiquement, et exportable / importable en JSON ;
- **journal de la partie** (lien « journal ») : la liste des coups (mot, position, points, scores), à lire,
  copier ou envoyer par mail (l'appli de mail du téléphone s'ouvre avec le message prêt). Aussi dans la partie à plusieurs.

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
| `journal.js` | Journal de la partie : mise en texte des coups, fenêtre, envoi par mail (`mailto:`) ; commun à `jeu.js` et `appli/partie.js` |
| `lex.dat` | Dictionnaire (239 842 mots de 2 à 15 lettres, CC BY-SA 4.0), gzip ; une ligne par mot : 1er caractère = nombre de lettres communes avec le mot précédent (+48), puis la fin du mot, « * » en plus pour un mot rare (que l'ordinateur ne joue pas). Refait par `outils/dictionnaire.py`. Extension `.dat` et non `.gz` : Android décompresse d'office les fichiers `.gz` embarqués dans une application |
| `effets.js`, `effets/` | Animations décoratives (7 lettres posées, victoire) : lecteur et planches PNG, voir « Effets animés » |
| `sw.js` | Service worker : met tout en cache pour le jeu hors connexion |
| `manifest.webmanifest`, `icones/` | Installation sur l'écran d'accueil ; icônes refaites par `python3 outils/icones.py` |

## Dictionnaire
Refait de zéro le 02/01/2027 (l'ancien, tiré du correcteur Grammalecte, admettait trop de mots que personne ne
connaît). Deux sources :
- **Lexique 3.83** (New, Pallier et al., http://www.lexique.org, licence CC BY-SA 4.0) : les mots réellement
  employés en français, avec la fréquence de chaque lemme dans un corpus de livres et un de sous-titres de films.
  C'est lui qui décide quels mots entrent ;
- le **lexique des formes fléchies de Grammalecte** (Olivier R., https://grammalecte.net/, licence MPL 2.0) : toutes
  les formes de chaque mot admis (conjugaisons, pluriels, féminins, orthographe classique et réformée).

Règles (`outils/dictionnaire.py`) : un lemme est admis s'il est dans Lexique avec une fréquence d'au moins
**0,1 par million** de mots (le plus fort des deux corpus) et dans Grammalecte comme mot commun (ce croisement écarte
le bruit des sous-titres : mots anglais, noms propres en minuscules). Toutes ses formes de 3 à 15 lettres entrent.
Lexique datant de 2019, une liste `REPRISES` admet d'office des mots récents (BLOG, SELFIE, WOK, KIFFER…) ;
`AJOUTS` ajoute des mots à la main (EWE). Les mots de deux lettres sont exactement `DEUX_LETTRES`, la liste des jeux
de lettres donnée par Bruno (81 mots, VS compris). Accents retirés. Résultat : 239 842 mots.

**L'ordinateur ne joue que les mots courants** : ceux dont le lemme a une fréquence d'au moins **2 par million**
(124 126 mots, plus les deux lettres, `REPRISES` et `AJOUTS`) ; les joueurs ont droit à tout le dictionnaire. Dans
`lex.dat`, un mot rare finit par « * » ; dans le dictionnaire chargé, sa fin de mot vaut 2 au lieu de 1
(`buildTrie`), et `genMoves(…, true)` n'utilise que les mots courants, mot principal comme mots croisés.
Seuils choisis par Bruno le 02/01/2027 (`SEUIL`, `SEUIL_IA`).

Le dictionnaire produit est sous licence CC BY-SA 4.0, comme Lexique. Pour le refaire : télécharger Lexique383.zip
sur lexique.org et le « Lexique des formes fléchies » sur grammalecte.net, puis
`python3 outils/dictionnaire.py Lexique383.tsv lexique-grammalecte-fr-vX.Y.txt` ; `--apercu` (mêmes fichiers) montre,
sans rien fabriquer, le nombre de mots et des exemples selon le seuil.

Un mot absent reste jouable si l'autre joueur l'accepte (« accord ») : il vaut alors jusqu'à la fin de la partie.
En fin de partie, le jeu propose d'ajouter pour de bon au dictionnaire du téléphone les mots acceptés
pendant la partie (rien n'est coché d'office). Ces mots sont gardés dans `localStorage` (clé `15.mesmots`) et
ajoutés au dictionnaire à chaque chargement (`lexique.js`). À plusieurs, chaque téléphone choisit pour lui ;
l'hôte, qui vérifie les coups, envoie aux autres ses propres mots ajoutés le temps de la partie.

## Effets animés
Deux animations en pixel art, depuis la version 18 : « BRAVO +50 » quand les 7 lettres sont posées, confettis pour le
gagnant (pas si l'ordinateur gagne, pas en cas d'égalité ; à plusieurs, seulement sur le téléphone du gagnant).
À 2 joueurs, l'écran de passage attend la fin de l'effet, mais le tour est déjà changé et enregistré avant.
Image absente ou téléphone réglé sur « réduire les animations » : le jeu continue aussitôt.

Les planches viennent de pixelfx (https://github.com/patch-gg/pixelfx, licence MIT, `effets/LICENCE-pixelfx.txt`). Pour
les refaire, dans un clone de pixelfx (Node seul) ; l'image est `records/ui/<nom>/<nom>.png` :
```
node tools/render.mjs ui/crit-number --bg none --sheet --opts '{"palette":["#1e120a","#4a2a14","#7d4a26","#b9793d","#d99a55","#f0c98a","#f6e6c6","#fffaf0"],"text":"+50","label":"BRAVO"}'   # → effets/sept.png
node tools/render.mjs ui/confetti --bg none --no-actor --sheet --opts '{"palette":["#b9793d","#e9dfcc","#f0c98a","#356571","#5a97a5","#7d4a26","#d99a55"]}'   # → effets/victoire.png
```
Reporter dans `PLANCHES` de `effets.js` les valeurs du `.json` voisin (`frameSize`, `columns`, `frames`, `fps`).

## Essai de connexion entre téléphones
`essai.html` (en ligne : https://inrevbatman.github.io/quinze/essai.html) prépare le jeu à plusieurs téléphones
sans Internet : liaison WebRTC directe sur le Wi-Fi local ou un partage de connexion, sans serveur ;
l'appairage se fait par QR codes (l'hôte montre un code à chaque invité, l'invité répond par un code).
Les QR codes ne portent que l'essentiel de la description de connexion (~150 caractères).
Le bouton « Partager le rapport » donne un compte rendu à recopier pour analyse.

Bibliothèques dans `lib/` : `qrcode.js` (qrcode-generator 2.0.4, Kazuhiko Arase, licence MIT) pour dessiner
les QR codes, `jsQR.js` (jsQR 1.4.0, licence Apache 2.0, voir `lib/LICENCE-jsQR.txt`) pour les lire.

## Application native (dossier `appli/`)

Le jeu en ligne ne peut pas relier les téléphones sans réseau ; l'application native le fait par Bluetooth.
Elle embarque les mêmes fichiers (Capacitor 8) et ajoute un module natif « Reseau » :
`appli/android/.../ReseauPlugin.java` et `appli/ios/App/App/ReseauPlugin.swift`, même API, mêmes UUID
(service `6a1f0001-15a5-4c1e-9b1e-0d5a5e150015`, caractéristique `6a1f0002-…`), messages découpés en
paquets (1er octet 1 = la suite arrive, 0 = dernier). L'hôte annonce la partie, les invités (3 au plus)
s'y connectent, l'hôte relaie. Page d'essai : `appli/essai-bt.html` (lien « essai Bluetooth » dans l'appli).

Partie à plusieurs : `appli/partie.html` / `partie.js` (bouton « À plusieurs » de l'appli). L'hôte tient toute la
partie et envoie à chacun une vue (plateau, scores, son seul chevalet) ; chaque joueur a un identifiant propre au jeu
(`15.pid`) pour retrouver sa place après une coupure ou un redémarrage ; mots hors dictionnaire votés par tous les
joueurs présents ; l'hôte peut passer le tour d'un absent. `lexique.js` : chargement du dictionnaire, commun au jeu.

- **Android** : `cd appli && ANDROID_HOME=~/Android/Sdk npm run apk` →
  `appli/android/app/build/outputs/apk/debug/app-debug.apk` (à installer à la main).
- **iPhone** : pas de Mac ; `.github/workflows/iphone.yml` compile sur un Mac de GitHub. Sans secrets,
  compilation de contrôle ; avec les secrets Apple (voir l'en-tête du fichier), envoi vers TestFlight.
- `appli/www/` est refait par `npm run www` (copie des fichiers du jeu) ; ne pas le modifier à la main.
- Le dictionnaire s'appelle `lex.dat` et non `.gz` : Android décompresse d'office les `.gz` embarqués.

## Publier une nouvelle version
1. Modifier les fichiers, essayer en local : `python3 -m http.server 8765` puis http://127.0.0.1:8765/
2. Monter le numéro et la date dans `version.js` (affichés sous le jeu ; l'APK Android et l'iPhone en tirent leur
   numéro de version, 1.<numéro>) et mettre le même dans `VERSION` de `sw.js` (« 15-v<numéro> », vérifié par
   `npm run www`). `sw.js` : obligatoire si le dictionnaire, les icônes, `effets/` ou `lib/` changent (gardés en cache) ;
   les pages et scripts sont repris du réseau dès qu'il y en a, le cache ne sert que hors connexion.
3. `git commit` puis, depuis `~/applis`, `./applis publier quinze` (le dossier est envoyé sur `inrevbatman/quinze`,
   voir `~/applis/README.md`) : GitHub Pages republie en une minute environ.
   Sur le téléphone, la nouvelle version arrive au lancement suivant (parfois au deuxième).
