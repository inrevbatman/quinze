/* ================= chargement du lexique (lexique.js) ================= */
function boot(){
  chargerLexique(function(){
    document.getElementById("boot").style.display="none";
    document.getElementById("game").style.display="";
    start();
  },function(t){document.getElementById("boot").textContent=t;});
}

/* ================= état ================= */
var S=null, KEY="quinze.v1", OLDKEY="onze.v1";
var accordJustMade=false;
var sel=null, xchMode=false, xchSet={}, busy=false;
var coteFige=null;  // pendant l'effet des 7 lettres : joueur vers qui le plateau reste tourné

function freshState(keep){
  var bag=shuffle(makeBag());
  var st={board:emptyBoard(),bag:bag,racks:[[],[]],scores:[0,0],
    names:keep?keep.names:["Sud","Nord"], wins:keep?keep.wins:[0,0],
    mode:keep?keep.mode:"interne", size:SIZE, turn:0, dead:0, over:false, last:[], house:[], hist:[], journal:[], debut:Date.now()};
  fill(st,0);fill(st,1);
  return st;
}
function fill(st,p){
  var r=st.racks[p];
  while(r.length<RACK_SIZE) r.push(null);
  for(var i=0;i<RACK_SIZE;i++) if(r[i]===null&&st.bag.length) r[i]=st.bag.pop();
}
function rackList(p){return S.racks[p].filter(function(x){return x!==null});}
function isAI(){return S.mode!=="duo";}
// Contre l'ordinateur, l'adversaire porte le nom du téléphone (« iPhone » ou « Android ») ;
// S.names[1] garde le nom choisi pour le mode 2 joueurs.
var NOM_IA=/Android/i.test(navigator.userAgent)?"Android":"iPhone";
function nom(i){return i===1&&isAI()?NOM_IA:S.names[i];}
function snapshot(){
  return JSON.stringify({b:S.board,g:S.bag,r:S.racks,s:S.scores,t:S.turn,d:S.dead,l:S.last,j:S.journal.length});
}
function restore(js){
  var o=JSON.parse(js);
  S.board=o.b;S.bag=o.g;S.racks=o.r;S.scores=o.s;S.turn=o.t;S.dead=o.d;S.last=o.l;S.over=false;
  if(typeof o.j==="number")S.journal.length=Math.min(o.j,S.journal.length);  // les coups annulés sortent du journal
}
// journal de la partie (journal.js) : une entrée par coup, avec les scores après le coup
function note(e,p){
  if(p!==undefined)e.n=nom(p);
  e.sc=S.scores.slice();
  S.journal.push(e);
}
function infoJournal(){
  return {noms:[S.names[0],nom(1)],coups:S.journal,debut:S.debut,fini:S.over,accord:S.house};
}

