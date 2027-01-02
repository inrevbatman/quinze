/* Service worker : tout le jeu est mis en cache pour fonctionner sans réseau.
   À chaque mise en ligne d'une nouvelle version, changer VERSION (sinon les
   téléphones garderont l'ancienne). */
var VERSION = "15-v22";
var FICHIERS = [
  "./", "index.html", "style.css", "version.js", "moteur.js", "lexique.js", "effets.js", "journal.js", "jeu.js", "lex.dat",
  "effets/sept.png", "effets/victoire.png",
  "manifest.webmanifest",
  "icones/icone-192.png", "icones/icone-512.png", "icones/icone-maskable-512.png",
  "icones/apple-touch-icon.png", "icones/favicon.png",
  "essai.html", "essai.js", "lib/qrcode.js", "lib/jsQR.js"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(FICHIERS.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (cles) {
    return Promise.all(cles.filter(function (k) { return k !== VERSION; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Pages et scripts : le réseau d'abord (dernière version dès qu'il y a du réseau),
   le cache si le réseau manque ou tarde plus de 3 s. Dictionnaire et icônes : le cache d'abord. */
function cacheDAbord(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || fetch(req); });
}
function reseauDAbord(req) {
  return new Promise(function (ok) {
    var fini = false;
    var repli = function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) {
        if (!fini && r) { fini = true; ok(r); }
        return r;
      });
    };
    var minuterie = setTimeout(repli, 3000);
    // « no-cache » : toujours demander au serveur si le fichier a changé (GitHub Pages laisse 10 min sinon)
    fetch(req, { cache: "no-cache" }).then(function (rep) {
      if (rep.ok) {
        var copie = rep.clone();
        caches.open(VERSION).then(function (c) { c.put(req, copie); });
      }
      if (!fini) { fini = true; clearTimeout(minuterie); ok(rep); }
    }).catch(function () {
      clearTimeout(minuterie);
      repli().then(function (r) { if (!fini) { fini = true; ok(r || Response.error()); } });
    });
  });
}
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  var fixe = /lex\.dat$|\/icones\/|\/effets\/|\/lib\//.test(url.pathname);
  e.respondWith(fixe ? cacheDAbord(e.request) : reseauDAbord(e.request));
});
