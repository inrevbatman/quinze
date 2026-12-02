/* Essai de connexion Bluetooth entre téléphones (application native 15).
   Le module natif « Reseau » (Android : ReseauPlugin.java, iPhone : ReseauPlugin.swift) fait le Bluetooth ;
   cette page gère la table : hôte au centre, jusqu'à 3 invités, l'hôte relaie les messages. */
"use strict";

var VERSION_ESSAI = "bt 1";
var $ = function (id) { return document.getElementById(id); };
var T0 = Date.now(), LOGS = [];
var ROLE = null, NOM = "", peers = {}, parties = {};
var MAX_INVITES = 3;

function log(s) {
  var ligne = new Date().toLocaleTimeString("fr-FR") + " +" + ((Date.now() - T0) / 1000).toFixed(1) + "s  " + s;
  LOGS.push(ligne);
  var j = $("journal");
  j.textContent += ligne + "\n";
  j.scrollTop = j.scrollHeight;
}
window.addEventListener("error", function (e) { log("ERREUR " + e.message); });
window.addEventListener("unhandledrejection", function (e) { log("ERREUR " + (e.reason && e.reason.message || e.reason)); });
$("ver").textContent = VERSION_ESSAI;

var natif = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
var R = natif ? window.Capacitor.registerPlugin("Reseau") : null;

/* ---------- liaison avec le module natif ---------- */
function envoie(p, m) {
  if (!p || p.etat !== "relié") return;
  R.envoyer({ id: p.id, texte: JSON.stringify(m) }).catch(function (e) { log("envoi vers " + p.name + " : " + e.message); });
}
function diffuse(m, sauf) { Object.keys(peers).forEach(function (k) { if (peers[k] !== sauf) envoie(peers[k], m); }); }

function brancheEvenements() {
  R.addListener("journal", function (e) { log("· " + e.texte); });
  R.addListener("trouve", function (e) {
    if (ROLE !== "invite") return;
    var nouveau = !parties[e.id];
    parties[e.id] = { id: e.id, nom: e.nom, rssi: e.rssi, vu: Date.now() };
    if (nouveau) log("partie trouvée : « " + e.nom + " » (" + e.rssi + " dBm)");
    renduParties();
  });
  R.addListener("relie", function (e) {
    var p = peers[e.id];
    if (!p) {
      if (ROLE === "hote" && Object.keys(peers).filter(function (k) { return peers[k].etat === "relié"; }).length >= MAX_INVITES)
        log("ATTENTION : un 5e téléphone s'est relié");
      p = peers[e.id] = { id: e.id, name: ROLE === "hote" ? "invité " + e.id.slice(-5) : "hôte", rtt: null, vu: Date.now() };
    }
    p.etat = "relié"; p.vu = Date.now(); p.depuis = Date.now();
    log(p.name + " : relié");
    envoie(p, { t: "bonjour", nom: NOM, app: APPAREIL });
    $("zoneMsg").classList.remove("cache");
    if (ROLE === "invite") { $("aideInvite").textContent = "Relié à l'hôte."; $("parties").innerHTML = ""; }
    rendu();
  });
  R.addListener("coupe", function (e) {
    var p = peers[e.id];
    if (!p) return;
    p.etat = "coupé";
    log(p.name + " : liaison coupée" + (p.depuis ? " après " + Math.round((Date.now() - p.depuis) / 1000) + " s" : ""));
    if (ROLE === "hote") diffuse({ t: "table", noms: table() });
    rendu();
  });
  R.addListener("message", function (e) {
    var p = peers[e.id];
    if (!p) return;
    p.vu = Date.now();
    var m;
    try { m = JSON.parse(e.texte); } catch (x) { log("message illisible de " + p.name + " (" + e.texte.length + " car.)"); return; }
    recoit(p, m);
  });
}

function table() {
  return [NOM].concat(Object.keys(peers).filter(function (k) { return peers[k].etat === "relié"; }).map(function (k) { return peers[k].name; }));
}