/* ================= rendu ================= */
var pending=[];
var boardEl=document.getElementById("board");
var cells=[];
function buildBoard(){
  boardEl.innerHTML="";cells=[];
  boardEl.style.setProperty("--n",SIZE);
  boardEl.className="s"+SIZE;
  for(var r=0;r<SIZE;r++){cells.push([]);
    for(var c=0;c<SIZE;c++){
      var d=document.createElement("div");
      d.className="cell";d.dataset.r=r;d.dataset.c=c;
      var p=PREM[r][c];
      if(p==="d")d.className+=" dl";else if(p==="t")d.className+=" tl";
      else if(p==="D")d.className+=" dw";else if(p==="T")d.className+=" tw";
      else if(p==="*")d.className+=" mid";
      var lab={d:"LD",t:"LT",D:"MD",T:"MT","*":"★"}[p];
      if(lab){var s=document.createElement("span");s.className="pm";s.textContent=lab;d.appendChild(s);}
      boardEl.appendChild(d);cells[r].push(d);
    }}
}
function tileEl(L,blank,cls){
  var t=document.createElement("div");
  t.className="tile"+(blank?" blank":"")+(cls?" "+cls:"");
  t.appendChild(document.createTextNode(L));
  if(!blank){var v=document.createElement("span");v.className="v";v.textContent=VAL[L];t.appendChild(v);}
  return t;
}
function render(){
  for(var r=0;r<SIZE;r++)for(var c=0;c<SIZE;c++){
    var d=cells[r][c], old=d.querySelector(".tile");
    if(old)old.remove();
    d.classList.remove("lastmove");
    var t=S.board[r][c];
    d.classList.toggle("taken",!!t);
    if(t)d.appendChild(tileEl(t.L,t.blank));
    d.classList.toggle("filled",!!t);
  }
  for(var i=0;i<pending.length;i++){
    var p=pending[i];
    cells[p.r][p.c].appendChild(tileEl(p.L,p.blank,"pending"));
    cells[p.r][p.c].classList.add("taken");cells[p.r][p.c].classList.add("filled");
  }
  boardEl.classList.toggle("picking",sel!==null);
  for(var j=0;j<S.last.length;j++) cells[S.last[j][0]][S.last[j][1]].classList.add("lastmove");

  var rr=document.getElementById("rackrow");rr.innerHTML="";
  var rack=S.racks[S.turn];
  var showRack=!busy&&!S.over;
  for(var k=0;k<RACK_SIZE;k++){
    var sl=document.createElement("div");sl.className="slot";sl.dataset.idx=k;
    if(rack[k]&&showRack){
      var L=rack[k];
      sl.appendChild(tileEl(L==="?"?" ":L,L==="?"));
      if(sel===k)sl.className+=" sel";
      if(xchSet[k])sl.className+=" xch";
    }
    rr.appendChild(sl);
  }

  document.getElementById("sc0").textContent=S.scores[0];
  document.getElementById("sc1").textContent=S.scores[1];
  document.getElementById("nm0").firstChild.nodeValue=S.names[0];
  document.getElementById("nm1").firstChild.nodeValue=nom(1);
  document.getElementById("w0").textContent=S.wins[0]?"· "+S.wins[0]:"";
  document.getElementById("w1").textContent=S.wins[1]?"· "+S.wins[1]:"";
  document.getElementById("pan0").classList.toggle("active",S.turn===0&&!S.over);
  document.getElementById("pan1").classList.toggle("active",S.turn===1&&!S.over);
  document.getElementById("pan1").classList.toggle("flip",S.mode==="duo");
  document.getElementById("playarea").classList.toggle("flip",S.mode==="duo"&&(coteFige!==null?coteFige:S.turn)===1);
  document.getElementById("bag").textContent=S.bag.length+" tuile"+(S.bag.length>1?"s":"")+" dans la pioche"
    +(storageOK===false?" · reprise automatique indisponible, pensez à télécharger la partie":"");
  var nx=Object.keys(xchSet).length, pb=document.getElementById("play");
  pb.textContent=xchMode?"Échanger "+nx+" lettre"+(nx>1?"s":""):"Jouer le mot";
  pb.classList.toggle("xch",xchMode);
  pb.disabled=busy||(xchMode?nx===0:pending.length===0);
  document.getElementById("rackrow").classList.toggle("xchmode",xchMode);
  boardEl.classList.toggle("armed",sel!==null);
  var ms=document.querySelectorAll(".mode");
  for(var m=0;m<ms.length;m++) ms[m].classList.toggle("on",ms[m].dataset.m===S.mode);
  document.getElementById("exch").textContent=xchMode?"annuler l'échange":"échanger";
  save();
}
function say(html){document.getElementById("status").innerHTML=html;}

