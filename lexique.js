/* Chargement du dictionnaire (lex.dat), commun au jeu et à la partie à plusieurs. */
var TRIE=null;
function decodeLex(txt){
  var lines=txt.split("\n"), prev="", out=new Array(lines.length), n=0;
  for(var i=0;i<lines.length;i++){
    var l=lines[i]; if(!l) continue;
    var p=l.charCodeAt(0)-48;
    var w=prev.substring(0,p)+l.substring(1);
    out[n++]=w; prev=w;
  }
  out.length=n; return out;
}
/* Charge le dictionnaire puis appelle ok() ; erreur(texte) en cas d'échec. */
function chargerLexique(ok,erreur){
  if(typeof DecompressionStream==="undefined"){erreur("Ce navigateur est trop ancien pour ce jeu.");return;}
  fetch("lex.dat")
  .then(function(r){if(!r.ok)throw new Error(r.status);return r.arrayBuffer();})
  .then(function(buf){
    // Certains serveurs (celui de l'application installée) décompressent déjà le fichier :
    // on ne décompresse que si les octets commencent par la signature gzip (1F 8B).
    var o=new Uint8Array(buf,0,Math.min(2,buf.byteLength));
    if(o[0]!==0x1f||o[1]!==0x8b) return new TextDecoder().decode(buf);
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  })
  .then(function(txt){TRIE=buildTrie(decodeLex(txt));ok();})
  .catch(function(){erreur("Dictionnaire illisible.");});
}
/* Mots acceptés d'un commun accord : ajoutés au dictionnaire le temps de la partie. */
function ajouteMot(w){var n=TRIE;for(var i=0;i<w.length;i++)n=n[w[i]]||(n[w[i]]={});n.$=1;}
function retireMot(w){var n=trieNode(TRIE,w);if(n)n.$=0;}
