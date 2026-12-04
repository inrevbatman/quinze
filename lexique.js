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
  .then(function(txt){TRIE=buildTrie(decodeLex(txt));mesMots().forEach(function(w){if(isWord(TRIE,w))DEJA_DANS_LEX[w]=1;else ajouteMot(w);});ok();})
  .catch(function(){erreur("Dictionnaire illisible.");});
}
/* Mots acceptés d'un commun accord : ajoutés au dictionnaire le temps de la partie. */
function ajouteMot(w){var n=TRIE;for(var i=0;i<w.length;i++)n=n[w[i]]||(n[w[i]]={});n.$=1;}
function retireMot(w){if(mesMots().indexOf(w)>=0)return;var n=trieNode(TRIE,w);if(n)n.$=0;}

/* Mots ajoutés pour de bon au dictionnaire (choisis en fin de partie), gardés sur ce téléphone. */
var CLE_MES_MOTS="15.mesmots", MES_MOTS=null;
var DEJA_DANS_LEX={};  // mots ajoutés qui sont depuis entrés dans lex.dat : ne jamais les retirer
function mesMots(){
  if(MES_MOTS)return MES_MOTS;
  try{var l=JSON.parse(localStorage.getItem(CLE_MES_MOTS));MES_MOTS=Array.isArray(l)?l:[];}catch(e){MES_MOTS=[];}
  return MES_MOTS;
}
function garderMots(liste){
  var m=mesMots();
  liste.forEach(function(w){if(m.indexOf(w)<0)m.push(w);ajouteMot(w);});
  m.sort();ecritMesMots();
}
function ecritMesMots(){try{localStorage.setItem(CLE_MES_MOTS,JSON.stringify(mesMots()));}catch(e){}}
/* Retire un mot de la liste ; il quitte le dictionnaire, sauf s'il vaut encore pour la partie en cours
   (motEnJeu, fourni par la page) ou s'il fait partie de lex.dat. */
function oublierMot(w){
  var m=mesMots(),k=m.indexOf(w);if(k<0)return;
  m.splice(k,1);ecritMesMots();
  if(DEJA_DANS_LEX[w]||(typeof motEnJeu==="function"&&motEnJeu(w)))return;
  retireMot(w);
}
/* Liste « mes mots » : les mots ajoutés au dictionnaire de ce téléphone, avec de quoi les retirer. */
function ouvrirMesMots(){
  var vieux=document.getElementById("ovMesMots");if(vieux)vieux.parentNode.removeChild(vieux);
  var ov=document.createElement("div");ov.className="ov on";ov.id="ovMesMots";
  ov.innerHTML='<div class="card"><h3>Mes mots</h3><p></p><div class="listeMots"></div>'+
    '<div class="cardbtns"><a class="lnk" data-fermer>fermer</a></div></div>';
  var zone=ov.querySelector(".listeMots"), aide=ov.querySelector("p");
  zone.style.cssText="max-height:50vh;overflow-y:auto;margin:0 0 4px";
  function remplis(){
    var m=mesMots();zone.innerHTML="";
    aide.textContent=m.length
      ? "Mots ajoutés au dictionnaire de ce téléphone en fin de partie ("+m.length+")."
      : "Aucun mot ajouté pour l'instant. En fin de partie, le jeu propose de garder les mots acceptés pendant la partie.";
    m.forEach(function(w){
      var l=document.createElement("div");
      l.style.cssText="display:flex;justify-content:space-between;align-items:center;padding:8px 2px;border-bottom:1px solid var(--line)";
      var t=document.createElement("span");t.textContent=w;
      t.style.cssText="font:600 15px/1 Georgia,serif;letter-spacing:1px;color:var(--text)";
      var a=document.createElement("a");a.className="lnk";a.textContent="retirer";
      a.onclick=function(){oublierMot(w);remplis();};
      l.appendChild(t);l.appendChild(a);zone.appendChild(l);
    });
  }
  remplis();
  ov.querySelector("[data-fermer]").onclick=function(){ov.parentNode.removeChild(ov);};
  document.body.appendChild(ov);
}
/* Fin de partie : propose d'ajouter au dictionnaire les mots acceptés pendant la partie.
   Chaque mot se coche d'un toucher ; rien n'est coché d'office. */
function proposerMots(mots){
  var m=mesMots(), choix=[];
  mots=(mots||[]).filter(function(w,i,a){return a.indexOf(w)===i&&m.indexOf(w)<0;});
  if(!mots.length)return;
  var vieux=document.getElementById("ovMots");if(vieux)vieux.parentNode.removeChild(vieux);
  var ov=document.createElement("div");ov.className="ov on";ov.id="ovMots";
  ov.innerHTML='<div class="card"><h3>Ajouter au dictionnaire ?</h3>'+
    '<p>'+(mots.length>1?"Ces mots ont été acceptés":"Ce mot a été accepté")+' pendant la partie. '+
    (mots.length>1?'Touchez ceux à garder pour les prochaines parties.':'Touchez-le pour le garder dans les prochaines parties.')+'</p><div class="choixMots"></div>'+
    '<div class="cardbtns"><a class="lnk" data-non>ne rien ajouter</a>'+
    '<a class="lnk" data-oui style="color:var(--copper);border-bottom-color:var(--copper)">ajouter</a></div></div>';
  var zone=ov.querySelector(".choixMots"), oui=ov.querySelector("[data-oui]");
  zone.style.cssText="display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 6px";
  function majBouton(){oui.textContent=choix.length?"ajouter ("+choix.length+")":"ajouter";oui.style.opacity=choix.length?"1":".45";}
  mots.forEach(function(w){
    var b=document.createElement("span");b.textContent=w;
    b.style.cssText="padding:7px 11px;border-radius:6px;border:1px solid var(--line);font:600 15px/1 Georgia,serif;"+
      "letter-spacing:1px;color:var(--text);background:#12161a;cursor:pointer;user-select:none";
    b.onclick=function(){
      var k=choix.indexOf(w);
      if(k<0)choix.push(w);else choix.splice(k,1);
      var on=k<0;
      b.style.borderColor=on?"var(--copper)":"var(--line)";b.style.background=on?"#2a2016":"#12161a";
      b.style.color=on?"var(--copper)":"var(--text)";
      majBouton();
    };
    zone.appendChild(b);
  });
  majBouton();
  function ferme(){ov.parentNode&&ov.parentNode.removeChild(ov);}
  ov.querySelector("[data-non]").onclick=ferme;
  oui.onclick=function(){
    if(!choix.length)return;
    garderMots(choix);
    ov.querySelector(".card").innerHTML='<h3>Dictionnaire</h3><p></p>';
    ov.querySelector("p").textContent=(choix.length>1?"Ajoutés : ":"Ajouté : ")+choix.join(", ")+".";
    setTimeout(ferme,1600);ov.onclick=ferme;
  };
  document.body.appendChild(ov);
}
