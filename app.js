'use strict';
// Weasel Hub: Brett's private command center. Everything is computed in the browser from free public APIs
// (Sleeper, ESPN public scoreboard/news, FantasyCalc). No login, no server, no paid anything.
var SAPI='https://api.sleeper.app';
var QS=new URLSearchParams(location.search);
var USER=QS.get('u')||'Howibrettyourmother';
var $=function(s,el){return (el||document).querySelector(s)};
var $$=function(s,el){return Array.prototype.slice.call((el||document).querySelectorAll(s))};
var HQ_URL='https://howibrettyourmother.github.io/shadynasty/';window.hq=function(L){return /shadynasty/i.test(L&&L.name||'')?' <a class="hq" href="'+HQ_URL+'" target="_self" onclick="event.stopPropagation()">HQ ↗</a>':''};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function f1(n){return (Math.round((+n||0)*10)/10).toFixed(1)}
function pct(x){return Math.round(x*100)+'%'}
var LS={get:function(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}},set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}};
function J(u){return fetch(u,{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error(r.status+' '+u.replace(/\?.*/,''));return r.json()})}
function S(u){return J(SAPI+u)}
// cache a JSON fetch in sessionStorage (per page session) for slow-changing data
function SC(u,ttl){var k='wh:sc:'+u;try{var c=JSON.parse(sessionStorage.getItem(k)||'null');if(c&&Date.now()-c.at<(ttl||6e5))return Promise.resolve(c.d)}catch(e){}
  return J(u).then(function(d){try{sessionStorage.setItem(k,JSON.stringify({at:Date.now(),d:d}))}catch(e){}return d})}
var ELIG={QB:['QB'],RB:['RB'],WR:['WR'],TE:['TE'],K:['K'],DEF:['DEF'],FLEX:['RB','WR','TE'],WRRB_FLEX:['RB','WR'],REC_FLEX:['WR','TE'],SUPER_FLEX:['QB','RB','WR','TE'],IDP_FLEX:['DL','LB','DB'],DL:['DL'],LB:['LB'],DB:['DB']};
var NONSTART={BN:1,IR:1,TAXI:1};
var BAD_INJ={Inactive:'INACTIVE',Out:'OUT',Doubtful:'DOUBTFUL',IR:'IR',PUP:'PUP',Sus:'SUSP',NA:'N/A',DNR:'DNR',COV:'COVID'};
function phi(z){return Math.exp(-z*z/2)/2.5066282746}
function Phi(z){var t=1/(1+0.2316419*Math.abs(z)),d=0.3989423*Math.exp(-z*z/2),p=d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p}
var ESPN_FIX={WSH:'WAS',LA:'LAR',JAC:'JAX'};

// ---------------- global state ----------------
var D={user:null,season:null,week:null,leagues:[],skipped:[],proj:{},games:{},byes:{},players:null,errors:[],at:0};
var UI={slot:'all',pos:'all',side:'auto',open:{},openCards:{},all:{}};
// ---------------- league filter (multi-select; ?lg=id,id and localStorage) ----------------
var LGK='wh:lg';function lgSel(){var q=QS.get('lg');if(q!=null)return q?q.split(',').filter(Boolean):[];return LS.get(LGK)||[]}
function applyLg(){var all=D.allLeagues||D.leagues,sel=lgSel(),f=all.filter(function(L){return sel.indexOf(L.id)>=0});D.leagues=f.length?f:all;D.M=null}
function setLg(arr){LS.set(LGK,arr);QS.set('lg',arr.join(','));var u=location.pathname+(arr.length?'?lg='+arr.join(','):'')+location.hash;try{history.replaceState(null,'',u)}catch(e){}
  if(!arr.length)QS.delete('lg');applyLg();lgChips();rerender()}
function lgChips(){var el=$('#lgf');if(!el||!D.allLeagues||D.allLeagues.length<2)return;var sel=D.leagues.length===D.allLeagues.length?[]:D.leagues.map(function(L){return L.id});
  el.innerHTML='<button class="chip'+(sel.length?'':' on')+'" data-lg="">All</button>'+D.allLeagues.map(function(L){return '<button class="chip'+(sel.indexOf(L.id)>=0?' on':'')+'" data-lg="'+L.id+'">'+esc(L.name)+'</button>'}).join('');
  $$('[data-lg]',el).forEach(function(b){b.onclick=function(){var id=b.getAttribute('data-lg');if(!id)return setLg([]);var i=sel.indexOf(id);if(i>=0)sel.splice(i,1);else sel.push(id);
    if(sel.length===D.allLeagues.length)sel=[];setLg(sel.slice())}})}

// ---------------- players DB (big; slimmed + cached daily in localStorage) ----------------
var PKEY='wh:players:v1';
function playersCached(){var c=LS.get(PKEY);return c&&c.p?c:null}
var _pl=null;
// Players file: prefer the slim data/players.json (built by a GitHub Action every 30-60 min, ~19 KB gz) over Sleeper's 14 MB file.
// If the slim file is missing, broken or older than SLIM_MAX, fall back to Sleeper direct, so an Action outage can't go stale silently.
// Fresh injury_status comes from Sleeper's projections feed (refetched every 60s near kickoff); see injOf.
var SLIM_URL='data/players.json';function SLIM_MAX(){return statusEvery()<=5*6e4?75*6e4:3*36e5}
function fullPlayers(){return J(SAPI+'/v1/players/nfl?_='+Date.now()).then(function(all){var m={},want={QB:1,RB:1,WR:1,TE:1,K:1,DEF:1};
    for(var id in all){var p=all[id];var fp=(p.fantasy_positions&&p.fantasy_positions.length?p.fantasy_positions:[p.position]).filter(Boolean);
      if(!fp.some(function(x){return want[x]}))continue;if(!p.team&&!D.rostered[id]&&!(D.anyRostered&&D.anyRostered[id]))continue;
      m[id]={n:p.position==='DEF'?(p.first_name+' '+p.last_name):(p.full_name||((p.first_name||'')+' '+(p.last_name||'')).trim()),p:fp,t:p.team||null,i:p.injury_status||null,s:p.status||null,b:p.injury_body_part||null,pr:p.practice_participation||null,e:p.espn_id||null,a:p.age||null,y:p.years_exp}}
    all=null;return {gen:Date.now(),p:m,src:'Sleeper direct'}})}
function slimPlayers(){return J(SLIM_URL+'?_='+Math.floor(Date.now()/3e4)).then(function(d){if(!d||!d.p||!d.at)throw new Error('slim file unreadable');var age=Date.now()-d.at;
  if(age>SLIM_MAX())throw new Error('slim file '+Math.round(age/6e4)+' min old');var miss=Object.keys(D.rostered||{}).filter(function(id){return !isNaN(+id)&&!d.p[id]&&!(D.proj&&D.proj[id])}).length;if(miss>3)throw new Error(miss+' rostered players missing from slim file');return {gen:d.at,p:d.p,src:'slim'}})}
function loadPlayers(force,full){
  var c=playersCached();
  if(c&&!force&&Date.now()-c.at<(statusEvery()<=5*6e4?3*36e5:864e5))return Promise.resolve(c.p);
  if(_pl)return _pl;
  _pl=(full?fullPlayers():slimPlayers().catch(function(e){console.info('players: slim file not used ('+e.message+'); falling back to Sleeper direct');D.pfFallback=e.message;return fullPlayers()})).then(function(r){var m=r.p;
    var prev=playersCached();
    if(prev&&prev.p&&prev.gen!==r.gen)LS.set('wh:players:prev',{at:prev.at,p:slimInj(prev.p)});
    if(!LS.set(PKEY,{at:Date.now(),gen:r.gen,src:r.src,p:m})){var o={};for(var k in D.rostered)if(m[k])o[k]=m[k];LS.set(PKEY,{at:Date.now(),gen:r.gen,src:r.src,p:o})}
    _pl=null;D.pfAt=r.gen;D.pfSrc=r.src;return m}).catch(function(e){_pl=null;throw e});
  return _pl}
function slimInj(p){var o={};for(var k in p)if(D.rostered[k])o[k]={i:p[k].i,pr:p[k].pr,t:p[k].t};return o}

// Injury precedence (regression fix 12:50): a freshly fetched /v1/players/nfl is authoritative. A source without injury data = UNKNOWN, never "active".
// ESPN game-day data may only ADD Out, or confirm Active for a Q/D player it explicitly lists as active. Never clear Out/IR/PUP/Sus/Inactive.
var HARD_INJ={Out:1,IR:1,PUP:1,Sus:1,NA:1,DNR:1,COV:1,Inactive:1};
var LONG_OUT={IR:1,PUP:1,Sus:1,NA:1,DNR:1,COV:1};
function injOf(id,pl,db){var base,src,live=D.statAt&&D.statAt.sleeper&&pl&&('injury_status' in pl),longDb=D.pfAt&&db&&(LONG_OUT[db.i]||db.s==='Inactive');
  if(live){base=pl.injury_status||null;src='Sleeper live';// fresh Sleeper projections feed: carries injury_status explicitly (null = no designation)
    if(!base&&longDb){base=db.i||'Inactive';src='Sleeper players file'}}// that feed has no roster status: never clear IR/PUP/Sus/Inactive from it
  else if(D.pfAt&&db&&'i' in db){base=db.i||(db.s==='Inactive'?'Inactive':null);src='Sleeper players file'}// authoritative players file
  else{base=(pl&&pl.injury_status)||(db&&db.i)||(db&&db.s==='Inactive'?'Inactive':null)||null;src='Sleeper'}// not fresh yet: only ADD, never clear
  var ST=D.stat&&D.stat[id];
  if(ST){if(ST.s==='Out'&&!HARD_INJ[base]){base='Out';src=ST.src}else if(ST.s===null&&(base==='Questionable'||base==='Doubtful')){base=null;src=ST.src}}
  return {inj:base,src:src,active:!base&&(ST&&ST.s===null||(D.pfAt&&db&&db.s==='Active'))}}
function pinfo(id){
  var pr=D.proj[id],pl=pr&&pr.pl,db=D.players&&D.players[id];
  if(isNaN(+id)){return {id:id,n:id+' D/ST',pos:'DEF',fp:['DEF'],team:id,inj:null}}
  var IJ=injOf(id,pl,db);
  if(pl)return {id:id,n:((pl.first_name||'')+' '+(pl.last_name||'')).trim(),pos:pl.position,fp:pl.fantasy_positions||[pl.position],team:pr.team||pl.team||(db&&db.t),inj:IJ.inj,body:pl.injury_body_part||(db&&db.b),stsrc:IJ.src,active:IJ.active};
  if(db)return {id:id,n:db.n,pos:db.p[0],fp:db.p,team:db.t,inj:IJ.inj,body:db.b,stsrc:IJ.src,active:IJ.active};
  return {id:id,n:'Player '+id,pos:'?',fp:[],team:null,inj:null,unknown:true}}
function head(id,cls){var pi=pinfo(id);
  if(pi.pos==='DEF')return '<img class="hs def '+(cls||'')+'" loading="lazy" alt="" src="https://sleepercdn.com/images/team_logos/nfl/'+String(id).toLowerCase()+'.png" onerror="this.onerror=null;this.src=\'icons/icon-192.png?v=4\';this.style.opacity=.35">';
  return '<img class="hs '+(cls||'')+'" loading="lazy" alt="" src="https://sleepercdn.com/content/nfl/players/thumb/'+id+'.jpg" onerror="this.onerror=null;this.src=\'icons/icon-192.png?v=4\';this.style.opacity=.35">'}
function posChip(pos){var c=/^(QB|RB|WR|TE|K|DEF)$/.test(pos)?pos:'IDP';return '<span class="pos '+c+'">'+esc(pos||'?')+'</span>'}

// ---------------- schedule (ESPN public scoreboard; CORS *) ----------------
var ETFMT=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',hour12:false});
var _ETT=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',minute:'2-digit'}),_ETWD=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short'});
// kickoffs from the Sleeper fallback schedule have a date but no time: show the day only instead of a fake noon kickoff
var ETTIME={format:function(d){return d&&d._approx?_ETWD.format(d)+' (time TBA)':_ETT.format(d)}};
function slotOf(d){var parts=ETFMT.formatToParts(d),wd='',h=0;parts.forEach(function(p){if(p.type==='weekday')wd=p.value;if(p.type==='hour')h=+p.value%24});
  if(wd==='Wed')return 'wed';
  if(wd==='Thu')return h<15?'thu1':h<19?'thu2':'thu3';
  if(wd==='Fri')return 'fri';
  if(wd==='Sat')return h<15?'sat1':h<19?'sat2':'sat3';
  if(wd==='Sun'){if(h<12)return 'sunam';if(h<15)return 'early';if(h<19)return 'late';return 'snf'}
  if(wd==='Mon')return 'mon';return 'oth'}
var SLOTS=[['wed','Wednesday'],['thu1','Thu Early'],['thu2','Thu Late'],['thu3','Thu Night'],['thu','Thursday'],['fri','Friday'],['sat1','Sat Early'],['sat2','Sat Late'],['sat3','Sat Night'],['sat','Saturday'],['sunam','Sun AM (Intl)'],['sun','Sunday'],['early','Sun Early'],['late','Sun Late'],['snf','Sun Night'],['mon','Monday'],['oth','Other'],['bye','Bye/None']];
var SLOTNAME={};SLOTS.forEach(function(s){SLOTNAME[s[0]]=s[1]});
function isHolidaySlate(){var has={};for(var t in D.games)has[D.games[t].slot]=1;return !!(has.wed||has.fri||has.sat1||has.sat2||has.sat3||has.sat||(has.thu1||has.thu2))}
function slotChipLabel(k,cnt){if(k==='thu3'&&!cnt.thu1&&!cnt.thu2)return 'Thursday';
  if((k==='sat1'||k==='sat2'||k==='sat3')&&((cnt.sat1?1:0)+(cnt.sat2?1:0)+(cnt.sat3?1:0))===1)return 'Saturday';
  return SLOTNAME[k]||k}