/* ================= pose des lettres ================= */
function slotOfPending(i){return pending[i].idx;}
function placeTile(idx,r,c){
  if(S.board[r][c])return;
  for(var i=0;i<pending.length;i++)if(pending[i].r===r&&pending[i].c===c)return;
  var L=S.racks[S.turn][idx];
  if(L===null)return;
  if(L==="?"){
    askBlank(function(ch){
      S.racks[S.turn][idx]=null;
      pending.push({r:r,c:c,L:ch,blank:true,idx:idx});
      sel=null;render();showPending();
    });
    return;
  }
  S.racks[S.turn][idx]=null;
  pending.push({r:r,c:c,L:L,blank:false,idx:idx});
  sel=null;render();showPending();
}
function pullBack(r,c){
  for(var i=0;i<pending.length;i++){
    if(pending[i].r===r&&pending[i].c===c){
      var p=pending.splice(i,1)[0], rack=S.racks[S.turn], k=p.idx;
      if(rack[k]){ // sa case a été reprise (rangement, mélange) : première case libre
        for(var j=0;j<RACK_SIZE;j++)if(!rack[j]&&!pending.some(function(q){return q.idx===j})){k=j;break;}
        if(rack[k])for(j=0;j<RACK_SIZE;j++)if(!rack[j]){k=j;break;}
      }
      rack[k]=p.blank?"?":p.L;
      render();showPending();return true;
    }
  }
  return false;
}
function recallAll(){
  while(pending.length)pullBack(pending[0].r,pending[0].c);
  sel=null;render();say("");
}
function showPending(){
  if(!pending.length){say("");return;}
  var v=validatePlacement(S.board,pending.map(function(p){return{r:p.r,c:p.c,L:p.L,blank:p.blank}}),TRIE);
  if(v.ok) say(v.words.join(" · ")+" — <b>"+v.score+"</b> points");
  else say(v.msg);
}

/* ================= sélection : lettre puis case ================= */
function wire(){
  document.getElementById("rackrow").addEventListener("click",function(e){
    if(busy||S.over)return;
    var sl=e.target.closest?e.target.closest(".slot"):null;
    if(!sl)return;
    var idx=+sl.dataset.idx, rack=S.racks[S.turn];
    if(xchMode){ if(rack[idx]){ if(xchSet[idx])delete xchSet[idx];else xchSet[idx]=1; } render(); return; }
    // rangement : une lettre choisie puis une autre case du chevalet = elles échangent leur place
    if(sel!==null&&sel!==idx){
      var t=rack[idx];rack[idx]=rack[sel];rack[sel]=t;
      for(var i=0;i<pending.length;i++){if(pending[i].idx===idx)pending[i].idx=sel;else if(pending[i].idx===sel)pending[i].idx=idx;}
      sel=null;render();showPending();return;
    }
    if(rack[idx]===null||rack[idx]===undefined)return;
    sel=(sel===idx)?null:idx;
    render();
    if(sel===null)showPending(); else say("touchez une case du plateau, ou une autre case du chevalet pour ranger");
  });
  boardEl.addEventListener("click",function(e){
    if(busy||S.over)return;
    var cl=e.target.closest?e.target.closest(".cell"):null;
    if(!cl)return;
    var r=+cl.dataset.r,c=+cl.dataset.c;
    for(var i=0;i<pending.length;i++)
      if(pending[i].r===r&&pending[i].c===c){pullBack(r,c);return;}
    if(S.board[r][c])return;
    if(sel===null){say("choisissez d'abord une lettre");return;}
    placeTile(sel,r,c);
  });
}

