/* Playoff Rooting Mode (Dec 2026). Standalone page script shared by Weasel Hub (rooting.html, all of Brett's leagues)
   and SHADYNASTY HQ (rooting.html, SHADYNASTY only: HQ is league-public). Reads Sleeper live in the browser on every load
   and every 2 min; NFL schedule/scores from ESPN (site.web.api.espn.com, CORS-friendly). Read-only: never writes to Sleeper.
   Config: window.ROOTING = {scope:'all'|'shady', user:'howibrettyourmother', home:'index.html'} */
(function () {
  'use strict';
  var CFG = window.ROOTING || {};
  var SCOPE = CFG.scope === 'shady' ? 'shady' : 'all';
  var SAPI = 'https://api.sleeper.app';
  var SHADY = '1312055708249767936';
  var ESPN_FIX = { WSH: 'WAS', LAR: 'LAR', JAC: 'JAX' };
  var $ = function (s, el) { return (el || document).querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f1(n) { return (Math.round((+n || 0) * 10) / 10).toFixed(1); }
  function getJSON(url) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined }).then(function (r) { if (t) clearTimeout(t); if (!r.ok) throw new Error(r.status + ' ' + url.split('?')[0]); return r.json(); },
      function (e) { if (t) clearTimeout(t); throw e; });
  }
  var ET_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  var ET_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  var ET_HM = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  function Phi(x) { // normal CDF
    var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    var p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  }

  // ---------------- data ----------------
  var DB = null, PROJ = null, STATE = null;
  function loadPlayers() {
    if (DB) return Promise.resolve(DB);
    return getJSON('data/players.json').then(function (j) { DB = (j && j.p) || {}; return DB; }, function () { DB = {}; return DB; });
  }
  function pinfo(id) {
    id = String(id);
    var p = DB && DB[id], pr = PROJ && PROJ[id];
    if (/^[A-Z]{2,3}$/.test(id)) return { n: (p && p.n) || id + ' D/ST', pos: 'DEF', team: id, inj: null };
    if (p) return { n: p.n, pos: (p.p && p.p[0]) || '?', team: p.t || 'FA', inj: p.i || null };
    if (pr && pr.player) return { n: ((pr.player.first_name || '') + ' ' + (pr.player.last_name || '')).trim(), pos: pr.player.position || '?', team: pr.player.team || 'FA', inj: pr.player.injury_status || null };
    return { n: 'Player ' + id, pos: '?', team: 'FA', inj: null };
  }
  function loadProj(season, week) {
    var u = SAPI + '/projections/nfl/' + season + '/' + week + '?season_type=regular&' + ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map(function (x) { return 'position[]=' + x; }).join('&');
    return getJSON(u).then(function (arr) { var o = {}; (arr || []).forEach(function (x) { o[String(x.player_id)] = x; }); PROJ = o; return o; }, function () { PROJ = PROJ || {}; return PROJ; });
  }
  function projFor(L, id) {
    var pr = PROJ && PROJ[String(id)]; if (!pr || !pr.stats) return 0;
    var s = pr.stats, ss = L.scoring_settings || {}, v = 0;
    for (var k in ss) { var w = ss[k]; if (!w) continue; var sv = s[k];
      if (sv == null && k === 'fgmiss') sv = (s.fgmiss_0_19 || 0) + (s.fgmiss_20_29 || 0) + (s.fgmiss_30_39 || 0) + (s.fgmiss_40_49 || 0) + (s.fgmiss_50p || 0);
      if (sv != null) v += sv * w; }
    if (!v && s.pts_ppr) v = (L.scoring_settings && L.scoring_settings.rec >= 1) ? s.pts_ppr : s.pts_half_ppr || s.pts_ppr;
    return +v || 0;
  }
  function loadGames(season, week) {
    var q = 'week=' + week + '&seasontype=2&dates=' + season;
    return getJSON('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?' + q).catch(function () {
      return getJSON('https://cdn.espn.com/core/nfl/scoreboard?xhr=1&' + q).then(function (j) { return (j && j.content && j.content.sbData) || null; });
    }).then(function (sb) {
      var games = [], byTeam = {};
      ((sb && sb.events) || []).forEach(function (ev) {
        var c = ev.competitions[0], st = (c.status || ev.status || {}).type || {};
        var cs0 = c.status || ev.status || {}, per = cs0.period || 0, clk = cs0.clock || 0, frac = 1;
        if (st.state === 'in') { var elp = per <= 4 ? ((per - 1) * 900 + (900 - clk)) / 3600 : 0.985; frac = Math.max(0.015, Math.min(1, 1 - elp)); } else if (st.state === 'post') frac = 0;
        var g = { id: ev.id, kick: new Date(ev.date), state: st.state || 'pre', detail: st.shortDetail || '', tv: ((c.broadcasts || [])[0] || {}).names || [], teams: {}, frac: frac };
        c.competitors.forEach(function (x) { var ab = ESPN_FIX[x.team.abbreviation] || x.team.abbreviation; g.teams[x.homeAway] = { ab: ab, score: +x.score || 0, name: x.team.shortDisplayName || ab }; byTeam[ab] = g; });
        games.push(g);
      });
      games.sort(function (a, b) { return a.kick - b.kick; });
      return { games: games, byTeam: byTeam, ok: !!games.length };
    }, function () { return { games: [], byTeam: {}, ok: false }; });
  }

  // ---------------- league status ----------------
  function rec(r) { var s = r.settings || {}; return { w: s.wins || 0, l: s.losses || 0, t: s.ties || 0, pf: (s.fpts || 0) + (s.fpts_decimal || 0) / 100 }; }
  function teamName(L, rid) { var r = L.rosters[rid], u = r && L.users[r.owner_id]; if (!u) return 'Team ' + rid; var tn = ((u.metadata || {}).team_name || '').trim(); return tn || u.display_name; }
  function handle(L, rid) { var r = L.rosters[rid], u = r && L.users[r.owner_id]; return u ? '@' + u.display_name : 'Team ' + rid; }
  function roundsOf(pt, rt) { var r = 0, s = 1; while (s < pt) { s *= 2; r++; } return rt === 2 ? r * 2 : rt === 1 ? r + 1 : r; }
  function bracketTeams(br) { var o = {}; (br || []).forEach(function (m) { if (m.t1 != null) o[m.t1] = 1; if (m.t2 != null) o[m.t2] = 1; }); return o; }
  function nextOppFrom(br, rid, round) {
    // who could rid meet in the next round? look at the round+1 match that takes the winner of rid's round match
    var mine = (br || []).filter(function (m) { return m.r === round && (m.t1 === rid || m.t2 === rid); })[0];
    if (!mine) return null;
    var nxt = (br || []).filter(function (m) { return m.r === round + 1 && ((m.t1_from && m.t1_from.w === mine.m) || (m.t2_from && m.t2_from.w === mine.m)); })[0];
    if (!nxt) return null;
    var other = (nxt.t1_from && nxt.t1_from.w === mine.m) ? { t: nxt.t2, from: nxt.t2_from } : { t: nxt.t1, from: nxt.t1_from };
    if (other.t != null) return { known: [other.t] };
    if (other.from && other.from.w) { var pm = (br || []).filter(function (m) { return m.m === other.from.w; })[0]; if (pm) return { possible: [pm.t1, pm.t2].filter(function (x) { return x != null; }) }; }
    return null;
  }
  function status(L, week) {
    var st = L.league.settings || {}, pws = +st.playoff_week_start || 15, pt = +st.playoff_teams || 6, rt = +st.playoff_round_type || 0;
    var rounds = roundsOf(pt, rt), lastPO = pws + rounds - 1;
    var M = {}; L.mu.forEach(function (m) { M[m.roster_id] = m; });
    var me = M[L.me], out = { pws: pws, pt: pt, rounds: rounds, lastPO: lastPO, me: me };
    var inPO = bracketTeams(L.wb), inLB = bracketTeams(L.lb);
    var oppOf = function (m) { if (!m || m.matchup_id == null) return null; var o = L.mu.filter(function (x) { return x.matchup_id === m.matchup_id && x.roster_id !== m.roster_id; })[0]; return o || null; };
    if (week < pws) {
      out.phase = 'regular'; out.round = 0; out.opp = oppOf(me);
      // seeding / playoff spot still live? crude but transparent: games left incl. this week = pws - week
      var rows = Object.keys(L.rosters).map(function (k) { var r = rec(L.rosters[k]); return { rid: +k, w: r.w + r.t / 2, pf: r.pf }; }).sort(function (a, b) { return b.w - a.w || b.pf - a.pf; });
      var myIx = rows.map(function (x) { return x.rid; }).indexOf(L.me), left = pws - week;
      var clinched = myIx < pt && rows[pt] && rows[myIx].w - rows[pt].w > left; // lead over the first team out is bigger than the games left
      var alive = myIx < pt || rows[pt - 1].w - rows[myIx].w <= left;
      var seedLive = false;
      rows.forEach(function (x, i) { if (x.rid !== L.me && Math.abs(x.w - rows[myIx].w) <= left && (i < pt) === (myIx < pt)) seedLive = true; });
      out.rank = myIx + 1; out.clinched = clinched; out.alive = alive;
      if (!alive) { out.kind = 'reg-out'; out.weight = 0.1; out.label = 'Regular season · out of the playoff race'; }
      else if (clinched && !seedLive) { out.kind = 'reg-locked'; out.weight = 0.15; out.label = 'Regular season · playoff spot and seed locked'; }
      else { out.kind = 'reg-live'; out.weight = 0.45; out.label = clinched ? 'Regular season · clinched, seeding still live' : 'Regular season · playoff spot still live'; }
      out.weeksLeft = left;
      return out;
    }
    if (week > lastPO) { out.phase = 'done'; out.kind = 'done'; out.weight = 0; out.label = 'Season over'; return out; }
    var round = week - pws + 1; out.round = round; out.phase = 'playoffs';
    var finalRound = round >= rounds;
    if (inPO[L.me]) {
      var o = oppOf(me);
      if (!o) {
        out.kind = 'bye'; out.weight = 0; out.label = 'Playoff bye (round ' + round + ')';
        var nx = nextOppFrom(L.wb, L.me, round + 1) || nextOppFrom(L.wb, L.me, round);
        // on a bye, the next-round match lists the bye team directly
        var nm = (L.wb || []).filter(function (m) { return m.r === round + 1 && (m.t1 === L.me || m.t2 === L.me); })[0];
        if (nm) { var fr = nm.t1 === L.me ? nm.t2_from : nm.t1_from, direct = nm.t1 === L.me ? nm.t2 : nm.t1;
          if (direct != null) out.next = { known: [direct] };
          else if (fr && fr.w) { var pm = (L.wb || []).filter(function (m) { return m.m === fr.w; })[0]; if (pm) out.next = { possible: [pm.t1, pm.t2].filter(function (x) { return x != null; }), mid: pm.m }; } }
        else if (nx) out.next = nx;
        return out;
      }
      out.opp = o;
      out.kind = finalRound ? 'final' : 'playoff';
      out.weight = finalRound ? 1.5 : 1.25;
      out.label = 'Playoff round ' + round + ' · elimination game';
      if (finalRound) out.label = 'Championship round';
      out.next = nextOppFrom(L.wb, L.me, round);
      return out;
    }
    // not in the winners bracket
    var o2 = oppOf(me);
    out.opp = o2;
    out.kind = 'consolation'; out.weight = 0.1;
    out.label = inLB[L.me] ? 'Consolation / Toilet Bowl' : 'Eliminated';
    return out;
  }

  // ---------------- model ----------------
  function starters(m) { return ((m && m.starters) || []).map(String).filter(function (x) { return x && x !== '0'; }); }
  function sideProj(L, m) { var t = 0; starters(m).forEach(function (id) { t += projFor(L, id); }); return t; }
  function livePts(m) { return +(m && m.points) || 0; }
  function build(Ls, G, week) {
    var games = G.games.map(function (g) { return { g: g, items: [], net: 0, heat: 0 }; }), byId = {};
    games.forEach(function (x) { byId[x.g.id] = x; });
    var players = {}; // root-against list
    var leagues = [];
    Ls.forEach(function (L) {
      var S = status(L, week); L.S = S;
      var info = { L: L, S: S, name: (L.league.name || '').trim(), me: teamName(L, L.me), notes: [] };
      var add = function (rid, m, sign, w, role, extra) {
        starters(m).forEach(function (id) {
          var pi = pinfo(id), g = G.byTeam[pi.team];
          var pr = projFor(L, id);
          // use what's still to come: before kickoff projection, live = projection x remaining share, done = 0
          var rem = pr;
          if (g) { if (g.state === 'post') rem = 0; else if (g.state === 'in') rem = pr * (g.frac == null ? 0.5 : g.frac); }
          var pts = g && g.state !== 'pre' ? +((m.players_points || {})[id]) || 0 : null;
          var val = sign * w * (g && g.state !== 'pre' ? rem : pr);
          var it = { id: id, pi: pi, L: L, lname: info.name, rid: rid, sign: sign, w: w, role: role, proj: pr, pts: pts, val: val, extra: extra || '' };
          if (g && byId[g.id]) { byId[g.id].items.push(it); }
          else { (info.nogame = info.nogame || []).push(it); }
          if (sign < 0) { var P = players[id] = players[id] || { id: id, pi: pi, v: 0, where: [] }; P.v += -val; P.where.push({ lname: info.name, role: role, w: w, proj: pr }); }
        });
      };
      var myM = (L.mu || []).filter(function (m) { return m.roster_id === L.me; })[0];
      if (S.kind === 'bye') {
        // own players don't matter this week; small secondary weight on the game that decides next week's opponent
        if (myM) add(L.me, myM, 1, 0, 'bye');
        if (S.next && S.next.possible && S.next.possible.length === 2) {
          var a = S.next.possible[0], b = S.next.possible[1];
          var ma = L.mu.filter(function (m) { return m.roster_id === a; })[0], mb = L.mu.filter(function (m) { return m.roster_id === b; })[0];
          var pa = sideProj(L, ma), pb = sideProj(L, mb);
          var strong = pa >= pb ? a : b, weak = pa >= pb ? b : a;
          S.strong = strong; S.weak = weak; S.pa = pa; S.pb = pb;
          add(strong, strong === a ? ma : mb, -1, 0.2, 'next');
          add(weak, weak === a ? ma : mb, 1, 0.2, 'next');
        }
      } else if (S.opp) {
        if (myM) add(L.me, myM, 1, S.weight, 'me');
        add(S.opp.roster_id, S.opp, -1, S.weight, 'opp');
        if (S.next && S.next.known && S.next.known.length === 1 && S.weight >= 1) {
          var nrid = S.next.known[0], nmt = L.mu.filter(function (m) { return m.roster_id === nrid; })[0];
          if (nmt) add(nrid, nmt, -1, 0.15, 'nextopp');
        }
      }
      if (S.opp) { info.oppName = teamName(L, S.opp.roster_id); info.oppHandle = handle(L, S.opp.roster_id);
        info.myProj = sideProj(L, myM); info.oppProj = sideProj(L, S.opp); info.myPts = livePts(myM); info.oppPts = livePts(S.opp);
        var sig = Math.max(10, 0.13 * (info.myProj + info.oppProj)); info.winp = Phi((info.myProj - info.oppProj) / sig); }
      leagues.push(info);
    });
    games.forEach(function (x) {
      x.items.forEach(function (it) { if (!it.w) return; x.net += it.val; x.heat += Math.abs(it.val); });
    });
    var ranked = games.filter(function (x) { return x.heat > 0.05; }).sort(function (a, b) { return b.heat - a.heat; });
    var quiet = games.filter(function (x) { return x.heat <= 0.05; });
    var against = Object.keys(players).map(function (k) { return players[k]; }).filter(function (p) { return p.v > 0.05; }).sort(function (a, b) { return b.v - a.v; });
    return { games: games, ranked: ranked, quiet: quiet, against: against, leagues: leagues };
  }

  // ---------------- player model (player-first, Dec 16 rework) ----------------
  function shortLg(name) {
    var n = String(name || '').trim();
    if (/shadynasty/i.test(n)) return 'SHADYNASTY';
    if (/2020/.test(n)) return 'F@$% 2020';
    if (/junkies/i.test(n)) return 'Dynasty Junkies';
    if (/live free/i.test(n)) return 'Live Free';
    return n;
  }
  function stakesTxt(S, role) {
    if (role === 'next') return 'bye · picks your next opponent';
    if (role === 'nextopp') return 'likely next opponent';
    if (S.kind === 'playoff') return 'playoff R' + S.round;
    if (S.kind === 'final') return 'championship';
    if (S.kind === 'consolation') return 'consolation';
    if (S.phase === 'regular') return S.kind === 'reg-live' ? 'reg. season (seed live)' : 'reg. season';
    return S.label;
  }
  function playersOf(M) {
    var by = {};
    M.games.forEach(function (x) {
      x.items.forEach(function (it) {
        if (!it.w || !it.val) return;
        var P = by[it.id] = by[it.id] || { id: it.id, pi: it.pi, g: x.g, forV: 0, agV: 0, rows: [], projMax: 0, pts: it.pts };
        if (it.sign > 0) P.forV += it.val; else P.agV += -it.val;
        P.projMax = Math.max(P.projMax, it.proj);
        var S = it.L.S;
        var extra = '';
        if (it.role === 'next') extra = it.sign < 0 ? ' · on ' + teamName(it.L, S.strong) + ' (projected favorite)' : ' · on ' + teamName(it.L, S.weak) + ' (projected underdog)';
        if (it.role === 'nextopp') extra = ' · on ' + teamName(it.L, it.rid);
        if (it.role === 'opp') extra = ' · vs ' + teamName(it.L, it.rid);
        P.rows.push({ lg: shortLg(it.lname), stakes: stakesTxt(S, it.role), sign: it.sign, val: Math.abs(it.val), w: it.w, proj: it.proj, extra: extra });
      });
    });
    var all = Object.keys(by).map(function (k) { var P = by[k]; P.net = P.forV - P.agV; P.mixed = P.forV > 0.05 && P.agV > 0.05; P.score = Math.abs(P.net); return P; });
    var live = all.filter(function (P) { return !(P.g && P.g.state === 'post'); });
    var done = all.filter(function (P) { return P.g && P.g.state === 'post'; });
    var fors = live.filter(function (P) { return P.net > 0.05; }).sort(function (a, b) { return b.net - a.net; });
    var ags = live.filter(function (P) { return P.net < -0.05; }).sort(function (a, b) { return a.net - b.net; });
    var wash = live.filter(function (P) { return Math.abs(P.net) <= 0.05; });
    return { fors: fors, ags: ags, wash: wash, done: done };
  }

  // ---------------- render ----------------
  function kindPill(S) {
    var cls = S.weight >= 1 ? 'hot' : S.weight >= 0.4 ? 'warm' : 'cold';
    return '<span class="rp-pill ' + cls + '">' + esc(S.label) + ' · weight ×' + S.weight + '</span>';
  }
  function kickShort(g) {
    if (!g) return 'no NFL game';
    if (g.state === 'in') return '<span class="rp-live">● LIVE</span>';
    if (g.state === 'post') return 'Final';
    return esc(ET_TIME.format(g.kick).replace(',', '')) + ' ET';
  }
  function mixTxt(P) {
    if (!P.mixed) return '';
    var big = Math.max(P.forV, P.agV), size = P.score < 0.25 * big ? 'small' : P.score < 0.6 * big ? 'medium' : 'big';
    return '<span class="rp-mix">⚖️ mixed: net root ' + (P.net > 0 ? 'for' : 'against') + ', ' + size + ' (for ' + f1(P.forV) + ' vs against ' + f1(P.agV) + ')</span>';
  }
  function leagueLines(P, showLg) {
    var rows = P.rows.slice().sort(function (a, b) { return b.val - a.val; });
    return rows.map(function (r) {
      var tag = P.mixed ? '<b class="' + (r.sign > 0 ? 'for' : 'ag') + '">' + (r.sign > 0 ? 'FOR' : 'AGAINST') + '</b> ' : '';
      return '<span class="rp-lgrow">' + tag + (showLg ? esc(r.lg) + ' · ' : '') + esc(r.stakes) + esc(r.extra) + ' <i>' + f1(r.val) + (r.w < 1 ? ' (×' + r.w + ')' : '') + '</i></span>';
    }).join('');
  }
  function playerRow(P, rank, side, maxScore, showLg) {
    var inj = P.pi.inj ? ' <span class="rp-inj">' + esc(String(P.pi.inj).toUpperCase()) + '</span>' : '';
    var pct = Math.max(3, Math.round(100 * P.score / Math.max(0.01, maxScore)));
    var pts = P.pts != null ? ' · ' + f1(P.pts) + ' pts' : '';
    return '<li class="rp-p ' + side + (P.mixed ? ' mixed' : '') + '"><span class="rp-rk">' + rank + '</span>' +
      '<div class="rp-pb"><div class="rp-p1"><span class="rp-pn">' + esc(P.pi.n) + '</span> <span class="rp-pp">' + esc(P.pi.pos) + ' · ' + esc(P.pi.team) + '</span>' + inj + '</div>' +
      '<div class="rp-p2">' + kickShort(P.g) + ' · proj ' + f1(P.projMax) + pts + '</div>' +
      (mixTxt(P) ? '<div>' + mixTxt(P) + '</div>' : '') +
      '<div class="rp-lgs">' + leagueLines(P, showLg) + '</div>' +
      '<div class="rp-bar"><i style="width:' + pct + '%"></i></div></div>' +
      '<span class="rp-sc">' + f1(P.score) + '</span></li>';
  }
  function listHTML(list, side, showLg, limit) {
    if (!list.length) return '<div class="empty">No players here this week.</div>';
    var max = list[0].score, shown = limit ? list.slice(0, limit) : list;
    var h = '<ol class="rp-plist">' + shown.map(function (P, i) { return playerRow(P, i + 1, side, max, showLg); }).join('') + '</ol>';
    if (limit && list.length > limit) h += '<details class="rp-more"><summary>Show all ' + list.length + '</summary><ol class="rp-plist" start="' + (limit + 1) + '">' + list.slice(limit).map(function (P, i) { return playerRow(P, i + limit + 1, side, max, showLg); }).join('') + '</ol></details>';
    return h;
  }
  function slateHTML(M, showLg) {
    var groups = [], byK = {};
    M.games.forEach(function (x) {
      var items = x.items.filter(function (it) { return it.w && it.val; });
      if (!items.length) return;
      var k = x.g.kick.getTime();
      if (!byK[k]) { byK[k] = { kick: x.g.kick, games: [] }; groups.push(byK[k]); }
      byK[k].games.push(x);
    });
    groups.sort(function (a, b) { return a.kick - b.kick; });
    if (!groups.length) return '<div class="empty">Nothing left to root on this week.</div>';
    var PL = playersOf(M), idx = {};
    PL.fors.concat(PL.ags, PL.wash, PL.done).forEach(function (P) { idx[P.id] = P; });
    return groups.map(function (gr) {
      var ids = {}, ps = [];
      gr.games.forEach(function (x) { x.items.forEach(function (it) { if (it.w && it.val && !ids[it.id] && idx[it.id]) { ids[it.id] = 1; ps.push(idx[it.id]); } }); });
      ps.sort(function (a, b) { return b.score - a.score; });
      var g0 = gr.games[0].g;
      return '<div class="rp-slot"><h3>' + esc(ET_TIME.format(gr.kick).replace(',', '')) + ' ET' + (g0.state === 'post' ? ' · final' : g0.state === 'in' ? ' · live' : '') + '</h3><ul class="rp-slist">' +
        ps.map(function (P) {
          var side = P.net > 0.05 ? 'for' : P.net < -0.05 ? 'ag' : 'split';
          var lab = side === 'for' ? 'ROOT FOR' : side === 'ag' ? 'ROOT AGAINST' : 'EVEN';
          return '<li class="rp-s ' + side + '"><b class="' + side + '">' + lab + '</b> <span class="rp-pn">' + esc(P.pi.n) + '</span> <span class="rp-pp">' + esc(P.pi.pos) + ' · ' + esc(P.pi.team) + '</span>' +
            (P.mixed ? ' <span class="rp-mix">mixed</span>' : '') + '<span class="rp-sv">' + f1(P.score) + '</span><div class="rp-lgs">' + leagueLines(P, showLg) + '</div></li>';
        }).join('') + '</ul></div>';
    }).join('');
  }
  function leagueHTML(info, week, showLg) {
    var S = info.S, L = info.L;
    var h = '<div class="rp-lg-card"><div class="rp-lg-h"><b>' + esc(info.name) + '</b><span>' + esc(info.me) + '</span></div>' + kindPill(S);
    if (S.opp) {
      var started = info.myPts > 0 || info.oppPts > 0;
      h += '<div class="rp-mu">vs <b>' + esc(info.oppName) + '</b> <span class="muted">' + esc(info.oppHandle) + '</span><br>' +
        (started ? f1(info.myPts) + '–' + f1(info.oppPts) + ' · ' : '') + 'proj ' + f1(info.myProj) + '–' + f1(info.oppProj) + ' · <b>' + Math.round(info.winp * 100) + '%</b> to win</div>';
      if (S.next && S.next.known && S.weight >= 1) h += '<div class="small muted">If you win: ' + esc(teamName(L, S.next.known[0])) + ' next. Their starters count ×0.15 against you.</div>';
      if (S.next && S.next.possible && S.weight >= 1) h += '<div class="small muted">If you win: winner of ' + S.next.possible.map(function (r) { return esc(teamName(L, r)); }).join(' vs ') + '.</div>';
    } else if (S.kind === 'bye') {
      h += '<div class="rp-mu">No game this week. Your starters don\'t count (weight 0).</div>';
      if (S.next && S.next.possible && S.strong) {
        h += '<div class="small">Next round: <b>' + esc(teamName(L, S.next.possible[0])) + '</b> vs <b>' + esc(teamName(L, S.next.possible[1])) + '</b>. That game <b>picks your next opponent</b>: starters on ' +
          esc(teamName(L, S.strong)) + ' (projected favorite, ' + f1(Math.max(S.pa, S.pb)) + ') are small root-against, starters on ' + esc(teamName(L, S.weak)) + ' (projected underdog, ' + f1(Math.min(S.pa, S.pb)) + ') are small root-for. ×0.2.</div>';
      } else if (S.next && S.next.known) h += '<div class="small">Next round vs ' + S.next.known.map(function (r) { return esc(teamName(L, r)); }).join(', ') + '.</div>';
    } else if (S.kind === 'consolation') {
      h += '<div class="rp-mu">Low stakes: counted at ×0.1.</div>';
    }
    if (S.phase === 'regular') h += '<div class="small muted">Playoffs start Week ' + S.pws + ' · #' + S.rank + ' now · ' + S.weeksLeft + ' regular-season week' + (S.weeksLeft === 1 ? '' : 's') + ' left.</div>';
    return h + '</div>';
  }
  function render(M, week, G) {
    var showLg = SCOPE === 'all';
    var PL = playersOf(M);
    window.__ROOTING_PLAYERS = PL;
    var h = '<section class="rp-hero"><h1>📣 Playoff Rooting Mode</h1><div class="rp-sub">NFL Week ' + week + ' · ' + (SCOPE === 'all' ? 'all your leagues' : 'SHADYNASTY') + ' · updated ' + esc(ET_HM.format(new Date())) + ' ET</div>' +
      '<div class="rp-sub">You\'re rooting for <b>players</b>. The score is the player\'s weighted impact this week (projection × league stakes); bigger = matters more.</div></section>';
    h += '<section class="panel rp-lgs"><h2>🧭 Where you stand</h2><div class="rp-lggrid">' + M.leagues.map(function (i) { return leagueHTML(i, week, showLg); }).join('') + '</div></section>';
    h += '<section class="panel rp-for"><h2 class="for">🟢 ROOT FOR <small>'+(showLg?'your starters that matter':'players that matter to you')+'</small></h2>' + listHTML(PL.fors, 'for', showLg, 12) + '</section>';
    h += '<section class="panel rp-ag"><h2 class="ag">🔴 ROOT AGAINST <small>players starting against you</small></h2>' + listHTML(PL.ags, 'ag', showLg, 12) + '</section>';
    if (PL.wash.length) h += '<section class="panel"><h2>⚖️ Cancel out</h2><div class="small muted">These players help you in one league and hurt you in another by about the same amount.</div><ul class="rp-slist">' +
      PL.wash.map(function (P) { return '<li class="rp-s"><span class="rp-pn">' + esc(P.pi.n) + '</span> <span class="rp-pp">' + esc(P.pi.pos) + ' · ' + esc(P.pi.team) + '</span><div class="rp-lgs">' + leagueLines(P, showLg) + '</div></li>'; }).join('') + '</ul></section>';
    h += '<details class="panel rp-slate"><summary>🗓️ Game slate by kickoff (optional)</summary>' + slateHTML(M, showLg) + '</details>';
    h += '<section class="panel rp-how"><h2>ℹ️ How this is scored</h2><div class="small">Each starter\'s <b>Sleeper projection</b> (points still to come once his game starts) × his league\'s <b>stakes weight</b>: live playoff elimination game ×1.25, championship round ×1.5, regular season with a playoff spot or seed still live ×0.45, regular season with nothing to play for ×0.15, consolation / Toilet Bowl ×0.1, playoff bye ×0 for your own starters. ' +
      'When you\'re on a bye, the game that <b>picks your next opponent</b> gets a small ×0.2: starters on the projected favorite are root-against, starters on the projected underdog are root-for. A known next-round opponent in a live playoff league gets ×0.15 against. ' +
      'A player in several leagues has his leagues added together. If he helps you in one league and hurts you in another, the two are <b>netted</b> and he shows once, on the side the net favors, marked "mixed". Players whose games are over drop off. Projections are scored with each league\'s own settings. Live from Sleeper on every load and every 2 minutes; nothing is sent to Sleeper.</div></section>';
    $('#rp').innerHTML = h;
  }

  // ---------------- boot ----------------
  var LAST = null;
  function run() {
    return getJSON(SAPI + '/v1/state/nfl').then(function (st) {
      STATE = st; var season = st.league_season || st.season, week = +(new URLSearchParams(location.search).get('w') || st.display_week || st.week || 1);
      return Promise.all([getJSON(SAPI + '/v1/user/' + encodeURIComponent(CFG.user || 'howibrettyourmother')), loadPlayers()]).then(function (r) {
        var uid = r[0].user_id;
        return getJSON(SAPI + '/v1/user/' + uid + '/leagues/nfl/' + season).then(function (ls) {
          ls = ls.filter(function (l) { return l.status !== 'pre_draft' && l.status !== 'drafting' && !(l.settings || {}).best_ball; });
          if (SCOPE === 'shady') ls = ls.filter(function (l) { return l.league_id === SHADY || /shadynasty/i.test(l.name || ''); });
          return Promise.all([loadProj(season, week), loadGames(season, week)].concat(ls.map(function (l) {
            var id = l.league_id;
            return Promise.all([getJSON(SAPI + '/v1/league/' + id + '/rosters'), getJSON(SAPI + '/v1/league/' + id + '/users'), getJSON(SAPI + '/v1/league/' + id + '/matchups/' + week),
              getJSON(SAPI + '/v1/league/' + id + '/winners_bracket').catch(function () { return []; }), getJSON(SAPI + '/v1/league/' + id + '/losers_bracket').catch(function () { return []; })]).then(function (a) {
              var L = { id: id, league: l, rosters: {}, users: {}, mu: a[2] || [], wb: a[3] || [], lb: a[4] || [] };
              a[0].forEach(function (x) { L.rosters[x.roster_id] = x; }); a[1].forEach(function (u) { L.users[u.user_id] = u; });
              var mine = a[0].filter(function (x) { return x.owner_id === uid || (x.co_owners || []).indexOf(uid) >= 0; })[0];
              if (!mine) return null; L.me = mine.roster_id; return L;
            });
          }))).then(function (a) {
            var G = a[1], Ls = a.slice(2).filter(Boolean);
            Ls.sort(function (x, y) { return (/shadynasty/i.test(y.league.name) ? 1 : 0) - (/shadynasty/i.test(x.league.name) ? 1 : 0); });
            var M = build(Ls, G, week); LAST = { M: M, week: week, G: G };
            render(M, week, G);
            window.__ROOTING = M;
          });
        });
      });
    }).catch(function (e) { if (!LAST) $('#rp').innerHTML = '<div class="panel err">Couldn\'t load from Sleeper: ' + esc(e.message) + '. <a href="javascript:location.reload()">Retry</a></div>'; });
  }
  window.ROOTING_RUN = run;
  run();
  setInterval(function () { if (!document.hidden) run(); }, 120000);
  var rb = $('#refresh'); if (rb) rb.onclick = function () { rb.classList.add('busy'); run().then(function () { rb.classList.remove('busy'); }); };
})();
