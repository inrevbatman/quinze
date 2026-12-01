/* Essai de connexion entre téléphones, sans Internet.
   Liaison WebRTC directe (canal de données) sur le réseau local, sans serveur :
   les descriptions de connexion s'échangent par QR codes (offre de l'hôte, réponse de l'invité).
   L'hôte est au centre : chaque invité n'est relié qu'à lui, l'hôte relaie les messages. */
"use strict";

var $ = function (id) { return document.getElementById(id); };
var T0 = Date.now(), LOGS = [];
var ROLE = null, NOM = "", SESS = "", peers = [], attente = null;
var MAX_INVITES = 3;
var VERSION_ESSAI = "essai 7";

/* ---------- journal ---------- */
function log(s) {
  var ligne = new Date().toLocaleTimeString("fr-FR") + " +" + ((Date.now() - T0) / 1000).toFixed(1) + "s  " + s;
  LOGS.push(ligne);
  var j = $("journal");
  j.textContent += ligne + "\n";
  j.scrollTop = j.scrollHeight;
}
window.addEventListener("error", function (e) { log("ERREUR " + e.message); });
window.addEventListener("unhandledrejection", function (e) { log("ERREUR " + (e.reason && e.reason.message || e.reason)); });

function appareil() {
  var ua = navigator.userAgent, m;
  var sys = (m = ua.match(/Android [\d.]+(; [^;)]+)?/)) ? m[0] : (m = ua.match(/iPhone OS [\d_]+/)) ? m[0].replace(/_/g, ".") : (m = ua.match(/\(([^)]+)\)/)) ? m[1] : ua;
  var nav = /CriOS|Chrome\/[\d]+/.test(ua) ? (ua.match(/(CriOS|Chrome)\/\d+/) || [""])[0] : /Firefox\/\d+/.test(ua) ? ua.match(/Firefox\/\d+/)[0] : (ua.match(/Version\/[\d.]+.*Safari/) ? "Safari " + ua.match(/Version\/([\d.]+)/)[1] : "?");
  var appli = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone ? "appli installée" : "navigateur";
  return sys + " · " + nav + " · " + appli;
}

/* ---------- compression et QR ---------- */
function b64u(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64u(t) {
  t = t.replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); });
}
/* Une description de connexion (SDP) ne garde que l'essentiel pour tenir dans un petit QR code :
   rôle DTLS ~ identifiant ICE ~ mot de passe ICE ~ empreinte du certificat ~ adresses UDP.
   L'autre téléphone reconstruit une description standard à partir de ces cinq champs. */
