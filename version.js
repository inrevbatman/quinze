/* Numéro de la version du jeu, montré sur l'écran d'accueil (site et appli).
   Une seule source : sw.js doit avoir VERSION = "15-v<numéro>" (vérifié par appli/outils/www.sh),
   l'APK Android en tire versionCode et versionName (appli/android/app/build.gradle),
   l'iPhone sa version 1.<numéro> (.github/workflows/iphone.yml). */
var VERSION_15 = 15, DATE_15 = "05/12/2026";
if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", function () {
  [].forEach.call(document.querySelectorAll(".version"), function (e) { e.textContent = "version " + VERSION_15 + " · " + DATE_15; });
});