function loadGames(bust){
  var SBU='https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week='+D.week+'&seasontype=2&dates='+D.season;
  // one retry with a fresh cache-buster before falling back (a stale CDN copy can come back without CORS headers)
  return J(SBU+(bust?'&_='+Date.now():'')).catch(function(){return J(SBU+'&_='+Date.now()+'r')}).then(function(sb){
    var g={},byes={};(sb.week&&sb.week.teamsOnBye||[]).forEach(function(t){byes[ESPN_FIX[t.abbreviation]||t.abbreviation]=1});
    (sb.events||[]).forEach(function(ev){var c=ev.competitions[0],st=c.status||ev.status,kick=new Date(ev.date);
      var state=st.type.state,per=st.period||0,clk=st.clock||0,frac=1;
      if(state==='in'){var el=per<=4?((per-1)*900+(900-clk))/3600:0.985;frac=Math.max(0.015,Math.min(1,1-el))}else if(state==='post')frac=0;
      var tms=c.competitors.map(function(x){return {ab:ESPN_FIX[x.team.abbreviation]||x.team.abbreviation,tid:x.team.id,score:+x.score||0,ha:x.homeAway,rec:(x.records&&x.records[0]&&x.records[0].summary)||''}});
      var bc=[],seenB={};(c.broadcasts||[]).forEach(function(b){(b.names||[]).forEach(function(n){if(n&&!seenB[n]){seenB[n]=1;bc.push(n)}})});
      var od=(c.odds&&c.odds[0])||{},sit=c.situation||{};var info={rz:!!(sit.isRedZone&&sit.possession&&sit.downDistanceText),dd:sit.possession?sit.downDistanceText||null:null,poss:sit.possession||null,id:ev.id,kick:kick,slot:slotOf(kick),state:state,frac:frac,detail:st.type.shortDetail,teams:tms,name:ev.shortName,tv:bc.join(' / '),ou:+od.overUnder||null,line:od.details||null};
      tms.forEach(function(t){g[t.ab]=info})});
    D.games=g;D.byes=byes;D.gamesOk=true;D.gamesSrc='ESPN'}).catch(function(e){
    // fallback: Sleeper schedule (dates + status only, no kickoff times)
    return J(SAPI+'/schedule/nfl/regular/'+D.season).then(function(all){var g={};all.filter(function(x){return +x.week===+D.week}).forEach(function(x){
        var dt=new Date(x.date+'T17:00:00Z');dt._approx=true;var wd=new Date(x.date+'T12:00:00Z').getUTCDay(),slot=['sun','mon','oth','wed','thu','fri','sat'][wd];
        var state=x.status==='complete'?'post':(x.status==='pre_game'||x.status==='scheduled'||!x.status)?'pre':'in';
        var info={id:x.game_id,kick:dt,slot:slot,state:state,frac:state==='in'?0.5:state==='pre'?1:0,detail:state==='in'?'live':state,teams:[{ab:x.away,ha:'away',score:0},{ab:x.home,ha:'home',score:0}],name:x.away+' @ '+x.home};
        g[x.home]=info;g[x.away]=info});
      if(!Object.keys(g).length)throw new Error('empty');D.games=g;D.gamesOk=true;D.gamesSrc='Sleeper';D.errors.push('ESPN scoreboard unavailable; using Sleeper schedule (no kickoff times, so Sunday slots are merged and live progress is approximate).')})
    .catch(function(){D.gamesOk=false;D.errors.push('Schedule unavailable ('+e.message+'); slot grouping/live status degraded.')})})}
function gameOf(team){return team?D.games[team]:null}
function gmk(state){return state==='post'?'<i class="gf" title="game final">✓</i>':state==='in'?'<i class="gl" title="playing now"></i>':''}
function gmark(team){var g=gameOf(team);return g?gmk(g.state):''}

// ---------------- projections (Sleeper unofficial; CORS *) ----------------
function loadProj(){
  var u=SAPI+'/projections/nfl/'+D.season+'/'+D.week+'?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE&position[]=K&position[]=DEF';
  return (D.proj&&Object.keys(D.proj).length?J(u+'&_='+Date.now()):SC(u,5*6e4)).then(function(arr){try{sessionStorage.setItem('wh:sc:'+u,JSON.stringify({at:Date.now(),d:arr}))}catch(e){}D.statAt=D.statAt||{};D.statAt.sleeper=Date.now();var m={};(arr||[]).forEach(function(x){m[x.player_id]={s:x.stats||{},pl:x.player||{},team:x.team}});if(!Object.keys(m).length&&D.proj&&Object.keys(D.proj).length)return;D.proj=m;
    // fresh projections: drop each league's cached per-player projections (a load that failed once used to pin everyone at 0 and empty the Rooting Guide)
    (D.allLeagues||[]).concat(D.leagues||[]).forEach(function(L){if(L&&L.pc)L.pc={}})})
    .catch(function(e){D.errors.push('Projections unavailable ('+e.message+').');if(!D.proj)D.proj={}})}
function scoreStats(s,ss){var t=0;for(var k in ss){var w=ss[k];if(!w)continue;var v=s[k];
    if(v==null){if(k==='fgmiss'){v=(s.fgmiss_0_19||0)+(s.fgmiss_20_29||0)+(s.fgmiss_30_39||0)+(s.fgmiss_40_49||0)+(s.fgmiss_50p||0)}else continue}
    t+=v*w}return t}
function projFor(L,id){if(L.pc[id]!=null)return L.pc[id];var pr=D.proj[id],v=0;
  if(pr&&pr.s){v=scoreStats(pr.s,L.ss);if(!isFinite(v)||(v===0&&pr.s.pts_ppr)){v=L.ppr>=1?pr.s.pts_ppr:L.ppr>=0.5?pr.s.pts_half_ppr:pr.s.pts_std;v=v||0}}
  if(!pr&&!Object.keys(D.proj||{}).length)return v;// projections not loaded yet: don't cache the 0
  return (L.pc[id]=v)}

// ---------------- leagues ----------------
function ownerOf(L,rid){var r=L.rosters[rid],u=r&&L.users[r.owner_id];return {name:u?(u.metadata&&u.metadata.team_name)||u.display_name:'Team '+rid,disp:u?u.display_name:'',av:u&&u.avatar?'https://sleepercdn.com/avatars/thumbs/'+u.avatar:''}}
function loadLeagues(){
  return S('/v1/user/'+D.user.user_id+'/leagues/nfl/'+D.season).then(function(ls){
    D.allLeagues=ls;D.skipped=[];
    var use=ls.filter(function(l){var s=l.settings||{};
      if(s.best_ball){D.skipped.push({name:l.name,why:'best ball'});return false}
      if(l.status==='pre_draft'||l.status==='drafting'){D.skipped.push({name:l.name,why:'not drafted yet'});return false}
      if(l.status==='complete'){D.skipped.push({name:l.name,why:'season complete'});return false}
      return true});
    return Promise.all(use.map(function(l){return Promise.all([S('/v1/league/'+l.league_id+'/rosters'),SC(SAPI+'/v1/league/'+l.league_id+'/users',36e5),S('/v1/league/'+l.league_id+'/matchups/'+D.week),SC(SAPI+'/v1/league/'+l.league_id+'/traded_picks',36e5).catch(function(){return []})]).then(function(r){
      var L={id:l.league_id,name:(l.name||'').trim(),raw:l,ss:l.scoring_settings||{},ppr:(l.scoring_settings||{}).rec||0,rp:l.roster_positions||[],rosters:{},users:{},pc:{},traded:r[3]||[]};
      r[0].forEach(function(x){L.rosters[x.roster_id]=x});r[1].forEach(function(u){L.users[u.user_id]=u});
      var mine=r[0].filter(function(x){return x.owner_id===D.user.user_id||(x.co_owners||[]).indexOf(D.user.user_id)>=0});
      if(!mine.length){D.skipped.push({name:L.name,why:'no roster for you'});return null}
      L.me=mine[0].roster_id;L.slots=L.rp.filter(function(p){return !NONSTART[p]});
      L.mu=r[2]||[];var mm=L.mu.filter(function(m){return m.roster_id===L.me})[0];
      if(!L.mu.length||!mm){D.skipped.push({name:L.name,why:'no matchup in week '+D.week});return null}
      // playoff byes (Dec 2026): Sleeper leaves matchup_id null for bye teams. Keep the league (SHADYNASTY vanished from the hub in Week 15 otherwise).
      var om=mm.matchup_id==null?null:L.mu.filter(function(m){return m.matchup_id===mm.matchup_id&&m.roster_id!==L.me})[0];
      L.bye=!om;L.opp=om?om.roster_id:null;return L})}))}).then(function(arr){D.leagues=arr.filter(Boolean)})}
function refreshMatchups(bust){var ls=D.allLeagues||D.leagues,bad=0;return Promise.all(ls.map(function(L){return S('/v1/league/'+L.id+'/matchups/'+D.week+(bust?'?_='+Date.now():'')).then(function(m){if(m&&m.length)L.mu=m}).catch(function(){bad++})})).then(function(){if(bust&&ls.length&&bad===ls.length)throw new Error('Sleeper unreachable');return bad})}

// ---------------- core model ----------------
function playerLine(L,id,actualMap){
  var pi=pinfo(id),g=gameOf(pi.team),proj=projFor(L,id),act=+(actualMap&&actualMap[id])||0;
  var state=g?g.state:'none',frac=g?g.frac:0,rem=state==='pre'?proj:state==='in'?proj*frac:0;
  var fin=state==='pre'?proj:(state==='none'?act:act+rem);
  return {id:id,pi:pi,g:g,proj:proj,act:act,rem:rem,fin:fin,state:state,slot:g?g.slot:'bye'}}
function teamSide(L,m){var lines=(m.starters||[]).filter(function(x){return x&&x!=='0'}).map(function(id){return playerLine(L,id,m.players_points)});
  var o={rid:m.roster_id,mid:m.matchup_id,lines:lines,proj:0,rem:0,fin:0,act:+m.points||0,ytp:0,live:0};
  lines.forEach(function(l){o.proj+=l.proj;o.rem+=l.rem;o.fin+=l.fin;if(l.state==='pre')o.ytp++;if(l.state==='in')o.live++});
  o.actSum=lines.reduce(function(a,l){return a+l.act},0);return o}
function pairOdds(A,B){var tot=Math.max(1,A.proj+B.proj),s0=Math.max(10,0.13*tot),rs=(A.rem+B.rem)/tot,sig=Math.max(1.5,s0*Math.sqrt(Math.max(0,rs))),m=A.fin-B.fin;
  if(A.rem+B.rem<0.05){var w=m>0?1:m<0?0:0.5;return {pA:w,lev:0,sig:sig,m:m}}
  return {pA:Phi(m/sig),lev:phi(m/sig)/sig,sig:sig,m:m}}
function preOdds(A,B){var s0=Math.max(10,0.13*Math.max(1,A.proj+B.proj)),m=A.proj-B.proj;return {lev:phi(m/s0)/s0,p:Phi(m/s0)}}

// Pick Watch: future 1st/2nd picks Brett holds from other teams
// ---------------- draft order: MAX PF (Sleeper "potential points") ----------------
// Verified against every league's last completed rookie draft: picks 1..N go to the NON-PLAYOFF teams by LOWEST max PF,
// then playoff teams (projected here by seed, worst seed first). Set DRAFT_ORDER='all' to rank the whole league by max PF.
var DRAFT_ORDER='nonplayoff';
function potLine(L,ids,val){// best possible lineup (greedy, most restrictive slot first) -> {tot, set}
  var left=ids.slice(),tot=0,set={};L.slots.map(function(sl){return ELIG[sl]||[sl]}).sort(function(a,b){return a.length-b.length}).forEach(function(e){var bi=-1,bv=-1;
    left.forEach(function(id,i){var fp=pinfo(id).fp||[];var v=val(id);if(fp.some(function(x){return e.indexOf(x)>=0})&&v>bv){bv=v;bi=i}});if(bi>=0){tot+=bv;set[left[bi]]=1;left.splice(bi,1)}});return {tot:tot,set:set}}
function standings(L){var key=D.at+':'+(L.mu&&L.mu.length);if(L._st&&L._stk===key)return L._st;
  var pws=(L.raw.settings||{}).playoff_week_start||15,pt=(L.raw.settings||{}).playoff_teams||Math.floor(Object.keys(L.rosters).length/2);
  var arr=Object.keys(L.rosters).map(function(k){var r=L.rosters[k],s=r.settings||{};var g=(s.wins||0)+(s.losses||0)+(s.ties||0),mpf=(s.ppts||0)+(s.ppts_decimal||0)/100;
    var m=(L.mu||[]).filter(function(x){return x.roster_id===+k})[0],wk={tot:0,rem:0,set:{}};
    if(m&&g<D.week&&D.week<pws){var lines={};(m.players||[]).filter(function(id){return (r.reserve||[]).indexOf(id)<0&&(r.taxi||[]).indexOf(id)<0}).forEach(function(id){lines[id]=playerLine(L,id,m.players_points)});
      var ids=Object.keys(lines),fin=potLine(L,ids,function(id){return lines[id].fin});wk={tot:fin.tot,set:fin.set,lines:lines,act:potLine(L,ids,function(id){return lines[id].act}).tot,rem:ids.reduce(function(a,id){return a+(fin.set[id]?lines[id].rem:0)},0)}}
    var avg=g?mpf/g:wk.tot,after=Math.max(0,(pws-1)-Math.max(D.week,g));
    return {rid:+k,w:s.wins||0,l:s.losses||0,t:s.ties||0,g:g,pf:(s.fpts||0)+(s.fpts_decimal||0)/100,mpf:mpf,avg:avg,wk:wk,after:after,mpfEnd:mpf+wk.tot+after*avg,mpfEnd0:mpf+(wk.lines?(after+1)*avg:after*avg),sdEnd:Math.max(8,0.12*avg*Math.sqrt(after+1))}});
  var pfr=arr.slice().sort(function(a,b){return b.pf-a.pf});pfr.forEach(function(x,i){x.pfRank=i+1});
  var mr=arr.slice().sort(function(a,b){return a.mpf-b.mpf});mr.forEach(function(x,i){x.mpfRank=i+1});// 1 = lowest max PF
  var desc=arr.slice().sort(function(a,b){return (b.w+b.t/2)-(a.w+a.t/2)||b.pf-a.pf});desc.forEach(function(x,i){x.rank=i+1;x.po=i<pt});
  var order=DRAFT_ORDER==='all'?arr.slice().sort(function(a,b){return a.mpfEnd-b.mpfEnd}):
    desc.filter(function(x){return !x.po}).sort(function(a,b){return a.mpfEnd-b.mpfEnd}).concat(desc.filter(function(x){return x.po}).reverse());
  order.forEach(function(x,i){x.slot=i+1});
  var o0=DRAFT_ORDER==='all'?arr.slice().sort(function(a,b){return a.mpfEnd0-b.mpfEnd0}):desc.filter(function(x){return !x.po}).sort(function(a,b){return a.mpfEnd0-b.mpfEnd0}).concat(desc.filter(function(x){return x.po}).reverse());
  o0.forEach(function(x,i){x.slot0=i+1});
  // how much is a team's draft slot still in play? pNon ~ chance they miss the playoffs; bubble ~ how much their W/L matters for that
  arr.forEach(function(x){var d=x.rank-(pt+0.5);x.pNon=DRAFT_ORDER==='all'?1:1/(1+Math.exp(-d/1.1));x.bubble=DRAFT_ORDER==='all'?0:Math.exp(-d*d/4)});
  var o={};arr.forEach(function(x){o[x.rid]=x});L._st=o;L._stk=key;return o}