function compacte(sdp) {
  var L = sdp.split(/\r?\n/);
  var champ = function (prefixe) { for (var i = 0; i < L.length; i++) if (L[i].indexOf(prefixe) === 0) return L[i].slice(prefixe.length); return ""; };
  var fp = champ("a=fingerprint:sha-256 ").split(":").map(function (h) { return parseInt(h, 16); });
  var vus = {}, adresses = [];
  L.forEach(function (l) {
    if (l.indexOf("a=candidate:") !== 0) return;
    var p = l.split(" ");
    if (p[2].toLowerCase() !== "udp") return;
    var a = p[4] + " " + p[5];
    if (!vus[a] && adresses.length < 4) { vus[a] = 1; adresses.push(a); }
  });
  if (!adresses.length) log("ATTENTION : aucune adresse réseau. Le Wi-Fi est-il allumé ?");
  return [{ actpass: "x", active: "a", passive: "p" }[champ("a=setup:")] || "x", champ("a=ice-ufrag:"), champ("a=ice-pwd:"),
    b64u(new Uint8Array(fp)), adresses.join(",")].join("~");
}
function developpe(code) {
  var f = code.split("~");
  if (f.length !== 5) throw new Error("code illisible");
  var fp = Array.prototype.map.call(unb64u(f[3]), function (b) { return ("0" + b.toString(16).toUpperCase()).slice(-2); }).join(":");
  var L = ["v=0", "o=- " + Date.now() + " 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0", "a=msid-semantic: WMS",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0"];
  f[4].split(",").filter(Boolean).forEach(function (a, i) {
    var p = a.split(" ");
    L.push("a=candidate:" + (i + 1) + " 1 udp " + (2113937151 - i) + " " + p[0] + " " + p[1] + " typ host");
  });
  L.push("a=ice-ufrag:" + f[1], "a=ice-pwd:" + f[2], "a=fingerprint:sha-256 " + fp,
    "a=setup:" + ({ x: "actpass", a: "active", p: "passive" }[f[0]] || "actpass"),
    "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144");
  return L.join("\r\n") + "\r\n";
}

function afficheQR(texte, legende) {
  var q = qrcode(0, "L");
  q.addData(texte, "Byte");
  q.make();
  var n = q.getModuleCount(), marge = 4, px = Math.max(2, Math.floor(640 / (n + 2 * marge)));
  var c = $("qr"), g = c.getContext("2d");
  c.width = c.height = (n + 2 * marge) * px;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000";
  for (var r = 0; r < n; r++) for (var k = 0; k < n; k++)
    if (q.isDark(r, k)) g.fillRect((k + marge) * px, (r + marge) * px, px, px);
  $("qrbox").style.display = "block";
  $("qrlib").textContent = legende;
  $("qrlib").style.display = "block";
  log("QR affiché : " + texte.length + " caractères, version " + ((n - 17) / 4));
}
function cacheQR() { $("qrbox").style.display = "none"; $("qrlib").style.display = "none"; }

/* ---------- caméra ---------- */
var flux = null, minuterie = null;
async function scanne(rappel) {
  arreteScan();
  cacheQR();
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) { log("caméra impossible : " + e.name + " " + e.message); return; }
  var v = $("video");
  v.srcObject = flux;
  try { await v.play(); } catch (e) {}
  $("cam").style.display = "block";
  $("rangStopCam").classList.remove("cache");
  var cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
  var occupe = false, dernierRefus = "";
  minuterie = setInterval(async function () {
    if (occupe || !v.videoWidth) return;
    var k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
    cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
    g.drawImage(v, 0, 0, cv.width, cv.height);
    var res = jsQR(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: "dontInvert" });
    if (!res || !res.data || res.data === dernierRefus) return;
    occupe = true;
    var fini = false;
    try { fini = await rappel(res.data); } catch (e) { log("erreur : " + e.message); }
    if (!fini) dernierRefus = res.data;
    occupe = false;
    if (fini) arreteScan();
  }, 150);
}
function arreteScan() {
  if (minuterie) clearInterval(minuterie);
  minuterie = null;
  if (flux) flux.getTracks().forEach(function (t) { t.stop(); });
  flux = null;
  $("cam").style.display = "none";
  $("rangStopCam").classList.add("cache");
}
async function autoriseCamera() {
  // Une fois la caméra autorisée, les navigateurs donnent les vraies adresses locales
  // au lieu de noms « .local » anonymes : la liaison directe est plus sûre.
  try {
    var s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    s.getTracks().forEach(function (t) { t.stop(); });
    log("caméra autorisée");
  } catch (e) { log("caméra refusée : " + e.name); }
}

