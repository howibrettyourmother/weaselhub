// node tests/finale.test.js
'use strict';
var F = require('../finale.js'), assert = require('assert'), n = 0;
function t(name, fn) { fn(); n++; console.log('ok', name); }

function row(rid, uid, user, name, w, l, fpts, dec, mid, pts) {
  return {
    roster: { roster_id: rid, owner_id: uid, settings: { wins: w, losses: l, ties: 0, fpts: fpts, fpts_decimal: dec } },
    user: { user_id: uid, display_name: user, metadata: { team_name: name } },
    mu: { roster_id: rid, matchup_id: mid, points: pts, starters: [], players_points: {} }
  };
}
// Snapshot of the public league before Week 14 was folded into settings, with live Week 14 scores.
var RAW = [
  row(1, 'u1', 'howibrettyourmother', 'Wilson Weasels', 11, 2, 2223, 42, 6, 158.88),
  row(2, 'u2', 'joebags85', 'Rebuilding Morehouse\u2019s', 0, 13, 974, 4, 4, 65.04),
  row(3, 'u3', 'Bigmike9193', 'Bigmike9193', 4, 9, 1721, 10, 4, 153.38),
  row(4, 'u4', 'ManBearPig1984', 'Badfish \uD83C\uDFC6\uD83C\uDFC6', 11, 2, 2215, 74, 3, 126.28),
  row(5, 'u5', 'TheTunaSquad', 'TheTunaSquad', 2, 11, 1274, 40, 6, 109.6),
  row(6, 'u6', 'Ramrod248', 'Ramrod', 12, 1, 2208, 12, 5, 99.74),
  row(7, 'u7', 'ElJefe1985', 'Still Renovating', 10, 3, 1942, 96, 3, 93.32),
  row(8, 'u8', 'BamaGradLeague', 'A new dawn rising', 4, 9, 1545, 40, 2, 130.2),
  row(9, 'u9', 'AdamDenver', 'Excessive Celebration', 8, 5, 1840, 26, 1, 125.94),
  row(10, 'u10', 'DetroitDumpsterFires', 'DetroitDumpsterFire', 1, 12, 1129, 4, 1, 39.04),
  row(11, 'u11', 'MyChubbHurts21', 'SaquonMyPickens', 7, 6, 1825, 72, 2, 160.02),
  row(12, 'u12', 'moreho15', 'Tet McMuffins', 8, 5, 1838, 26, 5, 139.98)
];
var GAMES = {
  ok: true, byes: { ARI: 1, DAL: 1 },
  teams: {
    BUF: { state: 'pre', slot: 'SNF', detail: '8:20 PM' },
    GB: { state: 'pre', slot: 'SNF', detail: '8:20 PM' },
    PIT: { state: 'pre', slot: 'MNF', detail: '8:15 PM' },
    JAX: { state: 'pre', slot: 'MNF', detail: '8:15 PM' },
    PHI: { state: 'post', slot: 'Final', detail: 'Final' }
  }
};
var PLAYERS = {
  '4984': { n: 'Josh Allen', p: ['QB'], t: 'BUF' },
  '7525': { n: 'DeVonta Smith', p: ['WR'], t: 'PHI' },
  '5850': { n: 'Josh Jacobs', p: ['RB'], t: 'GB' },
  '8138': { n: 'James Cook III', p: ['RB'], t: 'BUF' },
  ARI: { n: 'Arizona Cardinals', p: ['DEF'], t: 'ARI' }
};

function pack(rows, games, players) {
  rows.forEach(function (r) {
    if (!r.mu.starters) r.mu.starters = [];
    if (!r.mu.players_points) r.mu.players_points = {};
  });
  return F.compute({
    rosters: rows.map(function (r) { return r.roster; }),
    users: rows.map(function (r) { return r.user; }),
    matchups: rows.map(function (r) { return r.mu; }),
    players: players || {},
    games: games || { ok: true, teams: {}, byes: {} }
  });
}
function cloneRows() {
  return JSON.parse(JSON.stringify(RAW));
}
function byRole(m, role) {
  for (var i = 0; i < m.teams.length; i++) if (m.teams[i].role === role) return m.teams[i];
  throw new Error('missing ' + role);
}

