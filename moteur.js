/* ---- Moteur de jeu : plateau 15x15, generation de coups, score, IA ---- */
var BOARDS = {
  15:{prem:["T..d...T...d..T", ".D...t...t...D.", "..D...d.d...D..", "d..D...d...D..d", "....D.....D....", ".t...t...t...t.", "..d...d.d...d..", "T..d...*...d..T", "..d...d.d...d..", ".t...t...t...t.", "....D.....D....", "d..D...d...D..d", "..D...d.d...D..", ".D...t...t...D.", "T..d...T...d..T"],
     bag:{"A": 9, "B": 2, "C": 2, "D": 3, "E": 15, "F": 2, "G": 2, "H": 2, "I": 8, "J": 1, "K": 1, "L": 5, "M": 3, "N": 6, "O": 6, "P": 2, "Q": 1, "R": 6, "S": 6, "T": 6, "U": 6, "V": 2, "W": 1, "X": 1, "Y": 1, "Z": 1, "?": 2}},
};
var SIZE, CENTER, PREM, DIST;
function setBoard(n){ n=+n; if(!BOARDS[n])n=15;
  SIZE=n; CENTER=(n-1)/2; PREM=BOARDS[n].prem; DIST=BOARDS[n].bag; return n; }
setBoard(15);

var ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
var VAL = {A:1,B:3,C:3,D:2,E:1,F:4,G:2,H:4,I:1,J:8,K:10,L:1,M:2,N:1,O:1,P:3,Q:8,R:1,S:1,T:1,U:1,V:4,W:10,X:10,Y:10,Z:10};
var BINGO = 50;
var RACK_SIZE = 7;

function emptyBoard() {
  var b = [];
  for (var r = 0; r < SIZE; r++) { b.push([]); for (var c = 0; c < SIZE; c++) b[r].push(null); }
  return b;
}

function makeBag() {
  var bag = [];
  for (var l in DIST) for (var i = 0; i < DIST[l]; i++) bag.push(l);
  return bag;
}