/* ---------- WebRTC ---------- */
function rassemble(pc) {
  return new Promise(function (ok) {
    if (pc.iceGatheringState === "complete") return ok();
    var t = setTimeout(function () { log("collecte des adresses : délai dépassé, on continue"); ok(); }, 5000);
    pc.addEventListener("icegatheringstatechange", function () {
      if (pc.iceGatheringState === "complete") { clearTimeout(t); ok(); }
    });
  });
}
function candidats(sdp) {
  return sdp.split(/\r?\n/).filter(function (l) { return l.indexOf("a=candidate:") === 0; })
    .map(function (l) { var p = l.split(" "); return p[7] + " " + p[4] + " " + p[2].toLowerCase(); }).join(" | ") || "aucune";
}
async function liaison(p) {
  try {
    var st = await p.pc.getStats(), paire = null;
    st.forEach(function (r) { if (r.type === "transport" && r.selectedCandidatePairId) paire = st.get(r.selectedCandidatePairId); });
    if (!paire) st.forEach(function (r) { if (!paire && r.type === "candidate-pair" && r.state === "succeeded" && (r.nominated || r.selected)) paire = r; });
    if (!paire) return "inconnue";
    var loc = st.get(paire.localCandidateId), dist = st.get(paire.remoteCandidateId);
    // Safari masque les adresses : on les retrouve par le port dans les descriptions échangées
    var adr = function (c, sdp) {
      if (!c) return "?";
      var a = c.address || c.ip;
      if (!a && sdp) sdp.split(/\r?\n/).forEach(function (l) {
        var q = l.split(" ");
        if (l.indexOf("a=candidate:") === 0 && +q[5] === +c.port) a = q[4];
      });
      return a || "?";
    };
    var a1 = adr(loc, p.pc.localDescription && p.pc.localDescription.sdp);
    var a2 = adr(dist, p.pc.remoteDescription && p.pc.remoteDescription.sdp);
    var genre = estLocale(a1) && estLocale(a2) ? "RÉSEAU LOCAL" : (a1 === "?" || a2 === "?") ? "chemin inconnu" : "PAR INTERNET";
    return genre + " : " + a1 + ":" + (loc && loc.port) + " ⇄ " + a2 + ":" + (dist && dist.port) + " (" + ((loc && loc.protocol) || "udp") + ")";
  } catch (e) { return "inconnue (" + e.message + ")"; }
}
function estLocale(a) {
  // adresses privées IPv4, lien local et privées IPv6 ; 192.0.0.x = adresse d'un téléphone sur réseau mobile IPv6
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(a) || /\.local$/.test(a);
}
function adresseDe(c, desc) {
  if (!c) return "?";
  var a = c.address || c.ip;
  if (!a && desc) desc.sdp.split(/\r?\n/).forEach(function (l) {
    var q = l.split(" ");
    if (l.indexOf("a=candidate:") === 0 && +q[5] === +c.port) a = q[4];
  });
  return (a || "?") + ":" + c.port + (c.candidateType && c.candidateType !== "host" ? " (" + c.candidateType + ")" : "");
}
/* Détail de la recherche de liaison : pour chaque couple d'adresses, les tests envoyés et reçus. */
async function essaisICE(p) {
  try {
    var st = await p.pc.getStats(), c = {}, lignes = [];
    st.forEach(function (r) { if (r.type === "local-candidate" || r.type === "remote-candidate") c[r.id] = r; });
    st.forEach(function (r) {
      if (r.type !== "candidate-pair") return;
      lignes.push("    " + adresseDe(c[r.localCandidateId], p.pc.localDescription) + " → " + adresseDe(c[r.remoteCandidateId], p.pc.remoteDescription) +
        " : " + r.state + ", tests envoyés " + (r.requestsSent || 0) + ", réponses " + (r.responsesReceived || 0) +
        ", tests reçus " + (r.requestsReceived || 0) + ", réponses envoyées " + (r.responsesSent || 0));
    });
    return lignes.length ? lignes : ["    aucun couple d'adresses essayé"];
  } catch (e) { return ["    relevé impossible (" + e.message + ")"]; }
}
function relie(p) {
  var pc = p.pc;
  pc.addEventListener("connectionstatechange", async function () {
    var s = pc.connectionState;
    log(p.name + " : connexion " + s);
    p.etat = { "new": "attente", connecting: "connexion…", connected: "connecté", disconnected: "coupé", failed: "échec", closed: "fermé" }[s] || s;
    if (s === "failed" && ROLE === "invite" && !p.dejaRelie) {
      p.etat = "en attente de l'hôte";
      log("(normal tant que l'hôte n'a pas scanné la réponse : la liaison reprendra après son scan)");
    }
    if (s === "connected") { p.dejaRelie = true; log(p.name + " : liaison " + await liaison(p)); }
    if (s === "failed" || s === "disconnected") log(p.name + " : essais de liaison\n" + (await essaisICE(p)).join("\n"));
    rendu();
  });
  pc.addEventListener("iceconnectionstatechange", function () { log(p.name + " : ICE " + pc.iceConnectionState); });
}
function canal(p, dc) {
  p.dc = dc;
  dc.onopen = function () {
    log(p.name + " : canal ouvert");
    envoie(p, { t: "bonjour", nom: NOM, app: appareil() });
    $("zoneMsg").classList.remove("cache");
    if (ROLE === "invite") { cacheQR(); $("aideInvite").textContent = "Relié à l'hôte."; }
    rendu();
  };
  dc.onclose = function () { log(p.name + " : canal fermé"); rendu(); };
  dc.onerror = function (e) { log(p.name + " : erreur de canal " + (e.error && e.error.message || "")); };
  dc.onmessage = function (e) { recoit(p, JSON.parse(e.data)); };
}
function envoie(p, m) {
  if (p.dc && p.dc.readyState === "open") { p.dc.send(JSON.stringify(m)); return true; }
  return false;
}
function recoit(p, m) {
  if (m.t === "ping") envoie(p, { t: "pong", ts: m.ts });
  else if (m.t === "pong") { p.rtt = Date.now() - m.ts; p.vu = Date.now(); rendu(); }
  else if (m.t === "bonjour") {
    log("« " + m.nom + " » relié (" + m.app + ")");
    p.name = m.nom;
    if (ROLE === "hote") diffuse({ t: "table", noms: [NOM].concat(peers.map(function (x) { return x.name; })) });
    rendu();
  }
  else if (m.t === "table") log("table : " + m.noms.join(", "));
  else if (m.t === "msg") {
    log("💬 " + m.de + " : " + m.texte);
    if (ROLE === "hote") diffuse(m, p);
  }
}
function diffuse(m, sauf) { peers.forEach(function (x) { if (x !== sauf) envoie(x, m); }); }