function slotsPerPoint(st,rid){var me=st[rid],t=0;Object.keys(st).forEach(function(k){var x=st[k];if(+k===rid)return;var sp=Math.sqrt(me.sdEnd*me.sdEnd+x.sdEnd*x.sdEnd);t+=x.pNon*phi((me.mpfEnd-x.mpfEnd)/sp)/sp});return t}
function pickWatch(L){var yr=+L.raw.season,st=standings(L),n=Object.keys(L.rosters).length,pt=(L.raw.settings||{}).playoff_teams||Math.floor(n/2);
  var out=[];(L.traded||[]).forEach(function(t){if(t.owner_id!==L.me||t.roster_id===L.me)return;var s=+t.season;if(s<=yr||s>yr+2||t.round>2)return;
    var x=st[t.roster_id]||{};var near=s===yr+1;
    // leverage: 1sts > 2nds; more for teams near the bottom of the max-PF race; less for clear contenders (playoff teams pick late regardless)
    var pos=x.slot?(1-(x.slot-1)/Math.max(1,n-1)):0.5;// 1 = picks first
    var w=(t.round===1?1:0.4)*(near?1:0.5)*(0.3+0.7*pos);
    out.push({season:t.season,round:t.round,rid:t.roster_id,st:x,n:n,pt:pt,w:w,label:t.season+' '+(t.round===1?'1st':'2nd'),near:near,inPO:x.po,spp:near?slotsPerPoint(st,t.roster_id):0})});
  return out}

// Rival tracker: nearest standings competitors (within a game of Brett), excluding Brett
var RIVAL_K=0.12;
function rivals(L){var st=standings(L),me=st[L.me];if(!me)return [];var pt=(L.raw.settings||{}).playoff_teams||6;
  return Object.keys(st).map(function(k){return st[k]}).filter(function(x){return x.rid!==L.me&&Math.abs((x.w+x.t/2)-(me.w+me.t/2))<=1}).sort(function(a,b){return Math.abs(a.w-me.w)-Math.abs(b.w-me.w)||Math.abs(a.pf-me.pf)-Math.abs(b.pf-me.pf)}).slice(0,3).map(function(x){x.pt=pt;return x})}
// ---------------- impact aggregation ----------------
var PICK_K=0.35;// W/L part: a 1st-round team on the playoff bubble losing ~= 35% of your own win
var MPF_K=0.35;
var H2H_ONLY=true;// Brett: Root For/Against = only his own matchups (his starters vs his opponents' starters)// max-PF part: value (in your-win units) of moving that 1st one full slot
function computeAll(){
  var players={},cards=[],flags=[],picks=[];
  D.leagues.forEach(function(L){
    var sides={};L.mu.forEach(function(m){if(m.matchup_id!=null)sides[m.roster_id]=teamSide(L,m)});L.sides=sides;
    var pw=pickWatch(L);L.picks=pw;
    // stake: value to Brett of roster X winning its matchup
    var stake={},why={};stake[L.me]=1;why[L.me]=['me'];
    (H2H_ONLY?[]:pw).forEach(function(p){var b=p.near?(p.st&&p.st.bubble)||0:0;if(b>0.05){stake[p.rid]=(stake[p.rid]||0)-PICK_K*p.w*b;(why[p.rid]=why[p.rid]||[]).push('🎯 '+p.label+' (playoff bubble)')}});
    L.rivals=rivals(L);(H2H_ONLY?[]:L.rivals).forEach(function(x){if(x.rid===L.opp)return;stake[x.rid]=(stake[x.rid]||0)-RIVAL_K;(why[x.rid]=why[x.rid]||[]).push('👀 playoff-race rival')});
    var pairs={};Object.keys(sides).forEach(function(k){var s=sides[k];(pairs[s.mid]=pairs[s.mid]||[]).push(s)});
    Object.keys(pairs).forEach(function(mid){var pr=pairs[mid];if(pr.length!==2)return;var A=pr[0],B=pr[1],od=pairOdds(A,B),o0=preOdds(A,B);
      A.odds=od.pA;B.odds=1-od.pA;A.vs=B;B.vs=A;
      var dA=(stake[A.rid]||0)-(stake[B.rid]||0);if(Math.abs(dA)<1e-9)return;
      [[A,dA],[B,-dA]].forEach(function(z){var side=z[0],d=z[1];side.lines.forEach(function(l){
        var imp=d*l.rem*od.lev,base=d*l.proj*o0.lev,st=stackOf(l,side.vs);if(st){imp*=st.f;base*=st.f}
        var who=side.rid===L.me?'me':side.vs.rid===L.me?'opp':(stake[side.rid]?((why[side.rid]||[]).join().indexOf('🎯')>=0?'pick':'rival'):((why[side.vs.rid]||[]).join().indexOf('🎯')>=0?'pickopp':'rivalopp'));
        var tag=(who==='me'?'Your starter':who==='opp'?'Starts vs you ('+ownerOf(L,side.rid).name+')'+(why[side.rid]?' + '+why[side.rid].join(', '):''):(who==='pick'||who==='rival')?ownerOf(L,side.rid).name+': '+(why[side.rid]||[]).join(', '):'Facing '+ownerOf(L,side.vs.rid).name+' ('+(why[side.vs.rid]||[]).join(', ')+')')+(st?' · offset ×'+st.f+': '+(side.vs.rid===L.me?'you start ':'they start ')+st.n:'');
        var P=players[l.id]=players[l.id]||{id:l.id,line:l,ent:[],net:0,netBase:0};
        P.ent.push({L:L,imp:imp,base:base,who:who,tag:tag,proj:l.proj,rem:l.rem,act:l.act,state:l.state,winp:side.rid===L.me?side.odds:null,m:side.rid===L.me?side.fin-side.vs.fin:side.vs.fin-side.fin,cl:od.lev>0?phi(od.m/od.sig)/phi(0):0});
        P.net+=imp;P.netBase+=base;if(l.state==='in')P.line=l})})});
    var stt=standings(L);(H2H_ONLY?[]:pw).forEach(function(p){var x=stt[p.rid];if(!x||!x.wk.lines||!p.spp)return;var k=MPF_K*p.w*x.pNon*p.spp;if(k<1e-6)return;
      Object.keys(x.wk.lines).forEach(function(id){var l=x.wk.lines[id],wOpt=x.wk.set[id]?1:0.35,imp=-k*wOpt*l.rem,base=-k*wOpt*l.proj;if(Math.abs(base)<1e-4)return;
        var P=players[id]=players[id]||{id:id,line:l,ent:[],net:0,netBase:0};
        P.ent.push({L:L,imp:imp,base:base,who:'pick',tag:'🎯 for the pick ('+L.name+', '+p.label+') · max PF'+(x.wk.set[id]?'':' (bench counts)'),proj:l.proj,act:l.act,state:l.state});P.net+=imp;P.netBase+=base})});
    var me=sides[L.me],op=sides[L.opp];if(me&&op)cards.push({L:L,me:me,op:op});
    flags=flags.concat(startSit(L,me).filter(function(f){return f.sev!=='md'}));L.calls=startSitCalls(L);try{logCalls(L.calls)}catch(e){}
    pw.forEach(function(p){var s=sides[p.rid];picks.push({L:L,p:p,side:s,opp:s&&s.vs})});
  });
  // players Brett rosters but isn't starting (per league), so a guide entry for a guy on his bench is never confusing
  var bench={};D.leagues.forEach(function(L){var r=L.rosters[L.me],m=L.mu.filter(function(x){return x.roster_id===L.me})[0],st={};((m&&m.starters)||[]).forEach(function(x){st[x]=1});
    ((r&&r.players)||[]).forEach(function(id){if(!st[id])(bench[id]=bench[id]||[]).push(L.name)})});D.bench=bench;
  var list=Object.keys(players).map(function(k){var P=players[k];P.conf=P.ent.some(function(e){return e.base>0.02})&&P.ent.some(function(e){return e.base<-0.02});
    P.leagues={};P.ent.forEach(function(e){P.leagues[e.L.id]=1});P.nL=Object.keys(P.leagues).length;
    var any=P.ent.some(function(e){return e.state==='pre'||e.state==='in'});P.done=!any;
    P.key=P.done?P.netBase:P.net;return P});
  return {players:list,cards:cards,flags:flags,picks:picks}}
// Rooting views follow the header chips (D.leagues). D.allLeagues stays the full set for the chip row.
// If a player model still carries entries from leagues that are not selected, drop those and re-sum.
function scopeRootPlayer(P){if(!P||!P.ent)return P;var ids={};(D.leagues||[]).forEach(function(L){ids[L.id]=1});
  var ent=P.ent.filter(function(e){return e.L&&ids[e.L.id]});if(ent.length===P.ent.length)return P;if(!ent.length)return null;
  var Q={id:P.id,line:P.line,ent:ent,net:0,netBase:0,leagues:{}};
  ent.forEach(function(e){Q.net+=e.imp;Q.netBase+=e.base;Q.leagues[e.L.id]=1});
  Q.nL=Object.keys(Q.leagues).length;
  Q.conf=ent.some(function(e){return e.base>0.02})&&ent.some(function(e){return e.base<-0.02});
  Q.done=!ent.some(function(e){return e.state==='pre'||e.state==='in'});Q.key=Q.done?Q.netBase:Q.net;return Q}
function rootSumPhrase(){var all=D.allLeagues||[];if(!D.leagues||!all.length||D.leagues.length>=all.length)return 'summed across leagues';
  if(D.leagues.length===1)return 'for '+esc(D.leagues[0].name)+' only';return 'summed across the '+D.leagues.length+' selected leagues'}
function rootWhere(){var all=D.allLeagues||[];if(!D.leagues||!all.length||D.leagues.length>=all.length)return 'across all leagues';
  if(D.leagues.length===1)return 'in '+esc(D.leagues[0].name);return 'across the '+D.leagues.length+' selected leagues'}
// same-NFL-team correlation (QB <-> pass-catcher stacks across the two sides of a matchup): a Gibbs TD catch also feeds your Goff,
// so rooting against Gibbs is partly offset. Light, fixed factors: RB x0.8, WR/TE x0.6 when the other side starts their QB; QB x0.75 when the other side starts his pass-catchers.
var STACK_F={RB:0.8,WR:0.6,TE:0.6};
function stackOf(l,other){if(!other||!l.pi||!l.pi.team)return null;var p=l.pi.pos,best=null;
  other.lines.forEach(function(o){if(!o.pi||o.pi.team!==l.pi.team||o.id===l.id)return;var f=null;if(p==='QB'&&STACK_F[o.pi.pos])f=0.75;else if(STACK_F[p]&&o.pi.pos==='QB')f=STACK_F[p];
    if(f&&(!best||f<best.f))best={f:f,n:o.pi.n}});return best}
function projRange(P){var a=P.ent.map(function(e){return e.proj}),lo=Math.min.apply(null,a),hi=Math.max.apply(null,a);return hi-lo>=0.5?f1(lo)+'–'+f1(hi):f1(hi)}
function label(x){x=Math.abs(x);return x>=0.30?'Huge':x>=0.15?'Big':x>=0.06?'Moderate':'Small'}

// ---------------- start/sit check ----------------
// ---------------- Status freshness: Sleeper (projections feed, cache-busted) + ESPN game-day inactives ----------------
D.stat={};D.statAt={};
function relevantIds(){var o={};(D.allLeagues||D.leagues).forEach(function(L){var r=L.rosters[L.me];(r&&r.players||[]).forEach(function(p){o[p]=1});L.mu.forEach(function(m){(m.starters||[]).forEach(function(p){o[p]=1})})});return o}
function normN(n){return String(n||'').toLowerCase().replace(/[^a-z]/g,'').replace(/(jr|sr|ii|iii|iv)$/,'')}
function espnInactives(){var now=Date.now(),ids=relevantIds(),byTeam={};Object.keys(ids).forEach(function(id){if(isNaN(+id))return;var pi=pinfo(id);if(pi.team)(byTeam[pi.team]=byTeam[pi.team]||[]).push(id)});
  var games={};Object.keys(D.games||{}).forEach(function(t){var g=D.games[t];if(!byTeam[t]||!g||!g.id||g.state==='post')return;if(g.state==='pre'&&g.kick-now>150*6e4)return;games[g.id]=g});
  var gl=Object.keys(games).map(function(k){return games[k]}),NS={};if(!gl.length){D.stat={};return Promise.resolve(0)}
  return Promise.all(gl.map(function(g){return J('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/summary?event='+g.id+'&_='+now).then(function(sm){
      (sm.injuries||[]).forEach(function(T){var ab=ESPN_FIX[T.team&&T.team.abbreviation]||(T.team&&T.team.abbreviation),list=T.injuries||[],mine=byTeam[ab]||[];if(!mine.length)return;
        var official=list.some(function(i){return i.date&&new Date(i.date).getTime()>=+g.kick-4*36e5});
        var byE={},byN={};list.forEach(function(i){var a=i.athlete||{};if(a.id)byE[a.id]=i;byN[normN(a.displayName)]=i});
        mine.forEach(function(id){var db=D.players&&D.players[id],pi=pinfo(id),hit=(db&&db.e&&byE[db.e])||byN[normN(pi.n)];
          var at=hit&&hit.date?new Date(hit.date).getTime():now;
          var pr=D.proj[id],sAt=+(pr&&pr.pl&&pr.pl.news_updated)||0;
          if(hit){var st=hit.status,isOff=official&&at>=+g.kick-4*36e5;if(/^out$/i.test(st)&&(isOff||at>sAt))NS[id]={s:'Out',src:isOff?'ESPN game-day inactives':'ESPN injuries',at:at};else if(st==='Active'&&at>sAt)NS[id]={s:null,src:'ESPN (listed active)',at:at}}})});
      D.statAt.espn=now;return 1}).catch(function(){return 0})})).then(function(r){D.stat=NS;D.statAt.espnN=r.reduce(function(a,b){return a+b},0);return D.statAt.espnN})}