/* ================= tour de jeu ================= */
function applyMove(placed,score){
  for(var i=0;i<placed.length;i++)
    S.board[placed[i].r][placed[i].c]={L:placed[i].L,blank:placed[i].blank};
  S.scores[S.turn]+=score;
  S.last=placed.map(function(p){return[p.r,p.c]});
  S.dead=0;
}
function doPlay(){
  if(!pending.length||busy)return;
  var placed=pending.map(function(p){return{r:p.r,c:p.c,L:p.L,blank:p.blank}});
  var v=validatePlacement(S.board,placed,TRIE);
  if(!v.ok){
    if(v.bad&&v.bad.length){
      askAccord(v.bad,function(){
        for(var i=0;i<v.bad.length;i++){addHouse(v.bad[i]);S.house.push(v.bad[i]);}
        accordJustMade=true;doPlay();
      });
    } else say(v.msg);
    return;
  }
  S.hist.push(snapshot());
  applyMove(placed,v.score);
  note(Journal.mot(S.board,placed,v.score,accordJustMade),S.turn);
  pending=[];
  fill(S,S.turn);
  say(v.words.join(" · ")+(accordJustMade?" (accord)":"")+" — <b>"+v.score+"</b> points");
  accordJustMade=false;
  afterTurn(placed.length===RACK_SIZE);
}
function passTurn(){
  if(busy)return;
  recallAll();
  S.hist.push(snapshot());
  S.dead++;S.last=[];
  note({t:"passe"},S.turn);
  say("tour passé");
  afterTurn();
}
// demandes de confirmation de « passer » et « échanger » : fenêtre bien visible, tournée vers le joueur qui a la main
function confirme(t,b,oui,siOui){
  document.getElementById("confT").textContent=t;
  document.getElementById("confB").textContent=b;
  document.getElementById("confOk").textContent=oui;
  document.getElementById("confCard").classList.toggle("flip",S.mode==="duo"&&S.turn===1);
  var ov=document.getElementById("ovConf"), tour=S.turn;
  document.getElementById("confNon").onclick=function(){ov.classList.remove("on");};
  document.getElementById("confOk").onclick=function(){
    ov.classList.remove("on");
    if(!S.over&&!busy&&S.turn===tour)siOui();
  };
  ov.classList.add("on");
}
function askPass(){
  if(S.over||busy)return;
  confirme("Passer votre tour ?",
    (pending.length?"Les lettres posées reviennent sur votre chevalet. ":"")+"Vous ne marquez aucun point"
      +(S.dead+1>=6?" et la partie s'arrête (six tours sans mot).":" et c'est au tour "+(/^[aeiouyhâéèêîôûAEIOUYHÂÉÈÊÎÔÛ]/.test(nom(1-S.turn))?"d'":"de ")+nom(1-S.turn)+"."),
    "Passer",passTurn);
}
function startExchange(){
  if(S.over||busy)return;
  if(S.bag.length<RACK_SIZE){msg("Échange impossible","Il reste moins de sept tuiles dans la pioche.");return;}
  recallAll();xchMode=true;xchSet={};render();
  say("<b>Touchez les lettres à échanger</b>, puis « Échanger »");
}
function quitExchange(){xchMode=false;xchSet={};render();say("");}
function choixEchange(){return Object.keys(xchSet).map(Number).filter(function(i){return S.racks[S.turn][i];});}
function askExchange(){
  var idx=choixEchange();
  if(!idx.length||S.over||busy)return;
  var ls=idx.map(function(i){var L=S.racks[S.turn][i];return L==="?"?"joker":L;});
  confirme("Échanger "+ls.join(", ")+" ?",
    (idx.length>1?"Ces lettres retournent":"Cette lettre retourne")+" dans la pioche, vous en tirez autant et vous passez votre tour.",
    "Échanger",doExchange);
}
function doExchange(){
  var idx=choixEchange();
  if(!idx.length){quitExchange();return;}
  if(S.bag.length<RACK_SIZE){xchMode=false;xchSet={};render();msg("Échange impossible","Il reste moins de sept tuiles dans la pioche.");return;}
  S.hist.push(snapshot());
  var back=[];
  for(var i=0;i<idx.length;i++){back.push(S.racks[S.turn][idx[i]]);S.racks[S.turn][idx[i]]=null;}
  fill(S,S.turn);
  for(var j=0;j<back.length;j++)S.bag.push(back[j]);
  shuffle(S.bag);
  xchMode=false;xchSet={};S.dead++;S.last=[];
  note({t:"echange",k:idx.length},S.turn);
  say(idx.length+" tuile"+(idx.length>1?"s":"")+" échangée"+(idx.length>1?"s":""));
  afterTurn();
}
function rackEmpty(p){
  for(var i=0;i<RACK_SIZE;i++)if(S.racks[p][i])return false;
  return true;
}
// sept : les 7 lettres viennent d'être posées, l'effet se joue avant de passer la main
function afterTurn(sept){
  sel=null;xchMode=false;xchSet={};
  if(rackEmpty(S.turn)&&!S.bag.length){finish(S.turn);return;}
  if(S.dead>=6){finish(-1);return;}
  var cote=S.turn;
  S.turn=1-S.turn;
  if(!sept){render();suiteTour();return;}
  // le tour est déjà changé et enregistré : seul l'affichage attend
  busy=true;coteFige=cote;render();
  Effets.joue("sept",document.getElementById("playarea"),function(){
    busy=false;coteFige=null;render();suiteTour();
  });
}
function suiteTour(){
  if(isAI()&&S.turn===1) aiTurn();
  else if(S.mode==="duo") passScreen();
}
function finish(outp){
  var rem=[0,0];
  for(var p=0;p<2;p++)for(var i=0;i<RACK_SIZE;i++){
    var L=S.racks[p][i];if(L&&L!=="?")rem[p]+=VAL[L];
  }
  var aj=outp>=0?[rem[1-outp],-rem[1-outp]]:[-rem[0],-rem[1]];
  if(outp===1)aj.reverse();
  S.scores[0]+=aj[0];S.scores[1]+=aj[1];
  S.over=true;
  note({t:"fin",sortant:outp>=0?nom(outp):null,ajust:[{n:nom(0),d:aj[0]},{n:nom(1),d:aj[1]}]});
  var w=S.scores[0]>S.scores[1]?0:(S.scores[1]>S.scores[0]?1:-1);
  if(w>=0)S.wins[w]++;
  render();
  msg("Partie terminée", w<0?"Égalité, "+S.scores[0]+" partout."
    :nom(w)+" l'emporte "+Math.max(S.scores[0],S.scores[1])+" à "+Math.min(S.scores[0],S.scores[1])+".");
  say("partie terminée");
  proposerMots(S.house);
  if(w===0||(w===1&&!isAI()))Effets.joue("victoire",document.querySelector("#ovMsg .card"));
}
function aiTurn(){
  busy=true;render();say("<b>"+nom(1)+"</b> réfléchit…");
  setTimeout(function(){
    var rack=rackList(1);
    var moves=genMoves(S.board,rack,TRIE,true);  // l'ordinateur ne joue que des mots courants
    var mv=chooseMove(moves,rack,S.mode,S.bag.length);
    if(mv){
      applyMove(mv.placed,mv.score);
      var used=mv.placed.map(function(p){return p.blank?"?":p.L});
      for(var i=0;i<used.length;i++){
        for(var k=0;k<RACK_SIZE;k++)if(S.racks[1][k]===used[i]){S.racks[1][k]=null;break;}
      }
      fill(S,1);
      note(Journal.mot(S.board,mv.placed,mv.score,false),1);
      say("<b>"+nom(1)+"</b> : "+mv.words.join(" · ")+" — <b>"+mv.score+"</b> points");
    } else if(S.bag.length>=RACK_SIZE){
      var nx=0;
      for(var j=0;j<3;j++){var b=S.racks[1][j];if(b){S.bag.push(b);S.racks[1][j]=null;nx++;}}
      fill(S,1);shuffle(S.bag);S.dead++;S.last=[];
      note({t:"echange",k:nx},1);
      say("<b>"+nom(1)+"</b> échange des tuiles");
    } else { S.dead++;S.last=[];note({t:"passe"},1);say("<b>"+nom(1)+"</b> passe son tour"); }
    busy=false;
    var t=S.turn;
    if(rackEmpty(1)&&!S.bag.length){finish(1);return;}
    if(S.dead>=6){finish(-1);return;}
    S.turn=0;render();
    if(mv&&mv.placed.length===RACK_SIZE)Effets.joue("sept",document.getElementById("playarea"));
  },60);
}
function passScreen(){
  var el=document.getElementById("pass");
  document.getElementById("passWho").textContent="Au tour de "+S.names[S.turn];
  document.getElementById("passin").classList.toggle("flip",S.turn===1);
  busy=true;render();el.classList.add("on");
  el.onclick=function(){el.classList.remove("on");el.onclick=null;busy=false;render();};
}

