/* Effets animés (pixel art) : joue une planche d'images PNG sur un calque, par-dessus le jeu.
   Planches exportées par pixelfx (https://github.com/patch-gg/pixelfx, licence MIT, voir effets/LICENCE-pixelfx.txt).
   Purement décoratif : si l'image manque ou si le téléphone demande moins d'animations, la suite s'enchaîne aussitôt. */
var Effets = (function () {
  // w, h : taille d'une image de la planche ; cols : images par ligne ; n : nombre d'images
  var PLANCHES = {
    sept:     { src: "effets/sept.png",     w: 152, h: 120, cols: 7, n: 46,  fps: 30 },
    victoire: { src: "effets/victoire.png", w: 200, h: 140, cols: 9, n: 103, fps: 30 }
  };
  var images = {}, courant = null;

  function reduit() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }
  function charge() {
    if (reduit()) return;
    for (var k in PLANCHES) if (!images[k]) { images[k] = new Image(); images[k].src = PLANCHES[k].src; }
  }
  function retire(e) {
    clearTimeout(e.minuterie);
    if (e.toile.parentNode) e.toile.parentNode.removeChild(e.toile);
    if (courant === e) courant = null;
  }
  // Arrête l'effet en cours SANS appeler sa suite (nouvelle partie, position chargée…)
  function arrete() { if (courant) retire(courant); }

  // nom : planche ; parent : élément recouvert ; suite : appelée une fois, à la fin de l'effet
  function joue(nom, parent, suite) {
    var p = PLANCHES[nom], img = images[nom];
    arrete();
    suite = suite || function () {};
    if (!p || !parent || reduit() || !img || !img.complete || !img.naturalWidth) { suite(); return; }
    var toile = document.createElement("canvas"), ctx = toile.getContext("2d");
    toile.width = p.w; toile.height = p.h;
    toile.className = "effet effet-" + nom;
    parent.appendChild(toile);
    var e = { toile: toile }, debut = Date.now(), vue = -1;
    courant = e;
    function image() {
      if (courant !== e) return;
      var i = Math.floor((Date.now() - debut) * p.fps / 1000);
      if (i >= p.n) return;
      if (i !== vue) {
        vue = i;
        ctx.clearRect(0, 0, p.w, p.h);
        ctx.drawImage(img, (i % p.cols) * p.w, Math.floor(i / p.cols) * p.h, p.w, p.h, 0, 0, p.w, p.h);
      }
      requestAnimationFrame(image);
    }
    // minuterie et non requestAnimationFrame pour la fin : celui-ci s'arrête quand la page est cachée
    e.minuterie = setTimeout(function () { retire(e); suite(); }, p.n * 1000 / p.fps);
    image();
  }
  charge();
  return { joue: joue, arrete: arrete };
})();