var _stBusy=null;
function refreshStatus(manual){if(_stBusy)return _stBusy;
  _stBusy=Promise.all([loadProj(),(manual||Date.now()-(D.pfAt||0)>=Math.max(5*6e4,statusEvery()))?loadPlayers(true).then(function(p){D.players=p}).catch(function(e){console.warn('players',e)}):null]).then(function(){return espnInactives()}).then(function(){_stBusy=null;D.M=null;D.at=D.at||Date.now();if(D.leagues.length)(manual?rerender:softRender)();if(window.NEWS&&NEWS.reload&&NEWS.items)NEWS.reload(!!manual)},function(e){_stBusy=null;console.warn('status',e)});return _stBusy}
function nextKick(){var n=null;Object.keys(D.games||{}).forEach(function(k){var g=D.games[k];if(g.state==='pre'&&(!n||g.kick<n))n=+g.kick});return n}
function statusEvery(){var nk=nextKick(),now=Date.now();if(nk&&nk-now<=90*6e4)return 6e4;var d=new Date().getDay();return (d===0||d===1||d===4||isWindow())?5*6e4:30*6e4}
var _stT=null;function statusLoop(){clearTimeout(_stT);_stT=setTimeout(function(){if(!document.hidden&&Date.now()-(D.statAt.sleeper||0)>=statusEvery()-2000)refreshStatus().then(statusLoop,statusLoop);else statusLoop()},15000)}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&D.leagues&&D.leagues.length&&Date.now()-(D.statAt.sleeper||0)>6e4)refreshStatus()});
function stampHTML(){var a=D.statAt||{},t=a.sleeper;if(!t)return '';var nk=nextKick(),old=Date.now()-t>10*6e4&&nk&&nk-Date.now()<90*6e4;
  return '<div class="small" style="margin-top:4px;color:'+(old?'var(--warn,#ffb020)':'var(--mute)')+'">'+(old?'⚠️ ':'')+'Statuses updated '+ETTIME.format(new Date(t))+' ET · Sleeper live'+(D.pfAt?' (players file '+ETTIME.format(new Date(D.pfAt))+(D.pfSrc==='slim'?' via Hub cache':D.pfSrc?' direct':'')+')':' (players file loading…)')+(a.espnN?' + ESPN game-day inactives ('+a.espnN+' game'+(a.espnN>1?'s':'')+')':'')+' · <button class="chip" data-strefresh style="height:24px;font-size:11px;padding:0 8px">↻ Refresh statuses</button></div>'}
// ---------------- Start/Sit Calls: optimal lineup over unlocked players ----------------
function hungarian(a){// min-cost assignment, rows<=cols; returns col index per row
  var n=a.length,m=a[0].length,INF=1e18,u=new Array(n+1).fill(0),v=new Array(m+1).fill(0),p=new Array(m+1).fill(0),way=new Array(m+1).fill(0);
  for(var i=1;i<=n;i++){p[0]=i;var j0=0,minv=new Array(m+1).fill(INF),used=new Array(m+1).fill(false);
    do{used[j0]=true;var i0=p[j0],delta=INF,j1=0;for(var j=1;j<=m;j++)if(!used[j]){var cur=a[i0-1][j-1]-u[i0]-v[j];if(cur<minv[j]){minv[j]=cur;way[j]=j0}if(minv[j]<delta){delta=minv[j];j1=j}}
      for(j=0;j<=m;j++){if(used[j]){u[p[j]]+=delta;v[j]-=delta}else minv[j]-=delta}j0=j1}while(p[j0]!==0);
    do{var jj=way[j0];p[j0]=p[jj];j0=jj}while(j0)}
  var r=new Array(n).fill(-1);for(var j=1;j<=m;j++)if(p[j])r[p[j]-1]=j-1;return r}
var INJ_ZERO={Inactive:1,Out:1,IR:1,PUP:1,Sus:1,NA:1,DNR:1,COV:1};
var SSR=['{X} over {Y}. The Weasel has done the math, and the math is rude to {Y}.','Start {X}. Benching {Y} is not personal. It is, a little.','{X} in, {Y} out. If this goes wrong, blame the projections. Loudly.','{Y} had a nice run. Sit him. {X} is the play.'];
function startSitCalls(L){var r=L.rosters[L.me],m=L.mu.filter(function(x){return x.roster_id===L.me})[0];if(!m||!r)return null;
  var now=Date.now(),starters=(m.starters||[]).slice(),excl={};(r.reserve||[]).forEach(function(x){excl[x]=1});(r.taxi||[]).forEach(function(x){excl[x]=1});
  function line(id){var l=playerLine(L,id,m.players_points);l.locked=!!(l.g&&(l.state!=='pre'||l.g.kick<=now));
    var inj=l.pi.inj||'';l.eff=INJ_ZERO[inj]||(!l.pi.team)||(D.gamesOk&&!l.g)?0:inj==='Doubtful'?l.proj*0.25:l.proj;return l}
  var open=[],openIdx=[],fixedIds={},cur={};
  L.slots.forEach(function(slot,i){var id=starters[i];if(id&&id!=='0'){var l=line(id);if(l.locked){fixedIds[id]=1;return}cur[i]=l}open.push(slot);openIdx.push(i)});
  var pool=[],seen={};(r.players||[]).forEach(function(id){if(excl[id]||fixedIds[id]||seen[id])return;var l=line(id);if(l.locked)return;seen[id]=1;pool.push(l)});
  if(!open.length)return {L:L,calls:[],gain:0,locked:true};
  var curSum=0;openIdx.forEach(function(i){if(cur[i])curSum+=cur[i].eff});
  var nc=Math.max(pool.length,open.length),A=open.map(function(slot,k){var el=ELIG[slot]||[slot],ci=cur[openIdx[k]];var row=[];for(var j=0;j<nc;j++){var l=pool[j];
      row.push(!l?0:(l.pi.fp||[]).some(function(p){return el.indexOf(p)>=0})?-(l.eff+(ci&&ci.id===l.id?0.05:0)+(starters.indexOf(l.id)>=0?0.02:0)):1e6)}return row});
  var asg=hungarian(A),best={},optSum=0;asg.forEach(function(j,k){var l=pool[j];if(l&&A[k][j]<1e5){best[openIdx[k]]=l;optSum+=l.eff}});
  // Pair each incoming player with the starter they actually displace, following
  // legal slot-to-slot moves. Do not pair highest-proj-in with lowest-proj-out:
  // that can put a QB "over" a TE when the real sit is a different QB.
  function canPlay(l,slot){var el=ELIG[slot]||[slot];return !!(l&&(l.pi.fp||[]).some(function(p){return el.indexOf(p)>=0}))}
  var bestSlotOf={},curSlotOf={};openIdx.forEach(function(i){if(best[i])bestSlotOf[best[i].id]=i;if(cur[i])curSlotOf[cur[i].id]=i});
  var calls=[],used={};
  openIdx.forEach(function(i){
    var x=best[i];if(!x||used[x.id]||(cur[i]&&cur[i].id===x.id)||curSlotOf[x.id]!=null)return;
    var steps=[],slot=i,y=null,ok=true,n=0;
    while(n++<40){
      var dest=L.slots[slot],who=best[slot],occ=cur[slot];
      if(!who||!canPlay(who,dest)){ok=false;break}
      steps.push({slot:dest,x:who,from:occ});used[who.id]=1;
      if(!occ){y=null;break}
      var nxt=bestSlotOf[occ.id];
      if(nxt==null){y=occ;break}
      slot=nxt;
    }
    if(!ok||!steps.length)return;
    var g=x.eff-(y?y.eff:0);
    var lvl=g>=5&&(!y||g>=0.25*Math.max(1,y.proj))?2:g>=2?1:0,why=[];
    if(y&&(INJ_ZERO[y.pi.inj]||!y.pi.team||(D.gamesOk&&!y.g))){lvl=2;why.push(esc(y.pi.n)+(y.pi.team?(y.g?' is '+esc(y.pi.inj):' is on BYE'):' has no NFL team'))}
    else if(y&&y.pi.inj==='Doubtful'){lvl=Math.max(lvl,1);why.push(esc(y.pi.n)+' is Doubtful')}
    else if(y&&y.pi.inj==='Questionable'){lvl=Math.min(2,lvl+(g>=2?1:0));why.push(esc(y.pi.n)+' is Questionable')}
    if(x.pi.inj==='Questionable'){lvl=Math.max(0,lvl-1);why.unshift(esc(x.pi.n)+' is Questionable, check inactives')}
    var chain=steps.length>1;
    if(chain)why.unshift('Net +'+f1(g)+': start '+esc(x.pi.n)+' ('+f1(x.proj)+') at '+esc(steps[0].slot)+', '+steps.slice(1).map(function(s){return 'move '+esc(s.from.pi.n)+' to '+esc(s.slot)}).join(', ')+(y?', sit '+esc(y.pi.n)+' ('+f1(y.proj)+')':''));
    else why.unshift(y?'Projected '+f1(x.proj)+' vs '+f1(y.proj)+' (+'+f1(g)+')':'Fills an empty slot ('+f1(x.proj)+' proj)');
    var gx=x.g;if(gx&&gx.ou)why.push(esc(x.pi.team)+' game O/U '+gx.ou+(gx.line?' ('+esc(gx.line)+')':''));
    var c={x:x,y:y,slot:steps[0].slot,chain:chain?steps:null,gain:g,lvl:lvl,conf:['Coin flip','Lean','Strong'][lvl],why:why,kick:Math.min(x.g?+x.g.kick:9e15,y&&y.g?+y.g.kick:9e15)};
    if(lvl===2&&y)c.roast=SSR[(x.id.length+y.id.length+D.week)%SSR.length].replace('{X}',x.pi.n).replace('{Y}',y.pi.n).replace('{Y}',y.pi.n);
    calls.push(c);
  });
  calls=calls.filter(function(c){return c.gain>=0.3||!c.y}).sort(function(a,b){return b.gain-a.gain});
  return {L:L,calls:calls,gain:Math.max(0,optSum-curSum),cur:curSum,opt:optSum,link:'https://sleeper.com/leagues/'+L.id+'/team'}}
function callHeadline(c){if(c.chain&&c.chain.length>1){var mid=c.chain.slice(1).map(function(s){return 'move '+esc(s.from.pi.n)+' to '+esc(s.slot)}).join(', ');return 'Start '+esc(c.x.pi.n)+' at '+esc(c.chain[0].slot)+(mid?', '+mid:'')+(c.y?', sit '+esc(c.y.pi.n):'')}return 'Start '+esc(c.x.pi.n)+(c.y?' over '+esc(c.y.pi.n):'')+' <span class="muted small">('+esc(c.slot)+')</span>'}
function callsSummary(cs){if(!cs)return '';if(!cs.calls.length)return cs.locked?'Lineup locked':'Lineup\'s set ✅';var n=cs.calls.length;return n+' swap'+(n>1?'s':'')+' worth +'+f1(cs.gain)}
function startSit(L,me){var out=[],r=L.rosters[L.me],m=L.mu.filter(function(x){return x.roster_id===L.me})[0];if(!m)return out;
  var starters=m.starters||[],set={};starters.forEach(function(s){set[s]=1});
  var excl={};(r.reserve||[]).forEach(function(x){excl[x]=1});(r.taxi||[]).forEach(function(x){excl[x]=1});
  var bench=(r.players||[]).filter(function(x){return !set[x]&&!excl[x]});
  var link='https://sleeper.com/leagues/'+L.id+'/team';
  function bad(l){var pi=l.pi;if(!pi.team)return 'no NFL team';if(D.gamesOk&&!l.g)return 'BYE';if(pi.inj&&BAD_INJ[pi.inj])return BAD_INJ[pi.inj]+(pi.body?' ('+pi.body+')':'');return null}
  var usedBench={};
  L.slots.forEach(function(slot,i){var id=starters[i];var el=ELIG[slot]||[slot];
    var cand=bench.map(function(b){return playerLine(L,b,m.players_points)}).filter(function(b){return b.state==='pre'&&!bad(b)&&b.pi.fp.some(function(p){return el.indexOf(p)>=0})}).sort(function(a,b){return b.proj-a.proj});
    if(!id||id==='0'){var c0=cand[0];out.push({L:L,sev:'hi',ic:'⛔',t:'Empty '+slot+' slot',d:c0?'Best bench option: '+esc(c0.pi.n)+' ('+f1(c0.proj)+' proj)':'No eligible bench player',link:link,kick:null});return}
    var l=playerLine(L,id,m.players_points);if(l.state!=='pre'&&l.state!=='none')return;
    var b=bad(l),c=cand.filter(function(x){return !usedBench[x.id]})[0];
    if(b){out.push({L:L,sev:'hi',ic:'🚑',t:esc(l.pi.n)+' is '+b,d:'Starting at '+slot+'. '+(c?'Swap in '+esc(c.pi.n)+' ('+f1(c.proj)+' proj).':'No healthy eligible bench option.'),link:link,kick:l.g&&l.g.kick});if(c)usedBench[c.id]=1;return}
    if(c&&c.proj>=l.proj+3&&c.proj>=l.proj*1.2){out.push({L:L,sev:'md',ic:'🔁',t:'Bench '+esc(c.pi.n)+' > '+esc(l.pi.n),d:slot+': '+f1(c.proj)+' vs '+f1(l.proj)+' proj (+'+f1(c.proj-l.proj)+')'+(l.pi.inj?' · '+esc(l.pi.n)+' '+esc(l.pi.inj):''),link:link,kick:l.g&&l.g.kick});usedBench[c.id]=1}
    else if(l.pi.inj==='Questionable'){out.push({L:L,sev:'lo',ic:'❓',t:esc(l.pi.n)+' is Questionable',d:'Check inactives ~90 min before kickoff ('+(l.g?ETTIME.format(l.g.kick):'')+' ET).',link:link,kick:l.g&&l.g.kick})}
  });
  return out}

// ---------------- render: Sunday ----------------
function slotState(slot){var gs={};for(var t in D.games){var g=D.games[t];if(g.slot===slot)gs[g.id]=g}var a=Object.keys(gs).map(function(k){return gs[k]});
  if(!a.length)return '';if(a.every(function(g){return g.state==='post'}))return 'fin';if(a.some(function(g){return g.state==='in'}))return 'live';return ''}
