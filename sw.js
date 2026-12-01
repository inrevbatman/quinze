/* Service worker : tout le jeu est mis en cache pour fonctionner sans réseau.
   À chaque mise en ligne d'une nouvelle version, changer VERSION (sinon les
   téléphones garderont l'ancienne). */
var VERSION = "15-v4";
var FICHIERS = [
  "./", "index.html", "style.css", "moteur.js", "jeu.js", "lex.txt.gz",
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

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (r) {
    return r || fetch(e.request);
  }));
});