/* ---------- hôte ---------- */
async function ajoute() {
  var actifs = peers.filter(function (x) { return x.etat !== "fermé" && x.etat !== "échec"; });
  if (actifs.length >= MAX_INVITES) { log("table complète (4 joueurs)"); return; }
  if (attente) { attente.pc.close(); peers.splice(peers.indexOf(attente), 1); }
  var place = peers.length ? Math.max.apply(null, peers.map(function (x) { return x.place; })) + 1 : 1;
  var pc = new RTCPeerConnection({ iceServers: [] });
  var p = { place: place, name: "joueur " + place, pc: pc, dc: null, etat: "attente", rtt: null };
  peers.push(p);
  relie(p);
  canal(p, pc.createDataChannel("jeu", { ordered: true }));
  await pc.setLocalDescription(await pc.createOffer());
  await rassemble(pc);
  log("adresses de l'hôte : " + candidats(pc.localDescription.sdp));
  var code = "Q15O" + SESS + (place % 10) + "." + compacte(pc.localDescription.sdp);
  afficheQR(code, "Code pour le joueur " + place + " : faites-le scanner");
  attente = p;
  $("btScanRep").classList.remove("cache");
  rendu();
}
async function lisReponse(txt) {
  var p = attente;
  if (!p) return true;
  var entete = "Q15A" + SESS + (p.place % 10) + ".";
  if (txt.indexOf(entete) !== 0) { log("ce code n'est pas la réponse attendue (" + txt.slice(0, 10) + "…)"); return false; }
  var sdp = developpe(txt.slice(entete.length));
  log("adresses de " + p.name + " : " + candidats(sdp));
  await p.pc.setRemoteDescription({ type: "answer", sdp: sdp });
  attente = null;
  cacheQR();
  $("btScanRep").classList.add("cache");
  return true;
}