function gameTag(l){if(!l.g)return '<span class="tag">BYE</span>';if(l.state==='in')return '<span class="tag lv">LIVE '+esc(l.g.detail)+'</span>';if(l.state==='post')return '<span class="tag">FINAL</span>';return ''}
function oppStr(l){if(!l.g)return '';var me=l.pi.team,o=l.g.teams.filter(function(t){return t.ab!==me})[0],h=l.g.teams.filter(function(t){return t.ab===me})[0];return o?((h&&h.ha==='home')?'vs ':'@ ')+o.ab:''}
function confLine(P){var sg=function(e){return P.done?e.base:e.imp},f=[],a=[];P.ent.forEach(function(e){var x=sg(e);if(Math.abs(x)<5e-4)return;(x>0?f:a).push('<b>'+esc(e.L.name)+'</b> '+(x>=0?'+':'−')+f1(Math.abs(x)*100)+'%')});
  var n=P.key;return '<div class="cfx">'+(f.length?'<span class="pe">Root for in</span> '+f.join(', '):'')+(f.length&&a.length?' · ':'')+(a.length?'<span class="ne">against in</span> '+a.join(', '):'')+' → <b class="'+(n>=0?'pe':'ne')+'">net '+(n>=0?'ROOT FOR':'ROOT AGAINST')+' '+(n>=0?'+':'−')+f1(Math.abs(n)*100)+'%</b></div>'}
function benchNote(P){var b=(D.bench||{})[P.id];if(!b||!b.length)return '';return '<div class="bnote">Your bench: '+b.map(esc).join(', ')+' (not counted)</div>'}
function rowHTML(P,side,max,mirror){var l=P.line,pi=l.pi,v=P.key,w=Math.max(4,Math.round(Math.abs(v)/max*100));
  if(mirror)return '<div class="row mirror">'+head(P.id)+'<div class="mid"><div class="pn">'+esc(pi.n)+' <span class="tag cf">CONFLICT</span></div><div class="meta">'+posChip(pi.pos)+'<span>'+esc(pi.team||'FA')+' '+esc(oppStr(l))+'</span>'+gameTag(l)+'</div>'+confLine(P)+'<div class="bnote">Listed in full under '+(v>=0?'Root For':'Root Against')+' (net).</div>'+benchNote(P)+'</div></div>';
  var ents=P.ent.slice().sort(function(a,b){return Math.abs(b.base)-Math.abs(a.base)});
  var tags=(P.conf?'<span class="tag cf">CONFLICT</span>':'')+(P.ent.some(function(e){return e.who==='pick'})?'<span class="tag">🎯 pick</span>':'')+(P.ent.some(function(e){return e.who==='rival'})?'<span class="tag">👀 rival</span>':'')+(P.ent.some(function(e){return /offset ×/.test(e.tag)})?'<span class="tag">🔗 stack offset</span>':'');
  var live=l.state!=='pre'&&l.g?' · <b>'+f1(P.ent[0].act)+'</b> pts':'';
  return '<details class="row '+(P.done?'done':'')+'" data-k="r'+P.id+'"'+(UI.open['r'+P.id]?' open':'')+'><summary>'+head(P.id)+'<div class="mid"><div class="pn">'+esc(pi.n)+(window.faBadge?faBadge(P.id):'')+' '+(pi.inj?'<span class="inj">'+esc(pi.inj.toUpperCase().slice(0,4))+'</span>':'')+'</div><div class="meta">'+posChip(pi.pos)+'<span>'+esc(pi.team||'FA')+' '+esc(oppStr(l))+'</span>'+gameTag(l)+'<span class="lgs">'+P.nL+' league'+(P.nL>1?'s':'')+'</span>'+tags+'</div>'+(P.conf?confLine(P):'')+benchNote(P)+'</div><div class="imp"><div class="lbl">'+(P.done?'Done':label(v)+' <small class="ipct">'+Math.round(Math.abs(v)*100)+'%</small>')+'</div><div class="ibar"><i style="width:'+w+'%"></i></div><div class="pp">'+projRange(P)+' proj'+live+'</div></div></summary><div class="det">'+
    '<div class="small muted" style="margin-bottom:4px">Impact = win-odds swing if he scores his projection vs zero: points still to come × how close the matchup is (closeness 1.0 = coin flip, ~0.3 = blowout). Huge ≥30% total, Big ≥15%, Moderate ≥6%.</div>'+ents.map(function(e){var sg=(P.done?e.base:e.imp);return '<div><span><b>'+esc(e.L.name)+'</b> · '+esc(e.tag)+(e.m!=null&&!P.done?'<br><span class="muted small">'+f1(e.rem!=null?e.rem:e.proj)+' pts to come · your proj margin '+(e.m>=0?'+':'−')+f1(Math.abs(e.m))+' · closeness ×'+e.cl.toFixed(2)+(e.cl>=0.8?' (close)':e.cl<0.45?' (blowout)':'')+'</span>':'')+'</span><span class="'+(sg>=0?'pe':'ne')+'">'+(sg>=0?'+':'−')+f1(Math.abs(sg)*100)+'% swing</span></div>'}).join('')+'</div></details>'}
// remember start/sit calls made before lock so the weekly report card can say whether they were followed
function logCalls(R){if(!R||!R.L)return;var L=R.L,k='wh:calls:'+D.season+':'+D.week+':'+L.id,o=LS.get(k)||{},m=L.mu.filter(function(x){return x.roster_id===L.me})[0],st=(m&&m.starters)||[],now=Date.now(),ch=false,cur={};
  (R.calls||[]).forEach(function(c){if(!c.y)return;var key=c.x.id+'>'+c.y.id;cur[key]=1;var e=o[key];if(!e||e.g!==+c.gain.toFixed(1)||e.lvl!==c.lvl){o[key]={x:c.x.id,y:c.y.id,lvl:c.lvl,g:+c.gain.toFixed(1),at:now};ch=true}});
  function lk(id){var g=gameOf(pinfo(id).team);return g&&(g.state!=='pre'||g.kick<=now)}
  Object.keys(o).forEach(function(key){if(cur[key])return;var e=o[key];if(lk(e.x)||lk(e.y))return;if(st.indexOf(e.x)<0){delete o[key];ch=true}});// withdrawn (not followed, no longer recommended)
  if(ch)LS.set(k,o)}
// late-game math: when few players remain (or SNF/MNF), "You need X from Waddle to win (≈38%)". Normal approx; per-player sd ≈ max(2.5, 0.5×proj remaining).
function lateCalc(c){function rl(l){return l.state!=='post'&&l.rem>0.05}var a=c.me.lines.filter(rl),b=c.op.lines.filter(rl),n=a.length+b.length;if(!n||c.me.lines.length-c.me.ytp+c.op.lines.length-c.op.ytp===0)return null;
  var d=new Date(),wd=d.getDay(),h=d.getHours(),late=n<=4||wd===1||wd===2||(wd===0&&h>=19)||(wd===4&&h>=20);if(!late)return null;
  var ra=0,rb=0,v=0;a.forEach(function(l){ra+=l.rem;v+=Math.pow(Math.max(2.5,0.5*l.rem),2)});b.forEach(function(l){rb+=l.rem;v+=Math.pow(Math.max(2.5,0.5*l.rem),2)});
  var gap=c.op.actSum-c.me.actSum;if(n>6)return null;var p=Phi((ra-rb-gap)/Math.sqrt(v||1));
  function nm(x){return x.length<=3?x.map(function(l){return l.pi.n.split(' ').slice(-1)[0]}).join(' + '):x.length+' players'}
  if(a.length&&(gap>0||!b.length&&gap>-0.05))return {t:'You need '+f1(Math.max(0,gap+rb))+' from '+nm(a)+' to win',p:p,good:false};
  if(b.length)return {t:(ownerOf(c.L,c.L.opp).name)+' needs '+f1(Math.max(0,-gap+ra))+' from '+nm(b),p:p,good:true};return null}
function lateMath(c){var x=lateCalc(c);return x?'<div class="small late" style="margin-top:4px;color:'+(x.p>=0.5?'var(--for)':'var(--ag)')+'">🧮 '+esc(x.t)+' <b>(you '+(x.p<0.01?'&lt;1':x.p>0.99?'&gt;99':'≈'+Math.round(x.p*100))+'%)</b></div>':''}
var SHORT={wed:'Wed',thu1:'Thu 1pm',thu2:'Thu 4:30',thu3:'TNF',thu:'TNF',fri:'Friday',sat1:'Sat Early',sat2:'Sat Late',sat3:'Sat Night',sat:'Saturday',sunam:'London',sun:'Sunday',early:'Early',late:'Late',snf:'SNF',mon:'MNF',oth:'Other'};
var SUNS={sunam:1,sun:1,early:1,late:1,snf:1};
function bankLabel(me,op){var order=SLOTS.map(function(s){return s[0]}),done={},pre={};me.lines.concat(op.lines).forEach(function(l){if(l.state==='post')done[l.slot]=1;else if(l.state==='pre')pre[l.slot]=1});
  var d=order.filter(function(k){return done[k]}),p=order.filter(function(k){return pre[k]});if(!p.length)return 'FINAL';
  var next=p[0],allBeforeSun=d.every(function(k){return !SUNS[k]&&k!=='mon'});
  var ahead=SUNS[next]&&allBeforeSun?'Sunday':SHORT[next]||next;
  return (d.length?d.map(function(k){return SHORT[k]||k}).join('+')+' banked · ':'')+ahead+' ahead'}
function scoreCard(c,prev){var L=c.L,me=c.me,op=c.op,mo=ownerOf(L,L.me),oo=ownerOf(L,L.opp),started=me.ytp<me.lines.length||op.ytp<op.lines.length,anyLive=me.live+op.live>0;
  var mp=started?me.actSum:me.proj,opp=started?op.actSum:op.proj,ch=prev&&(Math.abs(prev[0]-mp)>0.01||Math.abs(prev[1]-opp)>0.01);
  function tm(o,s,pts,lead){return '<div class="tm'+(lead?' lead':'')+'">'+(o.av?'<img class="av" loading="lazy" alt="" src="'+o.av+'">':'<span class="av"></span>')+'<div class="nm">'+esc(o.name)+'<small>'+s.ytp+' yet to play'+(s.live?' · '+s.live+' live':'')+'</small></div><div class="pts"><b>'+f1(pts)+'</b><small>'+(started?'proj '+f1(s.fin):'projected')+'</small></div></div>'}
  function lu(s){return s.lines.map(function(l){return '<div class="p '+l.state+'"><span><span class="slot">'+esc(l.pi.pos)+'</span><span class="'+(l.state==='post'?'gdone':'')+'">'+esc(l.pi.n)+gmk(l.state)+'</span></span><b>'+(l.state==='pre'?f1(l.proj):f1(l.act))+'</b></div>'}).join('')}
  return '<details class="sc'+(ch?' flash':'')+'" data-k="c'+L.id+'"'+(UI.openCards[L.id]?' open':'')+'><summary><div class="ln"><span>'+esc(L.name)+hq(L)+'</span><span>'+(anyLive?'<span class="live">● LIVE</span>':started?(me.rem+op.rem<0.05?'FINAL':bankLabel(me,op)):'WK '+D.week)+'</span></div>'+tm(mo,me,mp,me.fin>=op.fin)+tm(oo,op,opp,op.fin>me.fin)+'<div class="wp"><b style="color:'+(me.odds>=0.5?'var(--for)':'var(--ag)')+'">'+pct(me.odds)+'</b><div class="bar"><i style="width:'+Math.round(me.odds*100)+'%"></i></div><span class="muted">win odds</span></div>'+lateMath(c)+(typeof ROASTS!=='undefined'?'<div class="roast">'+ROASTS.card(c,started)+'</div>':'')+'</summary><div class="lu"><div><h4>You</h4>'+lu(me)+'</div><div><h4>'+esc(oo.name)+'</h4>'+lu(op)+'</div></div></details>'}
