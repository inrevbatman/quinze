/* Partie à plusieurs téléphones (2 à 4) par Bluetooth — application native 15.

   L'hôte tient la partie complète (plateau, pioche, chevalets de tous) et décide de tout : il vérifie
   chaque coup, l'applique, puis envoie à chaque joueur une « vue » : le plateau, les scores et SON
   chevalet seulement. Les invités ne font qu'afficher la dernière vue reçue et envoyer leurs coups.

   Chaque joueur a un identifiant propre au jeu (PID, gardé dans le téléphone) : l'identifiant Bluetooth
   change à chaque connexion (Android le renouvelle), le PID permet de retrouver sa place après une coupure
   ou un redémarrage de l'appli. L'hôte garde la partie en mémoire et peut la reprendre s'il redémarre.

   Messages (JSON) :
     invité → hôte : salut{pid,nom,proto} · coup{n,pose} · passe{n} · echange{n,lettres} · troc{n,a} · secoue{n} · calme{n} · avis{n,oui} · journal
     hôte → invité : etat{…vue…} · refus{msg} · erreur{msg} · journal{j:{sujet,texte}}                                              */
"use strict";

var PROTO = 1, MAX_JOUEURS = 4;
var $ = function (id) { return document.getElementById(id); };
var natif = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
var R = natif ? window.Capacitor.registerPlugin("Reseau") : null;

function lit(cle) { try { return localStorage.getItem(cle); } catch (e) { return null; } }
function ecrit(cle, v) { try { if (v === null) localStorage.removeItem(cle); else localStorage.setItem(cle, v); } catch (e) {} }

var PID = lit("15.pid");
if (!PID) { PID = Math.random().toString(36).slice(2, 10); ecrit("15.pid", PID); }
var NOM = "";
var ROLE = null;            // "hote" ou "invite"

/* ======================================================================
   Plateau en texte (225 caractères) : « . » vide, majuscule = lettre, minuscule = joker
   ====================================================================== */
function codePlateau(b) {
  var s = "";
  for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) {
    var t = b[r][c];
    s += !t ? "." : t.blank ? t.L.toLowerCase() : t.L;
  }
  return s;
}
function decodePlateau(s) {
  var b = emptyBoard();
  for (var i = 0; i < SIZE * SIZE; i++) {
    var ch = s[i];
    if (ch && ch !== ".") b[Math.floor(i / SIZE)][i % SIZE] = { L: ch.toUpperCase(), blank: ch !== ch.toUpperCase() };
  }
  return b;
}
function remplis(rack, pioche) {
  while (rack.length < RACK_SIZE) rack.push(null);
  for (var i = 0; i < RACK_SIZE; i++) if (rack[i] === null && pioche.length) rack[i] = pioche.pop();
}
function points(rack) {
  var s = 0;
  for (var i = 0; i < rack.length; i++) if (rack[i] && rack[i] !== "?") s += VAL[rack[i]];
  return s;
}

/* ======================================================================
   HÔTE : la partie complète
   ====================================================================== */
var G = null;               // partie de l'hôte (voir nouvellePartieHote)
var LIENS = {};             // identifiant Bluetooth → PID du joueur relié par ce lien

function nouvellePartieHote() {
  return { id: Math.random().toString(36).slice(2, 8), phase: "salon", n: 0, tour: 0, dead: 0,
    joueurs: [{ pid: PID, nom: NOM, score: 0, rack: [], lien: "moi" }],
    plateau: emptyBoard(), pioche: [], dernier: [], maison: [], info: "", vote: null, fin: null };
}
function enregistreHote() {
  if (!G) return;
  var copie = JSON.parse(JSON.stringify(G));
  copie.joueurs.forEach(function (j) { if (j.lien !== "moi") j.lien = null; });
  copie.t = Date.now();
  ecrit("15.partie.hote", JSON.stringify(copie));
}
function placeDe(pid) {
  for (var i = 0; i < G.joueurs.length; i++) if (G.joueurs[i].pid === pid) return i;
  return -1;
}
function placeDuLien(id) { var pid = LIENS[id]; return pid ? placeDe(pid) : -1; }
function present(j) { return !!j.lien; }

function vueDe(s) {
  return { t: "etat", proto: PROTO, id: G.id, phase: G.phase, n: G.n, moi: s, tour: G.tour,
    hote: G.joueurs[0].nom, plateau: codePlateau(G.plateau), pioche: G.pioche.length, dernier: G.dernier,
    maison: G.maison, perso: mesMots(), info: G.info, fin: G.fin, annonce: G.annonce || null,
    joueurs: G.joueurs.map(function (j) { return { nom: j.nom, score: j.score, present: present(j) }; }),
    chevalet: G.joueurs[s].rack.slice(),
    vote: G.vote ? { de: G.vote.de, mots: G.vote.mots, votants: G.vote.votants, oui: G.vote.oui, k: G.vote.k } : null,
    alerte: alerteDe(s), secousse: G.secousse || null, dejaSecoue: !!(G.secoueAu && G.secoueAu[s] === G.n),
    dejaTroque: !!(G.troque && G.troque[s]),
    journal: G.phase === "fin" ? journalHote() : null };
}
// Journal de la partie (journal.js) : tenu par l'hôte, une entrée par coup avec les scores après le coup.
function noteG(e, s) {
  if (s !== undefined) e.n = G.joueurs[s].nom;
  e.sc = G.joueurs.map(function (j) { return j.score; });
  (G.journal = G.journal || []).push(e);
}
function journalHote() {
  var info = { noms: G.joueurs.map(function (j) { return j.nom; }), coups: G.journal || [], debut: G.debut,
    fini: G.phase === "fin", accord: G.maison };
  return { sujet: Journal.sujet(info), texte: Journal.texte(info) };
}
// Notification pour le joueur s si son téléphone est sur une autre appli : le natif ne la montre qu'en arrière-plan,
// une seule fois par clé (il la lit lui-même dans le message, même quand la page de l'invité est endormie).
function alerteDe(s) {
  var partie = G.id + ":" + (G.manche || 0);
  if (G.phase === "fin") return { cle: "fin:" + partie, titre: "Partie terminée", texte: G.fin || "" };
  if (G.phase !== "jeu") return null;
  if (G.vote) {
    if (G.vote.votants.indexOf(s) < 0 || G.vote.oui[s] !== undefined) return null;
    return { cle: "vote:" + G.id + ":" + G.vote.k, titre: "Vote demandé",
      texte: G.joueurs[G.vote.de].nom + " propose " + G.vote.mots.join(", ") + " : accepter ou refuser ?" };
  }
  if (G.tour !== s) return null;
  return { cle: "tour:" + partie + ":" + G.n, titre: "À toi de jouer", texte: G.info || "" };
}
function envoie(id, m) {
  R.envoyer({ id: id, texte: JSON.stringify(m) }).catch(function () {});
}
function diffuse() {
  enregistreHote();
  for (var s = 0; s < G.joueurs.length; s++) {
    var j = G.joueurs[s];
    if (j.lien === "moi") recoitVue(vueDe(s));
    else if (j.lien) envoie(j.lien, vueDe(s));
  }
}

function hoteDemarrer(reprise) {
  ROLE = "hote";
  LIENS = {};
  if (!reprise) G = nouvellePartieHote();
  G.joueurs[0].nom = NOM;
  G.joueurs[0].lien = "moi";
  for (var i = 1; i < G.joueurs.length; i++) G.joueurs[i].lien = null;
  (G.maison || []).forEach(ajouteMot);
  R.demarrerHote({ nom: NOM }).then(function () {
    R.ecranAllume({ oui: true });
    demandeNotifications();
    diffuse();
  }).catch(function (e) { message("Impossible de créer la partie", e.message); montre("eAccueil"); });
}