/* ================= mots acceptés d'un commun accord ================= */
var addHouse=ajouteMot, dropHouse=retireMot;
function motEnJeu(w){return !!(S&&!S.over&&S.house&&S.house.indexOf(w)>=0);}  // pour oublierMot
function applyHouse(list){
  var cur=S.house||[];
  for(var i=0;i<cur.length;i++)dropHouse(cur[i]);
  S.house=list||[];
  for(var j=0;j<S.house.length;j++)addHouse(S.house[j]);
}
function askAccord(bad,onYes){
  var many=bad.length>1;
  var duo=S.mode==="duo";
  var other=nom(1-S.turn);
  document.getElementById("acT").textContent=
    (many?"Mots absents du dictionnaire":"Mot absent du dictionnaire")+" : "+bad.join(", ");
  document.getElementById("acB").textContent= duo
    ? other+", acceptez-vous "+(many?"ces mots":"ce mot")+" ? En cas d'accord, "+(many?"ils resteront valables":"il restera valable")+" jusqu'à la fin de la partie."
    : "Vous pouvez "+(many?"les accepter":"l'accepter")+" quand même. "+(many?"Ils resteront valables":"Il restera valable")+" jusqu'à la fin de la partie, y compris pour l'ordinateur.";
  document.getElementById("accordCard").classList.toggle("flip",duo&&S.turn===0);
  document.getElementById("ovAccord").classList.add("on");
  document.getElementById("acYes").onclick=function(){
    document.getElementById("ovAccord").classList.remove("on");
    onYes();
  };
  document.getElementById("acNo").onclick=function(){
    document.getElementById("ovAccord").classList.remove("on");
    if(duo){note({t:"refus",mots:bad,par:other},S.turn);save();}
    say(bad.join(", ")+" refusé"+(many?"s":""));
  };
}