t('plain team name drops trophies', function () {
  assert.strictEqual(F.plain('Badfish \uD83C\uDFC6\uD83C\uDFC6'), 'Badfish');
  assert.strictEqual(F.plain('Rebuilding Morehouse\u2019s'), 'Rebuilding Morehouse\u2019s');
});

t('needs one extra cent to pass', function () {
  assert.deepStrictEqual(F.chase(238230, 234202), { kind: 'needs', cents: 4029 });
  assert.strictEqual(F.f2(4029), '40.29');
  assert.deepStrictEqual(F.chase(238230, 230786), { kind: 'needs', cents: 7445 });
  assert.strictEqual(F.f2(7445), '74.45');
  assert.deepStrictEqual(F.chase(100, 100), { kind: 'tied', cents: 1 });
  assert.deepStrictEqual(F.chase(100, 150), { kind: 'ahead', cents: 50 });
});

t('live seeding, bye gap, and no false NO BYE', function () {
  var m = pack(cloneRows());
  var w = byRole(m, 'weasels'), b = byRole(m, 'badfish'), r = byRole(m, 'ramrod');
  var tet = byRole(m, 'tet'), ec = byRole(m, 'ec'), saq = byRole(m, 'saquon');
  assert.strictEqual(w.name, 'Wilson Weasels');
  assert.strictEqual(b.name, 'Badfish');
  assert.strictEqual(w.wins, 12); assert.strictEqual(w.losses, 2);
  assert.strictEqual(w.pfCents, 238230);
  assert.strictEqual(b.pfCents, 234202);
  assert.strictEqual(r.wins, 12); assert.strictEqual(r.pfCents, 230786);
  assert.strictEqual(tet.wins, 9); assert.strictEqual(ec.wins, 9); assert.strictEqual(saq.wins, 8);
  assert.deepStrictEqual(m.seeds.slice(0, 7).map(function (t) { return t.role; }), ['weasels', 'badfish', 'ramrod', 'still', 'tet', 'ec', 'saquon']);
  assert.strictEqual(w.seed, 1);
  assert.strictEqual(m.bye.danger, false);
  assert.strictEqual(m.bye.badfishChase.cents, 4029);
  assert.strictEqual(m.bye.ramrodChase.cents, 7445);
  assert.strictEqual(m.bye.tetLeadCents, 4024);
  assert.strictEqual(m.ticker, '#1 · BYE · Badfish needs 40.29');
  assert.strictEqual(saq.pfCents - tet.pfCents, 750);
  assert.strictEqual(tet.pfCents - ec.pfCents, 1204);
  var html = F.renderHTML(m);
  assert.ok(html.indexOf('NO BYE') < 0, html.slice(0, 200));
  assert.ok(html.indexOf('needs 40.29 more') >= 0);
  assert.ok(html.indexOf('needs 74.45 more') >= 0);
  assert.ok(html.indexOf('13-1') >= 0);
  assert.ok(html.indexOf('three-way 12-2') >= 0);
  assert.ok(html.indexOf('leads Ramrod by 40.24') >= 0);
  assert.ok(html.indexOf('leads by 7.50') >= 0);
  assert.ok(html.indexOf('leads by 12.04') >= 0);
  assert.ok(html.indexOf('finished 0-14') >= 0);
  assert.ok(html.indexOf('Rebuilding Morehouse\u2019s (joebags85)') >= 0);
  var weaselCard = m.cards.filter(function (c) { return c.a.role === 'weasels'; })[0];
  assert.strictEqual(weaselCard.marginCents, 4928);
  assert.strictEqual(weaselCard.leader, 'A');
});

t('yet to play is a zero only when the game is not final', function () {
  var rows = cloneRows();
  var bad = rows.filter(function (r) { return r.roster.roster_id === 4; })[0];
  bad.mu.starters = ['4984', '7525'];
  bad.mu.players_points = { '4984': 0, '7525': 0 };
  var saq = rows.filter(function (r) { return r.roster.roster_id === 11; })[0];
  saq.mu.starters = ['5850', '8138', 'ARI'];
  saq.mu.players_points = { '5850': 0, '8138': 12.4, ARI: 0 };
  var m = pack(rows, GAMES, PLAYERS);
  var left = byRole(m, 'badfish').left.map(function (p) { return p.name; });
  assert.deepStrictEqual(left, ['Josh Allen']);
  assert.strictEqual(byRole(m, 'badfish').left[0].slot, 'SNF');
  var sleft = byRole(m, 'saquon').left.map(function (p) { return p.name; });
  assert.deepStrictEqual(sleft, ['Josh Jacobs']);
  assert.ok(F.renderHTML(m).indexOf('Josh Allen') >= 0);
  assert.ok(F.renderHTML(m).indexOf('DeVonta Smith') < 0);
});