var PREV={};
function renderSunday(el){
  if(!D.leagues.length){el.innerHTML='<section class="panel"><h2>Sunday</h2><div class="empty">No active leagues with matchups found for week '+D.week+'.</div>'+skippedHTML()+'</section>';return}
  var M=computeAll();D.M=M;var now=Date.now();
  // lock banner
  var next=Object.keys(D.games).map(function(k){return D.games[k]}).filter(function(g){return g.state==='pre'}).sort(function(a,b){return a.kick-b.kick})[0];
  var hi=M.flags.filter(function(f){return f.sev==='hi'});
  var banner='';if(next){var mins=Math.round((next.kick-now)/6e4),hh=Math.floor(mins/60),mm=mins%60;banner='<div class="box" style="margin-bottom:12px;border-color:'+(hi.length?'rgba(255,107,107,.5)':'rgba(255,199,44,.35)')+'"><b style="font-family:var(--disp);letter-spacing:.06em;color:var(--gold)">⏱ NEXT LOCK '+(mins>0?'IN '+(hh>=24?Math.floor(hh/24)+'d '+(hh%24)+'h':(hh?hh+'h ':'')+mm+'m'):'NOW')+'</b> <span class="muted">· '+esc(next.name)+' · '+ETTIME.format(next.kick)+' ET</span>'+(hi.length?'<div style="margin-top:4px;color:var(--ag);font-weight:700">'+hi.length+' lineup issue'+(hi.length>1?'s':'')+' to fix: '+hi.map(function(f){return f.t+' ('+esc(f.L.name)+')'}).join('; ')+'</div>':'<div class="small muted" style="margin-top:3px">No empty, Out, IR or bye starters 👍</div>')+stampHTML()+'</div>'}
  // cards sorted by closeness (finished last)
  var cards=M.cards.slice().sort(function(a,b){var fa=a.me.rem+a.op.rem<0.05,fb=b.me.rem+b.op.rem<0.05;if(fa!==fb)return fa?1:-1;return Math.abs(a.me.odds-0.5)-Math.abs(b.me.odds-0.5)});
  var cardsH=cards.map(function(c){var h=scoreCard(c,PREV[c.L.id]);PREV[c.L.id]=[c.me.lines.some(function(l){return l.state!=='pre'})||c.op.lines.some(function(l){return l.state!=='pre'})?c.me.actSum:c.me.proj,c.me.lines.some(function(l){return l.state!=='pre'})||c.op.lines.some(function(l){return l.state!=='pre'})?c.op.actSum:c.op.proj];return h}).join('');
  var rec=cards.reduce(function(a,c){a.x+=c.me.odds;return a},{x:0});
  // slot chips
  var rootPs=M.players.map(scopeRootPlayer).filter(Boolean);
  var cnt={all:0};rootPs.forEach(function(P){if(Math.abs(P.key)<1e-4)return;cnt.all++;cnt[P.line.slot]=(cnt[P.line.slot]||0)+1});
  var hol=isHolidaySlate(),side=(UI.side==='auto'?(hol?'game':'both'):UI.side);
  var chips='<div class="chips" id="chips">'+[['all','All']].concat(SLOTS).filter(function(s){return s[0]==='all'||cnt[s[0]]}).map(function(s){var st=s[0]==='all'?'':slotState(s[0]);var lb=s[0]==='all'?'All':slotChipLabel(s[0],cnt);return '<button class="chip'+(UI.slot===s[0]?' on':'')+'" data-s="'+s[0]+'">'+lb+'<span class="c"> '+(cnt[s[0]]||0)+'</span>'+(st==='live'?'<span class="st">● LIVE</span>':st==='fin'?'<span class="st fin">✓</span>':'')+'</button>'}).join('')+'</div>';
  var POS=['all','QB','RB','WR','TE'],posOf=function(P){var pi=P.line.pi;return pi.pos||((pi.fp||[])[0])};
  chips+='<div class="chips" id="pchips">'+[['game','By Game'],['both','For + Against'],['for','Root For'],['ag','Root Against']].map(function(x){return '<button class="chip'+(side===x[0]?' on':'')+'" data-sd="'+x[0]+'">'+x[1]+'</button>'}).join('')+'<span style="flex:0 0 8px"></span>'+POS.map(function(p){return '<button class="chip'+(UI.pos===p?' on':'')+'" data-p="'+p+'">'+(p==='all'?'All pos':p)+'</button>'}).join('')+'</div>';
  var inSlot=rootPs.filter(function(P){return Math.abs(P.key)>=1e-4&&(UI.slot==='all'||P.line.slot===UI.slot)&&(UI.pos==='all'||posOf(P)===UI.pos)});
  var fr=inSlot.filter(function(P){return P.key>0}).sort(function(a,b){return (a.done-b.done)||b.key-a.key}),ag=inSlot.filter(function(P){return P.key<0}).sort(function(a,b){return (a.done-b.done)||a.key-b.key});
  // conflicts: full (net) row in the net list + a compact mirror row in the other list, so "your starter" never disappears from Root For
  var sgn=function(P,pos){return P.ent.some(function(e){var x=P.done?e.base:e.imp;return pos?x>5e-4:x<-5e-4})};
  var frM=inSlot.filter(function(P){return P.conf&&P.key<0&&sgn(P,1)}),agM=inSlot.filter(function(P){return P.conf&&P.key>0&&sgn(P,0)});frM.forEach(function(P){P._m=1});agM.forEach(function(P){P._m=1});
  fr=fr.concat(frM.map(function(P){return {mirror:P}}));ag=ag.concat(agM.map(function(P){return {mirror:P}}));
  var max=Math.max.apply(null,[0.01].concat(rootPs.map(function(P){return Math.abs(P.key)})));
  function lst(arr,cls,title){var lim=UI.all[cls]?arr.length:15,more=arr.length-lim;return '<div class="list '+cls+'"><div class="lh '+cls+'">'+title+'<span>'+arr.length+' players</span></div>'+(arr.length?arr.slice(0,lim).map(function(P){return P.mirror?rowHTML(P.mirror,cls,max,true):rowHTML(P,cls,max)}).join(''):'<div class="empty">Nobody in this slot.</div>')+(more>0?'<button class="chip more" data-more="'+cls+'" style="margin:8px auto;display:block">Show '+more+' more</button>':'')+'</div>'}
  function byGameHTML(){
    var gmap={},gs=[];for(var t in D.games){var g=D.games[t];if(!gmap[g.id]){gmap[g.id]=1;if(UI.slot==='all'||g.slot===UI.slot)gs.push(g)}}
    gs.sort(function(a,b){return (+a.kick)-(+b.kick)||String(a.name).localeCompare(String(b.name))});
    var pByG={};inSlot.forEach(function(P){var g=P.line.g;if(!g)return;(pByG[g.id]=pByG[g.id]||[]).push(P)});
    function shortNm(pi){if(pi.pos==='DEF')return (pi.team||pi.n)+' D/ST';var s=String(pi.n||'').replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i,'').trim();return s.split(' ').slice(-1)[0]||pi.n}
    // off-matchup Pick Watch & Rival Watch context per NFL game
    var wByG={};
    D.leagues.forEach(function(L){
      var seenRid={};
      (L.picks||[]).forEach(function(p){if(!p.near||p.rid===L.me||!L.sides||!L.sides[p.rid])return;
        var st=p.st||{};if(p.inPO&&!(st.bubble>0.12))return;seenRid[p.rid]=1;
        var owner=ownerOf(L,p.rid).name,why=p.inPO?'bubble':'low max PF';
        var byG={};L.sides[p.rid].lines.forEach(function(l){if(!l.g)return;(byG[l.g.id]=byG[l.g.id]||[]).push(shortNm(l.pi))});
        Object.keys(byG).forEach(function(gid){(wByG[gid]=wByG[gid]||[]).push({k:'pick',txt:'🎯 '+esc(owner)+' ('+esc(L.name)+' '+esc(p.label)+', want '+why+'): '+esc(byG[gid].slice(0,3).join(', '))+(byG[gid].length>3?' +'+(byG[gid].length-3):'')})})});
      (L.rivals||[]).forEach(function(r){if(r.rid===L.me||r.rid===L.opp||seenRid[r.rid]||!L.sides||!L.sides[r.rid])return;
        var owner=ownerOf(L,r.rid).name;
        var byG={};L.sides[r.rid].lines.forEach(function(l){if(!l.g)return;(byG[l.g.id]=byG[l.g.id]||[]).push(shortNm(l.pi))});
        Object.keys(byG).forEach(function(gid){(wByG[gid]=wByG[gid]||[]).push({k:'rival',txt:'👀 '+esc(owner)+' ('+esc(L.name)+' '+r.w+'-'+r.l+'): '+esc(byG[gid].slice(0,3).join(', '))+(byG[gid].length>3?' +'+(byG[gid].length-3):'')})})});
    });
    if(UI.pos!=='all')gs=gs.filter(function(g){return (pByG[g.id]||[]).length>0});
    if(!gs.length)return '<div class="empty">No games match this filter.</div>';
    var etDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'});
    var etHead=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',month:'short',day:'numeric'});
    var days=[],dmap={};
    gs.forEach(function(g){var k=g.kick&&!g.kick._approx?etDay.format(g.kick):g.slot;if(!dmap[k]){dmap[k]={k:k,gs:[]};days.push(dmap[k])}dmap[k].gs.push(g)});
    function pRow(P){var l=P.line,pi=l.pi,v=P.key,pos=v>=0;
      var forLs=[],agLs=[];P.ent.forEach(function(e){var x=P.done?e.base:e.imp;if(x>5e-4)forLs.push(e.L.name);else if(x<-5e-4)agLs.push(e.L.name)});
      var why='';
      if(P.conf)why='<span class="tag cf">CONFLICT</span> '+(forLs.length?'<span class="pe">For:</span> '+esc(forLs.join(', ')):'')+(forLs.length&&agLs.length?' · ':'')+(agLs.length?'<span class="ne">Vs:</span> '+esc(agLs.join(', ')):'');
      else if(pos)why=esc(forLs.join(', '));
      else why='vs you: '+esc(agLs.join(', '));
      var bn=(D.bench||{})[P.id];var live=l.state!=='pre'&&l.g?' · <b>'+f1(P.ent[0].act)+'</b> pts':'';
      return '<div class="rg-pr '+(pos?'for':'ag')+(P.done?' done':'')+'">'+head(P.id)+'<div class="rg-pm"><div class="rg-pn"><b>'+esc(pi.n)+'</b> '+posChip(pi.pos)+' <span class="muted small">'+esc(pi.team||'')+'</span>'+(pi.inj?' <span class="inj">'+esc(String(pi.inj).toUpperCase().slice(0,4))+'</span>':'')+'</div><div class="small muted">'+why+(bn&&bn.length?' · <i>bench: '+esc(bn.join(', '))+'</i>':'')+'</div></div><div class="rg-pi"><b class="'+(pos?'pe':'ne')+'">'+(pos?'+':'−')+f1(Math.abs(v)*100)+'%</b><small class="muted">'+projRange(P)+' proj'+live+'</small></div></div>'}
    function lionsNote(g,gfr,gag){
      var hasDet=g.teams.some(function(t){return t.ab==='DET'});if(!hasDet||g.slot.indexOf('thu')!==0)return '';
      var detF=gfr.filter(function(P){return P.line.pi.team==='DET'}).map(function(P){return shortNm(P.line.pi)});
      var detA=gag.filter(function(P){return P.line.pi.team==='DET'}).map(function(P){return shortNm(P.line.pi)});
      var oppF=gfr.filter(function(P){return P.line.pi.team!=='DET'}).map(function(P){return shortNm(P.line.pi)});
      if(oppF.length&&detA.length)return '<div class="rg-lions">🦁 <b>Lions Thanksgiving dilemma:</b> You start '+esc(oppF.join(', '))+' while facing '+esc(detA.join(' & '))+' — pull for a Honolulu Blue W on defense &amp; Monty/St. Brown while '+esc(oppF.join('/'))+' pile up yardage!</div>';
      if(detF.length)return '<div class="rg-lions">🦁 <b>Lions Thanksgiving at Ford Field:</b> Forward Down the Field — root for '+esc(detF.join(' & '))+' to feast and Detroit to roll!</div>';
      return '<div class="rg-lions">🦁 <b>Lions Thanksgiving at Ford Field:</b> Grab the turkey leg and pull for Honolulu Blue!</div>'}
    return days.map(function(d){
      var g0=d.gs[0],wd=g0.kick&&!g0.kick._approx?_ETWD.format(g0.kick):'';
      var mmdd=d.k.length===10?d.k.slice(5):'';
      var title=g0.kick&&!g0.kick._approx?etHead.format(g0.kick):SLOTNAME[g0.slot]||d.k;
      var badge='';
      if(mmdd==='11-25'||(wd==='Wed'&&hol))badge='<span class="pill y">🦃 THANKSGIVING EVE</span>';
      else if(wd==='Thu'&&d.gs.length>=2)badge='<span class="pill y">🦃 THANKSGIVING · '+d.gs.length+' GAMES</span>';
      else if(mmdd==='11-27'||(wd==='Fri'&&hol))badge='<span class="pill y">🛍️ BLACK FRIDAY</span>';
      else if(wd==='Sat'&&d.gs.length>=2)badge='<span class="pill y">🏈 SATURDAY · '+d.gs.length+' GAMES</span>';
      var cards=d.gs.map(function(g){
        var ps=(pByG[g.id]||[]).slice();
        var gfr=ps.filter(function(P){return P.key>0}).sort(function(a,b){return b.key-a.key});
        var gag=ps.filter(function(P){return P.key<0}).sort(function(a,b){return a.key-b.key});
        var net=ps.reduce(function(a,P){return a+P.key},0);
        var aw=g.teams.filter(function(t){return t.ha==='away'})[0]||g.teams[0],hm=g.teams.filter(function(t){return t.ha==='home'})[0]||g.teams[1];
        var matchTitle='<b>'+esc(aw.ab)+'</b>'+(aw.rec?' <span class="muted small">('+esc(aw.rec)+')</span>':'')+' @ <b>'+esc(hm.ab)+'</b>'+(hm.rec?' <span class="muted small">('+esc(hm.rec)+')</span>':'');
        if(aw.ab==='DET'||hm.ab==='DET')matchTitle+=' <span class="tag">🦁</span>';
        var stTag=g.state==='in'?'<span class="tag lv">● LIVE '+aw.score+'–'+hm.score+' · '+esc(g.detail)+'</span>':g.state==='post'?'<span class="tag">FINAL '+aw.score+'–'+hm.score+'</span>':'';
        var lean=!ps.length?'<span class="rg-v neu">NO H2H</span>':(gfr.length&&!gag.length)?'<span class="rg-v for">ROOT FOR</span>':(gag.length&&!gfr.length)?'<span class="rg-v ag">PURE FADE</span>':net>=0.06?'<span class="rg-v for">LEAN FOR +'+Math.round(net*100)+'%</span>':net<=-0.06?'<span class="rg-v ag">LEAN FADE −'+Math.round(Math.abs(net)*100)+'%</span>':'<span class="rg-v mix">SPLIT / HEDGE</span>';
        var meta=[(ETTIME.format(g.kick)+(g.kick._approx?'':' ET')),g.tv?esc(g.tv):'',g.line?esc(g.line):'',g.ou?'O/U '+g.ou:''].filter(Boolean).join(' · ');
        var ws=(wByG[g.id]||[]).slice(0,3);
        if(!ps.length&&!ws.length){
          return '<div class="rg-game quiet"><div class="rg-gh"><div class="rg-gt">'+matchTitle+'</div><div class="rg-gr">'+stTag+lean+'</div></div><div class="small muted">'+meta+' · No starters in your matchups</div></div>'}
        return '<div class="rg-game'+(g.state==='post'?' done':'')+'"><div class="rg-gh"><div class="rg-gt">'+matchTitle+'</div><div class="rg-gr">'+stTag+lean+'</div></div>'+
          '<div class="rg-gm">'+meta+'</div>'+lionsNote(g,gfr,gag)+
          (gfr.length?'<div class="rg-sec"><div class="rg-sh for">ROOT FOR ('+gfr.length+')</div>'+gfr.map(pRow).join('')+'</div>':'')+
          (gag.length?'<div class="rg-sec"><div class="rg-sh ag">ROOT AGAINST ('+gag.length+')</div>'+gag.map(pRow).join('')+'</div>':'')+
          (ws.length?'<div class="rg-watch">'+ws.map(function(w){return '<div>'+w.txt+'</div>'}).join('')+'</div>':'')+
          '</div>'}).join('');
      return '<div class="rg-day"><div class="rg-dh"><span>'+esc(title)+'</span>'+badge+'</div>'+cards+'</div>';
    }).join('');
  }
  var conf=rootPs.filter(function(P){return P.conf}).sort(function(a,b){return Math.abs(b.key)-Math.abs(a.key)});
  var confH=conf.length?conf.map(function(P){return '<div class="flag"><div class="ic">'+head(P.id)+'</div><div class="fx"><div class="ft">'+esc(P.line.pi.n)+' <span class="pill '+(P.key>=0?'g':'r')+'">'+(P.key>=0?'ROOT FOR':'ROOT AGAINST')+'</span> <span class="muted small">net '+(P.key>=0?'+':'−')+f1(Math.abs(P.key)*100)+'%</span></div><div class="small muted">'+P.ent.map(function(e){var s=P.done?e.base:e.imp;return '<span class="'+(s>=0?'pe':'ne')+'">'+(s>=0?'+':'−')+f1(Math.abs(s)*100)+'%</span> '+esc(e.L.name)+' ('+esc(e.tag)+')'}).join(' · ')+'</div></div></div>'}).join(''):'<div class="empty">No conflicts this week. Clean conscience.</div>';
  var flags=M.flags.slice().sort(function(a,b){var o={hi:0,md:1,lo:2};return o[a.sev]-o[b.sev]});
  var CC={2:'g',1:'y',0:''};
  var callsH=D.leagues.map(function(L){var cs=L.calls;if(!cs)return '';var fl=flags.filter(function(f){return f.L===L&&!(f.sev==='hi'&&cs.calls.length)});
    return '<div class="box" style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:2px 0">'+esc(L.name)+hq(L)+'</h3><a class="small" href="'+cs.link+'" target="_blank" rel="noopener">Set lineup in Sleeper ↗</a></div>'+
     '<div class="small muted">'+callsSummary(cs)+(cs.calls.length?' · open slots proj '+f1(cs.cur)+' → '+f1(cs.opt):'')+'</div>'+
     cs.calls.map(function(c){return '<div class="flag"><div class="ic">'+head(c.x.id)+'</div><div class="fx"><div class="ft">'+callHeadline(c)+' <span class="pill '+CC[c.lvl]+'">'+c.conf.toUpperCase()+'</span></div><div class="small">'+(c.chain?'net <b>+'+f1(c.gain)+'</b>':('<b style="color:var(--for)">'+f1(c.x.proj)+'</b>'+(c.y?' vs <b style="color:var(--ag)">'+f1(c.y.proj)+'</b>':'')+' proj · <b>+'+f1(c.gain)+'</b>'))+(c.kick<9e15?' · locks '+ETTIME.format(new Date(c.kick))+' ET':'')+'</div><div class="small muted">'+c.why.join(' · ')+'</div>'+(c.roast?'<div class="small" style="color:var(--gold);font-style:italic">🦦 '+esc(c.roast)+'</div>':'')+'</div></div>'}).join('')+
     fl.map(function(f){return '<div class="flag sev-'+f.sev+'"><div class="ic">'+f.ic+'</div><div class="fx"><div class="ft">'+f.t+'</div><div class="small muted">'+f.d+'</div></div></div>'}).join('')+'</div>'}).join('');
  var callsSec='<section class="panel"><h2>🧠 Start/Sit Calls <small>WEEK '+D.week+'</small></h2>'+callsH+stampHTML()+'<div class="hint">Optimal lineup from Sleeper projections under each league\'s slots &amp; scoring (FLEX/SUPER_FLEX included). A swap is only suggested if the bench player is eligible for that exact slot, or a legal chain of slot moves is spelled out. Players whose games have kicked off are locked in place. Out/IR/bye count as 0, Doubtful at 25%. Strong = +5 or more and 25%+ better (or replacing an Out/bye starter); Lean = +2 or more; Questionable on the incoming player drops it a level.</div></section>';
  var pk=M.picks.filter(function(x){return x.p.round<=2&&+x.p.season===+x.L.raw.season+1}).sort(function(a,b){return b.p.w-a.p.w});
  var pkH=pk.length?'<section class="panel"><h2>🎯 Pick Watch <small><a href="#picks">ALL PICKS →</a></small></h2><div class="hint">Teams whose picks you own: a loss and a low max PF (best possible lineup, bench included) both move your pick earlier. Reference only; not part of the Rooting Guide.</div>'+(window.PWV?(function(){var cs=PWV.cards();return '<div class="small" style="margin:4px 0 8px">'+PWV.summary(cs)+'</div><div class="pwg">'+cs.slice(0,3).map(function(t){return PWV.card(t)}).join('')+'</div>'+(cs.length>3?'<a class="small" href="#live">+'+(cs.length-3)+' more on Live →</a>':'')})():pk.slice(0,4).map(pickRow).join(''))+pickRootHTML(pk,true)+'</section>':'';
  el.innerHTML=banner+callsSec+'<section class="panel"><h2>📺 Scoreboard <small>'+cards.length+' LEAGUES · EXP. WINS '+f1(rec.x)+'</small></h2><div class="sbs">'+cardsH+'</div><div class="hint" style="margin-top:6px">Tap a card for both lineups. Sorted by closest game. '+(isWindow()?'Auto-refreshing every 60s.':'Auto-refresh kicks in during game windows.')+'</div></section>'+
   newsStripHTML()+
   '<section class="panel"><h2>📣 Rooting Guide <small>WEEK '+D.week+'</small></h2>'+chips+(side==='game'?byGameHTML():'<div class="cols">'+(side!=='ag'?lst(fr,'for','ROOT FOR'):'')+(side!=='for'?lst(ag,'ag','ROOT AGAINST'):'')+'</div>')+'<div class="hint">Head-to-head only: your starters are Root For, your opponents\' starters are Root Against. Impact = projected points still to come × how close that matchup is (win-probability swing), '+rootSumPhrase()+'. Pick Watch and Rival Watch stay in their own sections and don\'t move this list.</div></section>'+
   '<section class="panel"><h2>⚔️ Conflicts</h2>'+confH+'</section>'+
   pkH+skippedHTML();
  $$('#chips .chip',el).forEach(function(b){b.onclick=function(){UI.slot=b.getAttribute('data-s');renderSunday(el)}});
  $$('[data-strefresh]',el).forEach(function(b){b.onclick=function(){b.disabled=true;b.textContent='Refreshing…';refreshStatus(true)}});
  $$('#pchips [data-p]',el).forEach(function(b){b.onclick=function(){UI.pos=b.getAttribute('data-p');renderSunday(el)}});
  $$('#pchips [data-sd]',el).forEach(function(b){b.onclick=function(){UI.side=b.getAttribute('data-sd');renderSunday(el)}});
  $$('[data-more]',el).forEach(function(b){b.onclick=function(){UI.all[b.getAttribute('data-more')]=1;renderSunday(el)}});
  $$('details',el).forEach(function(d){d.addEventListener('toggle',function(){var k=d.getAttribute('data-k')||'';if(k[0]==='c')UI.openCards[k.slice(1)]=d.open;else UI.open[k]=d.open})});
}
// ---------------- Pick Watch: Root Against for your picks (max-PF leverage, bench counts) ----------------
function pickRoot(picks){var T={};picks.forEach(function(x){var p=x.p,st=p.st;if(!p.near||!st||!st.wk||!st.wk.lines)return;var key=x.L.id+':'+p.rid;
    var t=T[key]=T[key]||{L:x.L,rid:p.rid,st:st,labels:[],k:0};t.labels.push(p.label);t.k+=MPF_K*p.w*st.pNon*(p.spp||0)});
  return Object.keys(T).map(function(k){var t=T[k],all=standings(t.L),avg=0,n=0;Object.keys(all).forEach(function(r){if(all[r].wk.lines){avg+=all[r].wk.tot;n++}});t.avg=n?avg/n:0;
    t.pl=Object.keys(t.st.wk.lines).map(function(id){var l=t.st.wk.lines[id],w=t.st.wk.set[id]?1:0.35;return {l:l,best:!!t.st.wk.set[id],imp:t.k*w*l.rem}}).filter(function(z){return z.l.rem>0.3}).sort(function(a,b){return b.imp-a.imp});
    t.tot=t.pl.reduce(function(a,z){return a+z.imp},0);return t}).sort(function(a,b){return b.tot-a.tot})}