/* ================= dialogues ================= */
function msg(t,b){
  document.getElementById("msgT").textContent=t;
  document.getElementById("msgB").textContent=b;
  document.getElementById("ovMsg").classList.add("on");
}
var blankCb=null;
function askBlank(cb){
  blankCb=cb;
  var g=document.getElementById("letters");g.innerHTML="";
  for(var i=0;i<26;i++){
    var d=document.createElement("div");d.textContent="ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i];
    d.onclick=(function(ch){return function(){
      document.getElementById("ovBlank").classList.remove("on");
      if(blankCb)blankCb(ch);blankCb=null;};})(d.textContent);
    g.appendChild(d);
  }
  document.getElementById("ovBlank").classList.add("on");
  g.scrollIntoView({block:"nearest"});
}

/* ================= persistance ================= */
var storageOK=(function(){
  try{localStorage.setItem("__probe","1");localStorage.removeItem("__probe");return true;}
  catch(e){return false;}
})();
function save(){
  try{localStorage.setItem(KEY,JSON.stringify({
    b:S.board,g:S.bag,r:S.racks,s:S.scores,n:S.names,w:S.wins,m:S.mode,t:S.turn,d:S.dead,l:S.last,o:S.over,h:S.house,z:S.size,j:S.journal,jd:S.debut
  }));storageOK=true;}catch(e){storageOK=false;}
}
function load(){
  try{
    var raw=localStorage.getItem(KEY);
    if(!raw)raw=localStorage.getItem(OLDKEY);
    var o=JSON.parse(raw);
    if(!o||!o.b||o.b.length!==SIZE)return null;
    return {board:o.b,bag:o.g,racks:o.r,scores:o.s,names:o.n,wins:o.w,
      mode:(o.m==="duo"?"duo":"interne"),
      size:SIZE,turn:o.t,dead:o.d||0,last:o.l||[],over:!!o.o,house:o.h||[],hist:[],
      journal:Array.isArray(o.j)?o.j:[],debut:o.jd||null};
  }catch(e){return null;}
}
function exportJSON(){
  return JSON.stringify({v:1,b:S.board,g:S.bag,r:S.racks,s:S.scores,n:S.names,w:S.wins,m:S.mode,t:S.turn,d:S.dead,h:S.house||[],z:S.size,j:S.journal,jd:S.debut});
}
function importJSON(txt){
  var o;
  try{o=JSON.parse(txt);}catch(e){return "Ce texte n'est pas une position valide.";}
  var zz=o.z||o.b.length;
  if(zz!==SIZE)return (zz===11||zz===13)
    ? "Cette partie vient d'un plateau "+zz+"×"+zz+", qui n'existe plus."
    : "Position illisible.";
  if(!o||o.v!==1||!Array.isArray(o.b)||!BOARDS[zz]||o.b.length!==zz)return "Position illisible.";
  for(var i=0;i<SIZE;i++)if(!Array.isArray(o.b[i])||o.b[i].length!==SIZE)return "Plateau de taille incorrecte.";
  if(!Array.isArray(o.r)||o.r.length!==2||!Array.isArray(o.s)||o.s.length!==2)return "Données de joueurs manquantes.";
  if(["duo","interne"].indexOf(o.m)<0)return "Mode de jeu inconnu.";
  pending=[];sel=null;xchMode=false;xchSet={};unblock();
  S.board=o.b;S.bag=o.g||[];S.racks=o.r;S.scores=o.s;S.names=o.n||S.names;S.wins=o.w||[0,0];
  S.mode=o.m;S.size=zz;S.turn=o.t||0;S.dead=o.d||0;S.last=[];S.over=false;S.hist=[];
  // une partie importée reprend comme non finie : la ligne de fin sort du journal
  S.journal=(Array.isArray(o.j)?o.j:[]).filter(function(e){return e&&e.t!=="fin";});S.debut=o.jd||null;
  applyHouse(Array.isArray(o.h)?o.h:[]);
  render();say("position chargée");
  return null;
}