// en attente de son « salut » (qui peut arriver avant cet événement sur certains téléphones)
function hoteRelie(id) { if (!(id in LIENS)) LIENS[id] = null; }
function hoteCoupe(id) {
  var s = placeDuLien(id);
  delete LIENS[id];
  if (s < 0 || G.joueurs[s].lien !== id) return;   // ancien lien déjà remplacé : rien à faire
  G.joueurs[s].lien = null;
  if (G.phase === "salon") { G.joueurs.splice(s, 1); diffuse(); return; }
  G.info = G.joueurs[s].nom + " s'est déconnecté";
  if (G.vote) { G.vote.votants = G.vote.votants.filter(function (v) { return v !== s; }); return verifieVote(); }
  diffuse();
}
function hoteMessage(id, m) {
  if (m.t === "salut") return hoteSalut(id, m);
  var s = placeDuLien(id);
  if (s < 0 || G.joueurs[s].lien !== id) return;
  if (m.t === "capture") return hoteCapture(s, m);
  if (m.t === "journal") return envoie(id, { t: "journal", j: journalHote() });
  hoteAction(s, m);
}
function hoteSalut(id, m) {
  if (m.proto !== PROTO) return envoie(id, { t: "refus", msg: "Vos deux applis n'ont pas la même version : mettez-les à jour." });
  var s = placeDe(m.pid);
  if (s < 0) {
    if (G.phase !== "salon") return envoie(id, { t: "refus", msg: "La partie a déjà commencé sans vous." });
    if (G.joueurs.length >= MAX_JOUEURS) return envoie(id, { t: "refus", msg: "La table est complète (4 joueurs)." });
    G.joueurs.push({ pid: m.pid, nom: m.nom, score: 0, rack: [], lien: null });
    s = G.joueurs.length - 1;
  } else if (G.phase !== "salon") G.info = m.nom + " est revenu";
  var j = G.joueurs[s];
  if (j.lien && j.lien !== "moi") delete LIENS[j.lien];   // l'ancien lien (fantôme) ne compte plus
  j.lien = id;
  j.nom = String(m.nom || "Joueur").slice(0, 12);
  LIENS[id] = m.pid;
  diffuse();
}

function hoteCapture(s, m) {
  if (G.phase === "salon") return;
  var nom = G.joueurs[s].nom;
  var t = m.type === "film" ? (m.actif ? nom + " filme son écran (son chevalet est caché)" : nom + " a arrêté de filmer son écran")
                             : nom + " a fait une capture d'écran";
  G.annonce = { k: (G.annonce ? G.annonce.k : 0) + 1, msg: "📸 " + t };
  G.info = t;
  diffuse();
}

function hoteCommencer() {
  if (G.joueurs.filter(present).length < 2) return;
  G.joueurs = G.joueurs.filter(present);
  G.pioche = shuffle(makeBag());
  G.plateau = emptyBoard();
  G.joueurs.forEach(function (j) { j.score = 0; j.rack = []; remplis(j.rack, G.pioche); });
  G.tour = Math.floor(Math.random() * G.joueurs.length);
  G.manche = (G.manche || 0) + 1;   // une revanche garde id et repart à n = 1 : les clés de notification changent
  G.phase = "jeu"; G.n = 1; G.dead = 0; G.dernier = []; G.vote = null; G.fin = null;
  G.secousse = null; G.secoueAu = {}; G.troque = {};
  G.journal = []; G.debut = Date.now();
  (G.maison || []).forEach(retireMot); G.maison = [];
  G.info = "Partie lancée : " + G.joueurs[G.tour].nom + " commence";
  diffuse();
}

// Secouer le plateau du joueur dont c'est le tour, pour le déconcentrer : coûte COUT_SECOUSSE points,
// une fois par tour et par joueur, pas pendant un vote ; il faut avoir les points.
var COUT_SECOUSSE = 20;
function hoteSecoue(s) {
  var j = G.joueurs[s], cible = G.joueurs[G.tour];
  if (G.vote || s === G.tour || !present(cible)) return diffuse();
  if (j.score < COUT_SECOUSSE) return erreurA(s, "Il faut au moins " + COUT_SECOUSSE + " points pour secouer.");
  G.secoueAu = G.secoueAu || {};
  if (G.secoueAu[s] === G.n) return erreurA(s, "Une seule secousse par tour.");
  G.secoueAu[s] = G.n;
  j.score -= COUT_SECOUSSE;
  G.ns = (G.ns || 0) + 1;
  G.secousse = { k: G.ns, de: s, vers: G.tour, n: G.n, calme: false };
  noteG({ t: "secoue", vers: cible.nom, pts: COUT_SECOUSSE }, s);
  G.info = j.nom + " paie " + COUT_SECOUSSE + " points pour secouer le plateau de " + cible.nom;
  diffuse();
}

// Troc : une fois par partie, à son tour, échanger tout son chevalet contre celui d'un adversaire.
// Gratuit, mais le tour est passé (compté comme une passe, sans points).
function hoteTroc(s, a) {
  var j = G.joueurs[s], cible = G.joueurs[a];
  if (a === s || !cible) return erreurA(s, "Troc illisible, réessayez.");
  G.troque = G.troque || {};
  if (G.troque[s]) return erreurA(s, "Le troc ne se fait qu'une fois par partie.");
  G.troque[s] = true;
  var r = j.rack; j.rack = cible.rack; cible.rack = r;
  G.dead++; G.dernier = [];
  noteG({ t: "troc", vers: cible.nom }, s);
  G.info = j.nom + " échange tout son chevalet contre celui de " + cible.nom;
  G.annonce = { k: (G.annonce ? G.annonce.k : 0) + 1, msg: "🔄 " + G.info };
  finTour(s);
}

// Le joueur secoué peut arrêter la secousse en cours en donnant PRIX_CALME points à celui qui l'a envoyée
// (pendant son coup seulement, il faut avoir les points).
var PRIX_CALME = 10;
function hoteCalme(s) {
  var sc = G.secousse, j = G.joueurs[s];
  if (!sc || sc.calme || sc.vers !== s || s !== G.tour || sc.n !== G.n) return diffuse();
  if (j.score < PRIX_CALME) return erreurA(s, "Il faut au moins " + PRIX_CALME + " points pour arrêter la secousse.");
  var de = G.joueurs[sc.de];
  j.score -= PRIX_CALME; de.score += PRIX_CALME;
  sc.calme = true;
  noteG({ t: "calme", vers: de.nom, pts: PRIX_CALME }, s);
  G.info = j.nom + " donne " + PRIX_CALME + " points à " + de.nom + " pour arrêter la secousse";
  G.annonce = { k: (G.annonce ? G.annonce.k : 0) + 1, msg: "🤫 " + G.info };
  diffuse();
}

function erreurA(s, texte) {
  var j = G.joueurs[s];
  if (j.lien === "moi") direErreur(texte);
  else if (j.lien) envoie(j.lien, { t: "erreur", msg: texte });
}

