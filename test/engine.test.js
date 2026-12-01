/* Pruebas del motor: node test/engine.test.js */
const PM = require('../www/js/engine.js');
const assert = require('assert');

const rng = PM.makeRng(12345);
let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('  ✓', name); };
const I = (o) => Object.assign(PM.defaultInst(), o);

function pair(ovr, arch, seed, inst) {
  return {
    name: 'P' + seed, isUser: true, inst: I(inst || {}),
    players: [0, 1].map((i) => PM.makePlayer(PM.makeRng(seed * 7 + i), { ovr, age: 26, arch: arch[i], side: i ? 'reves' : 'drive', traits: [] }))
  };
}
function winRate(mkA, mkB, n) {
  let w = 0;
  for (let k = 0; k < n; k++) if (PM.simulateMatch(mkA(k), mkB(k), PM.NEUTRAL, PM.makeRng(k + 11)).winner === 0) w++;
  return w / n;
}
const C = ['completo', 'completo'];

console.log('Jugadores');

t('nadie es perfecto: reglas de techo', () => {
  for (let i = 0; i < 3000; i++) {
    const p = PM.makePlayer(rng, { ovr: 30 + rng() * 60, age: rng.int(16, 34), talent: rng() < 0.3 ? 99 : undefined });
    assert(PM.talentOk(p), 'jugador fuera de las reglas: ' + JSON.stringify(p.ceil));
  }
});

t('si la volea es de élite, víbora y remate no lo son', () => {
  for (let i = 0; i < 500; i++) {
    const p = PM.makePlayer(rng, { ovr: 70, age: 25, arch: 'redero', talent: 95 });
    const elite = PM.AIR_TRIO.filter((s) => p.ceil[s] >= PM.ELITE);
    assert(elite.length <= 1);
    if (elite.length) PM.AIR_TRIO.filter((s) => s !== elite[0]).forEach((s) => assert(p.ceil[s] <= PM.AIR_CAP));
  }
});

t('el generador respeta el nivel pedido', () => {
  for (let i = 0; i < 300; i++) {
    const ovr = 30 + rng() * 47; // por encima de ~79 lo impide el presupuesto de talento
    const p = PM.makePlayer(rng, { ovr, age: rng.int(16, 33) });
    assert(Math.abs(PM.overallF(p) - ovr) < 2.5, 'pedido ' + ovr.toFixed(1) + ', sale ' + PM.overallF(p).toFixed(1));
  }
});

t('las promesas tienen mucho margen de mejora', () => {
  PM.makeProspects(rng, 40).forEach((p) => { assert(p.age <= 19); assert(PM.ceiling(p) - PM.overall(p) >= 10); });
});

t('el entrenamiento nunca pasa del techo', () => {
  const p = PM.makePlayer(rng, { ovr: 40, age: 18 });
  p.train.load = 'intensa';
  for (let w = 0; w < 300; w++) { PM.trainWeek(p, {}, rng); PM.recoverWeek(p, {}); p.injury = null; }
  PM.STATS.forEach((s) => assert(p.stats[s] <= p.ceil[s] + 1e-9));
});

t('el entrenador personal y la nutricionista bajan el riesgo de lesión', () => {
  const p = PM.makePlayer(rng, { ovr: 50, age: 26, traits: [] });
  const base = PM.injuryRisk(p, 70, 'intensa');
  p.staff.trainer = true; const tr = PM.injuryRisk(p, 70, 'intensa');
  p.staff.nutri = true; const both = PM.injuryRisk(p, 70, 'intensa');
  assert(tr < base && both < tr);
});

console.log('Partidos');

t('marcador válido: dos sets y súper tie-break a 10', () => {
  for (let i = 0; i < 300; i++) {
    const m = PM.simulateMatch(pair(55, C, i), pair(55, C, i + 500), PM.NEUTRAL, PM.makeRng(i + 3));
    assert(m.done && (m.sets.length === 2 || m.sets.length === 3));
    const won = [0, 0];
    m.sets.forEach((s, k) => {
      const [a, b] = s, hi = Math.max(a, b), lo = Math.min(a, b);
      if (k === 2) { assert(s.super, 'el tercero debe ser súper tie-break'); assert(hi >= 10 && hi - lo >= 2 && (hi === 10 || hi - lo === 2)); }
      else assert((hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6)), 'set raro ' + a + '-' + b);
      won[a > b ? 0 : 1]++;
    });
    assert(won[m.winner] === 2);
  }
});

t('pausas oficiales: sin descanso tras el primer juego, 90 s en impares, 120 s entre sets', () => {
  const m = PM.createMatch(pair(55, C, 1), pair(55, C, 2), PM.NEUTRAL, PM.makeRng(9));
  let lastGames = 0;
  while (!m.done) {
    const before = m.games[0] + m.games[1], setsBefore = m.sets.length;
    const rec = PM.playPoint(m);
    const after = m.games[0] + m.games[1];
    if (m.pause) {
      if (m.pause.kind === 'cambio') { assert(after % 2 === 1 && after > 1 && m.pause.secs === 90); }
      else { assert(m.pause.kind === 'set' && m.pause.secs === 120 && m.sets.length === setsBefore + 1); }
      PM.resume(m);
    } else if (rec.events.includes('juego') && after === 1 && m.sets.length === setsBefore) {
      assert(rec.events.includes('cambio'), 'tras el primer juego se cambia de lado sin descanso');
    }
    lastGames = before;
  }
  assert(lastGames >= 0);
});

t('el mejor gana más, pero hay sorpresas', () => {
  const r5 = winRate((k) => pair(60, C, k), (k) => pair(55, C, k + 1000), 250);
  const r10 = winRate((k) => pair(65, C, k), (k) => pair(55, C, k + 1000), 250);
  assert(r5 > 0.6 && r5 < 0.88, '+5 gana ' + r5);
  assert(r10 > 0.78 && r10 < 0.98, '+10 gana ' + r10);
});