/* ---------- invité ---------- */
async function lisOffre(txt) {
  if (txt.indexOf("Q15O") !== 0) { log("ce code n'est pas un code d'hôte (" + txt.slice(0, 10) + "…)"); return false; }
  SESS = txt.slice(4, 8);
  var place = txt.charAt(8), sdp = developpe(txt.slice(10));
  log("adresses de l'hôte : " + candidats(sdp));
  peers.forEach(function (x) { x.pc.close(); });
  var pc = new RTCPeerConnection({ iceServers: [] });
  var p = { place: 0, name: "hôte", pc: pc, dc: null, etat: "attente", rtt: null };
  peers = [p];
  relie(p);
  pc.ondatachannel = function (e) { canal(p, e.channel); };
  await pc.setRemoteDescription({ type: "offer", sdp: sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await rassemble(pc);
  log("mes adresses : " + candidats(pc.localDescription.sdp));
  afficheQR("Q15A" + SESS + place + "." + compacte(pc.localDescription.sdp), "Montrez ce code à l'hôte");
  $("aideInvite").textContent = "Faites scanner ce code par l'hôte.";
  rendu();
  return true;
}

/* ---------- affichage ---------- */
function rendu() {
  var z = $("pairs");
  z.innerHTML = "";
  peers.forEach(function (p) {
    var ouvert = p.dc && p.dc.readyState === "open";
    var muet = ouvert && p.vu && Date.now() - p.vu > 6000;
    var d = document.createElement("div");
    d.className = "pair" + (ouvert && !muet ? " ok" : (p.etat === "échec" || p.etat === "coupé" || p.etat === "fermé" || muet ? " ko" : ""));
    var a = document.createElement("span"); a.textContent = p.name;
    var b = document.createElement("span"); b.className = "etat";
    b.textContent = muet ? "ne répond plus" : ouvert ? (p.rtt != null ? p.rtt + " ms" : "relié") : p.etat;
    d.appendChild(a); d.appendChild(b); z.appendChild(d);
  });
}
setInterval(function () {
  peers.forEach(function (p) { envoie(p, { t: "ping", ts: Date.now() }); });
  rendu();
}, 2000);

/* ---------- écran allumé ---------- */
var verrou = null, veutVerrou = false;
async function prendVerrou() {
  try { verrou = await navigator.wakeLock.request("screen"); log("écran gardé allumé"); }
  catch (e) { log("impossible de garder l'écran allumé (" + (e.name || e) + ")"); veutVerrou = false; }
}
$("btEveil").onclick = async function () {
  if (!("wakeLock" in navigator)) { log("ce navigateur ne sait pas garder l'écran allumé"); return; }
  veutVerrou = !veutVerrou;
  if (veutVerrou) await prendVerrou();
  else { if (verrou) verrou.release(); verrou = null; log("l'écran peut de nouveau s'éteindre"); }
  $("btEveil").textContent = veutVerrou ? "Laisser l'écran s'éteindre" : "Garder l'écran allumé";
};
document.addEventListener("visibilitychange", function () {
  log("page " + (document.hidden ? "cachée" : "visible"));
  if (!document.hidden && veutVerrou) prendVerrou();
});

/* ---------- rapport ---------- */
$("btRapport").onclick = async function () {
  var lignes = ["Essai de connexion 15 (" + VERSION_ESSAI + ") — " + new Date().toLocaleString("fr-FR"), "Appareil : " + appareil(),
    "Rôle : " + (ROLE || "aucun") + " · nom : " + NOM, "Liens :"];
  for (var i = 0; i < peers.length; i++) {
    var p = peers[i];
    lignes.push("  " + p.name + " : " + p.etat + (p.rtt != null ? ", " + p.rtt + " ms" : "") + ", liaison " + await liaison(p));
    lignes = lignes.concat(await essaisICE(p));
  }
  var texte = lignes.concat(["", "Journal :"], LOGS).join("\n");
  try {
    if (navigator.share) { await navigator.share({ title: "Essai de connexion 15", text: texte }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(texte); log("rapport copié"); }
  catch (e) { log("copie impossible : sélectionnez le journal à la main"); }
};

/* ---------- démarrage ---------- */
try { $("nom").value = localStorage.getItem("15.nom") || ""; } catch (e) {}
function prendNom() {
  NOM = $("nom").value.trim() || (ROLE === "hote" ? "Hôte" : "Invité");
  try { localStorage.setItem("15.nom", NOM); } catch (e) {}
}
$("btHote").onclick = async function () {
  ROLE = "hote"; prendNom();
  SESS = (Math.random().toString(36) + "0000").slice(2, 6);
  $("etapeNom").classList.add("cache");
  $("etapeHote").classList.remove("cache");
  $("nomHote").textContent = NOM;
  log("hôte « " + NOM + " », partie " + SESS);
  await autoriseCamera();
};
$("btInvite").onclick = function () {
  ROLE = "invite"; prendNom();
  $("etapeNom").classList.add("cache");
  $("etapeInvite").classList.remove("cache");
  $("nomInvite").textContent = NOM;
  log("invité « " + NOM + " »");
};
$("btAjout").onclick = function () { ajoute(); };
$("btScanRep").onclick = function () { scanne(lisReponse); };
$("btScanOffre").onclick = function () { scanne(lisOffre); };
$("btStopCam").onclick = arreteScan;
$("btEnvoi").onclick = function () {
  var t = $("txt").value.trim();
  if (!t) return;
  diffuse({ t: "msg", de: NOM, texte: t });
  log("💬 moi : " + t);
  $("txt").value = "";
};
$("ver").textContent = VERSION_ESSAI;
log(VERSION_ESSAI + " · appareil : " + appareil());
if (!window.RTCPeerConnection) log("ATTENTION : ce navigateur ne connaît pas WebRTC");
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(function () {});