function hoteAction(s, m) {
  if (G.phase !== "jeu") return;
  if (m.n !== G.n) return diffuse();              // coup envoyé sur une vue périmée : on renvoie l'état
  if (m.t === "avis") {
    if (!G.vote || G.vote.votants.indexOf(s) < 0) return;
    if (m.k !== undefined && m.k !== G.vote.k) return diffuse();   // avis sur un vote retiré ou déjà tranché
    G.vote.oui[s] = !!m.oui;
    return verifieVote();
  }
  if (m.t === "retire") {
    if (!G.vote || G.vote.de !== s) return;
    G.info = G.joueurs[s].nom + " retire sa proposition (" + G.vote.mots.join(", ") + ")";
    G.vote = null;
    return diffuse();
  }
  if (m.t === "secoue") return hoteSecoue(s);
  if (m.t === "calme") return hoteCalme(s);
  if (s !== G.tour || G.vote) return;
  var j = G.joueurs[s];
  if (m.t === "coup") {
    var pose = (m.pose || []).map(function (p) { return { r: +p.r, c: +p.c, L: String(p.L).toUpperCase(), blank: !!p.b }; });
    var reste = j.rack.slice();
    for (var i = 0; i < pose.length; i++) {
      var p = pose[i], k = reste.indexOf(p.blank ? "?" : p.L);
      if (k < 0 || !/^[A-Z]$/.test(p.L) || p.r < 0 || p.r >= SIZE || p.c < 0 || p.c >= SIZE)
        return erreurA(s, "Coup illisible, réessayez.");
      reste[k] = null;
    }
    var v = validatePlacement(G.plateau, pose, TRIE);
    if (v.ok) return appliqueCoup(s, pose, v, false);
    if (!v.bad || !v.bad.length) return erreurA(s, v.msg);
    var votants = [];
    G.joueurs.forEach(function (x, i) { if (i !== s && present(x)) votants.push(i); });
    if (!votants.length) return erreurA(s, v.msg + " (personne n'est là pour voter)");
    G.nv = (G.nv || 0) + 1;     // numéro du vote : un même mot reproposé au même tour est un nouveau vote
    G.vote = { de: s, pose: pose, mots: v.bad, votants: votants, oui: {}, k: G.nv };
    G.info = j.nom + " propose " + v.bad.join(", ") + " : vote en cours";
    return diffuse();
  }
  if (m.t === "troc") return hoteTroc(s, +m.a);
  if (m.t === "passe") {
    G.dead++; G.dernier = [];
    noteG({ t: "passe" }, s);
    G.info = j.nom + " passe son tour";
    return finTour(s);
  }
  if (m.t === "echange") {
    var lettres = m.lettres || [];
    if (!lettres.length) return;
    if (G.pioche.length < RACK_SIZE) return erreurA(s, "Échange impossible : moins de sept tuiles dans la pioche.");
    var r = j.rack.slice(), rendues = [];
    for (var e = 0; e < lettres.length; e++) {
      var q = r.indexOf(lettres[e]);
      if (q < 0) return erreurA(s, "Échange illisible, réessayez.");
      rendues.push(r[q]); r[q] = null;
    }
    remplis(r, G.pioche);
    rendues.forEach(function (x) { G.pioche.push(x); });
    shuffle(G.pioche);
    j.rack = r; G.dead++; G.dernier = [];
    noteG({ t: "echange", k: rendues.length }, s);
    G.info = j.nom + " échange " + rendues.length + " tuile" + (rendues.length > 1 ? "s" : "");
    return finTour(s);
  }
}

function verifieVote() {
  var v = G.vote;
  if (!v) return diffuse();
  var refus = v.votants.filter(function (i) { return v.oui[i] === false; });
  if (refus.length) {
    G.vote = null;
    noteG({ t: "refus", mots: v.mots, par: refus.map(function (i) { return G.joueurs[i].nom; }).join(", ") }, v.de);
    G.info = v.mots.join(", ") + " refusé par " + refus.map(function (i) { return G.joueurs[i].nom; }).join(", ");
    erreurA(v.de, G.info);
    return diffuse();
  }
  if (!v.votants.length) {   // tous les votants sont partis : pas d'accord sans personne (comme à la création du vote)
    G.vote = null;
    G.info = v.mots.join(", ") + " : vote annulé, personne n'est là pour voter";
    erreurA(v.de, G.info);
    return diffuse();
  }
  if (!v.votants.every(function (i) { return v.oui[i] === true; })) return diffuse();
  G.vote = null;
  v.mots.forEach(function (w) { if (G.maison.indexOf(w) < 0) { G.maison.push(w); ajouteMot(w); } });
  var r = validatePlacement(G.plateau, v.pose, TRIE);
  if (!r.ok) { G.info = r.msg; erreurA(v.de, r.msg); return diffuse(); }
  appliqueCoup(v.de, v.pose, r, true);
}

function appliqueCoup(s, pose, v, accord) {
  var j = G.joueurs[s];
  pose.forEach(function (p) {
    G.plateau[p.r][p.c] = { L: p.L, blank: p.blank };
    j.rack[j.rack.indexOf(p.blank ? "?" : p.L)] = null;
  });
  remplis(j.rack, G.pioche);
  j.score += v.score;
  G.dernier = pose.map(function (p) { return [p.r, p.c]; });
  G.dead = 0;
  noteG(Journal.mot(G.plateau, pose, v.score, accord), s);
  G.info = j.nom + " : " + v.words.join(" · ") + (accord ? " (accord)" : "") + " — " + v.score + " points";
  finTour(s);
}

function finTour(s) {
  G.n++;
  var j = G.joueurs[s];
  if (!G.pioche.length && j.rack.every(function (x) { return !x; })) return termine(s);
  if (G.dead >= 3 * G.joueurs.length) return termine(-1);
  G.tour = (G.tour + 1) % G.joueurs.length;
  diffuse();
}

function termine(sortant) {
  var restes = G.joueurs.map(function (j) { return points(j.rack); });
  var ajust = G.joueurs.map(function (j, i) {
    var d = i === sortant ? restes.reduce(function (a, b) { return a + b; }, 0) - restes[i] : -restes[i];
    j.score += d;
    return { n: j.nom, d: d };
  });
  noteG({ t: "fin", sortant: sortant >= 0 ? G.joueurs[sortant].nom : null, ajust: ajust });
  var classement = G.joueurs.map(function (j) { return { nom: j.nom, score: j.score }; })
    .sort(function (a, b) { return b.score - a.score; });
  var egalite = classement.length > 1 && classement[0].score === classement[1].score;
  G.fin = (egalite ? "Égalité en tête" : classement[0].nom + " l'emporte") + " : " +
    classement.map(function (c) { return c.nom + " " + c.score; }).join(", ") + ".";
  G.phase = "fin"; G.info = "Partie terminée"; G.vote = null;
  diffuse();
}

function hoteNouvellePartie() {
  G.phase = "salon";
  hoteCommencer();
}

/* ======================================================================
   INVITÉ
   ====================================================================== */
var HOTE = null;            // identifiant Bluetooth de l'hôte quand on est relié
var CIBLE = null;           // nom de la partie à rejoindre automatiquement (reconnexion)
var TROUVEES = {};
var relance = null, enConnexion = false, garde = null;

