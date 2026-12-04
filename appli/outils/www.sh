#!/bin/sh
# Copie le jeu web (racine du dépôt) dans appli/www, le dossier que Capacitor embarque dans l'application.
set -e
cd "$(dirname "$0")/.."
RACINE=..
rm -rf www && mkdir -p www/lib www/icones
cp $RACINE/index.html $RACINE/style.css $RACINE/moteur.js $RACINE/lexique.js $RACINE/jeu.js $RACINE/lex.dat www/
cp $RACINE/icones/*.png www/icones/
cp essai-bt.html essai-bt.js partie.html partie.js www/
cp node_modules/@capacitor/core/dist/capacitor.js www/lib/capacitor.js
echo "www prêt : $(ls www | tr '\n' ' ')"
