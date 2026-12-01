/* ============================================================
   Padel Manager · aplicación
   Modo historia: estado de la partida, pantallas, partido en
   directo con banquillo. La lógica vive en engine.js.
   ============================================================ */
(function () {
  'use strict';
  const PM = window.PM, D = window.PM_DATA, U = window.PM_UI, C = window.PM_CAREER, SND = window.PM_AUDIO;
  const STATS = PM.STATS, LBL = PM.STAT_LABEL;
  const esc = U.esc;
  const SAVE_KEY = 'padel-manager-v2';
  const $ = (s, r) => (r || document).querySelector(s);

  let S = null;
  let rng = PM.makeRng(((Date.now() ^ (Math.random() * 4294967296)) >>> 0) || 1);
  const ui = { tab: 'club', market: 'mercado', offer: 0, pairs: [[], [], []], sheetFn: null, queue: [], crest: 0, round: null };

  /* ---------- utilidades ---------- */
  const money = (n) => (n < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' €';
  const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  const ARCH_COLOR = { pegador: '#e8892b', redero: '#6b4fd8', muro: '#1e55c6', tactico: '#14a06f', fisico: '#d8262f', completo: '#52617f' };
  const STYLE_COLOR = { ataque: 'var(--amber)', defensa: 'var(--court)', mixto: 'var(--mint)' };

  /* ---------- guardado ---------- */
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* sin almacenamiento: seguimos en memoria */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.v !== 2) return null;
      // partidas anteriores: entreno por áreas y velocidad x2
      s.players.concat(s.market || [], s.prospects || []).forEach((p) => { if (p.train && !PM.AREAS[p.train.focus]) p.train.focus = PM.areaOfStat(p.train.focus); });
      if (!s.settings.v3) { s.settings.v3 = true; if ((s.settings.speed || 1) === 1) s.settings.speed = 2; s.tutorial = true; }
      if (!s.settings.v4) { s.settings.v4 = true; Object.assign(s.settings, { watch: 'resumen', sound: true, music: true, haptics: true }); }
      C.initCareer(s, rng);
      return s;
    } catch (e) { return null; }
  }

  /* ---------- reglas del club ---------- */
  const getP = (id) => S.players.find((p) => p.id === id);
  const tierNow = () => PM.tierForPoints(S.points);
  const squadOvr = () => avg(S.players.map(PM.overall));
  const unlocked = (k) => !!S.story.unlocked[k];
  const fit = (p) => !p.injury;

  function costs() {
    const wages = S.players.reduce((s, p) => s + PM.wageOf(p), 0);
    const staff = S.players.reduce((s, p) => s + (p.staff.trainer ? D.STAFF.trainer.wage : 0) + (p.staff.nutri ? D.STAFF.nutri.wage : 0), 0);
    const sponsor = D.sponsor(tierNow(), S.points);
    return { wages, staff, sponsor, net: sponsor - wages - staff };
  }
  function addLog(text) {
    S.log.unshift({ w: S.week, t: text });
    S.log = S.log.slice(0, 50);
  }
  function makeOffers() {
    let t = tierNow();
    const majorWeek = S.week % 4 === 0;
    if (t === 3 && !majorWeek) t = 2;
    const a = PM.makeTournament(rng, t);
    const b = PM.makeTournament(rng, Math.max(0, t - 1), [a.city]);
    return t === 0 ? [a, PM.makeTournament(rng, 0, [a.city])] : [a, b];
  }
  function refreshMarket() {
    const keep = (S.market || []).filter(() => rng() < 0.45);
    S.market = keep.concat(PM.makeMarket(rng, Math.max(38, Math.min(80, squadOvr())), Math.max(2, 6 - keep.length))).slice(0, 8);
    if (unlocked('promesas')) {
      const keepP = (S.prospects || []).filter(() => rng() < 0.5);
      S.prospects = keepP.concat(PM.makeProspects(rng, Math.max(2, 5 - keepP.length), tierNow())).slice(0, 6);
    }
  }

  function newGame(name, crestIdx) {
    S = {
      v: 2, club: { name, crest: D.CRESTS[crestIdx] },
      week: 1, season: 1, money: D.START_MONEY, points: 0,
      players: PM.makeStartingSquad(rng), market: [], prospects: [],
      story: { ch: 0, unlocked: {}, finished: false },
      best: [], offers: [], tournament: null, log: [], titles: 0,
      settings: { quality: 'alta', speed: 2, v3: true, v4: true, watch: 'resumen', sound: true, music: true, haptics: true }, tutorial: false
    };
    C.initCareer(S, rng);
    refreshMarket();
    S.offers = makeOffers();
    addLog(name + ' nace en un club de barrio. Seis jugadores y muchas ganas.');
    ui.tab = 'club'; ui.pairs = [[], [], []];
    save();
  }

  /* ---------- modo historia ---------- */
  function storySheet(chIdx, done) {
    const ch = PM.CHAPTERS[chIdx];
    return () => {
      let h = '<div class="story">';
      if (done) {
        const prev = PM.CHAPTERS[chIdx - 1];
        h += '<div class="badge">Capítulo ' + chIdx + ' superado</div><h2>' + esc(prev.title) + '</h2>' +
          '<p class="muted small" style="margin-top:6px">Recompensa: ' + money(prev.reward.money) + '</p><hr>';
      }
      if (!ch) {
        h += '<div class="badge gold">Final de la historia</div><h2>Leyenda del pádel</h2>' + mentor(PM.ENDING);
      } else {
        h += '<div class="badge">Capítulo ' + (chIdx + 1) + ' de ' + PM.CHAPTERS.length + '</div><h2>' + esc(ch.title) + '</h2>' + mentor(ch.intro) +
          '<div class="goal"><span>Objetivo</span><b>' + esc(ch.goal) + '</b></div>';
        if (ch.unlock) h += '<div class="unlock">' + U.icon('bolt') + '<span>Desbloqueado: ' + { promesas: 'sección de promesas en el mercado', trainer: 'entrenador personal', nutri: 'nutricionista' }[ch.unlock] + '</span></div>';
      }
      return h + '<div class="actions"><button class="btn block" data-a="close">Vamos allá</button></div></div>';
    };
  }
  function mentor(lines) {
    return '<div class="mentor"><span class="avatar face-wrap">' + U.avatar({ name: 'Paco Robles', look: { hair: 1, hairCol: 4, skin: 1, beard: 1, brow: 1 } }, 46, '#121417') + '</span><div><b>' + esc(PM.MENTOR.name) + '</b><small>' + esc(PM.MENTOR.role) + '</small></div></div>' +
      lines.map((l) => '<p class="say">' + esc(l) + '</p>').join('');
  }
  function checkStory() {
    let advanced = false;
    while (!S.story.finished && PM.CHAPTERS[S.story.ch] && PM.CHAPTERS[S.story.ch].done(S)) {
      const ch = PM.CHAPTERS[S.story.ch];
      S.money += ch.reward.money;
      addLog('Capítulo superado: «' + ch.title + '». Premio de ' + money(ch.reward.money) + '.');
      S.story.ch++;
      const next = PM.CHAPTERS[S.story.ch];
      if (next && next.unlock) { S.story.unlocked[next.unlock] = true; if (next.unlock === 'promesas') refreshMarket(); }
      if (!next) S.story.finished = true;
      ui.queue.push(storySheet(S.story.ch, true));
      advanced = true;
    }
    return advanced;
  }

  /* ---------- fin de semana ---------- */
  function endWeek(rested, tourSum) {
    const c = costs();
    const sum = { week: S.week, rested: !!rested, sponsor: c.sponsor, wages: c.wages, staff: c.staff, gains: [], injuries: [], healed: [], tour: tourSum || null };
    S.money += c.net;
    S.players.forEach((p) => {
      const load = p.train.load;
      if (rested && !p.injury) p.train.load = 'descanso';
      const r = PM.trainWeek(p, {}, rng);
      p.train.load = load;
      if (Object.keys(r.gains).length) sum.gains.push({ name: p.name, g: r.gains });
      if (r.injury) sum.injuries.push({ name: p.name, inj: r.injury });
      const wasInj = !!p.injury;
      PM.recoverWeek(p, { recup: rested ? 3 : 0 });
      if (wasInj && !p.injury) sum.healed.push(p.name);
    });
    sum.gains.forEach((x) => addLog(x.name + ' mejora: ' + Object.keys(x.g).map((k) => LBL[k].toLowerCase() + ' +' + x.g[k]).join(', ') + '.'));
    sum.injuries.forEach((x) => addLog(x.name + ' se lesiona entrenando: ' + x.inj.name.toLowerCase() + ' (' + x.inj.weeks + ' sem.).'));
    sum.healed.forEach((n) => addLog(n + ' recibe el alta médica.'));
    if (rested) C.afterRest(S);
    S.week++;
    if ((S.week - 1) % D.SEASON_WEEKS === 0) {
      S.season++;
      S.players.forEach((p) => PM.ageUp(p, rng));
      addLog('Empieza la temporada ' + S.season + '. Todos cumplen un año más.');
    }
    refreshMarket();
    S.offers = makeOffers();
    ui.pairs = [[], [], []]; ui.offer = 0;
    checkStory();
    sum.challenge = S.challenge && S.challenge.done ? S.challenge : null;
    S.challenge = C.newChallenge(S, rng);
    C.weekEvents(S, rng).forEach((e) => { const t = C.eventText(S, e); if (t) ui.queue.push(eventSheet(e, t)); });
    C.checkAchievements(S).forEach((a) => ui.queue.push(achSheet(a)));
    save();
    return sum;
  }

  /* ---------- torneo ---------- */
  const pairName = (pids) => pids.map((id) => getP(id).last).join(' / ');
  function teamOf(pair) {
    if (pair.isUser) return { name: pair.name, players: pair.pids.map(getP), inst: Object.assign(PM.defaultInst(), pair.inst), isUser: true, entry: pair };
    return { name: pair.name, players: pair.players, inst: null, isUser: false };
  }
  function validPairs() { return ui.pairs.filter((x) => x.length === 2); }

  function startTournament() {
    const t = S.offers[ui.offer];
    const pairs = validPairs();
    if (!pairs.length) return;
    const fee = t.fee * pairs.length;
    S.money -= fee;
    const entries = pairs.map((pids, i) => ({ id: 'u' + i, pids: pids.slice(), name: pairName(pids), inst: PM.defaultInst() }));
    const rival = rng() < 0.75 ? C.rivalPair(S, t.tier) : null;
    S.tournament = { t, entries, draw: PM.makeDraw(rng, t.tier, entries, rival), status: 'playing' };
    if (rival) addLog('Roldán / Salvatierra también juegan el ' + t.name + '.');
    addLog('Inscribís ' + pairs.length + (pairs.length === 1 ? ' pareja' : ' parejas') + ' en el ' + t.name + '. Inscripción: ' + money(fee) + '.');
    ui.round = 0;
    save();
  }
  function userMatches() {
    const T = S.tournament, d = T.draw;
    return d.rounds[d.round].map((mt, mi) => ({ mt, mi, A: d.pairs[mt.a], B: d.pairs[mt.b] })).filter((x) => x.A.isUser || x.B.isUser);
  }
  function afterMatch(mi, m, o) {
    o = o || {};
    const T = S.tournament;
    const inj = PM.applyMatchToPlayers(m, rng);
    inj.forEach((x) => { if (S.players.includes(x.p)) addLog(x.p.name + ' se lesiona en el partido: ' + x.inj.name.toLowerCase() + ' (' + x.inj.weeks + ' sem.).'); });
    PM.recordMatch(T.draw, mi, m);
    const mt = T.draw.rounds[T.draw.round][mi];
    const A = T.draw.pairs[mt.a], B = T.draw.pairs[mt.b];
    [A, B].forEach((pr, i) => { if (pr.isUser) addLog(pr.name + (m.winner === i ? ' gana' : ' pierde') + ' en ' + PM.ROUND_NAMES[T.draw.round].toLowerCase() + ' (' + PM.scoreLine(m) + ').'); });
    if (A.isUser !== B.isUser) {
      const me = A.isUser ? 0 : 1, opp = me === 0 ? B : A;
      const r = C.afterUserMatch(S, m, me, { live: !!o.live, round: T.draw.round, final: T.draw.round === 3, rival: !!opp.rival });
      if (opp.rival) addLog((m.winner === me ? 'Victoria' : 'Derrota') + ' contra Roldán / Salvatierra. Cara a cara: ' + S.rival.h2h[0] + '-' + S.rival.h2h[1] + '.');
      r.challenge.forEach((c) => { addLog('Reto semanal cumplido: +' + money(c.reward) + '.'); toast('Reto cumplido: +' + money(c.reward)); });
      r.ach.forEach((a) => ui.queue.push(achSheet(a)));
    }
    save();
  }
  function simulateUserMatch(mi) {
    const T = S.tournament, d = T.draw;
    const mt = d.rounds[d.round][mi];
    const A = teamOf(d.pairs[mt.a]), B = teamOf(d.pairs[mt.b]);
    const m = PM.simulateMatch(A, B, T.t.court, rng, { autoCoachUser: true, round: d.round });
    afterMatch(mi, m);
    return m;
  }
  function nextRound() {
    const T = S.tournament, d = T.draw;
    userMatches().forEach((x) => { if (!x.mt.res) simulateUserMatch(x.mi); });
    PM.simulatePendingAI(d, T.t.court, rng);
    PM.advanceRound(d);
    if (!d.done) S.players.forEach((p) => { p.fatigue = PM.clamp(p.fatigue - 6 - (p.staff.nutri ? 4 : 0), 0, 100); });
    if (d.done) T.status = 'done';
    ui.round = d.round;
    save();
  }
  function stillIn() { const d = S.tournament.draw; return S.tournament.entries.filter((e) => d.exit[e.id] == null || (d.done && d.champion === e.id)); }
  function simToEnd() { let g = 0; while (!S.tournament.draw.done && g++ < 6) nextRound(); }

  function finishTournament() {
    const T = S.tournament, d = T.draw;
    const res = T.entries.map((e) => {
      const ex = d.exit[e.id];
      const r = PM.reward(T.t.tier, ex);
      return { e, exit: ex, r };
    });
    let prize = 0, pts = 0;
    res.forEach((x) => {
      prize += x.r.prize; pts += x.r.points;
      x.e.pids.forEach((id) => { const p = getP(id); if (p) { p.points += x.r.points; if (x.exit === 4) p.titles++; } });
      S.best.push({ tier: T.t.tier, exit: x.exit, week: S.week });
      if (x.exit === 4) S.titles++;
      addLog(x.e.name + ': ' + PM.EXIT_LABEL[x.exit].toLowerCase() + ' en el ' + T.t.name + '. +' + x.r.points + ' puntos y ' + money(x.r.prize) + '.');
    });
    const tierBefore = tierNow();
    S.money += prize; S.points += pts;
    if (tierNow() > tierBefore) addLog('¡Ascenso! El club entra en el ' + PM.TIERS[tierNow()].name + '.');
    C.afterTournament(S, T, res);
    const sum = { name: T.t.name, res: res.map((x) => ({ name: x.e.name, exit: x.exit, prize: x.r.prize, points: x.r.points })), prize, pts };
    S.tournament = null;
    return endWeek(false, sum);
  }

  /* ============================================================
     PARTIDO EN DIRECTO
     ============================================================ */
  const LV = { on: false };
  let match3dModule = null;
  async function load3D() {
    if (match3dModule) return match3dModule;
    match3dModule = await import('./3d/match3d.js');
    return match3dModule;
  }
  const hex = (c) => parseInt(c.replace('#', ''), 16);
  function kitFor(team, isUser) {
    if (isUser) { const k = S.club.kit || {}; return { shirt: hex(k.shirt || S.club.crest.a), trim: hex(S.club.crest.b), shorts: hex(k.shorts || '#1b1d22'), racket: S.club.crest.b }; }
    const k = D.KITS[Math.abs(team.name.split('').reduce((s, c) => s + c.charCodeAt(0), 0)) % D.KITS.length];
    const same = k[0].toLowerCase() === S.club.crest.a.toLowerCase();
    const kk = same ? D.KITS[0] : k;
    return { shirt: hex(kk[0]), trim: hex(kk[1]), shorts: hex(kk[2]), racket: kk[1] };
  }

  function ptLabel(m, t) {
    if (m.tb) return String(m.pts[t]);
    return ['0', '15', '30', '40'][m.pts[t]] || '40';
  }
  function snap(m) {
    return { sets: m.sets.map((s) => s.slice()), games: m.games.slice(), pts: [ptLabel(m, 0), ptLabel(m, 1)], server: m.curServer[0], tb: m.tb, done: m.done };
  }
  function hudHtml(sn) {
    const m = LV.m;
    return [0, 1].map((t) => {
      const T = m.teams[t];
      const cols = sn.sets.map((s) => '<div class="g">' + s[t] + '</div>').join('') + (sn.done ? '' : '<div class="g cur">' + (sn.tb === 'super' ? '–' : sn.games[t]) + '</div>');
      return '<div class="row"><div class="tm' + (T.isUser ? ' me' : '') + '"><i style="background:' + (t === LV.me ? S.club.crest.b : '#fff') + '"></i>' + esc(T.name.toUpperCase()) + '<span class="srv' + (sn.server === t && !sn.done ? ' on' : '') + '"></span></div>' + cols +
        (sn.done ? '' : '<div class="p">' + sn.pts[t] + '</div>') + '</div>';
    }).join('');
  }
  function drawHud(sn) { $('#lv-sb').innerHTML = hudHtml(sn || snap(LV.m)); }

  function liveShell() {
    return '<div class="lv-stage" id="lv-stage"></div>' +
      '<div class="lv-sb" id="lv-sb"></div>' +
      '<div class="lv-top"><div class="lv-speed" id="lv-speed">' + [1, 2, 4].map((s) => '<button data-a="lv-speed" data-s="' + s + '" aria-pressed="' + (LV.speed === s) + '">x' + s + '</button>').join('') + '</div>' +
      '<button class="lv-ic" data-a="lv-cam" aria-label="Cambiar cámara">' + U.icon('glass') + '</button></div>' +
      '<div class="lv-info" id="lv-info"></div>' +
      '<div class="lv-shot" id="lv-shot"></div>' +
      '<div class="lv-banner" id="lv-banner"><div></div></div>' +
      '<div class="lv-feed" id="lv-feed" hidden></div>' +
      '<div class="lv-bot"><button data-a="lv-plan">Plan</button><button data-a="lv-skip">Saltar al descanso</button><button data-a="lv-simall">Simular el resto</button></div>' +
      '<div class="lv-coach" id="lv-coach" hidden></div>';
  }

  async function startLive(mi) {
    const T = S.tournament, d = T.draw;
    const mt = d.rounds[d.round][mi];
    const A = teamOf(d.pairs[mt.a]), B = teamOf(d.pairs[mt.b]);
    const me = A.isUser ? 0 : 1;
    const opp = 1 - me;
    const teams = [A, B];
    teams[opp].inst = PM.aiInstructions(teams[opp], teams[me], T.t.court);
    const m = PM.createMatch(A, B, T.t.court, rng, { round: d.round });
    // el ojeador te trae un punto débil del rival antes de empezar
    const wk = [0, 1].filter((i) => teams[opp].players[i].weak);
    if (wk.length) m.revealed[opp][wk[Math.floor(rng() * wk.length)]] = true;
    m.scouted = m.revealed[opp].slice();
    Object.assign(LV, { best: null, rivalMatch: !!(d.pairs[mt.a].rival || d.pairs[mt.b].rival), on: true, m, mi, me, opp, speed: S.settings.speed || 2, skip: false, simAll: false, g: null, mode: '3d', token: (LV.token || 0) + 1, cams: ['tv', 'lateral', 'fondo', 'cenital'], cam: 0 });
    const root = $('#live');
    root.innerHTML = liveShell();
    root.hidden = false;
    document.body.classList.add('in-live');
    $('#lv-info').textContent = T.t.name + ' · ' + PM.ROUND_NAMES[d.round];
    drawHud();
    if (S.settings.quality === 'texto') LV.mode = 'texto';
    else {
      try {
        const mod = await load3D();
        const low = S.settings.quality === 'baja';
        LV.g = mod.createPadelMatch3D($('#lv-stage'), {
          teams: [0, 1].map((t) => ({ sides: teams[t].players.map((p) => p.side), kit: kitFor(teams[t], teams[t].isUser) })),
          quality: low ? 'low' : 'high', bloom: !low, shadows: true, pixelRatio: low ? 1 : Math.min(window.devicePixelRatio || 1, 2),
          court: { color: '#2462c9' }, onShot: onShot, onFx: (type, p) => SND.fx(type, p),
          venue: { tier: T.t.tier, indoor: T.t.court.indoor, wind: T.t.court.wind, time: T.t.court.indoor ? 'night' : (T.t.id.charCodeAt(T.t.id.length - 1) % 2 ? 'sunset' : 'day'), color: T.t.tier === 0 ? '#2f8a57' : null }
        });
        LV.g.setSpeed(LV.speed);
      } catch (e) {
        LV.mode = 'texto';
        toast('Este móvil no puede mostrar el 3D. Pasamos a modo texto.');
      }
    }
    if (LV.mode === 'texto') { $('#lv-feed').hidden = false; $('#lv-stage').classList.add('flat'); }
    SND.music(false); SND.crowdStart(0.5 + T.t.tier * 0.25);
    await coachPanel('previa');
    PM.markSnapshot(m);
    liveLoop(LV.token);
  }

  const HIT_POWER = { remate: 1, vibora: 0.85, saque: 0.7, volea: 0.55, bandeja: 0.6, globo: 0.45, chiquita: 0.35, defensa: 0.6, salida: 0.7, resto: 0.6 };
  function onShot(sh, k, rec) {
    if (sh.res !== 'falta' || sh.n) SND.hit(HIT_POWER[sh.type] || 0.6);
    const p = LV.m.teams[sh.t].players[sh.i];
    const el = $('#lv-shot');
    if (!el) return;
    let t = cap(PM.SHOT_LABEL[sh.type]) + ' de ' + p.last;
    if (sh.res === 'falta') t = (sh.n === 2 ? 'Doble falta de ' : 'Falta de saque de ') + p.last;
    if (sh.res === 'winner') t = sh.por3 ? '¡Por 3 de ' + p.last + '!' : '¡' + t + '! Ganador';
    if (sh.res === 'error') t = 'Error: ' + PM.SHOT_LABEL[sh.type] + ' de ' + p.last + (sh.err === 'red' ? ' a la red' : ' fuera');
    el.innerHTML = '<i style="background:' + (sh.t === LV.me ? S.club.crest.b : '#fff') + '"></i>' + esc(t);
    el.classList.add('on');
    clearTimeout(LV.shotT);
    LV.shotT = setTimeout(() => el.classList.remove('on'), 1600 / LV.speed);
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function banner(small, big, ms) {
    const b = $('#lv-banner');
    if (!b) return;
    b.firstElementChild.innerHTML = '<small>' + esc(small) + '</small>' + esc(big);
    b.classList.add('on');
    clearTimeout(LV.banT);
    LV.banT = setTimeout(() => b.classList.remove('on'), ms || 1800);
  }

  async function textPoint(rec) {
    const feed = $('#lv-feed');
    const m = LV.m;
    const lines = rec.shots.map((sh) => {
      const p = m.teams[sh.t].players[sh.i];
      if (sh.res === 'falta') return (sh.n === 2 ? 'Doble falta de ' : 'Falta de ') + p.last;
      return cap(PM.SHOT_LABEL[sh.type]) + ' de ' + p.last + (sh.res === 'winner' ? ': ¡ganador!' : sh.res === 'error' ? ': error' : '');
    });
    for (let i = 0; i < lines.length; i++) {
      onShot(rec.shots[i], i, rec);
      await sleep(260 / LV.speed);
      if (LV.skip || LV.simAll) break;
    }
    const li = document.createElement('div');
    li.className = 'pt ' + (rec.winner === LV.me ? 'good' : 'bad');
    li.innerHTML = '<b>' + esc(rec.text) + '</b><span>' + esc(lines.slice(0, 4).join(' · ')) + (lines.length > 4 ? ' · …' : '') + '</span>';
    feed.prepend(li);
    while (feed.children.length > 30) feed.lastChild.remove();
  }

  async function liveLoop(token) {
    const m = LV.m;
    let n = 0;
    while (!m.done && token === LV.token) {
      if (m.pause) {
        PM.aiAdjust(m, LV.opp);
        if (LV.simAll) { PM.resume(m); continue; }
        LV.skip = false;
        drawHud();
        await coachPanel(m.pause.kind);
        if (token !== LV.token) return;
        PM.markSnapshot(m);
        PM.resume(m);
        LV.showNext = true;
        continue;
      }
      const before = snap(m);
      const rec = PM.playPoint(m);
      if (!rec) break;
      trackBest(rec);
      if (LV.skip || LV.simAll) {
        if (++n % 6 === 0) { drawHud(); await sleep(0); }
        continue;
      }
      // modo resumen: en 3D solo los puntos importantes; el resto pasa rápido en el marcador
      const full = S.settings.watch === 'completo';
      if (!full && !rec.key && !LV.showNext && m.points > 1) {
        drawHud();
        const evq = rec.events || [];
        if (evq.includes('juego') && !evq.includes('set')) banner('Juego', m.teams[rec.winner].name, 900);
        if (evq.includes('set')) banner('Set', m.teams[rec.winner].name, 1600);
        if (evq.includes('partido')) break;
        await sleep((evq.length ? 700 : 160) / LV.speed);
        continue;
      }
      LV.showNext = false;
      drawHud(before);
      if (rec.key && !before.tb && before.pts[0] === '40' && before.pts[1] === '40') banner('Punto de oro', 'Quien gane este punto se lleva el juego', 1500);
      if (LV.g) await LV.g.playPoint(rec); else await textPoint(rec);
      if (token !== LV.token) return;
      drawHud();
      const ev = rec.events || [];
      const wn = m.teams[rec.winner].name;
      if (ev.includes('partido')) break;
      if (ev.includes('set')) banner('Set', wn, 2200);
      else if (ev.includes('juego')) banner('Juego', wn, 1300);
      if (ev.includes('supertb')) setTimeout(() => banner('Súper tie-break', 'A 10 puntos, diferencia de 2', 2200), 1400);
      else if (ev.includes('tiebreak')) setTimeout(() => banner('Tie-break', 'A 7 puntos', 1800), 1400);
      if (rec.winner === LV.me && LV.g) LV.g.celebrate();
      const big = (rec.key ? 0.5 : 0) + (rec.shots.length > 8 ? 0.3 : 0) + (rec.winner === LV.me ? 0.2 : 0);
      SND.applause(0.35 + big); SND.crowdLevel(0.6 + big);
      if (rec.winner === LV.me && (ev.includes('set') || rec.key)) SND.haptic(ev.includes('set') ? 'big' : 'medium');
      await sleep(300 / LV.speed);
    }
    if (token === LV.token && m.done) finishLive();
  }

  // la mejor jugada del partido, para repetirla al final
  function trackBest(rec) {
    const last = rec.shots[rec.shots.length - 1];
    if (last.res !== 'winner' || last.type === 'saque') return;
    const score = rec.shots.length + 6 + (last.por3 ? 8 : 0) + (rec.key ? 5 : 0) + (last.type === 'remate' || last.type === 'vibora' ? 3 : 0) + (rec.winner === LV.me ? 2 : 0);
    if (!LV.best || score > LV.best.score) LV.best = { rec, score };
  }

  /* --- el banquillo --- */
  function coachPanel(kind) {
    return new Promise((resolve) => {
      const m = LV.m, me = LV.me;
      const el = $('#lv-coach');
      LV.coach = { kind, inst: Object.assign(PM.defaultInst(), m.teams[me].inst), talk: null, resolve, left: kind === 'previa' || kind === 'view' ? 0 : (m.pause ? m.pause.secs : 90) };
      if (LV.g) LV.g.setPaused(true);
      el.hidden = false;
      renderCoach();
      clearInterval(LV.timer);
      if (LV.coach.left) {
        LV.timer = setInterval(() => {
          LV.coach.left--;
          const c = $('#lv-clock');
          if (c) c.textContent = clock(LV.coach.left);
          if (LV.coach.left <= 0) closeCoach();
        }, 1000);
      }
    });
  }
  const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  function closeCoach() {
    clearInterval(LV.timer);
    const c = LV.coach;
    if (!c) return;
    const m = LV.m;
    if (c.kind !== 'view') PM.applyCoaching(m, LV.me, c.inst, c.talk);
    if (c.kind === 'previa' && !S.firstMatch) { S.firstMatch = true; save(); }
    const entry = m.teams[LV.me].entry;
    if (entry) entry.inst = Object.assign({}, m.teams[LV.me].inst);
    $('#lv-coach').hidden = true;
    if (LV.g) LV.g.setPaused(false);
    LV.coach = null;
    c.resolve();
  }
  function playerLine(m, t, i) {
    const p = m.teams[t].players[i], L = m.live[t][i];
    const bt = Object.keys(L.st.byType).map((k) => ({ k, b: L.st.byType[k] })).filter((x) => x.b.e > 0 || x.b.w > 0)
      .sort((a, b) => (b.b.e + b.b.w) - (a.b.e + a.b.w)).slice(0, 3)
      .map((x) => '<span>' + PM.SHOT_LABEL[x.k] + ' <b class="up">' + x.b.w + '</b>/<b class="down">' + x.b.e + '</b></span>').join('');
    const conf = Math.round(L.conf + L.rhythm);
    return '<div class="pl"><div class="nm"><b>' + esc(p.last) + '</b><small>' + (p.side === 'drive' ? 'drive' : 'revés') + '</small></div>' +
      '<div class="ws"><b class="up">' + L.st.winners + '</b><small>ganad.</small></div><div class="ws"><b class="down">' + L.st.errors + '</b><small>errores</small></div>' +
      '<div class="ws"><b class="' + (conf > 0 ? 'up' : conf < 0 ? 'down' : '') + '">' + (conf > 0 ? '+' : '') + conf + '</b><small>confianza</small></div>' +
      '<div class="ft">' + U.fatBar(L.fat) + '<small>Cansancio ' + Math.round(L.fat) + '%</small></div>' +
      (bt ? '<div class="bt">' + bt + '</div>' : '') + '</div>';
  }
  function scoutReport(m, opp) {
    const rp = m.teams[opp].players;
    let h = '<div class="cp-sec">Informe del rival</div>';
    if (LV.rivalMatch) h += '<div class="hint"><b>Rivales de siempre</b><span>Roldán y Salvatierra, del ' + C.RIVAL.club + '. Cara a cara: ' + S.rival.h2h[0] + '-' + S.rival.h2h[1] + '.</span></div>';
    h += rp.map((p, i) => {
      const wk = PM.WEAKNESSES[p.weak];
      const known = m.revealed[opp][i];
      return '<div class="scout">' + U.avatar(p, 44) + '<div><b>' + esc(p.name) + '</b><small>Nivel ' + PM.overall(p) + ' · ' + (p.side === 'drive' ? 'drive' : 'revés') + ' · fuerte en ' + PM.bestStats(p, 2).map((k) => LBL[k].toLowerCase()).join(' y ') + '</small>' +
        '<span class="wk' + (known && wk ? ' on' : '') + '">' + (known && wk ? 'Punto débil: ' + esc(wk.name.toLowerCase()) + ' · prueba «' + esc(wk.hint) + '»' : 'Punto débil: por descubrir durante el partido') + '</span></div></div>';
    }).join('');
    return h;
  }
  function weakList(m, opp) {
    const rp = m.teams[opp].players;
    const found = rp.map((p, i) => ({ p, i })).filter((x) => m.revealed[opp][x.i] && PM.WEAKNESSES[x.p.weak]);
    if (!found.length) return '';
    return '<div class="cp-sec">Puntos débiles descubiertos</div>' + found.map((x) => '<div class="wkline"><b>' + esc(x.p.last) + '</b><span>' + esc(PM.WEAKNESSES[x.p.weak].name) + ' · prueba «' + esc(PM.WEAKNESSES[x.p.weak].hint) + '»</span></div>').join('');
  }
  function effectCard(m, me) {
    const d = PM.sinceLast(m, me);
    if (!d) return '';
    let h = '<div class="cp-sec">Desde el último descanso</div><div class="effect"><div><b class="num">' + d.games[0] + '-' + d.games[1] + '</b><small>juegos</small></div><div><b class="num up">' + d.all.w + '</b><small>ganadores</small></div><div><b class="num down">' + d.all.e + '</b><small>errores</small></div></div>';
    d.changed.forEach((c) => {
      const I = PM.INSTR[c.k];
      const lvl = I.levels[c.level + 1];
      h += '<div class="wkline"><b>' + I.name + ': ' + esc(lvl) + '</b><span>' + (c.k === 'ritmo' ? 'Golpes de todo tipo: ' : '') + plural(c.d.w, 'ganador', 'ganadores') + ' y ' + plural(c.d.e, 'error', 'errores') + ' con este plan.</span></div>';
    });
    return h;
  }
  function renderCoach() {
    const c = LV.coach, m = LV.m, me = LV.me, opp = LV.opp;
    const title = { previa: 'Antes del partido', cambio: 'Descanso · cambio de lado', set: 'Descanso entre sets', view: 'Plan de juego' }[c.kind];
    const editable = c.kind !== 'view';
    let h = '<div class="cp-head"><div><small>' + (c.kind === 'cambio' ? '90 segundos' : c.kind === 'set' ? '120 segundos' : c.kind === 'previa' ? 'Calentamiento' : 'Solo se puede cambiar en los descansos') + '</small><h2>' + title + '</h2></div>' +
      (c.left ? '<div class="clock num" id="lv-clock">' + clock(c.left) + '</div>' : '') + '</div>';
    if (c.kind !== 'previa') {
      h += '<div class="cp-sec">Tu pareja</div>' + [0, 1].map((i) => playerLine(m, me, i)).join('');
      h += '<div class="cp-sec">Rivales</div>' + [0, 1].map((i) => playerLine(m, opp, i)).join('');
      h += '<div class="tips"><b>Tu ayudante</b>' + PM.coachTips(m, me).map((t) => '<p>' + esc(t) + '</p>').join('') + '</div>';
      h += weakList(m, opp);
      h += effectCard(m, me);
    } else h += scoutReport(m, opp);
    if (c.kind === 'previa' && !S.firstMatch) h += '<div class="hint"><b>Tu primer partido</b><span>Toca una opción para cambiar el plan. En cada descanso podrás volver a cambiarlo según cómo vaya.</span></div>';
    h += '<div class="cp-sec">Instrucciones</div>';
    PM.INSTR_IDS.forEach((k) => {
      const I = PM.INSTR[k], v = c.inst[k];
      h += '<div class="inst"><div class="ih"><b>' + I.name + '</b><small>' + esc(I.desc[v + 1]) + '</small></div><div class="seg">' +
        [-1, 0, 1].map((l) => '<button data-a="cp-inst" data-k="' + k + '" data-v="' + l + '" aria-pressed="' + (v === l) + '"' + (editable ? '' : ' disabled') + '>' + I.levels[l + 1] + '</button>').join('') + '</div></div>';
    });
    const rp = m.teams[opp].players;
    h += '<div class="inst"><div class="ih"><b>Cargar el juego sobre</b><small>Más bolas al rival elegido. Si es el débil, fallará más; pero cuantas más recibe, más ritmo coge.</small></div><div class="seg">' +
      [[-1, 'Repartir'], [0, rp[0].last], [1, rp[1].last]].map((x) => '<button data-a="cp-inst" data-k="target" data-v="' + x[0] + '" aria-pressed="' + (c.inst.target === x[0]) + '"' + (editable ? '' : ' disabled') + '>' + esc(x[1]) + '</button>').join('') + '</div></div>';
    if (c.kind === 'cambio' || c.kind === 'set') {
      h += '<div class="cp-sec">Charla en el banquillo</div><div class="talks">' + Object.keys(PM.TALKS).map((k) =>
        '<button data-a="cp-talk" data-k="' + k + '" aria-pressed="' + (c.talk === k) + '"><b>' + PM.TALKS[k].name + '</b><span>' + PM.TALKS[k].desc + '</span></button>').join('') + '</div>';
    }
    h += '<div class="cp-foot"><button class="btn block" data-a="cp-go">' + (c.kind === 'previa' ? 'Empezar el partido' : c.kind === 'view' ? 'Cerrar' : 'Volver a la pista') + '</button></div>';
    const el = $('#lv-coach');
    const st = el.scrollTop;
    el.innerHTML = '<div class="cp">' + h + '</div>';
    el.scrollTop = st;
  }

  function finishLive() {
    const m = LV.m, me = LV.me;
    clearInterval(LV.timer);
    drawHud();
    const won = m.winner === me;
    const T = m.teams;
    let h = '<div class="cp end"><div class="cp-head"><div><small>' + (won ? 'Victoria' : 'Derrota') + '</small><h2>' + esc(T[m.winner].name) + ' gana</h2></div></div>' +
      '<div class="final num">' + m.sets.map((s) => '<span>' + s[0] + '-' + s[1] + (s.super ? '<small>STB</small>' : '') + '</span>').join('') + '</div>' +
      '<div class="cp-sec">Tu pareja</div>' + [0, 1].map((i) => playerLine(m, me, i)).join('') +
      '<div class="cp-sec">Rivales</div>' + [0, 1].map((i) => playerLine(m, 1 - me, i)).join('') +
      '<div class="cp-foot">' + (LV.g && LV.best ? '<button class="btn ghost block" data-a="lv-replay" style="margin-bottom:8px">Ver la mejor jugada</button>' : '') + '<button class="btn block" data-a="lv-close">Volver al cuadro</button></div></div>';
    const el = $('#lv-coach');
    el.innerHTML = h; el.hidden = false; el.scrollTop = 0;
    if (LV.g) { if (won) LV.g.celebrate(); setTimeout(() => LV.g && LV.g.setPaused(true), 1500); }
    if (won) { SND.win(); SND.applause(1.2, 3); SND.haptic('big'); } else SND.applause(0.5);
    afterMatch(LV.mi, m, { live: true });
  }
  function closeLive() {
    LV.token++;
    LV.on = false;
    clearInterval(LV.timer);
    if (LV.g) { LV.g.dispose(); LV.g = null; }
    SND.crowdStop(); SND.music(true);
    const root = $('#live');
    root.hidden = true; root.innerHTML = '';
    document.body.classList.remove('in-live');
    render();
    if (ui.queue.length && !ui.sheetFn) openSheet(ui.queue.shift());
  }

  /* ---------- avisos y hojas ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function openSheet(fn) {
    ui.sheetFn = fn;
    const r = $('#sheet-root');
    r.innerHTML = '<div class="sheet-back" data-a="close"></div><div class="sheet" role="dialog" aria-modal="true"><button class="grab" data-a="close" aria-label="Cerrar"></button><div class="sheet-body">' + fn() + '</div></div>';
    requestAnimationFrame(() => requestAnimationFrame(() => r.classList.add('open')));
  }
  function refreshSheet() {
    if (!ui.sheetFn) return;
    const sh = $('.sheet');
    if (!sh) return;
    const st = sh.scrollTop;
    $('.sheet-body', sh).innerHTML = ui.sheetFn();
    sh.scrollTop = st;
  }
  function closeSheet() {
    const r = $('#sheet-root');
    r.classList.remove('open');
    ui.sheetFn = null;
    setTimeout(() => {
      if (ui.sheetFn) return;
      r.innerHTML = '';
      if (ui.queue.length) openSheet(ui.queue.shift());
    }, 300);
  }
  function confirmSheet(o) {
    openSheet(() =>
      '<h2>' + esc(o.title) + '</h2><p class="muted" style="margin-top:8px">' + o.text + '</p>' +
      '<div class="actions"><button class="btn block ' + (o.danger ? 'dark' : '') + '" data-a="' + o.action + '" ' + (o.data || '') + '>' + esc(o.ok) + '</button>' +
      '<button class="btn ghost block" data-a="close">Cancelar</button></div>');
  }

  /* ---------- piezas de pantalla ---------- */
  function initials(p) { return (p.first.charAt(0) + p.last.charAt(0)).toUpperCase(); }
  const myShirt = (p) => (S && S.players.includes(p) ? ((S.club.kit && S.club.kit.shirt) || S.club.crest.a) : '#d9dbd4');
  function moraleDot(p) {
    const m = p.morale == null ? 70 : p.morale;
    return '<i class="mdot ' + (m >= 70 ? 'hi' : m >= 45 ? 'mid' : 'lo') + '" title="Moral ' + Math.round(m) + '"></i>';
  }
  function moraleLabel(m) { return m >= 80 ? 'Muy contento' : m >= 65 ? 'Contento' : m >= 45 ? 'Normal' : m >= 30 ? 'Descontento' : 'Muy descontento'; }
  function statusTag(p) {
    if (p.injury) return '<span class="tag bad">Lesionado ' + p.injury.weeks + ' sem.</span>';
    if (p.fatigue >= 70) return '<span class="tag bad">Agotado</span>';
    return '';
  }
  function ticket(p, o) {
    o = o || {};
    const style = PM.styleOf(p);
    const act = o.action ? ' data-a="' + o.action + '" data-id="' + p.id + '" role="button" tabindex="0"' : '';
    const staff = (p.staff.trainer ? '<span class="tag">Entrenador</span>' : '') + (p.staff.nutri ? '<span class="tag">Nutrición</span>' : '');
    return '<div class="ticket' + (o.sel ? ' sel' : '') + (o.dim ? ' dim' : '') + '" style="--st:' + STYLE_COLOR[style] + '"' + act + '>' +
      '<span class="avatar face-wrap">' + U.avatar(p, 46, myShirt(p)) + (o.badge ? '<em>' + o.badge + '</em>' : '') + (o.nofat ? '' : moraleDot(p)) + '</span>' +
      '<span><span class="nm">' + esc(p.name) + '</span>' +
      '<span class="sub"><span>' + p.age + ' años, ' + PM.ARCH[p.arch].name.toLowerCase() + '</span><span>' + U.sideIcon(p.side) + ' ' + (p.side === 'drive' ? 'drive' : 'revés') + '</span>' + statusTag(p) + staff + '</span></span>' +
      '<span class="ovr"><b class="num">' + PM.overall(p) + '</b><span>' + (o.extra || 'Techo ' + PM.ceiling(p)) + '</span></span>' +
      (o.nofat ? '' : '<span class="fatrow">' + U.fatBar(p.fatigue) + '<span>Cansancio ' + Math.round(p.fatigue) + '%</span></span>') + '</div>';
  }
  function condChips(c, light) {
    const cl = 'chip' + (light ? ' light' : '');
    const items = [
      ['bolt', 'Pista ' + PM.speedLabel(c.speed).toLowerCase()],
      ['glass', PM.bounceLabel(c.bounce)],
      c.indoor ? ['roof', 'Cubierta'] : ['therm', c.temp + 'º'],
      !c.indoor && c.wind >= 6 ? ['wind', c.wind + ' km/h'] : null,
      ['ball', c.ball === 'nueva' ? 'Bolas nuevas' : 'Bolas usadas']
    ].filter(Boolean);
    return '<div class="chips">' + items.map((x) => '<span class="' + cl + '">' + U.icon(x[0]) + esc(x[1]) + '</span>').join('') + '</div>';
  }
  function courtNotes(c) {
    const n = [];
    if (c.speed >= 0.64) n.push(['bolt', 'Pista rápida', 'Premia remate, víbora y volea. Con «Buscar el por 3» se cierran más puntos.']);
    else if (c.speed <= 0.36) n.push(['bolt', 'Pista lenta', 'La bola muere. Premia la defensa y el globo: buen día para «Más globos».']);
    else n.push(['bolt', 'Pista media', 'Sin grandes sesgos. Gana el más completo.']);
    if (c.bounce >= 0.65) n.push(['glass', 'Cristal vivo', 'Salidas de pared largas y más remates por 3.']);
    else if (c.bounce <= 0.4) n.push(['glass', 'Rebote bajo', 'La bola muere en la pared. Cuesta defender atrás.']);
    if (!c.indoor && c.temp >= 28) n.push(['therm', 'Calor de ' + c.temp + 'º', 'Se cansan un ' + Math.round((PM.courtFatigue(c) - 1) * 100) + '% más. Cuidado con «A tope».']);
    if (!c.indoor && c.wind >= 12) n.push(['wind', 'Viento de ' + c.wind + ' km/h', 'Globos y bandejas pierden precisión.']);
    return '<div class="notes">' + n.map((x) => '<div class="note">' + U.icon(x[0]) + '<div><b>' + esc(x[1]) + '</b><span>' + esc(x[2]) + '</span></div></div>').join('') + '</div>';
  }
  function seg(key, opts, cur, extra) {
    return '<div class="seg" role="group">' + opts.map((o) => '<button data-a="seg" data-k="' + key + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '"' + (extra || '') + '>' + o[1] + '</button>').join('') + '</div>';
  }

  /* ---------- bienvenida ---------- */
  function renderWelcome() {
    $('#top').hidden = true; $('#nav').hidden = true;
    const v = $('#view');
    v.classList.add('no-pad');
    v.innerHTML =
      '<div class="welcome">' + U.courtLines('lines') +
      '<h1>Padel<br>Manager</h1>' +
      '<p class="lead">Eres el entrenador. Tus jugadores juegan; tú decides el plan desde el banquillo.</p>' +
      '<ul><li>Ves cada partido en directo, punto a punto, en una pista 3D.</li>' +
      '<li>En los descansos oficiales cambias las instrucciones: globos, remates, voleas, saque, intensidad.</li>' +
      '<li>Seis jugadores, parejas por torneo, entrenamientos, lesiones y promesas.</li>' +
      '<li>Modo historia: de un club de barrio a ganar un Major.</li></ul>' +
      '<form id="newgame" autocomplete="off"><label for="clubname">Nombre de tu club</label>' +
      '<input id="clubname" name="club" type="text" maxlength="22" placeholder="Club Pádel Barrio" value="">' +
      '<div class="crest-pick" role="group" aria-label="Color del escudo">' +
      D.CRESTS.map((c, i) => '<button type="button" data-a="crest" data-i="' + i + '" aria-pressed="' + (ui.crest === i) + '" aria-label="Escudo ' + c.id + '">' + U.crest({ name: 'C', crest: c }, 46) + '</button>').join('') +
      '</div><button class="btn block" type="submit">Empezar la historia</button></form></div>';
  }

  /* ---------- barras ---------- */
  function renderTop() {
    const el = $('#top');
    el.hidden = false;
    el.innerHTML = U.crest(S.club, 36) +
      '<div class="club"><b>' + esc(S.club.name) + '</b><span>' + PM.TIERS[tierNow()].name + ', ' + num(S.points) + ' puntos</span></div>' +
      '<div class="cash"><b class="num">' + money(S.money) + '</b><span>En caja</span></div>';
  }
  function renderNav() {
    const el = $('#nav');
    el.hidden = false;
    const tabs = [['club', 'Club', 'club'], ['squad', 'Plantilla', 'players'], ['torneo', 'Torneo', 'trophy'], ['entreno', 'Entreno', 'academy'], ['mercado', 'Mercado', 'market']];
    el.innerHTML = tabs.map((t) => {
      const cur = ui.tab === t[0] ? ' aria-current="page"' : '';
      if (t[0] === 'torneo') return '<button class="tab main" data-a="tab" data-t="torneo"' + cur + '><span class="ball">' + U.icon('trophy') + '</span><span>Torneo</span>' + (S.tournament && ui.tab !== 'torneo' ? '<i class="dot"></i>' : '') + '</button>';
      return '<button class="tab" data-a="tab" data-t="' + t[0] + '"' + cur + '>' + U.icon(t[2]) + '<span>' + t[1] + '</span></button>';
    }).join('');
  }

  /* ---------- club ---------- */
  function viewClub() {
    const t = tierNow(), next = PM.TIERS[t + 1];
    const prog = next ? Math.min(100, ((S.points - PM.TIERS[t].at) / (next.at - PM.TIERS[t].at)) * 100) : 100;
    const c = costs();
    const ch = PM.CHAPTERS[S.story.ch];
    let h = '<div class="hero story-hero">' + U.courtLines('lines') +
      '<div class="kicker">' + (ch ? 'Capítulo ' + (S.story.ch + 1) + ' de ' + PM.CHAPTERS.length : 'Historia completada') + '</div>' +
      '<div class="ch-title">' + esc(ch ? ch.title : 'Leyenda del pádel') + '</div>' +
      '<div class="goal-line">' + esc(ch ? ch.goal : 'Defiende tu corona y sigue fichando promesas.') + '</div>' +
      '<button class="link light" data-a="story">Hablar con ' + esc(PM.MENTOR.name) + '</button>' +
      '<div class="progress"><div class="bar"><i style="width:' + prog.toFixed(0) + '%"></i></div><div class="lbl"><span>' + PM.TIERS[t].name + ' · ' + num(S.points) + ' pts</span><span>' +
      (next ? 'Faltan ' + num(next.at - S.points) + ' para el ' + next.name : 'Categoría máxima') + '</span></div></div></div>';
    const fat = avg(S.players.map((p) => p.fatigue));
    const inj = S.players.filter((p) => p.injury).length;
    h += '<div class="kpis"><div class="kpi"><b class="num">' + Math.round(squadOvr()) + '</b><span>Nivel medio</span></div>' +
      '<div class="kpi' + (fat >= 50 || inj ? ' warn' : '') + '"><b class="num">' + Math.round(fat) + '%</b><span>Cansancio' + (inj ? ', ' + inj + ' lesionado' + (inj > 1 ? 's' : '') : ' medio') + '</span></div>' +
      '<div class="kpi' + (c.net < 0 ? ' warn' : '') + '"><b class="num">' + (c.net >= 0 ? '+' : '') + money(c.net).replace(' €', '') + '</b><span>Balance semanal</span></div></div>';

    h += '<div class="sec">Semana ' + S.week + '<span class="right">Temporada ' + S.season + '</span></div>';
    if (S.tournament) {
      const T = S.tournament;
      h += '<div class="court-card"><div class="art" style="grid-template-columns:1fr"><div><h3>' + esc(T.t.name) + '</h3><div class="meta">' +
        (T.status === 'done' ? 'Terminado: falta cerrarlo' : 'Ronda: ' + PM.ROUND_NAMES[T.draw.round]) + '</div></div></div>' +
        '<div class="foot"><small>' + T.entries.length + (T.entries.length > 1 ? ' parejas inscritas' : ' pareja inscrita') + '</small><button class="btn sm" data-a="tab" data-t="torneo">Continuar</button></div></div>';
    } else {
      h += '<div class="list">' + S.offers.map((t, i) =>
        '<button class="ticket offer" style="--st:var(--court);grid-template-columns:1fr auto" data-a="goto-offer" data-i="' + i + '"><span><span class="nm">' + esc(t.name) + '</span>' +
        '<span class="sub">' + PM.TIERS[t.tier].name + ', ' + PM.speedLabel(t.court.speed).toLowerCase() + (t.court.indoor ? ', cubierta' : ', ' + t.court.temp + 'º') + '</span></span>' +
        '<span class="ovr"><b class="num" style="font-size:22px">' + money(t.fee).replace(' €', '') + '</b><span>por pareja</span></span></button>').join('') +
        '<div class="rest-card">' + U.icon('moon') + '<div><b>Descansar esta semana</b><span>Sin torneo: todos recuperan mucho cansancio.</span></div><button class="btn sm ghost" data-a="rest-ask">Descansar</button></div></div>';
    }
    const chg = S.challenge;
    if (chg) h += '<div class="sec">Reto semanal</div><div class="challenge' + (chg.done ? ' done' : '') + '"><div><b>' + esc(chg.text) + '</b><span>' + (chg.done ? 'Cumplido' : chg.progress + ' de ' + chg.target) + ' · premio ' + money(chg.reward) + '</span></div><div class="ring" style="--p:' + Math.round(chg.progress / chg.target * 100) + '"></div></div>';
    if (S.rival.met) h += '<div class="sec">Rivales de siempre</div><div class="rival"><div class="faces">' + C.rivalPair(S, tierNow()).players.map((p) => U.avatar(p, 40)).join('') + '</div><div><b>Roldán / Salvatierra</b><span>' + esc(C.RIVAL.club) + '</span></div><div class="h2h num">' + S.rival.h2h[0] + '<small>–</small>' + S.rival.h2h[1] + '</div></div>';
    const tro = S.trophies.slice().reverse();
    h += '<div class="sec">Vitrina<span class="right"><button class="link" data-a="logros">Logros ' + Object.keys(S.ach).length + '/' + C.ACH.length + '</button></span></div>';
    h += tro.length ? '<div class="shelf">' + tro.slice(0, 8).map((t) => '<div class="trophy' + (t.exit === 4 ? ' gold' : '') + '">' + trophyIcon(t) + '<b>' + esc(t.name) + '</b><small>' + (t.exit === 4 ? 'Campeones' : 'Final') + ' · temp. ' + t.season + '</small></div>').join('') + '</div>'
      : '<p class="muted small">Aquí irán vuestros títulos y finales.</p>';
    h += '<div class="sec">Noticias</div><ul class="news">' +
      S.log.slice(0, 8).map((l) => '<li><span class="w">Sem. ' + l.w + '</span><span>' + esc(l.t) + '</span></li>').join('') + '</ul>';
    h += '<div class="foot-links"><button class="link" data-a="custom">Personalizar el club</button><button class="link" data-a="settings">Ajustes</button><button class="link" data-a="reset-ask">Partida nueva</button></div>';
    return h;
  }
  function trophyIcon(t) {
    const c = t.exit === 4 ? '#c9a227' : '#a7aaa3';
    return '<svg viewBox="0 0 40 44" width="34" height="38" aria-hidden="true"><path d="M11 4h18v10a9 9 0 01-18 0z" fill="' + c + '"/><path d="M11 7H5v3a6 6 0 006 6M29 7h6v3a6 6 0 01-6 6" fill="none" stroke="' + c + '" stroke-width="2.5"/><path d="M18 23h4v8h-4z" fill="' + c + '"/><path d="M12 34h16v5H12z" fill="' + c + '"/></svg>';
  }
  function achSheet(a) {
    return () => '<div class="ach-pop"><div class="medal">' + U.icon('trophy') + '</div><small>Logro conseguido</small><h2>' + esc(a.name) + '</h2><p class="muted">' + esc(a.desc) + '</p><div class="actions"><button class="btn block" data-a="close">Genial</button></div></div>';
  }
  function logrosSheet() {
    return '<h2>Logros</h2><p class="muted small" style="margin-top:4px">' + Object.keys(S.ach).length + ' de ' + C.ACH.length + ' conseguidos.</p><div class="achs">' +
      C.ACH.map((a) => '<div class="ach' + (S.ach[a.id] ? ' on' : '') + '"><i>' + (S.ach[a.id] ? '✓' : '') + '</i><div><b>' + esc(a.name) + '</b><span>' + esc(a.desc) + '</span></div></div>').join('') +
      '</div><div class="actions"><button class="btn block" data-a="close">Cerrar</button></div>';
  }
  function eventSheet(e, t) {
    return () => (ui.curEvent = e, '') + '<div class="event"><small>Esta semana</small><h2>' + esc(t.title) + '</h2>' + (getP(e.pid) ? '<div class="evp">' + U.avatar(getP(e.pid), 56, (S.club.kit && S.club.kit.shirt) || S.club.crest.a) + '</div>' : '') + '<p>' + esc(t.text) + '</p>' +
      '<div class="actions">' + t.options.map((o, i) => '<button class="btn block' + (i ? ' ghost' : '') + '" data-a="ev" data-c="' + o[0] + '">' + esc(o[1]) + '</button>').join('') + '</div></div>';
  }
  const CREST_COLORS = [['#121417', '#c6f432'], ['#1e55c6', '#ffffff'], ['#14a06f', '#ffffff'], ['#e4572e', '#ffffff'], ['#6b4fd8', '#f3f3ef'], ['#f3f3ef', '#121417'], ['#c9a227', '#121417'], ['#0c2760', '#ddeb3b']];
  const SHIRTS = ['#121417', '#f3f3ef', '#1e55c6', '#14a06f', '#e4572e', '#6b4fd8', '#c9a227', '#5aa9e6'];
  const SHORTS = ['#1b1d22', '#f3f3ef', '#0c2760'];
  function customSheet() {
    const c = S.club.crest, k = S.club.kit || {};
    const shirt = k.shirt || c.a, shorts = k.shorts || '#1b1d22';
    return '<h2>Tu club</h2><div class="custom-prev">' + U.crest(S.club, 64) + '<div class="kitprev"><i style="background:' + shirt + '"></i><i style="background:' + shorts + '"></i></div></div>' +
      '<div class="sec">Escudo</div><div class="swatches">' + CREST_COLORS.map((x, i) => '<button data-a="cust" data-k="crest" data-i="' + i + '" aria-pressed="' + (c.a === x[0] && c.b === x[1]) + '"><span style="background:' + x[0] + '"><em style="background:' + x[1] + '"></em></span></button>').join('') + '</div>' +
      '<div class="seg" style="margin-top:10px">' + [['escudo', 'Escudo'], ['circulo', 'Círculo'], ['rombo', 'Rombo']].map((x) => '<button data-a="cust" data-k="shape" data-v="' + x[0] + '" aria-pressed="' + ((c.shape || 'escudo') === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' +
      '<div class="sec">Camiseta</div><div class="swatches">' + SHIRTS.map((x) => '<button data-a="cust" data-k="shirt" data-v="' + x + '" aria-pressed="' + (shirt === x) + '"><span style="background:' + x + '"></span></button>').join('') + '</div>' +
      '<div class="sec">Pantalón</div><div class="swatches">' + SHORTS.map((x) => '<button data-a="cust" data-k="shorts" data-v="' + x + '" aria-pressed="' + (shorts === x) + '"><span style="background:' + x + '"></span></button>').join('') + '</div>' +
      '<div class="actions"><button class="btn block" data-a="close">Hecho</button></div>';
  }

  /* ---------- plantilla ---------- */
  function viewSquad() {
    const c = costs();
    let h = '<div class="summary-strip"><div><b class="num">' + S.players.length + '/' + D.SQUAD_MAX + '</b><span>Jugadores</span></div>' +
      '<div><b class="num">' + money(c.wages).replace(' €', '') + '</b><span>Sueldos/sem.</span></div>' +
      '<div><b class="num">' + money(c.staff).replace(' €', '') + '</b><span>Personal/sem.</span></div></div>';
    const list = S.players.slice().sort((a, b) => PM.overall(b) - PM.overall(a));
    h += '<div class="list">' + list.map((p) => ticket(p, { action: 'player' })).join('') + '</div>';
    h += '<div class="rule-card"><b>Nadie es perfecto</b><span>Cada jugador tiene un techo por golpe. Como mucho dos techos de élite (' + PM.ELITE + ' o más), y solo uno entre volea, víbora y remate: si uno lo es, los otros dos no pasan de ' + PM.AIR_CAP + '.</span></div>';
    return h;
  }

  function statRows(p, o) {
    return '<div class="stats">' + STATS.map((k) => {
      const v = p.stats[k], c = p.ceil[k];
      const w = (x) => Math.max(2, ((x - 20) / 79) * 100).toFixed(1);
      return '<div class="stat' + (!o.market && PM.AREAS[p.train.focus] && PM.AREAS[p.train.focus].stats.includes(k) ? ' focus' : '') + '"><span>' + LBL[k] + '</span><span class="bar"><i style="width:' + w(v) + '%"></i><em style="left:' + w(c) + '%"></em></span>' +
        '<span class="v">' + Math.round(v) + '<small class="cl' + (c >= PM.ELITE ? ' elite' : '') + '">/' + Math.round(c) + '</small></span></div>';
    }).join('') + '</div><p class="muted small" style="margin-top:6px">El número pequeño y la marca son el techo de cada golpe: hasta ahí puede llegar entrenando.</p>';
  }

  function playerSheet(p, o) {
    o = o || {};
    let h = '<div class="head"><span class="avatar face-wrap">' + U.avatar(p, 56, myShirt(p)) + '</span>' +
      '<div><h2>' + esc(p.name) + '</h2><div class="muted small">' + p.age + ' años · ' + PM.ARCH[p.arch].name + ' · ' + (p.side === 'drive' ? 'drive' : 'revés') + '</div></div>' +
      '<div class="ovr"><b class="num">' + PM.overall(p) + '</b><span>Nivel</span></div></div>';
    if (p.injury) h += '<div class="alert">' + esc(p.injury.name) + ': ' + p.injury.weeks + (p.injury.weeks === 1 ? ' semana' : ' semanas') + ' de baja.</div>';
    h += U.radarSvg(p);
    h += '<div class="facts"><div><b class="num">' + PM.ceiling(p) + '</b><span>Techo medio</span></div><div><b class="num">' + Math.round(p.fatigue) + '%</b><span>Cansancio</span></div><div><b class="num">' + (p.points || 0) + '</b><span>Puntos</span></div></div>';
    h += '<div class="sec">Golpes</div>' + statRows(p, o);
    const per = PM.PERSONAS[p.persona], wk = PM.WEAKNESSES[p.weak];
    h += '<div class="sec">Carácter</div><div class="char">' +
      (per ? '<div><span class="tag">' + esc(per.name) + '</span><span>' + esc(per.desc) + '</span></div>' : '') +
      (!o.market ? '<div><span class="tag">Moral ' + Math.round(p.morale == null ? 70 : p.morale) + '</span><span>' + moraleLabel(p.morale == null ? 70 : p.morale) + '. Con la moral alta empieza los partidos con más confianza.</span></div>' : '') +
      (wk ? '<div><span class="tag bad">' + esc(wk.name) + '</span><span>' + esc(wk.desc) + (o.market ? '' : ' Los rivales pueden descubrirlo.') + '</span></div>' : '<div><span class="tag good">Sin punto débil claro</span><span>No hay una forma fácil de atacarle.</span></div>') +
      '</div>';
    h += '<div class="sec">Rasgos</div>';
    h += p.traits.length ? p.traits.map((id) => {
      const t = PM.TRAITS[id];
      return '<div class="trait"><span class="tag ' + (t.good ? 'good' : 'bad') + '">' + esc(t.name) + '</span><span>' + esc(t.desc) + '</span></div>';
    }).join('') : '<p class="muted small">Sin rasgos especiales.</p>';

    if (!o.market) {
      h += '<div class="sec">Entrenamiento</div>' + trainPicker(p);
      h += '<div class="sec">Personal</div>' + staffBlock(p);
      h += '<div class="facts"><div><b class="num">' + money(PM.wageOf(p)).replace(' €', '') + '</b><span>Sueldo/sem.</span></div><div><b class="num">' + money(PM.valueOf(p)).replace(' €', '') + '</b><span>Valor</span></div><div><b class="num">' + (p.wins || 0) + '/' + (p.matches || 0) + '</b><span>Victorias</span></div></div>';
      h += '<div class="actions"><button class="btn danger block" data-a="sell-ask" data-id="' + p.id + '"' + (S.players.length <= D.SQUAD_MIN || S.tournament ? ' disabled' : '') + '>Vender por ' + money(Math.round(PM.valueOf(p) * 0.7)) + '</button>' +
        (S.tournament ? '<p class="muted small" style="text-align:center">No puedes vender con un torneo en marcha.</p>' : '') + '</div>';
    } else {
      const price = PM.valueOf(p);
      const full = S.players.length >= D.SQUAD_MAX;
      h += '<div class="facts"><div><b class="num">' + money(PM.wageOf(p)).replace(' €', '') + '</b><span>Sueldo/sem.</span></div><div><b class="num">' + money(price).replace(' €', '') + '</b><span>Traspaso</span></div><div><b class="num">' + PM.ceiling(p) + '</b><span>Techo</span></div></div>';
      h += '<div class="actions"><button class="btn block" data-a="sign" data-id="' + p.id + '" data-src="' + o.src + '"' + (S.money < price || full ? ' disabled' : '') + '>Fichar por ' + money(price) + '</button>' +
        (full ? '<p class="muted small" style="text-align:center">Plantilla completa (' + D.SQUAD_MAX + '/' + D.SQUAD_MAX + '). Vende a alguien para hacerle sitio.</p>' : S.money < price ? '<p class="muted small" style="text-align:center">Te faltan ' + money(price - S.money) + '.</p>' : '') + '</div>';
    }
    return h;
  }
  function areaButtons(p, cls) {
    return '<div class="area-pick' + (cls ? ' ' + cls : '') + '">' + PM.AREA_IDS.map((k) => {
      const A = PM.AREAS[k];
      const room = A.stats.reduce((t, x) => t + Math.max(0, p.ceil[x] - p.stats[x]), 0);
      return '<button data-a="focus" data-id="' + p.id + '" data-k="' + k + '" aria-pressed="' + (p.train.focus === k) + '"' + (p.injury ? ' disabled' : '') + '>' +
        '<i class="ar-' + k + '"></i><b>' + A.name + '</b><small' + (room < 1 ? ' class="max"' : '') + '>' + (room < 1 ? 'En su techo' : '+' + Math.round(room) + '<span> de margen</span>') + '</small></button>';
    }).join('') + '</div>';
  }
  function trainPicker(p) {
    const A = PM.AREAS[p.train.focus];
    let h = '<p class="muted small">Qué entrena esta semana:</p>' + areaButtons(p) +
      '<p class="tactic-desc">' + esc(A.desc) + ' Los puntos caen al azar entre estos golpes.</p>';
    h += '<p class="muted small" style="margin-top:10px">Carga:</p><div class="seg">' + Object.keys(PM.LOADS).map((k) =>
      '<button data-a="load" data-id="' + p.id + '" data-k="' + k + '" aria-pressed="' + (p.train.load === k) + '">' + PM.LOADS[k].name + '</button>').join('') + '</div>' +
      '<p class="tactic-desc">' + esc(PM.LOADS[p.train.load].desc) + ' Riesgo de lesión esta semana: ' + riskLabel(p) + '.</p>';
    return h;
  }
  function riskLabel(p) {
    const r = PM.injuryRisk(p, p.fatigue + (PM.LOADS[p.train.load].fat || 0), p.train.load) * PM.LOADS[p.train.load].risk * 0.6;
    return r < 0.008 ? 'muy bajo' : r < 0.02 ? 'bajo' : r < 0.04 ? 'medio' : 'alto';
  }
  function staffBlock(p) {
    return ['trainer', 'nutri'].map((k) => {
      const d = D.STAFF[k];
      if (!unlocked(k)) return '<div class="staff locked"><div><b>' + d.name + '</b><span>Se desbloquea más adelante en la historia.</span></div></div>';
      const has = p.staff[k];
      return '<div class="staff"><div><b>' + d.name + (has ? ' · ' + esc(p.staff[k + 'Name'] || '') : '') + '</b><span>' + d.blurb + ' ' + money(d.wage) + '/sem.' + (has ? '' : ' Fichaje: ' + money(d.sign) + '.') + '</span></div>' +
        (has ? '<button class="btn sm danger" data-a="staff-off" data-id="' + p.id + '" data-k="' + k + '">Despedir</button>' : '<button class="btn sm" data-a="staff-on" data-id="' + p.id + '" data-k="' + k + '"' + (S.money < d.sign ? ' disabled' : '') + '>Contratar</button>') + '</div>';
    }).join('');
  }

  /* ---------- entreno ---------- */
  function viewEntreno() {
    let h = '<p class="muted small" style="margin-bottom:12px">Elige qué entrena cada jugador esta semana. Los puntos caen al azar entre los golpes de esa área, y cuesta más cuanto más cerca está del techo.</p>';
    h += '<div class="list">' + S.players.map((p) => {
      const lg = p.lastGains && Object.keys(p.lastGains).length ? Object.keys(p.lastGains).map((k) => LBL[k] + ' +' + p.lastGains[k]).join(', ') : '';
      return '<div class="train-row"><div class="tr-h" data-a="player" data-id="' + p.id + '" role="button" tabindex="0"><span class="avatar face-wrap">' + U.avatar(p, 40, myShirt(p)) + '</span><div><b>' + esc(p.name) + '</b>' +
        '<small>' + (p.injury ? 'Lesionado: ' + esc(p.injury.name.toLowerCase()) + ', ' + p.injury.weeks + ' sem.' : lg ? 'Última semana: ' + esc(lg) : 'Nivel ' + PM.overall(p) + ' · techo ' + PM.ceiling(p)) + '</small></div>' +
        '<div class="mini">' + U.fatBar(p.fatigue) + '<small>' + Math.round(p.fatigue) + '%</small></div></div>' +
        areaButtons(p, 'sm') +
        '<div class="seg sm">' + Object.keys(PM.LOADS).map((k) => '<button data-a="load" data-id="' + p.id + '" data-k="' + k + '" aria-pressed="' + (p.train.load === k) + '"' + (p.injury ? ' disabled' : '') + '>' + PM.LOADS[k].name + '</button>').join('') + '</div></div>';
    }).join('') + '</div>';
    if (!unlocked('trainer')) h += '<div class="rule-card"><b>Más adelante</b><span>Al avanzar en la historia podrás contratar un entrenador personal y una nutricionista para cada jugador.</span></div>';
    return h;
  }

  /* ---------- mercado ---------- */
  function viewMercado() {
    let h = '<div class="summary-strip"><div><b class="num">' + S.players.length + '/' + D.SQUAD_MAX + '</b><span>Plantilla</span></div>' +
      '<div><b class="num">' + money(S.money).replace(' €', '') + '</b><span>En caja</span></div><div><b class="num">' + S.week + '</b><span>Semana</span></div></div>';
    h += seg('market', [['mercado', 'Mercado'], ['promesas', 'Promesas']], ui.market);
    if (ui.market === 'promesas' && !unlocked('promesas')) {
      return h + '<div class="rule-card" style="margin-top:14px"><b>Aún no tienes ojeadores</b><span>Las promesas se desbloquean en el capítulo 2 de la historia: chavales de 16 a 19 años con mucho techo y poco nivel.</span></div>';
    }
    const list = (ui.market === 'promesas' ? S.prospects : S.market).slice().sort((a, b) => PM.ceiling(b) - PM.ceiling(a));
    h += '<div class="list" style="margin-top:14px">' + (list.length ? list.map((p) => ticket(p, { action: 'market-player', nofat: true, extra: 'Techo ' + PM.ceiling(p) + ' · <span class="price num">' + money(PM.valueOf(p)) + '</span>' })).join('') : '<div class="empty">No hay nadie ahora mismo. Vuelve la semana que viene.</div>') + '</div>';
    h += '<p class="muted small" style="margin-top:14px">' + (ui.market === 'promesas' ? 'Las promesas tienen poco nivel ahora, pero con entrenamiento pueden llegar a su techo.' : 'El mercado se renueva cada semana.') + '</p>';
    return h;
  }

  /* ---------- torneo ---------- */
  function viewTorneo() {
    if (S.tournament) return viewTournament();
    const t = S.offers[ui.offer];
    let h = '';
    if (S.offers.length > 1) h += seg('offer', S.offers.map((x, i) => [String(i), esc(x.name)]), String(ui.offer)) + '<div style="height:12px"></div>';
    h += '<div class="court-card"><div class="art" style="grid-template-columns:1fr"><div><span class="chip tier">' + PM.TIERS[t.tier].name + '</span><h3 style="margin-top:8px">' + esc(t.name) + '</h3>' +
      '<div class="meta">Cuadro de 16 parejas · a dos sets con súper tie-break · punto de oro</div>' + condChips(t.court) + '</div></div></div>';
    h += courtNotes(t.court);
    const r0 = PM.reward(t.tier, 0), r4 = PM.reward(t.tier, 4);
    h += '<p class="muted small" style="margin-top:10px">Premios por pareja: de ' + money(r0.prize) + ' y ' + r0.points + ' puntos (octavos) a ' + money(r4.prize) + ' y ' + r4.points + ' puntos (campeones).</p>';
    h += '<div class="sec">Tus parejas</div><p class="muted small">Toca dos jugadores para formar cada pareja. Puedes inscribir hasta tres. Lo ideal: un drive y un revés.</p>';
    h += '<div class="pairslots">' + ui.pairs.map((pr, i) => {
      const pl = pr.map(getP);
      let info = '';
      if (pl.length === 2) {
        const sameSide = pl[0].side === pl[1].side;
        info = '<div class="pinfo"><span>Nivel <b class="num">' + Math.round(PM.pairRating(pl)) + '</b></span><span>Cansancio <b class="num">' + Math.round(avg(pl.map((p) => p.fatigue))) + '%</b></span>' + (sameSide ? '<span class="tag bad">Los dos juegan de ' + (pl[0].side === 'drive' ? 'drive' : 'revés') + '</span>' : '<span class="tag good">Drive + revés</span>') + '</div>';
      }
      return '<div class="pslot' + (pl.length === 2 ? ' full' : '') + '"><b>Pareja ' + (i + 1) + '</b><div class="pnames">' + (pl.length ? pl.map((p) => '<span>' + esc(p.last) + '</span>').join('') : '<span class="muted">Vacía</span>') + '</div>' + info + '</div>';
    }).join('') + '</div>';
    const inPair = (id) => ui.pairs.findIndex((x) => x.includes(id));
    h += '<div class="list" style="margin-top:12px">' + S.players.slice().sort((a, b) => PM.overall(b) - PM.overall(a)).map((p) => {
      const k = inPair(p.id);
      return ticket(p, { action: fit(p) ? 'pick' : null, sel: k >= 0, dim: !fit(p), badge: k >= 0 ? (k + 1) : null });
    }).join('') + '</div>';
    const n = validPairs().length;
    const fee = n * t.fee;
    h += '<div class="cta-bar"><button class="btn block" data-a="enter"' + (n === 0 || S.money < fee ? ' disabled' : '') + '>' + (n ? 'Inscribir ' + n + (n > 1 ? ' parejas' : ' pareja') + ' · ' + money(fee) : 'Forma al menos una pareja') + '</button></div>';
    return h;
  }
  function exitText(ex, done, champ) {
    if (ex == null) return done ? '' : 'Sigue en el cuadro';
    return PM.EXIT_LABEL[ex];
  }
  function viewTournament() {
    const T = S.tournament, d = T.draw;
    let h = '<div class="court-card"><div class="art" style="grid-template-columns:1fr"><div><span class="chip tier">' + PM.TIERS[T.t.tier].name + '</span><h3 style="margin-top:8px">' + esc(T.t.name) + '</h3>' + condChips(T.t.court) + '</div></div></div>';
    h += '<div class="mypairs" style="margin-top:12px">' + T.entries.map((e) => {
      const ex = d.exit[e.id];
      const st = ex == null ? 'ok' : ex === 4 ? 'win' : 'out';
      return '<div class="mp"><div class="top"><div><span class="tag">' + esc(e.name) + '</span></div><span class="st ' + st + '">' + (ex == null ? 'En juego' : PM.EXIT_LABEL[ex]) + '</span></div>' +
        '<div class="pl">' + e.pids.map(getP).map((p) => '<div><b>' + esc(p.name) + '</b>' + U.fatBar(p.fatigue) + '<span>' + Math.round(p.fatigue) + '% cansancio' + (p.injury ? ' · lesionado' : '') + '</span></div>').join('') + '</div></div>';
    }).join('') + '</div>';
    if (T.status === 'done') {
      const ch = d.pairs[d.champion];
      h += '<div class="result-card" style="margin-top:14px"><h3>Campeones: ' + esc(ch.name) + '</h3><p style="margin-top:6px;color:#a9bde6">El torneo ha terminado. Cierra la semana para cobrar premios y entrenar.</p></div>';
      h += '<div class="cta-bar"><button class="btn block" data-a="finish">Cerrar el torneo</button></div>';
    }
    const r = ui.round == null ? d.round : Math.min(ui.round, d.rounds.length - 1);
    h += '<div class="rounds">' + d.rounds.map((_, i) => '<button data-a="round" data-r="' + i + '" aria-pressed="' + (i === r) + '" class="' + (i === d.round && !d.done ? 'cur' : '') + '">' + PM.ROUND_NAMES[i + (4 - Math.log2(d.size))] + '</button>').join('') + '</div>';
    h += '<div class="matches">' + d.rounds[r].map((mt, mi) => matchRow(d, mt, mi, r)).join('') + '</div>';
    if (T.status !== 'done') {
      const mine = userMatches();
      const pending = mine.filter((x) => !x.mt.res);
      const alive = stillIn().length;
      h += '<div class="cta-bar">' + (pending.length ? '<p class="muted small" style="text-align:center;margin-bottom:8px">Juega o simula tus partidos de esta ronda.</p>' :
        '<button class="btn block" data-a="next-round">' + (d.round === 3 ? 'Ver la final' : 'Siguiente ronda') + '</button>') +
        (!alive ? '<button class="btn ghost block" style="margin-top:8px" data-a="sim-end">Simular hasta el final</button>' : '') + '</div>';
    }
    return h;
  }
  function matchRow(d, mt, mi, r) {
    const A = d.pairs[mt.a], B = d.pairs[mt.b];
    const mine = A.isUser || B.isUser;
    const res = mt.res;
    const row = (P, i) => {
      const cls = res ? (res.winner === i ? 'w' : 'l') : '';
      return '<div class="tm ' + cls + '">' + (P.isUser ? '<span class="you">TÚ</span>' : '') + '<span class="n">' + esc(P.name) + '</span></div>';
    };
    let sc = '';
    if (res) sc = '<div class="sc">' + res.sets.map((s) => '<div><b class="' + (s[0] < s[1] ? 'lose' : '') + '">' + s[0] + '</b><b class="' + (s[1] < s[0] ? 'lose' : '') + '">' + s[1] + '</b></div>').join('') + '</div>';
    let act = '';
    if (!res && mine && r === d.round) {
      const both = A.isUser && B.isUser;
      act = '<div class="mact">' + (both ? '' : '<button class="btn sm" data-a="watch" data-mi="' + mi + '">Ver en directo</button>') + '<button class="btn sm ghost" data-a="simulate" data-mi="' + mi + '">Simular</button></div>';
    }
    return '<div class="match' + (mine ? ' mine' : '') + '"><div>' + row(A, 0) + row(B, 1) + '</div>' + (sc || (act ? '' : '<span class="pending">' + (r === d.round ? 'Pendiente' : '') + '</span>')) + act + '</div>';
  }

  /* ---------- hojas: semana, ajustes ---------- */
  function weekSheet(sum) {
    return () => {
      let h = '<h2>Resumen de la semana ' + sum.week + '</h2>';
      if (sum.tour) {
        h += '<div class="result-card" style="margin-top:12px"><h3>' + esc(sum.tour.name) + '</h3><div class="result-grid">' + sum.tour.res.map((x) =>
          '<div><span class="g">' + esc(x.name) + '</span><b>' + PM.EXIT_LABEL[x.exit] + '</b><span class="gain">+' + x.points + ' pts · ' + money(x.prize) + '</span></div>').join('') + '</div>' +
          '<div class="tot"><span>Total</span><b>+' + sum.tour.pts + ' pts · ' + money(sum.tour.prize) + '</b></div></div>';
      } else if (sum.rested) h += '<p class="muted" style="margin-top:8px">Semana de descanso. Todos recuperan.</p>';
      h += '<div class="facts"><div><b class="num">+' + money(sum.sponsor).replace(' €', '') + '</b><span>Patrocinio</span></div><div><b class="num">−' + money(sum.wages).replace(' €', '') + '</b><span>Sueldos</span></div><div><b class="num">' + (sum.staff ? '−' : '') + money(sum.staff).replace(' €', '') + '</b><span>Personal</span></div></div>';
      h += '<div class="sec">Entrenamiento</div>';
      h += sum.gains.length ? '<ul class="news gains">' + sum.gains.map((x) => '<li><span class="w">' + esc(x.name.split(' ')[1] || x.name) + '</span><span class="pos">' + Object.keys(x.g).map((k) => LBL[k] + ' +' + x.g[k]).join(', ') + '</span></li>').join('') + '</ul>' : '<p class="muted small">Nadie ha subido un punto entero esta semana.</p>';
      if (sum.injuries.length) h += '<div class="sec">Lesiones</div>' + sum.injuries.map((x) => '<div class="alert">' + esc(x.name) + ': ' + esc(x.inj.name.toLowerCase()) + ', ' + x.inj.weeks + ' sem.</div>').join('');
      if (sum.healed.length) h += '<p class="muted small" style="margin-top:8px">Recuperados: ' + esc(sum.healed.join(', ')) + '.</p>';
      return h + '<div class="actions"><button class="btn block" data-a="close">Seguir</button></div>';
    };
  }
  function settingsSheet() {
    const q = S.settings.quality;
    return '<h2>Ajustes</h2><div class="sec">Partidos en directo</div>' +
      '<div class="seg">' + [['alta', 'Gráficos altos'], ['baja', 'Gráficos bajos'], ['texto', 'Solo texto']].map((x) => '<button data-a="quality" data-v="' + x[0] + '" aria-pressed="' + (q === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' +
      '<p class="tactic-desc">Si el partido va a tirones en tu móvil, prueba «Gráficos bajos». «Solo texto» narra los puntos sin 3D.</p>' +
      '<div class="sec">Qué ver</div><div class="seg">' + [['resumen', 'Puntos clave'], ['completo', 'Todos los puntos']].map((x) => '<button data-a="setopt" data-k="watch" data-v="' + x[0] + '" aria-pressed="' + ((S.settings.watch || 'resumen') === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' +
      '<p class="tactic-desc">Con «Puntos clave» ves en 3D los puntos de oro, bolas de break y de set; el resto pasa rápido. Un partido dura unos 5 minutos.</p>' +
      '<div class="sec">Velocidad inicial</div><div class="seg">' + [1, 2, 4].map((s) => '<button data-a="defspeed" data-v="' + s + '" aria-pressed="' + ((S.settings.speed || 2) === s) + '">x' + s + '</button>').join('') + '</div>' +
      '<div class="sec">Sonido</div><div class="toggles">' + [['sound', 'Efectos y público'], ['music', 'Música en los menús'], ['haptics', 'Vibración']].map((x) => '<button class="tog" data-a="setopt" data-k="' + x[0] + '" data-v="' + (S.settings[x[0]] === false ? 'on' : 'off') + '" aria-pressed="' + (S.settings[x[0]] !== false) + '"><span>' + x[1] + '</span><i></i></button>').join('') + '</div>' +
      '<div class="actions"><button class="btn ghost block" data-a="tutorial">Ver el tutorial otra vez</button><button class="btn block" data-a="close">Hecho</button></div>';
  }

  /* ---------- tutorial ---------- */
  const TUTO = [
    { tab: 'club', sel: '.story-hero', t: 'Tu objetivo', x: 'Esto es el modo historia. Cumple el objetivo del capítulo para avanzar y desbloquear novedades.' },
    { tab: 'squad', sel: '#view .ticket', t: 'Tus seis jugadores', x: 'El número grande es su nivel. «Techo» es hasta dónde puede llegar entrenando. Toca a uno para ver su ficha.' },
    { tab: 'entreno', sel: '#view .train-row', t: 'Entrenar', x: 'Elige ataque, defensa, mente o físico. Los puntos de la semana caen al azar entre los golpes de esa área.' },
    { tab: 'torneo', sel: '.pairslots', t: 'Torneos', x: 'Toca dos jugadores para formar una pareja (mejor un drive y un revés) e inscríbete. Cuanto más lejos lleguen, más puntos.' },
    { tab: 'club', sel: null, t: 'El banquillo', x: 'Los partidos se ven en directo. En cada descanso cambias el plan: globos, remates, voleas, saque e intensidad. Todo tiene premio y riesgo.' }
  ];
  function startTutorial(then) { ui.tuto = 0; ui.tutoThen = then || null; showTuto(); }
  function showTuto() {
    const st = TUTO[ui.tuto], el = $('#tuto');
    ui.tab = st.tab; render();
    const target = st.sel ? $(st.sel) : null;
    if (target) target.scrollIntoView({ block: 'center' });
    requestAnimationFrame(() => {
      let ring = '', pos = 'mid';
      if (target) {
        const r = target.getBoundingClientRect(), pad = 6;
        ring = '<div class="tt-ring" style="top:' + (r.top - pad) + 'px;left:' + (r.left - pad) + 'px;width:' + (r.width + pad * 2) + 'px;height:' + Math.min(r.height + pad * 2, window.innerHeight * 0.5) + 'px"></div>';
        pos = r.top + r.height / 2 > window.innerHeight / 2 ? 'top' : 'bottom';
      }
      el.innerHTML = (ring || '<div class="tt-dim"></div>') +
        '<div class="tt-card ' + pos + '"><div class="tt-step">' + (ui.tuto + 1) + ' de ' + TUTO.length + '</div><h3>' + esc(st.t) + '</h3><p>' + esc(st.x) + '</p>' +
        '<div class="tt-act"><button class="link" data-a="tuto-skip">Saltar</button><button class="btn sm" data-a="tuto-next">' + (ui.tuto === TUTO.length - 1 ? '¡A jugar!' : 'Siguiente') + '</button></div></div>';
      el.hidden = false;
    });
  }
  function endTutorial() {
    $('#tuto').hidden = true; $('#tuto').innerHTML = '';
    S.tutorial = true; save();
    ui.tab = 'club'; render();
    const then = ui.tutoThen; ui.tutoThen = null;
    if (then) then();
  }

  /* ---------- render ---------- */
  function render(o) {
    if (!S) { renderWelcome(); return; }
    $('#view').classList.remove('no-pad');
    renderTop(); renderNav();
    const v = $('#view');
    const views = { club: viewClub, squad: viewSquad, torneo: viewTorneo, entreno: viewEntreno, mercado: viewMercado };
    v.innerHTML = (views[ui.tab] || viewClub)();
    if (!(o && o.keepScroll)) v.scrollTop = 0;
  }
  function setTab(t) { ui.tab = t; render(); }

  /* ---------- acciones ---------- */
  const A = {
    crest(el) { ui.crest = +el.dataset.i; document.querySelectorAll('.crest-pick button').forEach((b, i) => b.setAttribute('aria-pressed', i === ui.crest)); },
    tab(el) { setTab(el.dataset.t); },
    close() { closeSheet(); },
    story() { openSheet(storySheet(S.story.ch, false)); },
    settings() { openSheet(settingsSheet); },
    quality(el) { S.settings.quality = el.dataset.v; save(); refreshSheet(); },
    defspeed(el) { S.settings.speed = +el.dataset.v; save(); refreshSheet(); },
    'tuto-next'() { if (ui.tuto < TUTO.length - 1) { ui.tuto++; showTuto(); } else endTutorial(); },
    'tuto-skip'() { endTutorial(); },
    tutorial() { closeSheet(); setTimeout(() => startTutorial(), 320); },
    'goto-offer'(el) { ui.offer = +el.dataset.i; setTab('torneo'); },
    seg(el) {
      const k = el.dataset.k, v = el.dataset.v;
      if (k === 'market') ui.market = v;
      if (k === 'offer') ui.offer = +v;
      render({ keepScroll: true });
    },
    player(el) { const p = getP(el.dataset.id); if (p) openSheet(() => playerSheet(getP(p.id) || p, {})); },
    'market-player'(el) {
      const src = ui.market === 'promesas' ? 'prospects' : 'market';
      const p = S[src].find((x) => x.id === el.dataset.id);
      if (p) openSheet(() => playerSheet(p, { market: true, src }));
    },
    focus(el) { const p = getP(el.dataset.id); p.train.focus = el.dataset.k; save(); refreshSheet(); if (ui.tab === 'entreno') render({ keepScroll: true }); },
    load(el) { const p = getP(el.dataset.id); p.train.load = el.dataset.k; save(); refreshSheet(); if (ui.tab === 'entreno') render({ keepScroll: true }); },
    'staff-on'(el) {
      const p = getP(el.dataset.id), k = el.dataset.k, d = D.STAFF[k];
      if (S.money < d.sign) return;
      S.money -= d.sign; p.staff[k] = true; p.staff[k + 'Name'] = d.names[Math.floor(rng() * d.names.length)];
      addLog(p.name + ' ya tiene ' + (k === 'trainer' ? 'entrenador personal' : 'nutricionista') + ': ' + p.staff[k + 'Name'] + '.');
      save(); refreshSheet(); renderTop();
    },
    'staff-off'(el) { const p = getP(el.dataset.id), k = el.dataset.k; p.staff[k] = false; save(); refreshSheet(); },
    'sell-ask'(el) {
      const p = getP(el.dataset.id);
      confirmSheet({ title: '¿Vender a ' + p.name + '?', text: 'Recibes ' + money(Math.round(PM.valueOf(p) * 0.7)) + '. Su sitio queda libre para fichar.', ok: 'Vender', action: 'sell', data: 'data-id="' + p.id + '"', danger: true });
    },
    sell(el) {
      const p = getP(el.dataset.id);
      S.money += Math.round(PM.valueOf(p) * 0.7);
      S.players = S.players.filter((x) => x !== p);
      ui.pairs = ui.pairs.map((pr) => pr.filter((id) => id !== p.id));
      addLog(p.name + ' deja el club.');
      save(); closeSheet(); render();
    },
    sign(el) {
      const src = el.dataset.src;
      const p = S[src].find((x) => x.id === el.dataset.id);
      const price = PM.valueOf(p);
      if (!p || S.money < price || S.players.length >= D.SQUAD_MAX) return;
      S.money -= price;
      S[src] = S[src].filter((x) => x !== p);
      p.train = { focus: PM.suggestFocus(p), load: 'normal' };
      p.staff = { trainer: false, nutri: false };
      S.players.push(p);
      addLog('Fichaje: ' + p.name + ' (' + p.age + ' años, techo ' + PM.ceiling(p) + ') por ' + money(price) + '.');
      save(); closeSheet(); render(); toast(p.name + ' ya es de tu club.');
    },
    pick(el) {
      const id = el.dataset.id;
      const k = ui.pairs.findIndex((x) => x.includes(id));
      if (k >= 0) ui.pairs[k] = ui.pairs[k].filter((x) => x !== id);
      else {
        const slot = ui.pairs.findIndex((x) => x.length < 2);
        if (slot < 0) { toast('Ya tienes tres parejas. Quita a alguien primero.'); return; }
        ui.pairs[slot].push(id);
      }
      render({ keepScroll: true });
    },
    enter() { startTournament(); ui.round = 0; render(); },
    round(el) { ui.round = +el.dataset.r; render({ keepScroll: true }); },
    watch(el) { startLive(+el.dataset.mi); },
    simulate(el) {
      const m = simulateUserMatch(+el.dataset.mi);
      const me = S.tournament.draw.pairs[S.tournament.draw.rounds[S.tournament.draw.round][+el.dataset.mi].a].isUser ? 0 : 1;
      toast((m.winner === me ? 'Victoria ' : 'Derrota ') + PM.scoreLine(m));
      render({ keepScroll: true });
    },
    'next-round'() { nextRound(); render(); },
    'sim-end'() { simToEnd(); render(); },
    finish() { const sum = finishTournament(); render(); openSheet(weekSheet(sum)); },
    'rest-ask'() { confirmSheet({ title: '¿Descansar esta semana?', text: 'No jugáis torneo. Nadie entrena fuerte y todos recuperan mucho cansancio. Los sueldos se pagan igual.', ok: 'Descansar', action: 'rest' }); },
    rest() { closeSheet(); const sum = endWeek(true); render(); setTimeout(() => openSheet(weekSheet(sum)), 320); },
    'reset-ask'() { confirmSheet({ title: '¿Empezar de cero?', text: 'Se borra tu club y la historia vuelve al capítulo 1.', ok: 'Borrar y empezar', action: 'reset', danger: true }); },
    reset() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* nada */ } S = null; closeSheet(); render(); },
    // partido en directo
    'lv-speed'(el) { LV.speed = +el.dataset.s; if (LV.g) LV.g.setSpeed(LV.speed); document.querySelectorAll('#lv-speed button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.s === LV.speed)); },
    'lv-cam'() { if (!LV.g) return; LV.cam = (LV.cam + 1) % LV.cams.length; LV.g.setCamera(LV.cams[LV.cam]); toast('Cámara: ' + LV.cams[LV.cam]); },
    'lv-skip'() { LV.skip = true; if (LV.g) LV.g.skipPoint(); },
    'lv-simall'() { LV.simAll = true; if (LV.g) LV.g.skipPoint(); if (LV.coach) closeCoach(); },
    'lv-plan'() { if (LV.coach) return; const keep = LV.g; coachPanel('view'); if (keep) keep.setPaused(false); },
    'lv-close'() { closeLive(); },
    async 'lv-replay'() {
      if (!LV.g || !LV.best) return;
      const el = $('#lv-coach'); el.hidden = true;
      LV.g.setPaused(false); LV.g.setSpeed(0.55); LV.g.setCamera('fondo');
      banner('Repetición', 'La mejor jugada del partido', 2500);
      await LV.g.playPoint(LV.best.rec);
      LV.g.setSpeed(LV.speed); LV.g.setCamera(LV.cams[LV.cam]); LV.g.setPaused(true);
      el.hidden = false;
    },
    ev(el) {
      const e = ui.curEvent; if (!e) return;
      const msg = C.applyEvent(S, e, el.dataset.c);
      ui.curEvent = null; addLog(msg); save(); closeSheet(); render({ keepScroll: true }); if (msg) toast(msg);
    },
    logros() { openSheet(logrosSheet); },
    custom() { openSheet(customSheet); },
    cust(el) {
      const k = el.dataset.k;
      S.club.kit = S.club.kit || {};
      if (k === 'crest') { const x = CREST_COLORS[+el.dataset.i]; S.club.crest = Object.assign({}, S.club.crest, { a: x[0], b: x[1] }); }
      if (k === 'shape') S.club.crest = Object.assign({}, S.club.crest, { shape: el.dataset.v });
      if (k === 'shirt' || k === 'shorts') S.club.kit[k] = el.dataset.v;
      save(); refreshSheet(); renderTop();
    },
    setopt(el) {
      const k = el.dataset.k, v = el.dataset.v;
      S.settings[k] = v === 'on' ? true : v === 'off' ? false : v;
      SND.set({ sound: S.settings.sound !== false, music: S.settings.music !== false, haptics: S.settings.haptics !== false });
      if (k === 'music') SND.music(S.settings.music !== false && !LV.on);
      save(); refreshSheet();
    },
    'cp-inst'(el) { if (!LV.coach || LV.coach.kind === 'view') return; LV.coach.inst[el.dataset.k] = +el.dataset.v; renderCoach(); },
    'cp-talk'(el) { if (!LV.coach) return; LV.coach.talk = LV.coach.talk === el.dataset.k ? null : el.dataset.k; renderCoach(); },
    'cp-go'() { closeCoach(); }
  };

  let audioReady = false;
  document.addEventListener('pointerdown', () => {
    if (audioReady) return;
    audioReady = true;
    SND.init();
    if (S) { SND.set({ sound: S.settings.sound !== false, music: S.settings.music !== false, haptics: S.settings.haptics !== false }); SND.music(!LV.on && S.settings.music !== false); }
  }, { capture: true });
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (!el || el.disabled) return;
    if (audioReady && !LV.on) SND.tap();
    const fn = A[el.dataset.a];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
  });
  document.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches && ev.target.matches('[role="button"][data-a]')) { ev.preventDefault(); ev.target.click(); }
  });
  document.addEventListener('submit', (ev) => {
    if (ev.target.id !== 'newgame') return;
    ev.preventDefault();
    const name = (ev.target.club.value || '').trim() || 'Club Pádel Barrio';
    newGame(name, ui.crest);
    render();
    startTutorial(() => openSheet(storySheet(0, false)));
  });

  function setupBackButton() {
    const C = window.Capacitor;
    if (!C || !C.Plugins || !C.Plugins.App) return;
    C.Plugins.App.addListener('backButton', () => {
      if (LV.on || !$('#tuto').hidden) return;
      if (ui.sheetFn) { closeSheet(); return; }
      if (S && ui.tab !== 'club') { setTab('club'); return; }
      C.Plugins.App.exitApp();
    });
  }

  S = load();
  render();
  if (S && !S.tutorial) startTutorial();
  setupBackButton();
  window.__pm = { get S() { return S; }, A, ui, LV };
})();
