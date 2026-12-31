#!/bin/sh
# Copie le jeu web (racine du dépôt) dans appli/www, le dossier que Capacitor embarque dans l'application.
set -e
cd "$(dirname "$0")/.."
RACINE=..
rm -rf www && mkdir -p www/lib www/icones www/effets
cp $RACINE/index.html $RACINE/style.css $RACINE/version.js $RACINE/moteur.js $RACINE/lexique.js $RACINE/effets.js $RACINE/journal.js $RACINE/jeu.js $RACINE/lex.dat www/
cp $RACINE/icones/*.png www/icones/
cp $RACINE/effets/* www/effets/
cp essai-bt.html essai-bt.js partie.html partie.js www/
cp node_modules/@capacitor/core/dist/capacitor.js www/lib/capacitor.js
# sw.js (site) et version.js (affichage, APK, iPhone) doivent porter le même numéro
N=$(sed -n 's/^var VERSION_15 = \([0-9]*\).*/\1/p' $RACINE/version.js)
grep -q "VERSION = \"15-v$N\"" $RACINE/sw.js || { echo "version.js ($N) et sw.js ne portent pas le même numéro" >&2; exit 1; }
echo "www prêt : $(ls www | tr '\n' ' ')"