function somme(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

function recoit(p, m) {
  if (m.t === "ping") envoie(p, { t: "pong", ts: m.ts });
  else if (m.t === "pong") { p.rtt = Date.now() - m.ts; rendu(); }
  else if (m.t === "bonjour") {
    log("« " + m.nom + " » relié (" + m.app + ")");
    p.name = m.nom;
    if (ROLE === "hote") diffuse({ t: "table", noms: table() });
    rendu();
  }
  else if (m.t === "table") log("table : " + m.noms.join(", "));
  else if (m.t === "msg") {
    log("💬 " + m.de + " : " + m.texte);
    if (ROLE === "hote") diffuse(m, p);
  }
  else if (m.t === "gros") {
    var ok = m.texte.length === m.n && somme(m.texte) === m.somme;
    log("📦 gros message de " + m.de + " : " + m.texte.length + " car., " + (ok ? "intact" : "ABÎMÉ") +
        ", " + (Date.now() - m.ts) + " ms");
    if (ROLE === "hote") diffuse(m, p);
  }
}

/* ---------- affichage ---------- */
function rendu() {
  var z = $("pairs");
  z.innerHTML = "";
  Object.keys(peers).forEach(function (k) {
    var p = peers[k];
    var ouvert = p.etat === "relié";
    var muet = ouvert && Date.now() - p.vu > 6000;
    var d = document.createElement("div");
    d.className = "pair" + (ouvert && !muet ? " ok" : " ko");
    var a = document.createElement("span"); a.textContent = p.name;
    var b = document.createElement("span"); b.className = "etat";
    b.textContent = muet ? "ne répond plus" : ouvert ? (p.rtt != null ? p.rtt + " ms" : "relié") : p.etat;
    d.appendChild(a); d.appendChild(b); z.appendChild(d);
  });
}
function renduParties() {
  var z = $("parties");
  z.innerHTML = "";
  Object.keys(parties).forEach(function (k) {
    var q = parties[k];
    var d = document.createElement("div");
    d.className = "pair partie";
    var a = document.createElement("span"); a.textContent = q.nom;
    var b = document.createElement("span"); b.className = "etat"; b.textContent = q.rssi + " dBm";
    d.appendChild(a); d.appendChild(b);
    d.onclick = function () {
      log("connexion à « " + q.nom + " »…");
      $("aideInvite").textContent = "Connexion à « " + q.nom + " »…";
      R.rejoindre({ id: q.id }).catch(function (e) { log("impossible de rejoindre : " + e.message); });
    };
    z.appendChild(d);
  });
}
setInterval(function () {
  Object.keys(peers).forEach(function (k) { envoie(peers[k], { t: "ping", ts: Date.now() }); });
  rendu();
}, 2000);

document.addEventListener("visibilitychange", function () { log("page " + (document.hidden ? "cachée" : "visible")); });

/* ---------- démarrage ---------- */
var APPAREIL = "navigateur";
try { $("nom").value = localStorage.getItem("15.nom") || ""; } catch (e) {}
function prendNom() {
  NOM = ($("nom").value.trim() || (ROLE === "hote" ? "Hôte" : "Invité")).slice(0, 12);
  try { localStorage.setItem("15.nom", NOM); } catch (e) {}
}

$("btHote").onclick = function () {
  ROLE = "hote"; prendNom();
  R.demarrerHote({ nom: NOM }).then(function () {
    $("etapeNom").classList.add("cache");
    $("etapeHote").classList.remove("cache");
    $("nomHote").textContent = NOM;
    log("hôte « " + NOM + " » : partie annoncée");
    R.ecranAllume({ oui: true });
  }).catch(function (e) { ROLE = null; log("impossible d'héberger : " + e.message); });
};
$("btInvite").onclick = function () {
  ROLE = "invite"; prendNom();
  R.chercher().then(function () {
    $("etapeNom").classList.add("cache");
    $("etapeInvite").classList.remove("cache");
    $("nomInvite").textContent = NOM;
    log("invité « " + NOM + " » : recherche des parties");
    R.ecranAllume({ oui: true });
  }).catch(function (e) { ROLE = null; log("impossible de chercher : " + e.message); });
};
$("btEnvoi").onclick = function () {
  var t = $("txt").value.trim();
  if (!t) return;
  diffuse({ t: "msg", de: NOM, texte: t });
  log("💬 moi : " + t);
  $("txt").value = "";
};
$("btGros").onclick = function () {
  var s = "";
  while (s.length < 2048) s += "ÉTÉ-" + Math.random().toString(36).slice(2) + " ";
  s = s.slice(0, 2048);
  diffuse({ t: "gros", de: NOM, texte: s, n: s.length, somme: somme(s), ts: Date.now() });
  log("📦 gros message envoyé (" + s.length + " car.)");
};
$("btRecommencer").onclick = function () {
  R.arreter().then(function () { location.reload(); });
};
$("btRapport").onclick = function () {
  var lignes = ["Essai Bluetooth 15 (" + VERSION_ESSAI + ") — " + new Date().toLocaleString("fr-FR"),
    "Appareil : " + APPAREIL, "Rôle : " + (ROLE || "aucun") + " · nom : " + NOM, "Liens :"];
  Object.keys(peers).forEach(function (k) {
    var p = peers[k];
    lignes.push("  " + p.name + " : " + p.etat + (p.rtt != null ? ", " + p.rtt + " ms" : ""));
  });
  var texte = lignes.concat(["", "Journal :"], LOGS).join("\n");
  R.partager({ texte: texte }).catch(function (e) { log("partage impossible : " + e.message); });
};

if (!R) {
  log("Cette page ne marche que dans l'application 15 installée (pas dans un navigateur).");
  $("btHote").disabled = true; $("btInvite").disabled = true;
} else {
  brancheEvenements();
  R.etat().then(function (e) {
    APPAREIL = e.plateforme;
    log("appareil : " + e.plateforme);
    log("Bluetooth " + e.bluetooth + (e.annonceBLE === false ? " · ce téléphone ne peut pas héberger" : "") +
        " · autorisation " + e.autorisation + (e.localisation ? " · localisation " + e.localisation : ""));
  });
}