/* ================= divers ================= */
function unblock(){
  Effets.arrete();coteFige=null;
  busy=false;
  var pv=document.getElementById("pass");
  pv.classList.remove("on");pv.onclick=null;
}
function doUndo(){
  if(busy)return;
  if(pending.length){recallAll();return;}
  if(!S.hist.length){say("rien à annuler");return;}
  restore(S.hist.pop());
  pending=[];sel=null;xchMode=false;xchSet={};S.over=false;
  if(isAI())S.turn=0;
  render();say("coup annulé");
}
function newGame(){
  var keep={names:S.names,wins:S.wins,mode:S.mode};
  unblock();
  applyHouse([]);
  S=freshState(keep);S.size=SIZE;pending=[];sel=null;xchMode=false;xchSet={};
  render();say("à vous de jouer");
  if(isAI()&&S.turn===1)aiTurn();
}

function start(){
  buildBoard();wire();
  var l=load();
  S=l?l:freshState(null);
  if(!S.hist)S.hist=[];
  if(!S.house)S.house=[];
  if(!S.journal)S.journal=[];
  for(var h=0;h<S.house.length;h++)addHouse(S.house[h]);
  render();
  say(S.over?"partie terminée":"à vous de jouer");

  document.getElementById("play").onclick=function(){if(xchMode)askExchange();else doPlay();};
  document.getElementById("mesmots").onclick=ouvrirMesMots;
  document.getElementById("recall").onclick=recallAll;
  document.getElementById("mix").onclick=function(){
    if(busy)return;
    var r=rackList(S.turn);shuffle(r);
    for(var i=0;i<RACK_SIZE;i++)S.racks[S.turn][i]=r[i]||null;
    sel=null;xchSet={};render();
  };
  document.getElementById("skip").onclick=askPass;
  document.getElementById("exch").onclick=function(){if(xchMode)quitExchange();else startExchange();};
  document.getElementById("newg").onclick=newGame;
  document.getElementById("undo").onclick=doUndo;
  document.getElementById("journal").onclick=function(){
    var i=infoJournal();Journal.montre(Journal.sujet(i),Journal.texte(i));
  };
  document.getElementById("save").onclick=function(){
    document.getElementById("saveInfo").textContent=
      "Partie en cours : "+S.names[0]+" "+S.scores[0]+" – "+S.scores[1]+" "+nom(1)+
      ", "+S.bag.length+" tuiles en pioche.";
    document.getElementById("ovSave").classList.add("on");
  };
  document.getElementById("dlFile").onclick=function(){
    var d=new Date(), p=function(x){return(x<10?"0":"")+x};
    var nom="15-"+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+"-"+p(d.getHours())+p(d.getMinutes())+".json";
    var json=exportJSON();
    var fichier=window.File?new File([json],nom,{type:"application/json"}):null;
    if(fichier&&navigator.canShare&&navigator.canShare({files:[fichier]})){
      navigator.share({files:[fichier],title:"Partie de 15"}).then(function(){
        document.getElementById("ovSave").classList.remove("on");say("partie partagée");
      }).catch(function(){});
      return;
    }
    var url=URL.createObjectURL(new Blob([json],{type:"application/json"}));
    var a=document.createElement("a");
    a.href=url;a.download=nom;a.style.display="none";
    document.body.appendChild(a);a.click();
    setTimeout(function(){URL.revokeObjectURL(url);a.remove();},2000);
    document.getElementById("ovSave").classList.remove("on");
    say("partie téléchargée");
  };
  document.getElementById("loadFile").onclick=function(){
    document.getElementById("fileIn").click();
  };
  document.getElementById("fileIn").onchange=function(){
    var f=this.files&&this.files[0];this.value="";
    if(!f)return;
    var rd=new FileReader();
    rd.onload=function(){
      document.getElementById("ovSave").classList.remove("on");
      var err=importJSON(String(rd.result).trim());
      if(err)msg("Chargement refusé",err);
    };
    rd.onerror=function(){msg("Chargement refusé","Fichier illisible.");};
    rd.readAsText(f);
  };
  var ms=document.querySelectorAll(".mode");
  for(var i=0;i<ms.length;i++)if(ms[i].dataset.m)ms[i].onclick=(function(m){return function(){
    if(S.mode===m||coteFige!==null)return;
    S.mode=m;xchMode=false;xchSet={};render();
    if(isAI()&&S.turn===1)aiTurn();
  };})(ms[i].dataset.m);

  var editing=0;
  document.getElementById("nm0").onclick=function(){editing=0;openName();};
  document.getElementById("nm1").onclick=function(){if(isAI())return;editing=1;openName();};
  function openName(){
    var inp=document.getElementById("nameIn");
    inp.value=S.names[editing];
    document.getElementById("ovName").classList.add("on");
    setTimeout(function(){inp.focus();inp.scrollIntoView({block:"center"});},50);
  }
  document.getElementById("nameOk").onclick=function(){
    var v=document.getElementById("nameIn").value.trim();
    if(v)S.names[editing]=v.substring(0,14);
    document.getElementById("ovName").classList.remove("on");render();
  };
  var cl=document.querySelectorAll("[data-close]");
  for(var k=0;k<cl.length;k++)cl[k].onclick=function(){
    var o=this.closest(".ov");o.classList.remove("on");
    if(o.id==="ovBlank")blankCb=null;
  };
  if(isAI()&&S.turn===1&&!S.over)aiTurn();
}
boot();

