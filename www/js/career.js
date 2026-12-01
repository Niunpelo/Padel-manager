/* Padel Manager · carrera
   Rival fijo, moral, eventos de la semana, retos semanales, logros y vitrina.
   Trabaja sobre el estado de la partida (S) que guarda app.js. */
window.PM_CAREER = (function () {
  'use strict';
  const PM = window.PM;
  const clamp = PM.clamp;

  /* ---------- pareja rival ---------- */
  const RIVAL = {
    club: 'Club Pádel La Ribera',
    players: [
      { first: 'Darío', last: 'Roldán', arch: 'pegador', side: 'drive', weak: 'pared', persona: 'competidor' },
      { first: 'Iker', last: 'Salvatierra', arch: 'muro', side: 'reves', weak: 'pies', persona: 'tranquilo' }
    ]
  };
  function initCareer(S, rng) {
    S.rival = S.rival || { seed: Math.floor(rng() * 1e9), h2h: [0, 0], met: 0, beatenInFinal: false };
    S.trophies = S.trophies || [];
    S.ach = S.ach || {};
    S.stats = S.stats || { wins: 0, losses: 0, comebacks: 0, superTB: 0, bagels: 0, live: 0, weakFound: 0 };
    S.events = S.events || [];
    if (!S.challenge) S.challenge = newChallenge(S, rng);
    S.players.forEach((p) => { if (p.morale == null) p.morale = 70; if (!p.persona) p.persona = 'tranquilo'; if (p.wageBonus == null) p.wageBonus = 0; });
  }
  // la pareja rival sube de nivel contigo: siempre un poco por encima del cuadro
  function rivalPair(S, tier) {
    const T = PM.TIERS[tier];
    const ovr = T.field.mean + 5 + Math.min(4, (S.season - 1) * 0.8);
    const players = RIVAL.players.map((r, i) => PM.makePlayer(PM.makeRng(S.rival.seed + i * 977 + tier * 31), {
      ovr, age: 24 + i * 2, arch: r.arch, side: r.side, first: r.first, last: r.last, weak: r.weak, persona: r.persona, traits: []
    }));
    return { id: 'rival', isUser: false, rival: true, players, name: RIVAL.players.map((r) => r.last).join(' / '), inst: null };
  }

  /* ---------- logros ---------- */
  const ACH = [
    { id: 'primera', name: 'Primera victoria', desc: 'Gana tu primer partido.', test: (S) => S.stats.wins >= 1 },
    { id: 'diez', name: 'Diez victorias', desc: 'Gana diez partidos.', test: (S) => S.stats.wins >= 10 },
    { id: 'cincuenta', name: 'Cincuenta victorias', desc: 'Gana cincuenta partidos.', test: (S) => S.stats.wins >= 50 },
    { id: 'titulo', name: 'Primer título', desc: 'Gana un torneo.', test: (S) => S.trophies.some((t) => t.exit === 4) },
    { id: 'cinco', name: 'Vitrina llena', desc: 'Gana cinco torneos.', test: (S) => S.trophies.filter((t) => t.exit === 4).length >= 5 },
    { id: 'remontada', name: 'Remontada', desc: 'Gana un partido después de perder el primer set.', test: (S) => S.stats.comebacks >= 1 },
    { id: 'super', name: 'Nervios de acero', desc: 'Gana un súper tie-break.', test: (S) => S.stats.superTB >= 1 },
    { id: 'rosco', name: 'Rosco', desc: 'Gana un set 6-0.', test: (S) => S.stats.bagels >= 1 },
    { id: 'ojeador', name: 'Ojo clínico', desc: 'Descubre el punto débil de un rival durante un partido.', test: (S) => S.stats.weakFound >= 1 },
    { id: 'directo', name: 'Desde el banquillo', desc: 'Juega cinco partidos en directo.', test: (S) => S.stats.live >= 5 },
    { id: 'rival', name: 'Ajuste de cuentas', desc: 'Gana a Roldán / Salvatierra.', test: (S) => S.rival.h2h[0] >= 1 },
    { id: 'rivalfinal', name: 'La final soñada', desc: 'Gana a Roldán / Salvatierra en una final.', test: (S) => S.rival.beatenInFinal },
    { id: 'nacional', name: 'Tour Nacional', desc: 'Llega a 400 puntos.', test: (S) => S.points >= 400 },
    { id: 'pro', name: 'Pro Tour', desc: 'Llega a 1.500 puntos.', test: (S) => S.points >= 1500 },
    { id: 'major', name: 'Campeón de un Major', desc: 'Gana un Major.', test: (S) => S.trophies.some((t) => t.exit === 4 && t.tier === 3) },
    { id: 'promesa', name: 'Diamante en bruto', desc: 'Ten en la plantilla a alguien con techo de 80 o más.', test: (S) => S.players.some((p) => PM.ceiling(p) >= 80) },
    { id: 'personal', name: 'Club profesional', desc: 'Contrata entrenador personal y nutricionista para el mismo jugador.', test: (S) => S.players.some((p) => p.staff.trainer && p.staff.nutri) }
  ];
  function checkAchievements(S) {
    const fresh = [];
    ACH.forEach((a) => { if (!S.ach[a.id] && a.test(S)) { S.ach[a.id] = S.week; fresh.push(a); } });
    return fresh;
  }

  /* ---------- reto semanal ---------- */
  const CHALLENGES = [
    { id: 'win2', text: 'Gana dos partidos esta semana.', target: 2, reward: 600, on: 'win' },
    { id: 'win4', text: 'Gana cuatro partidos esta semana.', target: 4, reward: 1400, on: 'win' },
    { id: 'clean', text: 'Gana un partido sin perder un set.', target: 1, reward: 700, on: 'clean' },
    { id: 'semis', text: 'Mete una pareja en semifinales.', target: 1, reward: 900, on: 'semis' },
    { id: 'live', text: 'Gana un partido en directo.', target: 1, reward: 600, on: 'liveWin' },
    { id: 'por3', text: 'Gana un partido con «Buscar el por 3» activado.', target: 1, reward: 800, on: 'por3Win' },
    { id: 'weak', text: 'Descubre el punto débil de un rival.', target: 1, reward: 700, on: 'weak' },
    { id: 'comeback', text: 'Remonta un partido tras perder el primer set.', target: 1, reward: 1200, on: 'comeback' }
  ];
  function newChallenge(S, rng) {
    const c = CHALLENGES[Math.floor(rng() * CHALLENGES.length)];
    const mult = 1 + PM.tierForPoints(S.points || 0) * 0.8;
    return { id: c.id, text: c.text, target: c.target, progress: 0, reward: Math.round(c.reward * mult / 10) * 10, on: c.on, done: false };
  }
  function progress(S, kind, n) {
    const c = S.challenge;
    if (!c || c.done || c.on !== kind) return null;
    c.progress = Math.min(c.target, c.progress + (n || 1));
    if (c.progress >= c.target) { c.done = true; S.money += c.reward; return c; }
    return null;
  }

  /* ---------- tras cada partido de tus parejas ---------- */
  // m: partido terminado; me: índice de tu pareja; o: { live, round, final, rival }
  function afterUserMatch(S, m, me, o) {
    o = o || {};
    const won = m.winner === me;
    const out = { challenge: [], ach: [] };
    const push = (c) => { if (c) out.challenge.push(c); };
    if (won) {
      S.stats.wins++;
      push(progress(S, 'win'));
      if (m.sets.every((s) => (me === 0 ? s[0] > s[1] : s[1] > s[0]))) push(progress(S, 'clean'));
      const first = m.sets[0];
      if ((me === 0 ? first[0] < first[1] : first[1] < first[0])) { S.stats.comebacks++; push(progress(S, 'comeback')); }
      if (m.sets.length === 3) S.stats.superTB++;
      if (o.live) push(progress(S, 'liveWin'));
      if (m.teams[me].inst && m.teams[me].inst.remate > 0) push(progress(S, 'por3Win'));
    } else S.stats.losses++;
    m.sets.forEach((s) => { if (!s.super && (me === 0 ? s[0] === 6 && s[1] === 0 : s[1] === 6 && s[0] === 0)) S.stats.bagels++; });
    if (o.live) S.stats.live++;
    if (m.revealed && m.revealed[1 - me].some(Boolean)) { S.stats.weakFound++; push(progress(S, 'weak')); }
    if (o.rival) {
      S.rival.met++;
      S.rival.h2h[won ? 0 : 1]++;
      if (won && o.final) S.rival.beatenInFinal = true;
    }
    // moral: los que juegan
    m.teams[me].players.forEach((p) => { p.morale = clamp((p.morale || 70) + (won ? 4 : -3), 20, 100); });
    out.ach = checkAchievements(S);
    return out;
  }

  /* ---------- final de torneo y semana ---------- */
  function afterTournament(S, T, res) {
    const played = new Set();
    res.forEach((x) => x.e.pids.forEach((id) => played.add(id)));
    res.forEach((x) => {
      if (x.exit >= 2) progress(S, 'semis');
      if (x.exit >= 3) S.trophies.push({ name: T.t.name, tier: T.t.tier, exit: x.exit, pair: x.e.name, week: S.week, season: S.season });
      if (x.exit === 4) x.e.pids.forEach((id) => { const p = S.players.find((q) => q.id === id); if (p) { p.morale = clamp(p.morale + 10, 20, 100); p.wonRecently = true; } });
    });
    S.players.forEach((p) => {
      if (played.has(p.id) || p.injury) return;
      const hurt = p.persona === 'temperamental' || p.persona === 'ambicioso' ? 10 : 4;
      p.morale = clamp((p.morale || 70) - (p.promise ? hurt + 15 : hurt), 20, 100);
      p.promise = false;
    });
    res.forEach((x) => x.e.pids.forEach((id) => { const p = S.players.find((q) => q.id === id); if (p) p.promise = false; }));
  }
  function afterRest(S) { S.players.forEach((p) => { p.morale = clamp((p.morale || 70) + 3, 20, 100); }); }

  // eventos que te piden una decisión
  function weekEvents(S, rng) {
    const ev = [];
    const tierMean = PM.TIERS[PM.tierForPoints(S.points)].field.mean;
    S.players.forEach((p) => {
      if (p.persona === 'ambicioso' && p.wonRecently && p.morale >= 50 && rng() < 0.6) {
        const add = Math.max(30, Math.round(PM.wageOf(p) * 0.25 / 10) * 10);
        ev.push({ kind: 'sueldo', pid: p.id, amount: add });
      } else if (PM.overall(p) >= tierMean + 6 && rng() < 0.08) {
        ev.push({ kind: 'oferta', pid: p.id, amount: Math.round(PM.valueOf(p) * 1.35 / 50) * 50, club: ['Club Atlántico', 'Pádel Norte', 'Real Club Levante', 'Club Sierra'][Math.floor(rng() * 4)] });
      } else if (p.morale < 35 && rng() < 0.6) {
        ev.push({ kind: 'descontento', pid: p.id });
      }
      p.wonRecently = false;
    });
    return ev.slice(0, 2);
  }
  function eventText(S, e) {
    const p = S.players.find((q) => q.id === e.pid);
    if (!p) return null;
    if (e.kind === 'sueldo') return { title: p.name + ' pide un aumento', text: 'Después del título cree que merece más: pide ' + e.amount + ' € más por semana. Si dices que no, se lo tomará mal.', options: [['si', 'Subirle el sueldo'], ['no', 'Decir que no']] };
    if (e.kind === 'oferta') return { title: 'Oferta por ' + p.name, text: 'El ' + e.club + ' ofrece ' + e.amount.toLocaleString('es-ES') + ' € por ' + p.name + ' (nivel ' + PM.overall(p) + '). Su sitio quedaría libre para fichar.', options: [['si', 'Aceptar la oferta'], ['no', 'Rechazarla']] };
    if (e.kind === 'descontento') return { title: p.name + ' está descontento', text: 'Lleva tiempo sin jugar o sin ganar y su moral está baja (' + Math.round(p.morale) + '). Juega peor cuando está así.', options: [['si', 'Prometerle que juega la próxima semana'], ['no', 'Dejarlo estar']] };
    return null;
  }
  function applyEvent(S, e, choice) {
    const p = S.players.find((q) => q.id === e.pid);
    if (!p) return '';
    if (e.kind === 'sueldo') {
      if (choice === 'si') { p.wageBonus = (p.wageBonus || 0) + e.amount; p.morale = clamp(p.morale + 15, 20, 100); return p.name + ' cobrará ' + e.amount + ' € más por semana.'; }
      p.morale = clamp(p.morale - 25, 20, 100); return p.name + ' no se lo ha tomado bien.';
    }
    if (e.kind === 'oferta') {
      if (choice === 'si') { S.money += e.amount; S.players = S.players.filter((q) => q !== p); return p.name + ' se marcha al ' + e.club + '. Ingresas ' + e.amount.toLocaleString('es-ES') + ' €.'; }
      p.morale = clamp(p.morale + 5, 20, 100); return p.name + ' se queda. Le ha gustado que confíes en él.';
    }
    if (e.kind === 'descontento') {
      if (choice === 'si') { p.morale = clamp(p.morale + 20, 20, 100); p.promise = true; return 'Has prometido que ' + p.name + ' juega la próxima semana. Si no cumples, irá a peor.'; }
      p.morale = clamp(p.morale - 5, 20, 100); return p.name + ' sigue descontento.';
    }
    return '';
  }

  return { RIVAL, initCareer, rivalPair, ACH, checkAchievements, newChallenge, progress, afterUserMatch, afterTournament, afterRest, weekEvents, eventText, applyEvent };
})();
