'use strict';
// SHADYNASTY Week 14 finale tracker. Pure compute() is unit-tested; the browser half
// fetches Sleeper + ESPN and refreshes about every 60 seconds. No secrets, no build.
var Finale = (function () {
  var LEAGUE = '1312055708249767936';
  var WEEK = 14;
  var API = 'https://api.sleeper.app/v1/league/' + LEAGUE;
  var PLAYOFF = 6;
  var BYES = 2;
  // Tonight's remaining slate. Used when a team is missing from the scoreboard.
  var LEFT = { BUF: 'SNF', GB: 'SNF', PIT: 'MNF', JAX: 'MNF' };
  var ESPN_FIX = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX' };
  var BY_USER = {
    howibrettyourmother: 'weasels',
    manbearpig1984: 'badfish',
    eljefe1985: 'still',
    ramrod248: 'ramrod',
    moreho15: 'tet',
    adamdenver: 'ec',
    mychubbhurts21: 'saquon',
    joebags85: 'morehouse'
  };
  var BY_RID = {
    1: 'weasels', 4: 'badfish', 7: 'still', 6: 'ramrod', 12: 'tet', 9: 'ec', 11: 'saquon',
    5: 'tuna', 10: 'ddf', 8: 'dawn', 2: 'morehouse', 3: 'bigmike'
  };
  var KEYS = ['weasels', 'badfish', 'ramrod', 'ec', 'saquon'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function plain(s) {
    return String(s || '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').replace(/[\u2600-\u27BF]/g, '').replace(/\uFE0F/g, '').replace(/\s+/g, ' ').trim();
  }
  function f2(cents) {
    var n = Math.round(+cents || 0), neg = n < 0;
    if (neg) n = -n;
    var w = Math.floor(n / 100), d = n % 100;
    return (neg ? '-' : '') + w + '.' + (d < 10 ? '0' : '') + d;
  }
  function recOf(t) {
    return t.wins + '-' + t.losses + (t.ties ? '-' + t.ties : '');
  }
  function prose(t) {
    if (!t) return 'that team';
    if (t.role === 'weasels') return 'the Weasels';
    return t.name;
  }
  function settingsPfCents(s) {
    return Math.round((+s.fpts || 0) * 100) + (+s.fpts_decimal || 0);
  }
  function weekPts(m) {
    return Math.round((+(m && m.points) || 0) * 100);
  }
  function playerPts(m, id) {
    var pp = (m && m.players_points) || {};
    if (pp[id] == null) return 0;
    return Math.round((+pp[id] || 0) * 100);
  }
  function abOf(raw) {
    return ESPN_FIX[raw] || raw;
  }
  function roleFor(roster, user) {
    var dn = String((user && user.display_name) || '').toLowerCase();
    if (BY_USER[dn]) return BY_USER[dn];
    if (BY_RID[roster.roster_id]) return BY_RID[roster.roster_id];
    return '';
  }
  function teamName(user, roster) {
    var meta = (user && user.metadata) || {};
    var n = meta.team_name && String(meta.team_name).trim();
    if (!n) n = (user && user.display_name) || ('Roster ' + roster.roster_id);
    return plain(n) || ('Roster ' + roster.roster_id);
  }
  function playerOf(players, id) {
    id = String(id);
    var p = players && players[id];
    if (isNaN(+id)) return { name: (p && p.n) || (id + ' D/ST'), pos: 'DEF', team: (p && p.t) || id };
    var pos = (p && p.p && p.p[0]) || '';
    return { name: (p && p.n) || ('Player ' + id), pos: pos, team: (p && p.t) || '' };
  }
  function stateFor(team, games) {
    games = games || {};
    if (!team) return { state: 'none', slot: '', detail: '' };
    var g = games.teams && games.teams[team];
    if (g) return g;
    if (games.byes && games.byes[team]) return { state: 'bye', slot: 'BYE', detail: 'BYE' };
    if (LEFT[team]) return { state: 'pre', slot: LEFT[team], detail: LEFT[team] };
    return { state: 'post', slot: '', detail: '' };
  }
  function ytpSlot(st) {
    if (st.slot === 'SNF' || st.slot === 'MNF') {
      if (st.state === 'in' && st.detail) return st.slot + ' ' + st.detail;
      return st.slot;
    }
    if (st.state === 'in') return st.detail || 'LIVE';
    if (st.detail) return st.detail;
    return 'yet to play';
  }
  // Points the trailer must still score to finish strictly ahead of the leader.
  function chase(leaderCents, trailerCents) {
    if (trailerCents > leaderCents) return { kind: 'ahead', cents: trailerCents - leaderCents };
    if (trailerCents === leaderCents) return { kind: 'tied', cents: 1 };
    return { kind: 'needs', cents: leaderCents - trailerCents + 1 };
  }
  function liveResult(my, opp, started) {
    if (!started) return null;
    if (my > opp) return 'W';
    if (my < opp) return 'L';
    return 'T';
  }
  function findRole(teams, role) {
    for (var i = 0; i < teams.length; i++) if (teams[i].role === role) return teams[i];
    return null;
  }
  function aheadOf(a, b) {
    var aw = a.wins + (a.ties || 0) / 2, bw = b.wins + (b.ties || 0) / 2;
    if (aw !== bw) return aw > bw;
    return a.pfCents > b.pfCents;
  }

  function parseScoreboard(sb) {
    var teams = {}, byes = {}, week = (sb && sb.week) || {};
    if (!sb || !sb.events) return { ok: false, teams: teams, byes: byes };
    (week.teamsOnBye || []).forEach(function (t) {
      if (t && t.abbreviation) byes[abOf(t.abbreviation)] = 1;
    });
    sb.events.forEach(function (ev) {
      var comps = ev.competitions || [];
      var c = comps[0] || {};
      var type = (c.status && c.status.type) || {};
      var state = type.state || 'pre';
      var detail = type.shortDetail || type.detail || '';
      var abs = [];
      (c.competitors || []).forEach(function (x) {
        var ab = x.team && abOf(x.team.abbreviation);
        if (ab) abs.push(ab);
      });
      var slot = '';
      abs.forEach(function (ab) { if (LEFT[ab]) slot = LEFT[ab]; });
      if (!slot) slot = state === 'in' ? 'LIVE' : state === 'post' ? 'Final' : '';
      abs.forEach(function (ab) {
        teams[ab] = { state: state, detail: detail, slot: slot };
      });
    });
    return { ok: true, teams: teams, byes: byes };
  }

  function compute(input) {
    input = input || {};
    var rosters = input.rosters || [];
    var users = input.users || [];
    var matchups = input.matchups || [];
    var players = input.players || {};
    var games = input.games || { ok: false, teams: {}, byes: {} };
    var usersById = {};
    users.forEach(function (u) { usersById[String(u.user_id)] = u; });
    var muByRid = {};
    var byMid = {};
    matchups.forEach(function (m) {
      muByRid[m.roster_id] = m;
      var k = m.matchup_id;
      (byMid[k] = byMid[k] || []).push(m.roster_id);
    });
    var oppOf = {};
    Object.keys(byMid).forEach(function (k) {
      var ids = byMid[k];
      if (ids.length >= 2) {
        oppOf[ids[0]] = ids[1];
        oppOf[ids[1]] = ids[0];
      }
    });

    var teams = rosters.map(function (r) {
      var user = usersById[String(r.owner_id)] || null;
      var s = r.settings || {};
      var mu = muByRid[r.roster_id] || null;
      var week = weekPts(mu);
      var baseW = +s.wins || 0, baseL = +s.losses || 0, baseT = +s.ties || 0;
      var played = baseW + baseL + baseT;
      var folded = played >= 14 || (baseW + baseL) >= 14;
      var left = [];
      var started = week !== 0;
      var open = false;
      var starters = (mu && mu.starters) || [];
      starters.forEach(function (id) {
        if (id == null || id === '0' || id === 0) return;
        var pl = playerOf(players, id);
        var pts = playerPts(mu, id);
        var st = stateFor(pl.team, games);
        var noTeam = !pl.team && !isNaN(+id);
        var inPlay = false;
        var yet;
        if (games.ok) {
          // Scoreboard loaded: a game in progress means the starter is still playing, scored or not.
          inPlay = st.state === 'in';
          yet = inPlay || (pts === 0 && st.state === 'pre') || (pts === 0 && noTeam);
        } else {
          // Fallback: SNF teams are open even after scoring; MNF teams only while at zero.
          inPlay = !!pl.team && LEFT[pl.team] === 'SNF' && pts !== 0;
          yet = (!!pl.team && LEFT[pl.team] === 'SNF') || (pts === 0 && (st.state === 'pre' || noTeam));
        }
        if (pts !== 0 || st.state === 'in' || st.state === 'post') started = true;
        if (yet) open = true;
        if (yet) left.push({ name: pl.name, pos: pl.pos, team: pl.team || '?', slot: pl.team ? ytpSlot(st) : '?', playing: inPlay, ptsCents: pts });
      });
      return {
        rid: r.roster_id,
        mid: mu ? mu.matchup_id : null,
        oppRid: oppOf[r.roster_id] || null,
        role: roleFor(r, user),
        name: teamName(user, r),
        userName: (user && user.display_name) || '',
        weekCents: week,
        settingsPf: settingsPfCents(s),
        folded: folded,
        baseW: baseW, baseL: baseL, baseT: baseT,
        started: started,
        open: open,
        left: left
      };
    });

    var byRid = {};
    teams.forEach(function (t) { byRid[t.rid] = t; });
    teams.forEach(function (t) {
      var opp = t.oppRid != null ? byRid[t.oppRid] : null;
      var oppWeek = opp ? opp.weekCents : 0;
      var started = t.started || (opp ? opp.started : false);
      var res = liveResult(t.weekCents, oppWeek, started);
      var w = t.baseW, l = t.baseL, ti = t.baseT, prePf = t.settingsPf;
      // Once wins+losses (or games played) hit 14, Sleeper has folded this week into settings.
      if (t.folded && res) {
        prePf = t.settingsPf - t.weekCents;
        if (res === 'W') w -= 1;
        else if (res === 'L') l -= 1;
        else ti -= 1;
      }
      if (res === 'W') w += 1;
      else if (res === 'L') l += 1;
      else if (res === 'T') ti += 1;
      t.res = res;
      t.wins = w;
      t.losses = l;
      t.ties = ti;
      t.pfCents = prePf + t.weekCents;
      t.prePfCents = prePf;
    });

    var seeds = teams.slice().sort(function (a, b) {
      var aw = a.wins + (a.ties || 0) / 2, bw = b.wins + (b.ties || 0) / 2;
      if (bw !== aw) return bw - aw;
      if (b.pfCents !== a.pfCents) return b.pfCents - a.pfCents;
      return a.rid - b.rid;
    });
    seeds.forEach(function (t, i) { t.seed = i + 1; });

    var cards = [];
    KEYS.forEach(function (role) {
      var a = findRole(teams, role);
      if (!a || a.oppRid == null) return;
      var b = byRid[a.oppRid];
      if (!b) return;
      var leader = a.weekCents > b.weekCents ? 'A' : b.weekCents > a.weekCents ? 'B' : null;
      cards.push({
        a: a, b: b,
        marginCents: Math.abs(a.weekCents - b.weekCents),
        leader: leader,
        final: !a.open && !b.open
      });
    });

    var weasels = findRole(teams, 'weasels');
    var badfish = findRole(teams, 'badfish');
    var ramrod = findRole(teams, 'ramrod');
    var tet = findRole(teams, 'tet');
    var ec = findRole(teams, 'ec');
    var saquon = findRole(teams, 'saquon');
    var morehouse = findRole(teams, 'morehouse');
    var bye = null;
    if (weasels && badfish && ramrod && tet) {
      bye = {
        weasels: weasels,
        badfish: badfish,
        ramrod: ramrod,
        tet: tet,
        badfishChase: chase(weasels.pfCents, badfish.pfCents),
        ramrodChase: chase(weasels.pfCents, ramrod.pfCents),
        tetLeadCents: tet.weekCents - ramrod.weekCents,
        danger: badfish.pfCents > weasels.pfCents && aheadOf(ramrod, weasels)
      };
    }
    var spot = null;
    if (ec && tet && saquon) {
      spot = {
        ec: ec, tet: tet, saquon: saquon,
        tetVsEc: tet.pfCents - ec.pfCents,
        saquonVsTet: saquon.pfCents - tet.pfCents
      };
    }
      var mh = null;
      if (morehouse) {
        var opp = morehouse.oppRid != null ? byRid[morehouse.oppRid] : null;
      var gameOver = !morehouse.open && !(opp && opp.open);
      // A team that is trailing with nobody left cannot catch up. Opponent points only widen the loss.
      var lossLocked = morehouse.res === 'L' && !morehouse.open;
      var done = morehouse.wins === 0 && morehouse.losses >= 14;
      mh = {
        name: morehouse.name,
        userName: morehouse.userName,
        rec: recOf(morehouse),
        done: done,
        final: gameOver,
        clinched: done && (gameOver || lossLocked)
      };
    }
    var model = {
      teams: teams,
      seeds: seeds,
      cards: cards,
      bye: bye,
      spot: spot,
      morehouse: mh,
      scheduleFallback: !games.ok
    };
    model.ticker = buildTicker(model);
    return model;
  }

  function buildTicker(m) {
    var b = m.bye;
    if (!b) return 'Week 14 finale';
    var parts = [];
    if (b.danger) parts.push('NO BYE');
    parts.push('#' + b.weasels.seed);
    if (!b.danger && b.weasels.seed <= BYES) parts.push('BYE');
    var c = b.badfishChase;
    var nm = b.badfish.name;
    if (c.kind === 'needs') parts.push(nm + ' needs ' + f2(c.cents));
    else if (c.kind === 'ahead') parts.push(nm + ' ahead by ' + f2(c.cents));
    else parts.push(nm + ' tied, needs 0.01');
    return parts.join(' · ');
  }

  function leadWord(card) {
    if (!card.a.res && !card.b.res) return 'Not started';
    if (!card.leader) return 'Tied';
    var leader = card.leader === 'A' ? card.a : card.b;
    return leader.name + ' leads by ' + f2(card.marginCents);
  }
  function cardStatus(card) {
    if (card.final) return 'Final';
    var n = card.a.left.length + card.b.left.length;
    if (n) return n + ' left';
    return 'Live';
  }
  function leftLine(team) {
    if (!team.left.length) return '<div class="ytp"><b>' + esc(team.name) + ':</b> no starters left</div>';
    var bits = team.left.map(function (p) {
      var bits = [p.name];
      if (p.pos) bits.push(p.pos);
      if (p.team && p.team !== '?') bits.push(p.team);
      if (p.slot && p.slot !== '?') bits.push(p.slot);
      if (p.playing) bits.push('playing, ' + f2(p.ptsCents) + ' pts');
      return esc(bits.join(' · '));
    });
    return '<div class="ytp"><b>' + esc(team.name) + ' yet to play:</b> ' + bits.join(', ') + '</div>';
  }
  function sideRow(team, lead) {
    var sub = recOf(team) + ' · PF ' + f2(team.pfCents);
    return '<div class="tm' + (lead ? ' lead' : '') + '"><div class="nm">' + esc(team.name) + '<small>' + esc(sub) + '</small></div><div class="pts"><b>' + f2(team.weekCents) + '</b><small>WK 14</small></div></div>';
  }
  function matchupsHTML(m) {
    var note = m.scheduleFallback ? '<p class="hint">ESPN scoreboard did not load. Starters on BUF, GB, PIT, and JAX count as still to play.</p>' : '';
    var cards = m.cards.map(function (c) {
      var live = !c.final && c.a.left.length + c.b.left.length === 0;
      return '<div class="sc' + (c.a.role === 'weasels' ? ' me' : '') + '"><div class="ln"><span>' + esc(leadWord(c)) + '</span><span>' + (live ? '<b class="live">Live</b>' : esc(cardStatus(c))) + '</span></div>' +
        sideRow(c.a, c.leader === 'A') + sideRow(c.b, c.leader === 'B') + leftLine(c.a) + leftLine(c.b) + '</div>';
    }).join('');
    return '<section class="panel"><h2>Key matchups <small>WEEK 14</small></h2>' + note + cards + '</section>';
  }
  function seedingHTML(m) {
    var rows = m.seeds.map(function (t) {
      var pill = t.seed <= BYES ? '<span class="pill g">BYE</span>' : t.seed <= PLAYOFF ? '<span class="pill y">IN</span>' : '<span class="pill">OUT</span>';
      var cls = (t.role === 'weasels' ? 'me' : '') + (t.seed === BYES || t.seed === PLAYOFF ? ' pline' : '');
      return '<tr class="' + cls + '"><td>' + t.seed + '</td><td class="w"><span class="stn" title="' + esc(t.name) + '">' + esc(t.name) + '</span></td><td>' + esc(recOf(t)) + '</td><td>' + f2(t.pfCents) + '</td><td>' + pill + '</td></tr>';
    }).join('');
    return '<section class="panel"><h2>Projected seeding <small>LIVE</small></h2><p class="hint">Whoever leads right now gets the win. Seeds are record (a tie counts as half a win), then season points. Top 2 get a bye. Six teams make the playoffs.</p><div class="tw"><table class="stt"><thead><tr><th>#</th><th class="w">Team</th><th>Rec</th><th>PF</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
  }
  function chaseSentence(trailer, leaderName, c) {
    if (c.kind === 'ahead') return esc(trailer) + ' is ahead of ' + esc(leaderName) + ' by ' + f2(c.cents) + ' in points.';
    if (c.kind === 'tied') return esc(trailer) + ' is tied with ' + esc(leaderName) + ' and needs 0.01 more to pass in points.';
    return esc(trailer) + ' needs ' + f2(c.cents) + ' more to pass ' + esc(leaderName) + ' in points.';
  }
  function marginPlain(team) {
    if (!team || team.res == null) return (team ? team.name : 'That team') + ' has not started.';
    if (team.res === 'W') return team.name + ' is winning.';
    if (team.res === 'L') return team.name + ' is losing.';
    return team.name + ' is tied.';
  }
  function byeHTML(m) {
    var b = m.bye;
    if (!b) return '<section class="panel"><h2>Bye race</h2><p class="hint">Still loading the Weasels, Badfish, and Ramrod.</p></section>';
    var seed = b.weasels.seed;
    var flag = b.danger ? '<div class="danger">NO BYE</div><p class="bigline">Badfish is ahead in points and Ramrod finishes ahead of the Weasels.</p>' : '';
    var hold = '';
    if (!b.danger && seed <= BYES) hold = '<p class="hint">Bye held on the current score.</p>';
    else if (!b.danger && seed > BYES) hold = '<p class="hint">Projected outside the bye on the current score.</p>';
    var bothUp = b.weasels.res === 'W' && b.badfish.res === 'W';
    var three = bothUp
      ? 'If ' + b.ramrod.name + ' loses, it is a three-way 12-2 tie with the Weasels and ' + b.badfish.name + ', broken by points.'
      : 'If ' + b.ramrod.name + ' loses, a three-way 12-2 tie needs the Weasels and ' + b.badfish.name + ' to win as well. ' + marginPlain(b.weasels) + ' ' + marginPlain(b.badfish);
    var ramrodWin = b.ramrod.res === 'W'
      ? b.ramrod.name + ' is winning. That win makes ' + b.ramrod.name + ' 13-1 and the #1 seed.'
      : 'A win makes ' + b.ramrod.name + ' 13-1 and the #1 seed.';
    var tetLead = b.tetLeadCents > 0
      ? b.tet.name + ' leads ' + b.ramrod.name + ' by ' + f2(b.tetLeadCents) + '.'
      : b.tetLeadCents < 0
        ? b.ramrod.name + ' leads ' + b.tet.name + ' by ' + f2(-b.tetLeadCents) + '.'
        : b.tet.name + ' and ' + b.ramrod.name + ' are tied.';
    var left = b.badfish.left.length
      ? '<p class="ytp"><b>' + esc(b.badfish.name) + ' still playing:</b> ' + b.badfish.left.map(function (p) {
        return esc([p.name, p.pos, p.team, p.slot, p.playing ? 'playing, ' + f2(p.ptsCents) + ' pts' : ''].filter(function (x) { return x && x !== '?'; }).join(' · '));
      }).join(', ') + '</p>'
      : '<p class="ytp"><b>' + esc(b.badfish.name) + ':</b> no starters left.</p>';
    var pfLine = b.weasels.name + ' ' + f2(b.weasels.pfCents) + ' · ' + b.badfish.name + ' ' + f2(b.badfish.pfCents) + ' · ' + b.ramrod.name + ' ' + f2(b.ramrod.pfCents);
    return '<section class="panel"><h2>Bye race <small>TOP 2</small></h2>' + flag +
      '<div class="seedwrap"><div class="seedbig">#' + seed + '</div><div><b>' + esc(b.weasels.name) + '</b><div class="hint" style="margin:0">projected seed' + (seed <= BYES ? ' · bye' : '') + '</div></div></div>' +
      hold +
      '<p class="bigline">' + chaseSentence(b.badfish.name, 'the Weasels', b.badfishChase) + '</p>' +
      '<p class="hint" style="margin:0">' + esc(pfLine) + '</p>' + left +
      '<h3>If ' + esc(b.ramrod.name) + ' wins</h3><p>' + esc(ramrodWin) + '</p>' +
      '<h3>If ' + esc(b.ramrod.name) + ' loses</h3><p>' + esc(three) + '</p>' +
      '<p class="bigline">' + chaseSentence(b.ramrod.name, 'the Weasels', b.ramrodChase) + '</p>' +
      '<p>' + esc(tetLead) + '</p></section>';
  }
  function pfGap(a, b, aName, bName) {
    var d = a.pfCents - b.pfCents;
    if (d > 0) return esc(aName) + ' leads by ' + f2(d) + ' (' + f2(a.pfCents) + ' to ' + f2(b.pfCents) + ').';
    if (d < 0) return esc(bName) + ' leads by ' + f2(-d) + ' (' + f2(b.pfCents) + ' to ' + f2(a.pfCents) + ').';
    return esc(aName) + ' and ' + esc(bName) + ' are tied at ' + f2(a.pfCents) + '.';
  }
  function spotHTML(m) {
    var s = m.spot;
    if (!s) return '';
    var ecCard = null, tetCard = null, saqCard = null;
    m.cards.forEach(function (c) {
      if (c.a.role === 'ec') ecCard = c;
      if (c.a.role === 'tet' || c.b.role === 'tet') tetCard = c;
      if (c.a.role === 'saquon') saqCard = c;
    });
    var ecFinal = ecCard ? ecCard.final : !s.ec.open;
    var ecLine;
    if (s.ec.res === 'W' && ecFinal) ecLine = esc(s.ec.name) + ' won and is in at ' + esc(recOf(s.ec)) + '.';
    else if (s.ec.res === 'W') ecLine = esc(s.ec.name) + ' leads by ' + f2(ecCard ? ecCard.marginCents : 0) + ' and is in once this win holds (' + esc(recOf(s.ec)) + ').';
    else if (s.ec.res === 'T') ecLine = esc(s.ec.name) + ' is tied. A win gets them in.';
    else if (s.ec.res === 'L') ecLine = esc(s.ec.name) + ' is trailing by ' + f2(ecCard ? ecCard.marginCents : 0) + ' and needs the win to get in.';
    else ecLine = esc(s.ec.name) + ' has not started. A win gets them in.';
    var ramName = 'Ramrod';
    if (tetCard) ramName = tetCard.a.role === 'tet' ? tetCard.b.name : tetCard.a.name;
    var tetBranch = 'If ' + esc(s.tet.name) + ' beats ' + esc(ramName) + ', ' + esc(s.tet.name) + ' is in and ' + esc(s.saquon.name) + ' is out. ' +
      esc(s.tet.name) + ' and ' + esc(s.ec.name) + ' would both be 9-5, and points decide seeds 5 and 6. ' + pfGap(s.tet, s.ec, s.tet.name, s.ec.name);
    var saqNeed = '';
    if (s.saquon.res !== 'W') saqNeed = ' ' + esc(s.saquon.name) + ' also needs the win to reach 8-6' + (s.saquon.res === 'L' ? ' and is currently trailing' : s.saquon.res === 'T' ? ' and is currently tied' : '') + '.';
    var tetLoss = 'If ' + esc(s.tet.name) + ' loses, ' + esc(s.tet.name) + ' and ' + esc(s.saquon.name) + ' tie at 8-6 if ' + esc(s.saquon.name) + ' wins, and points decide it. ' + pfGap(s.saquon, s.tet, s.saquon.name, s.tet.name) + saqNeed;
    var now = '';
    if (s.tet.res === 'W') now = '<p class="bigline">Right now ' + esc(s.tet.name) + ' is beating ' + esc(ramName) + ', so ' + esc(s.tet.name) + ' is in and ' + esc(s.saquon.name) + ' is out if it holds.</p>';
    else if (s.tet.res === 'L') now = '<p class="bigline">Right now ' + esc(s.tet.name) + ' is losing to ' + esc(ramName) + '.</p>';
    else if (s.tet.res === 'T') now = '<p class="bigline">Right now ' + esc(s.tet.name) + ' is tied with ' + esc(ramName) + '.</p>';
    return '<section class="panel"><h2>Last playoff spot <small>6 TEAMS</small></h2>' +
      '<p class="bigline">' + ecLine + '</p>' + now +
      '<h3>If ' + esc(s.tet.name) + ' wins</h3><p>' + tetBranch + '</p>' +
      '<h3>If ' + esc(s.tet.name) + ' loses</h3><p>' + tetLoss + '</p></section>';
  }
  function footerHTML(m) {
    var mh = m.morehouse;
    var note = 'Rebuilding Morehouse is not in this refresh.';
    if (mh && mh.clinched) note = mh.name + ' (' + mh.userName + ') finished 0-14.';
    else if (mh && mh.done) note = mh.name + ' (' + mh.userName + ') finishes 0-14 if this loss holds.';
    else if (mh) note = mh.name + ' (' + mh.userName + ') is ' + mh.rec + '.';
    return '<p class="foot">' + esc(note) + '</p><p class="foot">Live scores from the public Sleeper API and the ESPN scoreboard. Refreshes about every 60 seconds. Season points before this week are roster settings, plus the live Week 14 score. If wins and losses already add up to 14, that week is already inside the settings and is not counted twice.</p>';
  }
  function renderHTML(m) {
    if (!m || m.error) return '<div class="err">' + esc((m && m.error) || 'No data') + '</div>';
    return matchupsHTML(m) + seedingHTML(m) + byeHTML(m) + spotHTML(m) + footerHTML(m);
  }

  function etStamp(d) {
    try {
      var t = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true
      }).format(d);
      return t + ' ET';
    } catch (e) {
      return d.toLocaleTimeString();
    }
  }

  var playerDB = null;
  var fullTried = false;
  var busy = false;
  var lastModel = null;

  function getJSON(url) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 20000) : null;
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error(r.status + ' ' + url.split('?')[0]);
      return r.json();
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }
  function loadPlayers() {
    if (playerDB) return Promise.resolve(playerDB);
    return getJSON('data/players.json').then(function (j) {
      playerDB = (j && j.p) || {};
      return playerDB;
    }, function () {
      playerDB = {};
      return playerDB;
    });
  }
  function missingIds(players, matchups) {
    var miss = [];
    var seen = {};
    (matchups || []).forEach(function (m) {
      (m.starters || []).forEach(function (id) {
        if (id == null || id === '0' || id === 0) return;
        if (isNaN(+id)) return;
        id = String(id);
        if (seen[id] || (players && players[id])) return;
        seen[id] = 1;
        miss.push(id);
      });
    });
    return miss;
  }
  function ensurePlayers(matchups) {
    var miss = missingIds(playerDB, matchups);
    if (!miss.length || fullTried) return Promise.resolve(playerDB);
    fullTried = true;
    return getJSON('https://api.sleeper.app/v1/players/nfl').then(function (all) {
      miss.forEach(function (id) {
        var p = all && all[id];
        if (!p) return;
        var fp = (p.fantasy_positions && p.fantasy_positions.length) ? p.fantasy_positions : (p.position ? [p.position] : []);
        var name = p.position === 'DEF'
          ? ((p.first_name || '') + ' ' + (p.last_name || '')).trim()
          : (p.full_name || ((p.first_name || '') + ' ' + (p.last_name || '')).trim());
        playerDB[id] = { n: name, t: p.team || null, p: fp };
      });
      return playerDB;
    }, function () { return playerDB; });
  }
  function showError(msg, hard) {
    var el = document.getElementById('err');
    if (el) {
      el.style.display = msg ? 'block' : 'none';
      el.textContent = msg || '';
    }
    if (hard && !lastModel) {
      var view = document.getElementById('view');
      if (view) view.innerHTML = '<div class="err">Could not load live scores. Tap refresh.</div>';
    }
  }
  function paint(model) {
    lastModel = model;
    var tick = document.getElementById('ticker');
    if (tick) {
      tick.className = model.bye && model.bye.danger ? 'bad' : '';
      tick.innerHTML = '<b>' + esc(model.ticker) + '</b><small>' + esc(etStamp(new Date())) + '</small>';
    }
    var view = document.getElementById('view');
    if (!view) return;
    var y = window.scrollY;
    view.innerHTML = renderHTML(model);
    if (y) window.scrollTo(0, y);
    showError('');
  }
  function refresh() {
    if (busy) return;
    busy = true;
    var btn = document.getElementById('refresh');
    if (btn) btn.className = 'busy';
    var bust = '&_=' + Date.now();
    var espn = 'https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=' + WEEK + '&seasontype=2' + bust;
    Promise.all([
      getJSON(API + '/rosters?' + bust.slice(1)),
      getJSON(API + '/users?' + bust.slice(1)),
      getJSON(API + '/matchups/' + WEEK + '?' + bust.slice(1)),
      getJSON(espn).catch(function () {
        return getJSON('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=' + WEEK + '&seasontype=2' + bust);
      }).catch(function () {
        return getJSON('https://cdn.espn.com/core/nfl/scoreboard?xhr=1&week=' + WEEK + '&seasontype=2' + bust).then(function (j) { return (j && j.content && j.content.sbData) || null; });
      }).catch(function () { return null; }),
      loadPlayers()
    ]).then(function (rows) {
      return ensurePlayers(rows[2]).then(function (players) {
        var games = rows[3] ? parseScoreboard(rows[3]) : { ok: false, teams: {}, byes: {} };
        paint(compute({
          rosters: rows[0], users: rows[1], matchups: rows[2], players: players, games: games
        }));
      });
    }).catch(function (e) {
      showError('Refresh failed (' + ((e && e.message) || 'offline') + '). Showing the last good update.', true);
    }).then(function () {
      busy = false;
      if (btn) btn.className = '';
    });
  }
  function boot() {
    var btn = document.getElementById('refresh');
    if (btn) btn.addEventListener('click', function () { refresh(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refresh();
    });
    refresh();
    setInterval(function () {
      if (document.visibilityState !== 'hidden') refresh();
    }, 60000);
  }

  return {
    compute: compute,
    parseScoreboard: parseScoreboard,
    renderHTML: renderHTML,
    chase: chase,
    f2: f2,
    plain: plain,
    boot: boot
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Finale;
if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', Finale.boot);
  else Finale.boot();
}