function inviteChercher(cible) {
  ROLE = "invite";
  CIBLE = cible || null;
  TROUVEES = {}; enConnexion = false;
  $("inviteListe").innerHTML = "";
  $("inviteTitre").textContent = CIBLE ? "Retour à la partie de " + CIBLE : "Parties à proximité";
  $("inviteAide").innerHTML = '<span class="attente"></span>' + (CIBLE ? "recherche de la partie…" : "recherche… touchez une partie pour la rejoindre");
  if (!V || V.phase === "salon") montre("eInvite");
  R.chercher().then(function () { R.ecranAllume({ oui: true }); })
    .catch(function (e) { message("Recherche impossible", e.message); montre("eAccueil"); });
  clearTimeout(relance);
  // Si rien ne vient (téléphone hôte en veille, Bluetooth capricieux), on relance la recherche.
  relance = setTimeout(function () { if (ROLE === "invite" && !HOTE && CIBLE) inviteChercher(CIBLE); }, 25000);
}
function inviteTrouve(e) {
  if (HOTE) return;
  var nouveau = !TROUVEES[e.id];
  TROUVEES[e.id] = e;
  if (CIBLE && e.nom === CIBLE) { if (!enConnexion) rejoindre(e); return; }
  if (!nouveau || CIBLE) return;
  var d = document.createElement("div");
  d.className = "ligne touche";
  d.innerHTML = '<span></span><span class="d">toucher pour rejoindre</span>';
  d.firstChild.textContent = e.nom;
  d.onclick = function () { rejoindre(e); };
  $("inviteListe").appendChild(d);
}
function rejoindre(e) {
  CIBLE = e.nom;
  enConnexion = true;
  clearTimeout(garde);
  garde = setTimeout(function () { enConnexion = false; }, 15000);
  $("inviteAide").innerHTML = '<span class="attente"></span>connexion à ' + echappe(e.nom) + "…";
  ecrit("15.partie.invite", JSON.stringify({ hote: e.nom, t: Date.now() }));
  R.rejoindre({ id: e.id }).catch(function (x) { $("inviteAide").textContent = "Connexion impossible : " + x.message; });
}
function inviteRelie(id) {
  HOTE = id; enConnexion = false;
  clearTimeout(relance);
  R.arreterRecherche().catch(function () {});
  envoie(id, { t: "salut", pid: PID, nom: NOM, proto: PROTO });
  demandeNotifications();
}
function inviteCoupe(id) {
  if (id !== HOTE) return;
  HOTE = null;
  arreteSecousse();          // la dernière vue gardée ne doit pas entretenir la secousse
  if (V && V.phase !== "fin") {
    alerte("Liaison perdue avec " + V.hote + ", reconnexion…");
    inviteChercher(V.hote);
  } else if (!V) inviteChercher(CIBLE);   // coupé avant d'avoir reçu la table
}
function inviteMessage(id, m) {
  if (m.t === "etat") {
    ecrit("15.partie.invite", JSON.stringify({ hote: m.hote, id: m.id, phase: m.phase, t: Date.now() }));
    alerte("");
    return recoitVue(m);
  }
  if (m.t === "refus") { quitte(); return message("Impossible de rejoindre", m.msg); }
  if (m.t === "erreur") return direErreur(m.msg);
  if (m.t === "journal" && journalDemande) { journalDemande = false; clearTimeout(journalGarde); return Journal.montre(m.j.sujet, m.j.texte); }
}
// Journal : l'hôte le montre lui-même ; un invité le demande à l'hôte (ou prend celui joint à la vue de fin).
var journalDemande = false, journalGarde = null;
function ouvreJournal() {
  if (!V || V.phase === "salon") return;
  if (ROLE === "hote") { var j = journalHote(); return Journal.montre(j.sujet, j.texte); }
  if (V.journal) return Journal.montre(V.journal.sujet, V.journal.texte);
  if (!HOTE) return message("Journal indisponible", "La liaison avec " + V.hote + " est coupée : réessayez une fois reconnecté.");
  journalDemande = true;
  envoie(HOTE, { t: "journal" });
  clearTimeout(journalGarde);
  journalGarde = setTimeout(function () {
    if (!journalDemande) return;
    journalDemande = false;
    message("Journal indisponible", V ? V.hote + " n'a pas répondu (son appli n'est peut-être pas à jour)." : "");
  }, 8000);
}

/* ======================================================================
   Vue commune : affichage de la dernière vue reçue (hôte comme invité)
   ====================================================================== */
var V = null;               // dernière vue
var B = null;               // plateau décodé
var RACK = [];              // chevalet affiché (copie locale, réordonnable)
var pending = [], sel = null, xchMode = false, xchSet = {}, attente = false;
var maisonLocale = [];
// pour oublierMot : un mot retiré de « mes mots » reste valable s'il compte encore dans la partie en cours
function motEnJeu(w) {
  if (G && G.phase === "jeu" && (G.maison || []).indexOf(w) >= 0) return true;
  return !!(ROLE === "invite" && V && V.phase === "jeu" && (V.maison || []).concat(V.perso || []).indexOf(w) >= 0);
}
var finVue = null, voteVu = null;
var debutTour = Date.now(), annonceVue = null, filme = false, minuteurAnnonce = null;
var surveillance = false;
var DELAI_RELANCE = 3 * 60 * 1000;
setInterval(function () {
  var lent = V && V.phase === "jeu" && V.tour === V.moi && !V.vote && !attente && Date.now() - debutTour > DELAI_RELANCE;
  $("relance").style.display = lent ? "" : "none";
}, 2000);
// Vibration par l'appli (navigator.vibrate ne marche pas sur iPhone) : motif = durées en ms, vibre / pause / vibre…
function vibre(motif) { R.vibrer({ motif: motif }).catch(function () {}); }

var secousseVue = null;
// Une secousse reprend toutes les 20 s jusqu'à la fin du coup du joueur visé (pas pendant un vote).
// On peut l'arrêter en donnant PRIX_CALME points à celui qui l'a envoyée (si l'hôte le connaît : champ calme).
var REPRISE_SECOUSSE = 20000, reprise = null;   // reprise = { id, n, k, minuterie }
function tremble() {
  boardEl.classList.remove("secoue");
  void boardEl.offsetWidth;            // relance l'animation si elle tournait déjà
  boardEl.classList.add("secoue");
  setTimeout(function () { boardEl.classList.remove("secoue"); }, 2100);
  vibre([500, 100, 500, 100, 800]);
}
function secousseEnCours() {
  return reprise && V && V.id === reprise.id && V.n === reprise.n && V.phase === "jeu" && V.tour === V.moi &&
    !(V.secousse && V.secousse.k === reprise.k && V.secousse.calme);
}
function arreteSecousse() {
  if (reprise) clearInterval(reprise.minuterie);
  reprise = null;
  majCalme();
}
function peutCalmer() {
  return !!(secousseEnCours() && V.secousse && V.secousse.k === reprise.k && V.secousse.calme === false &&
    V.joueurs[V.moi].score >= PRIX_CALME);
}
function majCalme() {
  var c = $("calmer");
  c.style.display = peutCalmer() ? "" : "none";
  if (V && V.secousse && V.joueurs[V.secousse.de])
    c.textContent = "arrêter la secousse (donner " + PRIX_CALME + " pts à " + V.joueurs[V.secousse.de].nom + ")";
}
function subitSecousse(nom) {
  arreteSecousse();
  montreAnnonce("📳 " + nom + " secoue ton plateau !");
  tremble();                           // après l'annonce : sa petite vibration remplacerait celle-ci
  reprise = { id: V.id, n: V.n, k: V.secousse.k, minuterie: setInterval(function () {
    if (!secousseEnCours()) return arreteSecousse();
    if (!V.vote) tremble();
  }, REPRISE_SECOUSSE) };
  majCalme();
}
function peutSecouer() {
  return V && V.phase === "jeu" && !V.vote && V.tour !== V.moi && V.joueurs[V.tour].present &&
    !V.dejaSecoue && V.joueurs[V.moi].score >= COUT_SECOUSSE;
}

function montreAnnonce(t) {
  var a = $("annonce");
  a.textContent = t; a.style.display = "";
  vibre([80, 60, 80]);
  clearTimeout(minuteurAnnonce);
  minuteurAnnonce = setTimeout(function () { a.style.display = "none"; }, 8000);
}

/* Nouveau chevalet reçu : on garde à leur place les lettres qu'on avait rangées, et les nouvelles
   lettres prennent les cases libres. */