function pickRootHTML(picks,compact){var T=pickRoot(picks);if(!T.length)return '';var mx=Math.max.apply(null,[1e-9].concat(T.map(function(t){return t.pl[0]?t.pl[0].imp:0})));
  function prow(z,t){var l=z.l,pi=l.pi;return '<div class="flag" style="padding:6px 0"><div class="ic">'+head(l.id)+'</div><div class="fx"><div class="ft">'+esc(pi.n)+' '+posChip(pi.pos)+' '+gameTag(l)+(z.best?'':' <span class="tag">BENCH · 35%</span>')+(compact?' <span class="muted small">'+esc(ownerOf(t.L,t.rid).name)+'</span>':'')+'</div><div class="small muted">'+(l.state==='pre'?f1(l.proj)+' proj':f1(l.act)+' so far · '+f1(l.rem)+' to come')+'</div></div><div class="imp" style="min-width:56px"><i style="display:block;height:6px;border-radius:3px;background:var(--ag);width:'+Math.max(6,Math.round(100*z.imp/mx))+'%"></i></div></div>'}
  function thead(t){var s=t.st,mv=s.slot0&&s.slot0!==s.slot?(s.slot<s.slot0?' <span style="color:var(--for)">▲ from #'+s.slot0+'</span>':' <span style="color:var(--ag)">▼ from #'+s.slot0+'</span>'):'';
    return '<div class="small"><b>'+esc(ownerOf(t.L,t.rid).name)+'</b> <span class="pill y">'+esc(t.labels.join(' + '))+'</span> <span class="muted">'+esc(t.L.name)+'</span></div><div class="small muted">This week best lineup: '+f1(s.wk.act)+' banked · '+f1(s.wk.tot)+' live+proj vs league avg '+f1(t.avg)+' · proj pick <b style="color:var(--gold)">#'+s.slot+'</b>'+mv+(s.po?' (playoff spot, picks late)':'')+'</div>'}
  if(compact){var all=[];T.forEach(function(t){t.pl.forEach(function(z){all.push({z:z,t:t})})});all.sort(function(a,b){return b.z.imp-a.z.imp});
    return '<h3 style="margin-top:10px">Root against for your picks</h3>'+T.slice(0,3).map(function(t){return '<div style="margin:4px 0">'+thead(t)+'</div>'}).join('')+all.slice(0,6).map(function(a){return prow(a.z,a.t)}).join('')+'<a class="small" href="#picks">Full list per team on Picks →</a>'}
  return '<section class="panel"><h2>🎯 Root Against For Your Picks <small>WEEK '+D.week+'</small></h2><div class="hint">Every point a pick team scores this week can raise its max PF, bench included, so these are the players you want to stay quiet. Ranked by points still to come × how much a point moves that team\'s projected slot (bunched max-PF races move more) × pick weight (1sts &gt; 2nds, chance they miss the playoffs). Bench guys count at 35% because only their best lineup counts. ▲/▼ = slot change vs the pre-week projection.</div>'+
    T.map(function(t){return '<div class="box" style="margin-bottom:8px">'+thead(t)+(t.pl.length?t.pl.slice(0,6).map(function(z){return prow(z,t)}).join(''):'<div class="small muted">Nobody left to play.</div>')+'</div>'}).join('')+'</section>'}
var PROAST=['only {p} potential points this week. That pick just got shinier.','max PF pace of a team that forgot to set a lineup. Keep it up.','scored {p} even with a perfect lineup. The draft room is warming up.','the bench is as empty as the starting lineup. Love that for you (and your pick).'];
function pickRow(x){var L=x.L,p=x.p,o=ownerOf(L,p.rid),st=p.st||{},s=x.side,op=x.opp;var live='';
  var all=standings(L),avgWk=0,n=0;Object.keys(all).forEach(function(k){if(all[k].wk.tot){avgWk+=all[k].wk.tot;n++}});avgWk=n?avgWk/n:0;
  if(p.near&&st.wk&&st.wk.tot){var started=s&&(s.lines.some(function(l){return l.state!=='pre'})||(op&&op.lines.some(function(l){return l.state!=='pre'})));
    live='This week: best-lineup pts '+(started?'(live + proj) ':'proj ')+f1(st.wk.tot)+' (league avg '+f1(avgWk)+')';
    if(s&&op){var oo=op.rid===L.me?'YOU':ownerOf(L,op.rid).name;live+=' · vs '+esc(oo)+(st.bubble>0.05?' ('+pct(s.odds)+' to win, matters for the playoff line)':'')}
    if(s&&s.rem+(op?op.rem:0)<0.05&&st.wk.tot<avgWk*0.9)live+=' · <b style="color:var(--for)">'+fill1(PROAST[(+p.rid+D.week)%PROAST.length],{p:f1(st.wk.tot)})+'</b>'}
  var good=p.near&&st.wk&&st.wk.tot?st.wk.tot<avgWk:null;
  var arrow=good==null?'':good?'<span style="color:var(--for)" title="Below-average potential points this week: pick trending better">▲</span>':'<span style="color:var(--ag)" title="Above-average potential points this week: pick trending worse">▼</span>';
  return '<div class="flag"><div class="ic">'+arrow+'</div><div class="fx"><div class="ft">'+esc(o.name)+' <span class="pill y">'+esc(p.label)+'</span> <span class="muted small">'+esc(L.name)+'</span></div><div class="small muted">Max PF <b style="color:var(--ink)">'+f1(st.mpf)+'</b> ('+ordn(st.mpfRank)+' lowest of '+p.n+') · pace to '+int0(st.mpfEnd)+' · '+st.w+'-'+st.l+(st.t?'-'+st.t:'')+(p.near&&p.inPO?' (in a playoff spot, picks late)':'')+(p.near?' · proj pick <b style="color:var(--gold)">#'+st.slot+'</b>':' · <i>slot set by next season\'s max PF</i>')+'</div><div class="small">'+live+'</div></div></div>'}
function fill1(t,o){return t.replace(/\{(\w+)\}/g,function(m,k){return esc(o[k])})}
function ordn(n){var s=['th','st','nd','rd'],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0])}
function int0(n){return Math.round(+n||0).toLocaleString('en-US')}
function rivalHTML(M){var rows=[];D.leagues.forEach(function(L){var sides={};L.mu.forEach(function(m){sides[m.roster_id]=m});(L.rivals||[]).forEach(function(x){var o=ownerOf(L,x.rid),m=sides[x.rid],om=m&&L.mu.filter(function(y){return y.matchup_id===m.matchup_id&&y.roster_id!==x.rid})[0];
    var vs=om?(om.roster_id===L.me?'YOU (already Root Against)':ownerOf(L,om.roster_id).name):'—';
    var c=M.cards.filter(function(c){return c.L===L})[0];
    rows.push('<div class="flag"><div class="ic">👀</div><div class="fx"><div class="ft">'+esc(o.name)+' <span class="muted small">'+esc(L.name)+'</span></div><div class="small muted">'+x.w+'-'+x.l+(x.t?'-'+x.t:'')+' · #'+x.rank+' of '+Object.keys(L.rosters).length+' (top '+x.pt+' make it) · '+f1(x.pf)+' PF</div><div class="small">This week vs '+esc(vs)+'. You want them to lose.</div></div></div>')})});
  return rows.length?'<section class="panel"><h2>👀 Rival Watch</h2><div class="hint">Teams within a game of you in the standings. Their starters count as mild Root Against.</div>'+rows.join('')+'</section>':''}