t('scoreboard failure still treats SNF and MNF as remaining', function () {
  var rows = cloneRows();
  var bad = rows.filter(function (r) { return r.roster.roster_id === 4; })[0];
  bad.mu.starters = ['4984', '7525'];
  bad.mu.players_points = { '4984': 0, '7525': 0 };
  var m = pack(rows, { ok: false, teams: {}, byes: {} }, PLAYERS);
  assert.deepStrictEqual(byRole(m, 'badfish').left.map(function (p) { return p.name; }), ['Josh Allen']);
  assert.ok(m.scheduleFallback);
});

t('NO BYE only when Badfish passes and Ramrod finishes ahead', function () {
  var rows = cloneRows();
  rows.filter(function (r) { return r.roster.roster_id === 4; })[0].mu.points = 200;
  var behind = pack(rows);
  assert.ok(byRole(behind, 'badfish').pfCents > byRole(behind, 'weasels').pfCents);
  assert.strictEqual(byRole(behind, 'weasels').seed, 2);
  assert.strictEqual(behind.bye.danger, false);
  assert.ok(F.renderHTML(behind).indexOf('NO BYE') < 0);

  rows.filter(function (r) { return r.roster.roster_id === 6; })[0].mu.points = 160;
  rows.filter(function (r) { return r.roster.roster_id === 12; })[0].mu.points = 100;
  var ahead = pack(rows);
  assert.strictEqual(byRole(ahead, 'ramrod').wins, 13);
  assert.ok(ahead.bye.danger);
  assert.ok(byRole(ahead, 'weasels').seed > 2);
  assert.ok(byRole(ahead, 'weasels').seed > byRole(ahead, 'ramrod').seed);
  var html = F.renderHTML(ahead);
  assert.ok(html.indexOf('NO BYE') >= 0);
  assert.ok(ahead.ticker.indexOf('NO BYE') === 0);
});

t('a folded Week 14 is not added twice', function () {
  var rows = cloneRows();
  var w = rows.filter(function (r) { return r.roster.roster_id === 1; })[0];
  w.roster.settings.wins = 12;
  w.roster.settings.losses = 2;
  w.roster.settings.fpts = 2382;
  w.roster.settings.fpts_decimal = 30;
  var m = pack(rows);
  var team = byRole(m, 'weasels');
  assert.strictEqual(team.folded, true);
  assert.strictEqual(team.wins, 12);
  assert.strictEqual(team.losses, 2);
  assert.strictEqual(team.pfCents, 238230);
  assert.notStrictEqual(team.pfCents, 238230 + 15888);
});

t('a 0-0 game that has not kicked off does not change the record', function () {
  var m = F.compute({
    rosters: [
      { roster_id: 1, owner_id: 'u1', settings: { wins: 11, losses: 2, ties: 0, fpts: 100, fpts_decimal: 0 } },
      { roster_id: 5, owner_id: 'u5', settings: { wins: 2, losses: 11, ties: 0, fpts: 50, fpts_decimal: 0 } }
    ],
    users: [
      { user_id: 'u1', display_name: 'howibrettyourmother', metadata: { team_name: 'Wilson Weasels' } },
      { user_id: 'u5', display_name: 'TheTunaSquad', metadata: { team_name: 'Tuna' } }
    ],
    matchups: [
      { roster_id: 1, matchup_id: 1, points: 0, starters: ['1'], players_points: { '1': 0 } },
      { roster_id: 5, matchup_id: 1, points: 0, starters: ['2'], players_points: { '2': 0 } }
    ],
    players: { '1': { n: 'A', p: ['QB'], t: 'BUF' }, '2': { n: 'B', p: ['QB'], t: 'GB' } },
    games: { ok: true, byes: {}, teams: { BUF: { state: 'pre', slot: 'SNF', detail: '' }, GB: { state: 'pre', slot: 'SNF', detail: '' } } }
  });
  assert.strictEqual(byRole(m, 'weasels').res, null);
  assert.strictEqual(byRole(m, 'weasels').wins, 11);
  assert.strictEqual(byRole(m, 'weasels').left.length, 1);
});

