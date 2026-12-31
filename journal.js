/* Journal de la partie : la liste des coups joués, mise en texte, montrée dans une fenêtre
   et envoyée par mail (lien mailto: : l'appli de mail du téléphone s'ouvre, message prêt, destinataire à choisir).
   Commun au jeu sur un seul téléphone (jeu.js) et au jeu à plusieurs (appli/partie.js).
   Une entrée du journal :
     { t: "mot", n: joueur, mot, pos, autres: [mots], pts, sept, accord, sc: [scores après le coup] }
     { t: "passe" | "echange" (k lettres) | "troc" (avec), n, sc }
     { t: "secoue" | "calme", n, vers, pts, sc }        (jeu à plusieurs)
     { t: "refus", n, mots: [mots], par }              (mot absent du dictionnaire refusé ; par : qui a refusé)
     { t: "fin", sortant (nom ou null), ajust: [{ n, d }], sc }
   Positions à la façon des jeux de lettres : lignes A à O (de haut en bas), colonnes 1 à 15 ;
   mot horizontal = ligne puis colonne (H4), vertical = colonne puis ligne (4H). Joker en minuscule. */
var Journal = (function () {
  var LIGNES = "ABCDEFGHIJKLMNO";

  function lettre(t) { return t.blank ? t.L.toLowerCase() : t.L; }
  function pl(k, mot) { return k + " " + mot + (Math.abs(k) > 1 ? "s" : ""); }

  // Entrée d'un mot posé : board contient déjà les lettres posées (placed : [{r, c, L, blank}]).
  function mot(board, placed, pts, accord) {
    var horiz;
    if (placed.length > 1) horiz = placed[0].r === placed[1].r;
    else {   // une seule lettre : le mot horizontal s'il existe, sinon le vertical
      var p = placed[0];
      horiz = !!((p.c > 0 && board[p.r][p.c - 1]) || (p.c < SIZE - 1 && board[p.r][p.c + 1]));
    }
    var principal = null, autres = [];
    wordSegments(board, placed).forEach(function (cells) {
      var h = cells[0][0] === cells[1][0];
      var w = cells.map(function (x) { return lettre(board[x[0]][x[1]]); }).join("");
      if (!principal && h === horiz) principal = { w: w, r: cells[0][0], c: cells[0][1] };
      else autres.push(w);
    });
    if (!principal) principal = { w: autres.shift() || "?", r: placed[0].r, c: placed[0].c };
    return { t: "mot", mot: principal.w,
      pos: horiz ? LIGNES[principal.r] + (principal.c + 1) : (principal.c + 1) + LIGNES[principal.r],
      autres: autres, pts: pts, sept: placed.length === RACK_SIZE, accord: !!accord };
  }

  function scores(noms, sc) {
    if (!sc) return "";
    return noms.map(function (n, i) { return n + " " + sc[i]; }).join(" · ");
  }

  function dateHeure(ms) {
    var d = new Date(ms), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() + " à " + d.getHours() + " h " + p(d.getMinutes());
  }

  // Le journal en texte. info : { noms: [noms des joueurs], coups: [entrées], debut: ms, fini, accord: [mots acceptés] }
  function texte(info) {
    var noms = info.noms, out = [], num = 0, dernier = null;
    out.push("Partie de 15" + (info.debut ? " commencée le " + dateHeure(info.debut) : ""));
    out.push("Joueurs : " + noms.join(", "));
    out.push("");
    (info.coups || []).forEach(function (e) {
      var l, sc = e.sc ? "  (" + scores(noms, e.sc) + ")" : "";
      if (e.sc) dernier = e.sc;
      if (e.t === "mot")
        l = (++num) + ". " + e.n + " : " + e.mot + " en " + e.pos +
          (e.autres && e.autres.length ? " (+ " + e.autres.join(", ") + ")" : "") +
          (e.accord ? ", accepté d'un commun accord" : "") +
          " — " + pl(e.pts, "point") + (e.sept ? " dont 50 pour les 7 lettres" : "") + sc;
      else if (e.t === "passe") l = (++num) + ". " + e.n + " passe son tour" + sc;
      else if (e.t === "echange") l = (++num) + ". " + e.n + " échange " + pl(e.k, "lettre") + sc;
      else if (e.t === "troc") l = (++num) + ". " + e.n + " troque son chevalet contre celui de " + e.vers + sc;
      else if (e.t === "secoue") l = "    " + e.n + " paie " + e.pts + " points pour secouer le plateau de " + e.vers + sc;
      else if (e.t === "calme") l = "    " + e.n + " donne " + e.pts + " points à " + e.vers + " pour arrêter la secousse" + sc;
      else if (e.t === "refus") l = "    " + e.n + " propose " + e.mots.join(", ") + " (absent du dictionnaire) : refusé" + (e.par ? " par " + e.par : "");
      else if (e.t === "fin") {
        var aj = (e.ajust || []).filter(function (a) { return a.d; })
          .map(function (a) { return a.n + " " + (a.d > 0 ? "+ " : "− ") + Math.abs(a.d); });
        l = "Fin de la partie : " + (e.sortant ? e.sortant + " a posé sa dernière lettre" : "trop de tours sans mot") +
          (aj.length ? ". Lettres restantes : " + aj.join(", ") : "") + ".";
      }
      if (l) out.push(l);
    });
    if (!num) out.push("Aucun coup joué pour l'instant.");
    out.push("");
    var sc = info.scores || dernier;
    if (sc) {
      out.push((info.fini ? "Score final : " : "Partie en cours : ") + scores(noms, sc) + ".");
      if (info.fini) {
        var max = Math.max.apply(null, sc), tete = noms.filter(function (n, i) { return sc[i] === max; });
        out.push(tete.length > 1 ? "Égalité en tête." : tete[0] + " l'emporte.");
      }
    }
    if (info.accord && info.accord.length) out.push("Mots acceptés d'un commun accord : " + info.accord.join(", ") + ".");
    out.push("");
    out.push("Positions : ligne (A à O, de haut en bas) puis colonne (1 à 15) pour un mot horizontal, " +
      "colonne puis ligne pour un mot vertical. Lettre en minuscule : joker.");
    if (typeof VERSION_15 !== "undefined") out.push("— 15, version " + VERSION_15);
    return out.join("\n");
  }

  function sujet(info) {
    var sc = info.scores;
    if (!sc) for (var i = (info.coups || []).length - 1; i >= 0 && !sc; i--) sc = info.coups[i].sc;
    return "Partie de 15" + (sc ? " : " + info.noms.map(function (n, i) { return n + " " + sc[i]; }).join(", ") : "") +
      (info.fini ? "" : " (en cours)");
  }

  function envoyer(suj, txt) {
    location.href = "mailto:?subject=" + encodeURIComponent(suj) + "&body=" + encodeURIComponent(txt.replace(/\r?\n/g, "\r\n"));
  }

  // Fenêtre du journal (créée à la première ouverture) : texte, « copier », « envoyer par mail ».
  var ov = null;
  function montre(suj, txt) {
    if (!ov) {
      ov = document.createElement("div");
      ov.className = "ov"; ov.id = "ovJournal";
      ov.innerHTML = '<div class="card"><h3>Journal de la partie</h3>' +
        '<pre id="jrTexte" style="max-height:52vh;overflow:auto;white-space:pre-wrap;margin:0;background:#12161a;' +
        'border:1px solid var(--line);border-radius:6px;padding:8px;font:11.5px/1.45 ui-monospace,Menlo,monospace;color:var(--text);' +
        '-webkit-user-select:text;user-select:text"></pre>' +
        '<div class="cardbtns"><a class="lnk" id="jrFermer">fermer</a><a class="lnk" id="jrCopier">copier</a>' +
        '<a class="lnk fort" id="jrMail">envoyer par mail</a></div></div>';
      document.body.appendChild(ov);
      document.getElementById("jrFermer").onclick = function () { ov.classList.remove("on"); };
    }
    var pre = document.getElementById("jrTexte"), cp = document.getElementById("jrCopier");
    pre.textContent = txt; pre.scrollTop = 0;
    cp.textContent = "copier";
    cp.onclick = function () {
      var fait = function () { cp.textContent = "copié"; };
      var choisir = function () {   // repli : le texte sélectionné, à copier à la main
        var r = document.createRange(); r.selectNodeContents(pre);
        var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
        try { if (document.execCommand("copy")) fait(); } catch (e) {}
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(fait, choisir);
      else choisir();
    };
    document.getElementById("jrMail").onclick = function () { envoyer(suj, txt); };
    ov.classList.add("on");
  }

  return { mot: mot, texte: texte, sujet: sujet, envoyer: envoyer, montre: montre };
})();