function skippedHTML(){var n=D.leagues.map(function(L){return esc(L.name)}).join(', ');
  return '<section class="panel"><h2>ℹ️ Notes</h2><div class="small">Leagues: '+n+'.'+(D.skipped.length?' <br>Skipped: '+D.skipped.map(function(s){return esc(s.name)+' ('+esc(s.why)+')'}).join(', ')+'.':'')+(D.errors.length?'<div class="err">'+D.errors.map(esc).join('<br>')+'</div>':'')+'</div><div class="hint" style="margin-top:6px">Projections: Sleeper\'s unofficial projections endpoint (Rotowire), scored with each league\'s own scoring settings. Live points from Sleeper matchups; game clock from ESPN. Win odds use a normal approximation on the projected margin. Updated '+new Date(D.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})+'.</div></section>'}
function newsStripHTML(){return typeof NEWS!=='undefined'&&NEWS.strip?NEWS.strip():''}

// ---------------- refresh logic ----------------
function isWindow(){var now=Date.now();for(var t in D.games){var g=D.games[t];if(g.state==='in')return true;if(g.state==='pre'&&g.kick-now<20*6e4&&g.kick-now>-6*36e5)return true}return false}
var timer=null;
function schedule(){clearTimeout(timer);timer=setTimeout(function(){if(document.hidden){schedule();return}if(isWindow()||gameDay()||Date.now()-D.at>15*6e4)liveRefresh().then(schedule,schedule);else schedule()},60000)}
// game day = a game live or kicking off within 12h: re-pull lineups every 60s (cache-busted) so a lineup change in Sleeper shows up within ~1 min
function gameDay(){var now=Date.now();for(var t in D.games){var g=D.games[t];if(g.state==='in'||(g.state==='pre'&&g.kick-now<12*36e5))return true}return false}
function liveRefresh(){return Promise.all([loadGames(),refreshMatchups(true).catch(function(){return refreshMatchups()})]).then(function(){D.at=Date.now();D.M=null;softRender()})}
var _lrBusy=null;var _lr0=liveRefresh;liveRefresh=function(){if(_lrBusy)return _lrBusy;_lrBusy=_lr0().then(function(){_lrBusy=null},function(e){_lrBusy=null;throw e});return _lrBusy};
document.addEventListener('visibilitychange',function(){if(!document.hidden&&Date.now()-D.at>60000)liveRefresh()});

// ---------------- UI-safe background re-renders ----------------
// Background refreshes (scores, lineups, statuses, news, contracts) never re-render while you're touching/scrolling (last 3s) or have a
// field focused; they wait for idle, skip entirely when the data didn't change, and keep chip-row/table scroll + page scroll in place.
var LAST_IX=0;['touchstart','touchmove','pointerdown','wheel','keydown','scroll'].forEach(function(ev){addEventListener(ev,function(){LAST_IX=Date.now()},{passive:true,capture:true})});
function busyUI(){var a=document.activeElement,v=$('#view');return Date.now()-LAST_IX<3000||!!(a&&v&&/^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName)&&v.contains(a))}
function whenIdle(fn){(function run(){if(document.hidden||busyUI()){setTimeout(run,document.hidden?3000:800);return}fn()})()}
function snapUI(el){var o={y:scrollY,at:Date.now(),sx:{}};$$('.chips,.tw,[data-sx]',el).forEach(function(x,i){var k=x.id||(x.className+'#'+i);if(x.scrollLeft)o.sx[k]=x.scrollLeft});return o}
function restoreUI(el,o){$$('.chips,.tw,[data-sx]',el).forEach(function(x,i){var k=x.id||(x.className+'#'+i);if(o.sx[k]!=null&&x.scrollLeft!==o.sx[k])x.scrollLeft=o.sx[k]});if(Math.abs(scrollY-o.y)>1)scrollTo(0,o.y)}
function keepUI(fn){if(fn._k)return fn;var w=function(el){var o=snapUI(el||$('#view')),r=fn.apply(this,arguments);restoreUI(el||$('#view'),o);requestAnimationFrame(function(){if(LAST_IX<=o.at)restoreUI(el||$('#view'),o)});return r};w._k=1;return w}
function viewSig(){var t=curTab()[0],a=[t,D.week,!!D.players,!!window.CT,(window.NEWS&&NEWS.items)?NEWS.items.length+':'+((NEWS.items[0]||{}).id||(NEWS.items[0]||{}).t||''):0,window.BRIEF&&BRIEF.tr?1:0,window.WHMC?WHMC.ver:0];
  (D.leagues||[]).forEach(function(L){(L.mu||[]).forEach(function(m){a.push(m.roster_id,m.points,(m.starters||[]).join(','),(m.starters_points||[]).join(','))})});
  Object.keys(D.games||{}).forEach(function(k){var g=D.games[k];a.push(k,g.state,g.detail,(g.teams||[]).map(function(x){return x.score}).join('-'),g.dd||'')});
  a.push(JSON.stringify(D.stat||{}));try{var ids=relevantIds();Object.keys(ids).forEach(function(id){var pi=pinfo(id),pr=D.proj&&D.proj[id];a.push(pi.inj||'',pi.team||'',pr?JSON.stringify(pr.st||pr.stats||pr.pts||''):'')})}catch(e){}
  var s=a.join('|'),h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return t+':'+h+':'+s.length}
var _lastSig=null,_srT=null;
function softRender(){clearTimeout(_srT);_srT=setTimeout(function(){whenIdle(function(){var sg=viewSig();if(sg===_lastSig)return;rerender()})},250)}

// ---------------- router ----------------
var TABS=[['sunday','🏈','SUNDAY',renderSunday]];
var EXTRA_TABS=[];// later modules push [key,icon,label,renderFn]
function navHTML(){var all=TABS.concat(EXTRA_TABS),ord=typeof TAB_ORDER!=='undefined'?TAB_ORDER:null,by={};all.forEach(function(t){by[t[0]]=t});
  if(!ord)return all.map(navA).join('');var out=[],seen={};ord.forEach(function(g,gi){if(gi)out.push('<i class="tsep"></i>');g.forEach(function(k){if(by[k]){out.push(navA(by[k]));seen[k]=1}})});all.forEach(function(t){if(!seen[t[0]])out.push(navA(t))});return out.join('')}
function navA(t){return '<a href="#'+t[0]+'" data-k="'+t[0]+'"><span>'+t[1]+'</span>'+t[2]+'</a>'}
function defaultTab(){var etd=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}),today=etd.format(new Date()),wd=_ETWD.format(new Date()),live=false,hasToday=false;for(var t in D.games){var g=D.games[t];if(g.state==='in')live=true;if(g.kick&&!g.kick._approx&&etd.format(g.kick)===today)hasToday=true}return (live||hasToday||wd==='Sun'||wd==='Mon'||wd==='Thu')?'sunday':'home'}
function curTab(){var h=(location.hash||('#'+defaultTab())).slice(1).split('/')[0],all=TABS.concat(EXTRA_TABS);return all.filter(function(t){return t[0]===h})[0]||all[0]}
function rerender(){var t=curTab(),el=$('#view');$$('#tabs a').forEach(function(a){a.className=a.getAttribute('data-k')===t[0]?'on':''});
  try{_lastSig=viewSig()}catch(e){}
  try{keepUI(t[3])(el)}catch(e){console.error(e);el.innerHTML='<div class="panel err">Something broke rendering this tab: '+esc(e.message)+'</div>'}}
addEventListener('hashchange',function(){rerender();scrollTo(0,0)});
// chip handlers call renderSunday by name: keep chip-row scroll + page position when they re-render
renderSunday=keepUI(renderSunday);TABS[0][3]=renderSunday;

// ---------------- boot ----------------
function boot(){
  $('#tabs').innerHTML=navHTML();
  return Promise.all([S('/v1/user/'+encodeURIComponent(USER)),S('/v1/state/nfl')]).then(function(r){
    D.user=r[0];if(!D.user||!D.user.user_id)throw new Error('Sleeper user "'+USER+'" not found');
    var st=r[1];D.state=st;D.season=QS.get('season')||st.league_season||st.season;
    D.week=+(QS.get('w')||st.display_week||st.week||1);if(st.season_type!=='regular'&&!QS.get('w'))D.week=Math.max(1,D.week);
    $('#sub').innerHTML=esc(D.user.display_name.toUpperCase())+'<br>WEEK '+D.week;
    return Promise.all([loadLeagues(),loadProj(),loadGames()])}).then(function(){
    D.rostered={};D.anyRostered={};D.leagues.forEach(function(L){Object.keys(L.rosters).forEach(function(k){(L.rosters[k].players||[]).forEach(function(p){D.anyRostered[p]=1})})});D.leagues.forEach(function(L){Object.keys(L.rosters).forEach(function(k){var r=L.rosters[k];(r.players||[]).forEach(function(p){if(k==L.me)D.rostered[p]=1})});L.mu.forEach(function(m){(m.starters||[]).forEach(function(p){D.rostered[p]=1})})});
    var c=playersCached();if(c){D.players=c.p;if(Date.now()-c.at<10*6e4){D.pfAt=c.gen||c.at;D.pfSrc=c.src}}
    D.allLeagues=D.leagues;applyLg();lgChips();
    D.at=Date.now();rerender();schedule();refreshStatus();statusLoop();
    // background: fill names/injuries for players without projection rows, refresh daily
    var missing=Object.keys(D.rostered).some(function(id){return !D.proj[id]&&isNaN(+id)===false&&!(D.players&&D.players[id])});
    if(missing||!c||Date.now()-c.at>(statusEvery()<=5*6e4?3*36e5:864e5))setTimeout(function(){loadPlayers().then(function(p){D.players=p;softRender()}).catch(function(e){console.warn('players',e)})},800);
    if(window.afterBoot)window.afterBoot.forEach(function(f){try{f()}catch(e){console.error(e)}});
  }).catch(function(e){console.error(e);$('#view').innerHTML='<div class="panel err">Could not load: '+esc(e.message)+'. <a href="javascript:location.reload()">Retry</a></div>'})}
// Header ↻ (and pull-to-refresh in standalone): force-refresh everything (games, matchups, projections/statuses, slim players, ESPN inactives, news,
// live stats on the Live tab, tab data caches), bypassing caches; spinner while loading, then a toast. Double taps share one run.
var _rfBusy=null;
function toast(html,ms,err){var t=$('#toast');if(!t){t=document.createElement('div');t.id='toast';document.body.appendChild(t)}t.className=err?'err on':'on';t.innerHTML=html;clearTimeout(t._h);t._h=setTimeout(function(){t.className=''},ms||2200);return t}
var _rfLast=0;function fullRefresh(){if(_rfBusy)return _rfBusy;if(Date.now()-_rfLast<1500)return Promise.resolve();_rfLast=Date.now();if(!D.leagues||!D.allLeagues){location.reload();return Promise.resolve()}var b=$('#refresh');b.classList.add('busy');b.setAttribute('aria-busy','true');
  try{sessionStorage.clear()}catch(e){}if(window.resetTabCaches)try{resetTabCaches()}catch(e){}
  var st=(_stBusy||Promise.resolve()).catch(function(){}).then(function(){return refreshStatus(true)});
  _rfBusy=Promise.all([loadGames(true),refreshMatchups(true),st]).then(function(){return window.LIVE&&curTab()[0]==='live'?LIVE.poll():null})
    .then(function(){D.M=null;D.at=Date.now();whenIdle(rerender);toast('✓ Updated '+ETTIME.format(new Date()).replace(/^\w+ /,''))},
      function(e){console.warn('refresh',e);var t=toast('⚠️ Refresh failed: '+esc(e&&e.message||'network')+' <button class="chip" id="toastRetry">Retry</button>',8000,true);var r=t.querySelector('#toastRetry');if(r)r.onclick=function(){t.className='';_rfLast=0;fullRefresh()}})
    .then(function(){_rfBusy=null;b.classList.remove('busy');b.removeAttribute('aria-busy')});return _rfBusy}
$('#refresh').onclick=function(){fullRefresh()};
(function(){var sa=window.navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches);if(!sa)return;
  var y0=null,ind=null,TH=80;function pull(dy){if(!ind){ind=document.createElement('div');ind.id='ptr';document.body.appendChild(ind)}ind.style.opacity=Math.min(1,dy/TH);ind.style.transform='translate(-50%,'+Math.min(dy,TH)*0.6+'px) rotate('+dy*3+'deg)';ind.className=dy>=TH?'go':''}
  // only a deliberate, mostly-vertical pull that starts at the very top of the page and NOT on a horizontal scroller (chip rows, tables, tabs);
  // 15s cooldown so swiping around never fires repeated full refreshes
  var x0=null,last=0;function top(){var se=document.scrollingElement||document.documentElement;return scrollY<=0&&(se.scrollTop||0)<=0}
  addEventListener('touchstart',function(e){var t=e.target;y0=null;if(e.touches.length!==1||!top()||Date.now()-last<15000)return;if(t&&t.closest&&t.closest('.chips,.tw,#tabs,[data-sx],select,input,details summary'))return;y0=e.touches[0].clientY;x0=e.touches[0].clientX},{passive:true});
  addEventListener('touchmove',function(e){if(y0==null)return;var dy=e.touches[0].clientY-y0,dx=Math.abs(e.touches[0].clientX-x0);if(dx>24&&dx>dy*0.5){y0=null;if(ind){ind.style.opacity=0;ind.className=''}return}if(dy>8&&top())pull(dy);else if(ind){ind.style.opacity=0;ind.className=''}},{passive:true});
  addEventListener('touchend',function(){if(y0!=null&&ind&&ind.className==='go'&&top()){last=Date.now();fullRefresh()}if(ind){ind.style.opacity=0;ind.className=''}y0=null},{passive:true})})();
boot();