function fusionneChevalet(local, recu) {
  if (local.length !== RACK_SIZE) return recu.slice();
  var reste = recu.filter(Boolean), out = [];
  for (var i = 0; i < RACK_SIZE; i++) {
    var k = local[i] ? reste.indexOf(local[i]) : -1;
    if (k >= 0) { out.push(local[i]); reste.splice(k, 1); } else out.push(null);
  }
  for (var j = 0; j < RACK_SIZE && reste.length; j++) if (!out[j]) out[j] = reste.shift();
  return out;
}
function caseLibre(idx) {          // case du chevalet où ranger une lettre reprise du plateau
  if (!RACK[idx]) return idx;
  for (var i = 0; i < RACK_SIZE; i++) if (!RACK[i] && !pending.some(function (p) { return p.idx === i; })) return i;
  for (var j = 0; j < RACK_SIZE; j++) if (!RACK[j]) return j;
  return idx;
}
function memesLettres(a, b) {
  var x = a.filter(Boolean).sort().join(""), y = b.filter(Boolean).sort().join("");
  return x === y;
}

var notifDemandee = false;
function demandeNotifications() {   // autorisation demandée une fois par lancement, au début d'une partie à plusieurs
  if (notifDemandee) return;
  notifDemandee = true;
  R.autoriserNotifications().catch(function () {});
}

function seulEnTete(v) {           // ce téléphone est celui du gagnant (pas d'égalité)
  return v.joueurs.every(function (j, i) { return i === v.moi || j.score < v.joueurs[v.moi].score; });
}
function recoitVue(v) {
  // hôte : le natif ne voit pas sa propre vue ; {} = plus rien à signaler (retire la notification et ses rappels)
  R.notifier(v.alerte || {}).catch(function () {});
  var ancien = V;
  V = v;
  B = decodePlateau(v.plateau);
  if (ROLE === "invite") {
    // on n'ajoute (et ne retirera) que les mots votés absents de notre dictionnaire
    // (avec les mots que l'hôte a ajoutés pour de bon à son dictionnaire : c'est lui qui vérifie les coups)
    // seulement pendant une partie : après, un mot retiré de « mes mots » ne doit pas revenir au message suivant
    var valables = v.phase === "jeu" ? v.maison.concat(v.perso || []) : [];
    maisonLocale = maisonLocale.filter(function (w) { if (valables.indexOf(w) >= 0) return true; retireMot(w); return false; });
    valables.forEach(function (w) { if (!isWord(TRIE, w)) { ajouteMot(w); maisonLocale.push(w); } });
  }
  var nouveauTour = !ancien || ancien.n !== v.n || ancien.id !== v.id;
  if (nouveauTour) {
    pending = []; sel = null; xchMode = false; xchSet = {}; attente = false;
    RACK = fusionneChevalet(RACK, v.chevalet);
  } else {
    // même tour (arrivée, départ, vote) : on garde les lettres posées en cours
    var dispo = RACK.slice();
    pending.forEach(function (p) { dispo[p.idx] = p.blank ? "?" : p.L; });
    if (!memesLettres(dispo, v.chevalet)) { pending = []; RACK = v.chevalet.slice(); }
  }
  if (!v.vote) attente = false;

  if (v.phase === "salon") return afficheSalon();
  if (!surveillance) {
    surveillance = true;
    R.surveillerCaptures({ oui: true }).then(function (r) { if (r && r.film) { filme = true; rendu(); } }).catch(function () {});
  }
  montre("eJeu");
  rendu();
  // effets : pas à la toute première vue reçue (arrivée, reprise)
  if (ancien && ancien.id === v.id && ancien.n !== v.n && (v.dernier || []).length === RACK_SIZE && v.phase === "jeu")
    Effets.joue("sept", $("playarea"));
  if (ancien && v.phase === "fin" && ancien.phase !== "fin" && seulEnTete(v)) Effets.joue("victoire", document.querySelector("#ovMsg .card"));
  if (monTour() && pending.length) apercu();   // ex. après un vote retiré ou refusé : on remontre le mot posé

  if (v.tour === v.moi && v.phase === "jeu" && (nouveauTour || (ancien && ancien.tour !== v.tour))) {
    vibre([150]);
    debutTour = Date.now();
  }
  if (v.vote) debutTour = Date.now();      // le temps d'un vote ne compte pas
  // annonce (capture d'écran…) : affichée sur tous les téléphones
  // (pas à la toute première vue reçue, pour ne pas ressortir une vieille annonce en arrivant)
  if (v.annonce && (!annonceVue || annonceVue.id !== v.id || annonceVue.k !== v.annonce.k)) {
    if (ancien) montreAnnonce(v.annonce.msg);
    annonceVue = { id: v.id, k: v.annonce.k };
  }
  // secousse : seul le joueur visé la subit (pas à la toute première vue reçue), jusqu'à la fin de son coup
  if (reprise && !secousseEnCours()) arreteSecousse();
  if (v.secousse && secousseVue !== v.id + ":" + v.secousse.k) {
    if (ancien && v.secousse.vers === v.moi) subitSecousse(v.joueurs[v.secousse.de].nom);
    secousseVue = v.id + ":" + v.secousse.k;
  }
  // vote : demandé aux autres joueurs présents
  var cleVote = v.vote ? v.id + ":" + (v.vote.k !== undefined ? v.vote.k : v.n + ":" + v.vote.mots.join(",")) : null;
  if (v.vote && v.vote.votants.indexOf(v.moi) >= 0 && v.vote.oui[v.moi] === undefined && voteVu !== cleVote) {
    voteVu = cleVote;
    demandeVote(v);
  }
  if (!v.vote) fermeOv("ovVote");
  if (v.phase === "fin" && finVue !== v.id + ":" + v.n) {
    finVue = v.id + ":" + v.n;
    message("Partie terminée", v.fin);
    proposerMots(v.maison);     // chacun choisit les mots à garder dans le dictionnaire de son téléphone
  }
}

function afficheSalon() {
  if (ROLE === "hote") {
    montre("eSalon");
    $("salonNom").textContent = NOM;
    var z = $("salonJoueurs"); z.innerHTML = "";
    V.joueurs.forEach(function (j, i) {
      var d = document.createElement("div");
      d.className = "ligne";
      d.innerHTML = '<span></span><span class="d"></span>';
      d.firstChild.textContent = j.nom;
      d.lastChild.textContent = i === 0 ? "vous (hôte)" : "relié";
      z.appendChild(d);
    });
    var n = V.joueurs.length;
    $("btCommencer").disabled = n < 2;
    $("btCommencer").textContent = n < 2 ? "En attente des autres joueurs…" : "Commencer à " + n;
  } else {
    montre("eInvite");
    $("inviteTitre").textContent = "Table de " + V.hote;
    $("inviteAide").innerHTML = '<span class="attente"></span>en attente que ' + echappe(V.hote) + " lance la partie";
    var l = $("inviteListe"); l.innerHTML = "";
    V.joueurs.forEach(function (j, i) {
      var d = document.createElement("div");
      d.className = "ligne";
      d.innerHTML = '<span></span><span class="d"></span>';
      d.firstChild.textContent = j.nom;
      d.lastChild.textContent = i === 0 ? "hôte" : i === V.moi ? "vous" : "";
      l.appendChild(d);
    });
  }
}