t('owner username wins over a stale roster id', function () {
  var rows = cloneRows();
  var w = rows.filter(function (r) { return r.user.display_name === 'howibrettyourmother'; })[0];
  w.roster.roster_id = 99;
  w.mu.roster_id = 99;
  var m = pack(rows);
  assert.strictEqual(byRole(m, 'weasels').rid, 99);
  assert.strictEqual(byRole(m, 'weasels').name, 'Wilson Weasels');
});

t('morehouse is finished once he is trailing with nobody left', function () {
  var rows = cloneRows();
  var opp = rows.filter(function (r) { return r.roster.roster_id === 3; })[0];
  opp.mu.starters = ['4984'];
  opp.mu.players_points = { '4984': 0 };
  var m = pack(rows, GAMES, PLAYERS);
  assert.strictEqual(byRole(m, 'morehouse').open, false);
  assert.strictEqual(m.morehouse.clinched, true);
  var html = F.renderHTML(m);
  assert.ok(html.indexOf('finished 0-14') >= 0);
  assert.ok(html.indexOf('if this loss holds') < 0);
});

t('ESPN abbreviations and byes', function () {
  var g = F.parseScoreboard({
    week: { number: 14, teamsOnBye: [{ abbreviation: 'ARI' }] },
    events: [{
      competitions: [{
        status: { type: { state: 'post', shortDetail: 'Final' } },
        competitors: [{ team: { abbreviation: 'WSH' } }, { team: { abbreviation: 'HOU' } }]
      }]
    }, {
      competitions: [{
        status: { type: { state: 'pre', shortDetail: '8:20 PM' } },
        competitors: [{ team: { abbreviation: 'BUF' } }, { team: { abbreviation: 'GB' } }]
      }]
    }, {
      competitions: [{
        status: { type: { state: 'pre', shortDetail: '8:15 PM' } },
        competitors: [{ team: { abbreviation: 'JAC' } }, { team: { abbreviation: 'PIT' } }]
      }]
    }]
  });
  assert.strictEqual(g.ok, true);
  assert.ok(g.byes.ARI);
  assert.strictEqual(g.teams.WAS.state, 'post');
  assert.ok(!g.teams.WSH);
  assert.strictEqual(g.teams.BUF.slot, 'SNF');
  assert.strictEqual(g.teams.JAX.slot, 'MNF');
  assert.strictEqual(g.teams.PIT.state, 'pre');
});

t('starters who already scored in a live game are still playing', function () {
  var rows = cloneRows();
  var bad = rows.filter(function (r) { return r.roster.roster_id === 4; })[0];
  bad.mu.starters = ['4984', '7525'];
  bad.mu.players_points = { '4984': 12.4, '7525': 9 };
  var live = { ok: true, byes: {}, teams: { BUF: { state: 'in', slot: 'SNF', detail: 'Q3 5:00' }, GB: { state: 'in', slot: 'SNF', detail: 'Q3 5:00' }, PHI: { state: 'post', slot: 'Final', detail: 'Final' } } };
  var m = pack(rows, live, PLAYERS);
  var b = byRole(m, 'badfish');
  assert.deepStrictEqual(b.left.map(function (p) { return p.name; }), ['Josh Allen']);
  assert.strictEqual(b.left[0].playing, true);
  assert.ok(b.open);
  assert.ok(F.renderHTML(m).indexOf('playing, 12.40 pts') >= 0);
  assert.ok(F.renderHTML(m).indexOf('no starters left at zero') < 0);
});

t('fallback: SNF starters stay open after scoring, MNF only at zero', function () {
  var rows = cloneRows();
  var bad = rows.filter(function (r) { return r.roster.roster_id === 4; })[0];
  bad.mu.starters = ['4984', '5850', '7525'];
  bad.mu.players_points = { '4984': 12.4, '5850': 3, '7525': 9 };
  var m = pack(rows, { ok: false, teams: {}, byes: {} }, PLAYERS);
  var names = byRole(m, 'badfish').left.map(function (p) { return p.name; });
  assert.deepStrictEqual(names, ['Josh Allen', 'Josh Jacobs']);
  assert.ok(byRole(m, 'badfish').open);
});

console.log(n + ' tests passed');