/* ================= application installable ================= */
(function(){
  var dl=document.getElementById("dlFile");
  try{
    if(navigator.canShare&&navigator.canShare({files:[new File(["{}"],"15.json",{type:"application/json"})]}))
      dl.textContent="partager";
  }catch(e){}
  // Le mode contre l'ordinateur porte le nom du téléphone : « vs iPhone », ou « vs Android »
  document.getElementById("modeIA").textContent="vs "+NOM_IA;
  var natif=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
  if(natif){
    // Appli rouverte (ou relancée par le téléphone) pendant une partie à plusieurs : on y retourne.
    try{
      var pi=JSON.parse(localStorage.getItem("15.partie.invite")||"null");
      var ph=JSON.parse(localStorage.getItem("15.partie.hote")||"null");
      if((pi&&pi.hote&&pi.phase!=="fin"&&Date.now()-pi.t<6*3600e3)||(ph&&ph.phase==="jeu"&&!ph.quitte&&Date.now()-ph.t<3600e3)){
        location.replace("partie.html");return;
      }
    }catch(e){}
    // Dans l'application installée : lien vers l'essai Bluetooth, pas de service worker
    var m=document.createElement("div");m.className="mode";m.textContent="À plusieurs";
    m.onclick=function(){location.href="partie.html";};
    document.getElementById("modes").appendChild(m);
    var a=document.createElement("a");a.className="lnk";a.href="essai-bt.html";a.textContent="essai Bluetooth";
    document.getElementById("links").appendChild(a);
  } else if("serviceWorker" in navigator&&location.protocol!=="file:")
    navigator.serviceWorker.register("sw.js").catch(function(){});
  // Demande au téléphone de ne pas effacer la partie en cours pour faire de la place
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
})();