/* ---------- plateau et chevalet ---------- */
var boardEl = $("board"), cells = [];
function construitPlateau() {
  boardEl.innerHTML = ""; cells = [];
  boardEl.style.setProperty("--n", SIZE);
  boardEl.className = "s" + SIZE;
  for (var r = 0; r < SIZE; r++) {
    cells.push([]);
    for (var c = 0; c < SIZE; c++) {
      var d = document.createElement("div");
      d.className = "cell"; d.dataset.r = r; d.dataset.c = c;
      var p = PREM[r][c];
      if (p === "d") d.className += " dl"; else if (p === "t") d.className += " tl";
      else if (p === "D") d.className += " dw"; else if (p === "T") d.className += " tw";
      else if (p === "*") d.className += " mid";
      var lab = { d: "LD", t: "LT", D: "MD", T: "MT", "*": "★" }[p];
      if (lab) { var s = document.createElement("span"); s.className = "pm"; s.textContent = lab; d.appendChild(s); }
      boardEl.appendChild(d); cells[r].push(d);
    }
  }
}
function tuile(L, blank, cls) {
  var t = document.createElement("div");
  t.className = "tile" + (blank ? " blank" : "") + (cls ? " " + cls : "");
  t.appendChild(document.createTextNode(L));
  if (!blank) { var v = document.createElement("span"); v.className = "v"; v.textContent = VAL[L]; t.appendChild(v); }
  return t;
}
function monTour() { return V && V.phase === "jeu" && V.tour === V.moi && !V.vote && !attente; }

function rendu() {
  if (!V || !B) return;
  for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) {
    var d = cells[r][c], old = d.querySelector(".tile");
    if (old) old.remove();
    d.classList.remove("lastmove");
    var t = B[r][c];
    d.classList.toggle("taken", !!t); d.classList.toggle("filled", !!t);
    if (t) d.appendChild(tuile(t.L, t.blank));
  }
  pending.forEach(function (p) {
    cells[p.r][p.c].appendChild(tuile(p.L, p.blank, "pending"));
    cells[p.r][p.c].classList.add("taken"); cells[p.r][p.c].classList.add("filled");
  });
  (V.dernier || []).forEach(function (x) { cells[x[0]][x[1]].classList.add("lastmove"); });
  boardEl.classList.toggle("picking", sel !== null);

  var rr = $("rackrow"); rr.innerHTML = "";
  for (var k = 0; k < RACK_SIZE; k++) {
    var sl = document.createElement("div"); sl.className = "slot"; sl.dataset.idx = k;
    var L = RACK[k];
    if (L && V.phase !== "fin" && !filme) {
      sl.appendChild(tuile(L === "?" ? " " : L, L === "?"));
      if (sel === k) sl.className += " sel";
      if (xchSet[k]) sl.className += " xch";
    }
    rr.appendChild(sl);
  }

  var z = $("joueurs"); z.innerHTML = "";
  z.style.setProperty("--nj", V.joueurs.length);
  V.joueurs.forEach(function (j, i) {
    var d = document.createElement("div");
    d.className = "jr" + (i === V.tour && V.phase === "jeu" ? " actif" : "") + (i === V.moi ? " moi" : "") + (j.present ? "" : " absent");
    d.innerHTML = '<div class="n"></div><div class="s"></div>';
    d.firstChild.textContent = j.nom; d.lastChild.textContent = j.score;
    z.appendChild(d);
  });

  var nx = Object.keys(xchSet).length, pb = $("play");
  pb.textContent = xchMode ? "Échanger " + nx + " lettre" + (nx > 1 ? "s" : "") : "Jouer le mot";
  pb.classList.toggle("xch", xchMode);
  pb.disabled = !monTour() || attente || (xchMode ? !nx : !pending.length);
  rr.classList.toggle("xchmode", xchMode);
  $("exch").textContent = xchMode ? "annuler l'échange" : "échanger";
  ["skip", "exch"].forEach(function (id) { $(id).style.visibility = monTour() ? "" : "hidden"; });
  $("bag").textContent = V.pioche + " tuile" + (V.pioche > 1 ? "s" : "") + " dans la pioche";
  $("info").textContent = V.info || "";

  if (filme) dit("chevalet caché : l'écran est filmé ou recopié");
  else if (V.phase === "fin") dit("partie terminée");
  else if (V.vote) dit(V.vote.de === V.moi ? "vote des autres joueurs en cours…" : "vote en cours : " + V.vote.mots.join(", "));
  else if (attente) dit("coup envoyé…");
  else if (monTour()) { if (!pending.length && sel === null && !xchMode) dit("<b>À vous de jouer</b>"); }
  else dit("au tour de <b>" + echappe(V.joueurs[V.tour].nom) + "</b>");

  // L'hôte peut passer le tour d'un joueur absent, pour ne pas bloquer la table.
  var pa = $("passerAbsent");
  var absent = V.phase === "jeu" && !V.joueurs[V.tour].present;
  pa.style.display = ROLE === "hote" && absent ? "" : "none";
  if (absent) pa.textContent = "passer le tour de " + V.joueurs[V.tour].nom;
  $("nouvelle").style.display = ROLE === "hote" && V.phase === "fin" ? "" : "none";
  $("retirerVote").style.display = V.vote && V.vote.de === V.moi ? "" : "none";
  // troc : seulement si l'hôte le connaît (champ dejaTroque présent dans la vue)
  $("troc").style.display = monTour() && V.dejaTroque === false ? "" : "none";
  majCalme();
  var se = $("secouer");
  se.style.display = peutSecouer() ? "" : "none";
  if (V.phase === "jeu") se.textContent = "secouer " + V.joueurs[V.tour].nom + " (vous coûte " + COUT_SECOUSSE + " pts)";
}
function dit(html) { $("status").innerHTML = html; }
function echappe(s) { var d = document.createElement("div"); d.textContent = s; return d.innerHTML; }
function alerte(t) { $("alerte").textContent = t; }
function direErreur(t) { attente = false; rendu(); dit(echappe(t)); }

function apercu() {
  if (!pending.length) { if (monTour()) dit("<b>À vous de jouer</b>"); else if (V) rendu(); return; }
  var v = validatePlacement(B, pending.map(function (p) { return { r: p.r, c: p.c, L: p.L, blank: p.blank }; }), TRIE);
  if (v.ok) dit(v.words.join(" · ") + " — <b>" + v.score + "</b> points");
  else dit(echappe(v.msg));
}
function pose(idx, r, c) {
  if (B[r][c]) return;
  for (var i = 0; i < pending.length; i++) if (pending[i].r === r && pending[i].c === c) return;
  var L = RACK[idx];
  if (!L) return;
  if (L === "?") {
    return demandeJoker(function (ch) {
      RACK[idx] = null; pending.push({ r: r, c: c, L: ch, blank: true, idx: idx });
      sel = null; rendu(); apercu();
    });
  }
  RACK[idx] = null; pending.push({ r: r, c: c, L: L, blank: false, idx: idx });
  sel = null; rendu(); apercu();
}
function reprend(r, c) {
  for (var i = 0; i < pending.length; i++) if (pending[i].r === r && pending[i].c === c) {
    var p = pending.splice(i, 1)[0];
    RACK[caseLibre(p.idx)] = p.blank ? "?" : p.L;
    rendu(); apercu(); return;
  }
}
function retireTout() {
  while (pending.length) reprend(pending[0].r, pending[0].c);
  sel = null; rendu(); apercu();
}