function shuffle(a, rnd) {
  rnd = rnd || Math.random;
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(rnd() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/* ---- Lexique ---- */
/* Fin de mot : n.$ = 1 pour un mot courant, 2 pour un mot rare (« * » à la fin dans lex.dat) :
   les joueurs ont droit aux deux, l'ordinateur ne joue que les mots courants (genMoves(…, courants)). */
function buildTrie(words) {
  var root = {};
  for (var i = 0; i < words.length; i++) {
    var w = words[i], n = root, rare = w.charAt(w.length - 1) === "*";
    if (rare) w = w.slice(0, -1);
    for (var k = 0; k < w.length; k++) {
      var ch = w[k];
      n = n[ch] || (n[ch] = {});
    }
    n.$ = rare ? 2 : 1;
  }
  return root;
}

function trieNode(trie, word) {
  var n = trie;
  for (var i = 0; i < word.length; i++) { n = n[word[i]]; if (!n) return null; }
  return n;
}

function isWord(trie, w) {
  if (w.length < 2) return false;
  var n = trieNode(trie, w);
  return !!(n && n.$);
}

/* ---- Utilitaires plateau ---- */
function transpose(b) {
  var t = [];
  for (var r = 0; r < SIZE; r++) { t.push([]); for (var c = 0; c < SIZE; c++) t[r].push(b[c][r]); }
  return t;
}

function boardEmpty(b) {
  for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (b[r][c]) return false;
  return true;
}

function premAt(r, c) {
  var ch = PREM[r][c];
  return ch === "*" ? "D" : ch;
}

/* Segments de mots contenant au moins une tuile posee. */
function wordSegments(board, placed) {
  var mark = {};
  for (var i = 0; i < placed.length; i++) mark[placed[i].r + "," + placed[i].c] = true;
  var segs = [], seen = {};

  function scan(r, c, dr, dc) {
    var sr = r, sc = c;
    while (sr - dr >= 0 && sc - dc >= 0 && sr - dr < SIZE && sc - dc < SIZE && board[sr - dr][sc - dc]) { sr -= dr; sc -= dc; }
    var cells = [], x = sr, y = sc;
    while (x < SIZE && y < SIZE && board[x][y]) { cells.push([x, y]); x += dr; y += dc; }
    if (cells.length < 2) return;
    var key = dr + ":" + sr + ":" + sc;
    if (seen[key]) return;
    seen[key] = true;
    var touches = false;
    for (var k = 0; k < cells.length; k++) if (mark[cells[k][0] + "," + cells[k][1]]) touches = true;
    if (touches) segs.push(cells);
  }

  for (var j = 0; j < placed.length; j++) {
    scan(placed[j].r, placed[j].c, 0, 1);
    scan(placed[j].r, placed[j].c, 1, 0);
  }
  return segs;
}

/* board doit deja contenir les tuiles posees. */
function scorePlacement(board, placed) {
  var segs = wordSegments(board, placed);
  var mark = {};
  for (var i = 0; i < placed.length; i++) mark[placed[i].r + "," + placed[i].c] = true;
  var total = 0, words = [];
  for (var s = 0; s < segs.length; s++) {
    var cells = segs[s], sum = 0, mult = 1, w = "";
    for (var k = 0; k < cells.length; k++) {
      var r = cells[k][0], c = cells[k][1], t = board[r][c];
      w += t.L;
      var v = t.blank ? 0 : VAL[t.L];
      if (mark[r + "," + c]) {
        var p = premAt(r, c);
        if (p === "d") v *= 2;
        else if (p === "t") v *= 3;
        else if (p === "D") mult *= 2;
        else if (p === "T") mult *= 3;
      }
      sum += v;
    }
    total += sum * mult;
    words.push(w);
  }
  if (placed.length === RACK_SIZE) total += BINGO;
  return { score: total, words: words };
}

/* ---- Validation d'un coup humain ---- */
function validatePlacement(board, placed, trie) {
  if (!placed.length) return { ok: false, msg: "Aucune lettre posée." };
  var rows = {}, cols = {};
  for (var i = 0; i < placed.length; i++) { rows[placed[i].r] = 1; cols[placed[i].c] = 1; }
  var nR = Object.keys(rows).length, nC = Object.keys(cols).length;
  if (nR > 1 && nC > 1) return { ok: false, msg: "Les lettres doivent être alignées." };

  var tmp = [];
  for (var r = 0; r < SIZE; r++) tmp.push(board[r].slice());
  for (var j = 0; j < placed.length; j++) {
    if (tmp[placed[j].r][placed[j].c]) return { ok: false, msg: "Case déjà occupée." };
    tmp[placed[j].r][placed[j].c] = { L: placed[j].L, blank: placed[j].blank };
  }

  // Contiguite sur la ligne de jeu
  var horiz = nR === 1;
  var line = horiz ? placed[0].r : placed[0].c;
  var idx = placed.map(function (p) { return horiz ? p.c : p.r; }).sort(function (a, b) { return a - b; });
  for (var k = idx[0]; k <= idx[idx.length - 1]; k++) {
    var cell = horiz ? tmp[line][k] : tmp[k][line];
    if (!cell) return { ok: false, msg: "Le mot ne peut pas comporter de trou." };
  }

  var first = boardEmpty(board);
  if (first) {
    var onCenter = placed.some(function (p) { return p.r === CENTER && p.c === CENTER; });
    if (!onCenter) return { ok: false, msg: "Le premier mot doit passer par l'étoile centrale." };
    if (placed.length < 2) return { ok: false, msg: "Le premier mot doit faire au moins deux lettres." };
  } else {
    var touch = false;
    for (var m = 0; m < placed.length; m++) {
      var p = placed[m];
      var nb = [[p.r - 1, p.c], [p.r + 1, p.c], [p.r, p.c - 1], [p.r, p.c + 1]];
      for (var n = 0; n < nb.length; n++) {
        var rr = nb[n][0], cc = nb[n][1];
        if (rr >= 0 && rr < SIZE && cc >= 0 && cc < SIZE && board[rr][cc]) touch = true;
      }
    }
    if (!touch) return { ok: false, msg: "Le mot doit toucher une lettre déjà posée." };
  }

  var segs = wordSegments(tmp, placed);
  if (!segs.length) return { ok: false, msg: "Il faut former un mot d'au moins deux lettres." };
  var bad = [];
  for (var s = 0; s < segs.length; s++) {
    var w = segs[s].map(function (x) { return tmp[x[0]][x[1]].L; }).join("");
    if (!isWord(trie, w)) bad.push(w);
  }
  if (bad.length) return { ok: false, bad: bad, msg: (bad.length > 1 ? "Mots refusés : " : "Mot refusé : ") + bad.join(", ") };

  var sc = scorePlacement(tmp, placed);
  return { ok: true, score: sc.score, words: sc.words, board: tmp };
}

/* ---- Generation de coups ---- */
function crossSets(board, trie, courants) {
  var cs = [];
  for (var r = 0; r < SIZE; r++) {
    cs.push([]);
    for (var c = 0; c < SIZE; c++) {
      if (board[r][c]) { cs[r].push(null); continue; }
      var up = "", down = "", i;
      for (i = r - 1; i >= 0 && board[i][c]; i--) up = board[i][c].L + up;
      for (i = r + 1; i < SIZE && board[i][c]; i++) down += board[i][c].L;
      if (!up && !down) { cs[r].push(null); continue; }
      var set = {};
      for (var a = 0; a < 26; a++) {
        var ch = ALPHA[a];
        var w = up + ch + down, nw = trieNode(trie, w);
        if (nw && (courants ? nw.$ === 1 : nw.$)) set[ch] = 1;
      }
      cs[r].push(set);
    }
  }
  return cs;
}

function genHalf(board, rackCount, trie, out, courants) {
  var cs = crossSets(board, trie, courants);
  var empty = boardEmpty(board);

  function isAnchor(r, c) {
    if (board[r][c]) return false;
    if (empty) return r === CENTER && c === CENTER;
    if (r > 0 && board[r - 1][c]) return true;
    if (r < SIZE - 1 && board[r + 1][c]) return true;
    if (c > 0 && board[r][c - 1]) return true;
    if (c < SIZE - 1 && board[r][c + 1]) return true;
    return false;
  }

  for (var r = 0; r < SIZE; r++) {
    for (var c = 0; c < SIZE; c++) {
      if (!isAnchor(r, c)) continue;

      if (c > 0 && board[r][c - 1]) {
        var k = c - 1, pre = "";
        while (k >= 0 && board[r][k]) { pre = board[r][k].L + pre; k--; }
        var node = trieNode(trie, pre);
        if (node) extendRight(r, pre, node, c, [], rackCount, c);
      } else {
        var limit = 0, kk = c - 1;
        while (kk >= 0 && !board[r][kk] && !isAnchor(r, kk)) { limit++; kk--; }
        leftPart(r, "", trie, limit, c, rackCount);
      }
    }
  }

  function leftPart(r, partial, node, limit, anchor, rack) {
    extendRight(r, partial, node, anchor, [], rack, anchor);
    if (limit <= 0) return;
    for (var a = 0; a < 26; a++) {
      var ch = ALPHA[a];
      if (!node[ch]) continue;
      if (rack[ch]) {
        rack[ch]--;
        leftPartPlaced(r, partial + ch, node[ch], limit - 1, anchor, rack, [{ ch: ch, blank: false }]);
        rack[ch]++;
      }
      if (rack["?"]) {
        rack["?"]--;
        leftPartPlaced(r, partial + ch, node[ch], limit - 1, anchor, rack, [{ ch: ch, blank: true }]);
        rack["?"]++;
      }
    }
  }

  /* prefixe partiellement pose a gauche de l'ancre */
  function leftPartPlaced(r, partial, node, limit, anchor, rack, pre) {
    var placed = [];
    for (var i = 0; i < pre.length; i++) {
      placed.push({ r: r, c: anchor - pre.length + i, L: pre[i].ch, blank: pre[i].blank });
    }
    extendRight(r, partial, node, anchor, placed, rack, anchor);
    if (limit <= 0) return;
    for (var a = 0; a < 26; a++) {
      var ch = ALPHA[a];
      if (!node[ch]) continue;
      if (rack[ch]) {
        rack[ch]--;
        leftPartPlaced(r, partial + ch, node[ch], limit - 1, anchor, rack, pre.concat([{ ch: ch, blank: false }]));
        rack[ch]++;
      }
      if (rack["?"]) {
        rack["?"]--;
        leftPartPlaced(r, partial + ch, node[ch], limit - 1, anchor, rack, pre.concat([{ ch: ch, blank: true }]));
        rack["?"]++;
      }
    }
  }

  function extendRight(r, partial, node, c, placed, rack, anchor) {
    if (c >= SIZE || !board[r][c]) {
      if ((courants ? node.$ === 1 : node.$) && partial.length >= 2 && placed.length > 0 && c > anchor) {
        out.push({ placed: placed.slice() });
      }
      if (c >= SIZE) return;
      var allowed = cs[r][c];
      for (var a = 0; a < 26; a++) {
        var ch = ALPHA[a];
        if (!node[ch]) continue;
        if (allowed && !allowed[ch]) continue;
        if (rack[ch]) {
          rack[ch]--;
          placed.push({ r: r, c: c, L: ch, blank: false });
          extendRight(r, partial + ch, node[ch], c + 1, placed, rack, anchor);
          placed.pop();
          rack[ch]++;
        }
        if (rack["?"]) {
          rack["?"]--;
          placed.push({ r: r, c: c, L: ch, blank: true });
          extendRight(r, partial + ch, node[ch], c + 1, placed, rack, anchor);
          placed.pop();
          rack["?"]++;
        }
      }
    } else {
      var L = board[r][c].L;
      if (node[L]) extendRight(r, partial + L, node[L], c + 1, placed, rack, anchor);
    }
  }
}

function rackCounts(rack) {
  var m = {};
  for (var i = 0; i < rack.length; i++) m[rack[i]] = (m[rack[i]] || 0) + 1;
  return m;
}

// courants : seulement des mots courants (ordinateur), mot principal comme mots croisés
function genMoves(board, rack, trie, courants) {
  var raw = [];
  genHalf(board, rackCounts(rack), trie, raw, courants);
  var rawT = [];
  genHalf(transpose(board), rackCounts(rack), trie, rawT, courants);
  for (var i = 0; i < rawT.length; i++) {
    raw.push({ placed: rawT[i].placed.map(function (p) { return { r: p.c, c: p.r, L: p.L, blank: p.blank }; }) });
  }

  var seen = {}, moves = [];
  for (var j = 0; j < raw.length; j++) {
    var pl = raw[j].placed.slice().sort(function (a, b) { return (a.r - b.r) || (a.c - b.c); });
    var key = pl.map(function (p) { return p.r + "," + p.c + p.L + (p.blank ? "*" : ""); }).join("|");
    if (seen[key]) continue;
    seen[key] = true;
    var tmp = [];
    for (var r = 0; r < SIZE; r++) tmp.push(board[r].slice());
    for (var k = 0; k < pl.length; k++) tmp[pl[k].r][pl[k].c] = { L: pl[k].L, blank: pl[k].blank };
    var sc = scorePlacement(tmp, pl);
    moves.push({ placed: pl, score: sc.score, words: sc.words });
  }
  return moves;
}

/* ---- IA ---- */
function leaveValue(leave) {
  var cnt = {}, i;
  for (i = 0; i < leave.length; i++) cnt[leave[i]] = (cnt[leave[i]] || 0) + 1;
  var v = 0, nv = 0, nc = 0;
  for (i = 0; i < leave.length; i++) {
    var l = leave[i];
    if (l === "?") { v += 24; continue; }
    if ("AEIOU".indexOf(l) >= 0) nv++; else nc++;
  }
  if (cnt.S) v += 7 * Math.min(cnt.S, 2);
  if (cnt.E) v += 2;
  for (var l2 in cnt) if (l2 !== "?" && cnt[l2] > 1) v -= 3 * (cnt[l2] - 1);
  var n = leave.length;
  if (n > 0) {
    var ideal = Math.round(n * 0.42);
    v -= 2.5 * Math.abs(nv - ideal);
  }
  if (cnt.Q && !cnt.U) v -= 9;
  var heavy = "JKQWXYZ";
  for (i = 0; i < heavy.length; i++) if (cnt[heavy[i]]) v -= 2.5 * cnt[heavy[i]];
  return v;
}

function removeUsed(rack, placed) {
  var left = rack.slice();
  for (var i = 0; i < placed.length; i++) {
    var want = placed[i].blank ? "?" : placed[i].L;
    var k = left.indexOf(want);
    if (k >= 0) left.splice(k, 1);
  }
  return left;
}

function chooseMove(moves, rack, level, bagLeft, rnd) {
  rnd = rnd || Math.random;
  if (!moves.length) return null;
  if (level === "externe") {
    var pick = null;
    for (var s = 0; s < 3; s++) {
      var cand = moves[Math.floor(rnd() * moves.length)];
      if (!pick || cand.score > pick.score) pick = cand;
    }
    return pick;
  }
  if (level === "interne") {
    var srt = moves.slice().sort(function (a, b) { return b.score - a.score; });
    var top = srt.slice(0, Math.min(5, srt.length));
    return top[Math.floor(rnd() * top.length)];
  }
  var bestM = null, bestV = -1e9;
  for (var j = 0; j < moves.length; j++) {
    var m = moves[j];
    var val = m.score;
    if (bagLeft > 0) val += 0.9 * leaveValue(removeUsed(rack, m.placed));
    else if (m.placed.length === rack.length) val += 12;
    if (val > bestV) { bestV = val; bestM = m; }
  }
  return bestM;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { SIZE:SIZE, PREM:PREM, CENTER:CENTER, VAL:VAL, DIST:DIST, RACK_SIZE:RACK_SIZE, BINGO:BINGO,
    emptyBoard:emptyBoard, makeBag:makeBag, shuffle:shuffle, buildTrie:buildTrie, isWord:isWord,
    boardEmpty:boardEmpty, scorePlacement:scorePlacement, validatePlacement:validatePlacement,
    genMoves:genMoves, chooseMove:chooseMove, removeUsed:removeUsed, leaveValue:leaveValue, transpose:transpose };
}