t('apretar las voleas: premia al que volea bien y castiga al que no', () => {
  const good0 = winRate((k) => pair(55, ['redero', 'redero'], k), (k) => pair(55, C, k + 1000), 300);
  const good1 = winRate((k) => pair(55, ['redero', 'redero'], k, { volea: 1 }), (k) => pair(55, C, k + 1000), 300);
  const bad0 = winRate((k) => pair(55, ['muro', 'muro'], k), (k) => pair(55, C, k + 1000), 300);
  const bad1 = winRate((k) => pair(55, ['muro', 'muro'], k, { volea: 1 }), (k) => pair(55, C, k + 1000), 300);
  assert(good1 > good0, 'redero: ' + good0 + ' -> ' + good1);
  assert(bad1 < bad0 - 0.05, 'muro: ' + bad0 + ' -> ' + bad1);
});

t('buscar el por 3: bien para el pegador, mal para el que no remata', () => {
  const g0 = winRate((k) => pair(55, ['pegador', 'pegador'], k), (k) => pair(55, C, k + 1000), 300);
  const g1 = winRate((k) => pair(55, ['pegador', 'pegador'], k, { remate: 1 }), (k) => pair(55, C, k + 1000), 300);
  const b0 = winRate((k) => pair(55, ['muro', 'muro'], k), (k) => pair(55, C, k + 1000), 300);
  const b1 = winRate((k) => pair(55, ['muro', 'muro'], k, { remate: 1 }), (k) => pair(55, C, k + 1000), 300);
  assert(g1 > g0 && b1 < b0, 'pegador ' + g0 + '->' + g1 + ', muro ' + b0 + '->' + b1);
});

t('a tope: más presión y más cansancio', () => {
  let f0 = 0, f1 = 0;
  for (let k = 0; k < 60; k++) {
    f0 += PM.simulateMatch(pair(55, C, k), pair(55, C, k + 1000), PM.NEUTRAL, PM.makeRng(k)).live[0][0].fat;
    f1 += PM.simulateMatch(pair(55, C, k, { ritmo: 1 }), pair(55, C, k + 1000), PM.NEUTRAL, PM.makeRng(k)).live[0][0].fat;
  }
  assert(f1 > f0 * 1.15);
});

t('el guion de cada punto es coherente para el 3D', () => {
  const m = PM.createMatch(pair(55, C, 4), pair(55, C, 5), PM.NEUTRAL, PM.makeRng(4));
  while (!m.done) {
    const rec = PM.playPoint(m);
    if (m.pause) PM.resume(m);
    assert(rec.shots.length >= 1 && rec.shots[0].type === 'saque');
    const last = rec.shots[rec.shots.length - 1];
    assert(['winner', 'error', 'falta'].includes(last.res));
    rec.shots.slice(0, -1).forEach((s) => assert(s.res === 'ok' || (s.type === 'saque' && s.res === 'falta')));
    for (let i = 1; i < rec.shots.length; i++) {
      const a = rec.shots[i - 1], b = rec.shots[i];
      if (a.res === 'ok') assert(a.t !== b.t, 'dos golpes seguidos de la misma pareja');
    }
  }
});

t('atacar el punto débil del rival da ventaja', () => {
  const weakPair = (k, w) => ({ name: 'W', isUser: true, inst: I({}), players: [0, 1].map((i) => PM.makePlayer(PM.makeRng(k * 7 + i + 900), { ovr: 55, age: 26, arch: 'completo', side: i ? 'reves' : 'drive', traits: [], weak: w, persona: 'tranquilo' })) });
  const base = winRate((k) => pair(55, C, k), (k) => weakPair(k, 'resto'), 300);
  const hit = winRate((k) => pair(55, C, k, { saque: 1 }), (k) => weakPair(k, 'resto'), 300);
  assert(hit > base + 0.05, 'resto flojo: ' + base + ' -> ' + hit);
});

t('el banquillo ve qué ha cambiado desde el último descanso', () => {
  const m = PM.createMatch(pair(55, C, 1), pair(55, C, 2), PM.NEUTRAL, PM.makeRng(3));
  PM.markSnapshot(m);
  PM.applyCoaching(m, 0, I({ volea: 1 }), null);
  while (!m.pause && !m.done) PM.playPoint(m);
  PM.markSnapshot(m);
  while (!m.done) { PM.playPoint(m); if (m.pause) break; }
  const d = PM.sinceLast(m, 0);
  assert(d && d.games.length === 2 && d.changed.some((c) => c.k === 'volea' && c.level === 1));
});

console.log('Torneos');

t('un cuadro de 16 se juega entero y reparte premios', () => {
  const entries = [{ id: 'u0', name: 'Yo', players: pair(50, C, 1).players }];
  const d = PM.makeDraw(rng, 0, entries);
  d.pairs.u0.isUser = false; // que lo simule la máquina
  let g = 0;
  while (!d.done && g++ < 6) { PM.simulatePendingAI(d, PM.NEUTRAL, rng); PM.advanceRound(d); }
  assert(d.done && d.champion && d.exit[d.champion] === 4);
  assert(PM.reward(0, 4).points > PM.reward(0, 3).points && PM.reward(2, 0).prize > PM.reward(0, 0).prize);
});

t('historia: siete capítulos con objetivos comprobables', () => {
  assert(PM.CHAPTERS.length === 7);
  const S = { points: 0, best: [] };
  assert(!PM.CHAPTERS[0].done(S));
  S.best.push({ tier: 0, exit: 1 });
  assert(PM.CHAPTERS[0].done(S));
});

console.log('\n' + ok + ' pruebas superadas');