/* ---------- actions du joueur : chez l'hôte on les traite sur place, sinon on les envoie ---------- */
function agit(m) {
  m.n = V.n;
  if (ROLE === "hote") return hoteAction(V.moi, m);
  if (!HOTE) return dit("pas de liaison avec l'hôte, patientez…");
  envoie(HOTE, m);
}
function jouer() {
  if (!monTour() || !pending.length) return;
  var placed = pending.map(function (p) { return { r: p.r, c: p.c, L: p.L, blank: p.blank }; });
  var v = validatePlacement(B, placed, TRIE);
  if (!v.ok && !(v.bad && v.bad.length)) return dit(echappe(v.msg));
  attente = true;
  if (!v.ok) dit("mot hors dictionnaire : les autres joueurs votent…");
  rendu();
  agit({ t: "coup", pose: placed.map(function (p) { return { r: p.r, c: p.c, L: p.L, b: p.blank ? 1 : 0 }; }) });
}
// « passer » et « échanger » demandent une confirmation dans une fenêtre ; si le tour a changé entre-temps, rien.
function passer() {
  if (!monTour() || attente) return;
  var n0 = V.n, suivant = V.joueurs[(V.tour + 1) % V.joueurs.length];
  confirme("Passer votre tour ?", (pending.length ? "Les lettres posées reviennent sur votre chevalet. " : "") +
    "Vous ne marquez aucun point" + (suivant ? " et c'est au tour " + (/^[aeiouyhâéèêîôûAEIOUYHÂÉÈÊÎÔÛ]/.test(suivant.nom) ? "d'" : "de ") + suivant.nom : "") + ".", "Passer", function () {
      if (!monTour() || attente || V.n !== n0) return;
      retireTout(); attente = true; rendu();
      agit({ t: "passe" });
    });
}
function echanger() {   // le lien : entrer dans le mode échange, ou en sortir
  if (!monTour()) return;
  if (xchMode) { xchMode = false; xchSet = {}; rendu(); return apercu(); }
  if (V.pioche < RACK_SIZE) return message("Échange impossible", "Il reste moins de sept tuiles dans la pioche.");
  retireTout(); xchMode = true; xchSet = {}; rendu();
  dit("<b>Touchez les lettres à échanger</b>, puis « Échanger »");
}
function confirmeEchange() {   // le grand bouton, en mode échange
  var idx = Object.keys(xchSet).map(Number).filter(function (i) { return RACK[i]; });
  if (!monTour() || attente || !idx.length) return;
  var n0 = V.n, ls = idx.map(function (i) { return RACK[i] === "?" ? "joker" : RACK[i]; });
  confirme("Échanger " + ls.join(", ") + " ?", (idx.length > 1 ? "Ces lettres retournent" : "Cette lettre retourne") +
    " dans la pioche, vous en tirez autant et vous passez votre tour.", "Échanger", function () {
      if (!monTour() || attente || V.n !== n0 || !xchMode) return;
      var lettres = Object.keys(xchSet).map(Number).filter(function (i) { return RACK[i]; }).map(function (i) { return RACK[i]; });
      xchMode = false; xchSet = {};
      if (!lettres.length) { rendu(); return apercu(); }
      attente = true; rendu();
      agit({ t: "echange", lettres: lettres });
    });
}

function troquer() {
  if (!monTour() || V.dejaTroque !== false) return;
  var adv = [];
  V.joueurs.forEach(function (j, i) { if (i !== V.moi) adv.push(i); });
  if (adv.length === 1) return confirmeTroc(adv[0]);
  var z = $("trocNoms"); z.innerHTML = "";
  adv.forEach(function (i) {
    var a = document.createElement("a"); a.className = "lnk";
    a.textContent = V.joueurs[i].nom + (V.joueurs[i].present ? "" : " (absent)");
    a.onclick = function () { fermeOv("ovTroc"); confirmeTroc(i); };
    z.appendChild(a);
  });
  ouvreOv("ovTroc");
}
function confirmeTroc(i) {
  var nom = V.joueurs[i].nom;
  confirme("Prendre les lettres de " + nom + " ?", "Vous prenez toutes ses lettres et " + nom +
    " prend toutes les vôtres. Ça ne coûte pas de points, mais vous passez votre tour. Une seule fois par partie.",
    "échanger et passer", function () {
      if (!monTour() || V.dejaTroque !== false) return;
      retireTout(); attente = true; rendu();
      agit({ t: "troc", a: i });
    });
}

function brancheJeu() {
  $("rackrow").addEventListener("click", function (e) {
    if (!V || V.phase !== "jeu") return;
    var sl = e.target.closest ? e.target.closest(".slot") : null;
    if (!sl) return;
    var idx = +sl.dataset.idx;
    if (xchMode) { if (RACK[idx]) { if (xchSet[idx]) delete xchSet[idx]; else xchSet[idx] = 1; } return rendu(); }
    // Rangement du chevalet, à tout moment : une lettre choisie puis une autre case = elles échangent leur place.
    if (sel !== null && sel !== idx) {
      var t = RACK[idx]; RACK[idx] = RACK[sel]; RACK[sel] = t;
      pending.forEach(function (p) { if (p.idx === idx) p.idx = sel; else if (p.idx === sel) p.idx = idx; });
      sel = null; rendu(); return apercu();
    }
    if (!RACK[idx]) return;
    sel = sel === idx ? null : idx;
    rendu();
    if (sel === null) apercu();
    else dit(monTour() ? "touchez une case du plateau, ou une autre case du chevalet pour ranger" : "touchez une autre case du chevalet pour ranger la lettre");
  });
  boardEl.addEventListener("click", function (e) {
    if (!monTour()) return;
    var cl = e.target.closest ? e.target.closest(".cell") : null;
    if (!cl) return;
    var r = +cl.dataset.r, c = +cl.dataset.c;
    for (var i = 0; i < pending.length; i++) if (pending[i].r === r && pending[i].c === c) return reprend(r, c);
    if (B[r][c]) return;
    if (sel === null) return dit("choisissez d'abord une lettre");
    pose(sel, r, c);
  });
  $("play").onclick = function () { if (xchMode) confirmeEchange(); else jouer(); };
  $("recall").onclick = retireTout;
  $("mix").onclick = function () {
    // on mélange les lettres restantes entre leurs cases (les cases des lettres posées restent vides)
    var cases = [], l = [];
    for (var i = 0; i < RACK_SIZE; i++) if (RACK[i]) { cases.push(i); l.push(RACK[i]); }
    shuffle(l);
    cases.forEach(function (k, j) { RACK[k] = l[j]; });
    sel = null; xchSet = {}; rendu();
  };
  $("skip").onclick = passer;
  $("exch").onclick = echanger;
  $("troc").onclick = troquer;
  $("passerAbsent").onclick = function () { if (ROLE === "hote") hoteAction(G.tour, { t: "passe", n: G.n }); };
  $("nouvelle").onclick = function () { if (ROLE === "hote") hoteNouvellePartie(); };
  $("mesMots").onclick = ouvrirMesMots;
  $("journal").onclick = ouvreJournal;
  $("retirerVote").onclick = function () { if (V && V.vote && V.vote.de === V.moi) agit({ t: "retire" }); };
  $("secouer").onclick = function () {
    if (!peutSecouer()) return;
    var nom = V.joueurs[V.tour].nom, n0 = V.n;   // si le tour a changé entre-temps : rien
    confirme("Secouer le plateau de " + nom + " ?", "Son plateau tremble et son téléphone vibre. C'est vous qui payez : " +
      COUT_SECOUSSE + " points retirés de votre score (une fois par tour).", "payer et secouer", function () { if (peutSecouer() && V.n === n0) agit({ t: "secoue" }); });
  };
  $("calmer").onclick = function () {
    if (!peutCalmer()) return;
    var nom = V.joueurs[V.secousse.de].nom, k0 = V.secousse.k;   // si une autre secousse arrive entre-temps : rien
    confirme("Arrêter la secousse ?", "Vous donnez " + PRIX_CALME + " points à " + nom + " et votre plateau arrête de trembler pour ce coup.",
      "donner " + PRIX_CALME + " points", function () { if (peutCalmer() && V.secousse.k === k0) agit({ t: "calme" }); });
  };
  $("quitter").onclick = function () {
    var enCours = V && V.phase === "jeu";
    var texte = ROLE === "hote"
      ? (enCours ? "Les autres seront déconnectés. La partie reste en mémoire : vous pourrez la reprendre depuis l'accueil." : "La table sera fermée.")
      : (enCours ? "Vous pourrez revenir tant que la partie continue (même prénom, même téléphone)." : "");
    confirme("Quitter la partie ?", texte, "quitter", function () { quitte(); });
  };
}

/* ---------- dialogues ---------- */
function ouvreOv(id) { $(id).classList.add("on"); }
function fermeOv(id) { $(id).classList.remove("on"); }
function message(t, b) {
  $("msgT").textContent = t; $("msgB").textContent = b || "";
  $("msgNon").style.display = "none"; $("msgOk").textContent = "fermer"; $("msgOk").classList.remove("fort");
  $("msgOk").onclick = function () { fermeOv("ovMsg"); };
  ouvreOv("ovMsg");
}
function confirme(t, b, oui, siOui) {
  $("msgT").textContent = t; $("msgB").textContent = b || "";
  $("msgNon").style.display = ""; $("msgNon").textContent = "annuler";
  $("msgNon").onclick = function () { fermeOv("ovMsg"); };
  $("msgOk").textContent = oui; $("msgOk").classList.add("fort");
  $("msgOk").onclick = function () { fermeOv("ovMsg"); siOui(); };
  ouvreOv("ovMsg");
}
function demandeVote(v) {
  var plusieurs = v.vote.mots.length > 1;
  $("voteT").textContent = (plusieurs ? "Mots absents du dictionnaire" : "Mot absent du dictionnaire") + " : " + v.vote.mots.join(", ");
  $("voteB").textContent = v.joueurs[v.vote.de].nom + " propose " + (plusieurs ? "ces mots" : "ce mot") +
    ". Acceptez-vous ? Il faut l'accord de tous les joueurs présents ; " + (plusieurs ? "ils resteront valables" : "il restera valable") +
    " jusqu'à la fin de la partie.";
  $("voteOui").onclick = function () { fermeOv("ovVote"); agit({ t: "avis", oui: true, k: v.vote.k }); };
  $("voteNon").onclick = function () { fermeOv("ovVote"); agit({ t: "avis", oui: false, k: v.vote.k }); };
  ouvreOv("ovVote");
}
var jokerCb = null;
function demandeJoker(cb) {
  jokerCb = cb;
  var g = $("letters"); g.innerHTML = "";
  ALPHA.forEach(function (ch) {
    var d = document.createElement("div"); d.textContent = ch;
    d.onclick = function () { fermeOv("ovBlank"); if (jokerCb) jokerCb(ch); jokerCb = null; };
    g.appendChild(d);
  });
  ouvreOv("ovBlank");
}

/* ======================================================================
   Écrans, démarrage, sortie
   ====================================================================== */
function montre(id) {
  ["eAccueil", "eSalon", "eInvite", "eJeu"].forEach(function (e) { $(e).classList.toggle("on", e === id); });
}
function prendNom() {
  NOM = ($("nom").value.trim() || "Joueur").slice(0, 12);
  ecrit("15.nom", NOM);
}
function quitte() {
  var role = ROLE;
  arreteSecousse();
  ROLE = null; HOTE = null; CIBLE = null; V = null; RACK = []; pending = [];
  clearTimeout(relance); clearTimeout(garde); enConnexion = false;
  if (role === "invite") ecrit("15.partie.invite", null);
  if (role === "hote" && G && G.phase !== "jeu") ecrit("15.partie.hote", null);
  if (role === "hote" && G && G.phase === "jeu") {   // quittée exprès : pas de reprise automatique
    try { var q = JSON.parse(lit("15.partie.hote")); q.quitte = true; ecrit("15.partie.hote", JSON.stringify(q)); } catch (e) {}
  }
  maisonLocale.forEach(retireMot); maisonLocale = [];
  if (G) (G.maison || []).forEach(retireMot);
  G = null;
  R.ecranAllume({ oui: false }).catch(function () {});
  if (surveillance) { surveillance = false; filme = false; R.surveillerCaptures({ oui: false }).catch(function () {}); }
  R.arreter().catch(function () {});
  accueil();
}

function partieHoteGardee() {
  try {
    var g = JSON.parse(lit("15.partie.hote"));
    if (g && g.phase === "jeu" && Date.now() - g.t < 7 * 24 * 3600e3) return g;
  } catch (e) {}
  return null;
}
function accueil() {
  montre("eAccueil");
  var g = partieHoteGardee(), b = $("btReprendre");
  b.style.display = g ? "" : "none";
  if (g) b.textContent = "Reprendre la partie avec " + g.joueurs.slice(1).map(function (j) { return j.nom; }).join(", ");
  $("aideAccueil").textContent = g ? "Une partie que vous hébergiez n'est pas finie : les autres pourront la retrouver en touchant « Rejoindre »." : "";
}

function evenements() {
  R.addListener("relie", function (e) { if (ROLE === "hote") hoteRelie(e.id); else if (ROLE === "invite") inviteRelie(e.id); });
  R.addListener("coupe", function (e) { if (ROLE === "hote") hoteCoupe(e.id); else if (ROLE === "invite") inviteCoupe(e.id); });
  R.addListener("trouve", function (e) { if (ROLE === "invite") inviteTrouve(e); });
  R.addListener("capture", function (e) {
    if (!V || V.phase === "salon") return;
    if (e.type === "film") { filme = !!e.actif; rendu(); }
    var m = { t: "capture", type: e.type, actif: !!e.actif };
    if (ROLE === "hote") hoteCapture(V.moi, m);
    else if (HOTE) envoie(HOTE, m);
  });
  R.addListener("message", function (e) {
    var m;
    try { m = JSON.parse(e.texte); } catch (x) { return; }
    if (ROLE === "hote") hoteMessage(e.id, m); else if (ROLE === "invite") inviteMessage(e.id, m);
  });
}

function demarre() {
  $("boot").style.display = "none";
  construitPlateau(); brancheJeu();
  $("nom").value = lit("15.nom") || "";
  [].forEach.call(document.querySelectorAll("[data-close]"), function (a) {
    a.onclick = function () { a.closest(".ov").classList.remove("on"); jokerCb = null; };
  });
  if (!R) {
    montre("eAccueil");
    $("btCreer").disabled = $("btRejoindre").disabled = true;
    $("aideAccueil").textContent = "La partie à plusieurs ne marche que dans l'application 15 installée.";
    return;
  }
  evenements();
  $("btCreer").onclick = function () { prendNom(); hoteDemarrer(false); };
  $("btReprendre").onclick = function () { prendNom(); G = partieHoteGardee(); if (G) hoteDemarrer(true); };
  $("btRejoindre").onclick = function () { prendNom(); inviteChercher(null); };
  $("btCommencer").onclick = function () { if (ROLE === "hote") hoteCommencer(); };
  $("salonQuitter").onclick = quitte;
  $("inviteQuitter").onclick = quitte;

  // Un redémarrage de la page laisse parfois une ancienne liaison ouverte côté natif : on repart propre.
  R.arreter().catch(function () {}).then(function () {
    accueil();
    // Hôte dont l'appli a été fermée en pleine partie (moins d'une heure) : on rouvre la table.
    var g = partieHoteGardee();
    if (g && !g.quitte && Date.now() - g.t < 3600e3 && lit("15.nom")) {
      $("nom").value = lit("15.nom"); prendNom(); G = g; return hoteDemarrer(true);
    }
    // Invité dont l'appli a été fermée en pleine partie : on retourne automatiquement à la table.
    try {
      var s = JSON.parse(lit("15.partie.invite"));
      if (s && s.hote && s.phase !== "fin" && Date.now() - s.t < 6 * 3600e3 && lit("15.nom")) {
        NOM = lit("15.nom");
        inviteChercher(s.hote);
      }
    } catch (e) {}
  });
}

chargerLexique(demarre, function (t) { $("boot").textContent = t; });
