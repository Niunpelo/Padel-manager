/* ============================================================
   Padel Manager · motor del juego
   Sin dependencias. Funciona en el navegador (window.PM) y en Node.
   Jugadores, pistas, partido punto a punto con instrucciones del
   banquillo, torneos, entrenamiento, lesiones, mercado e historia.
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- utilidades ---------- */
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    const r = function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
    r.pick = (arr) => arr[Math.floor(r() * arr.length)];
    r.chance = (p) => r() < p;
    r.gauss = () => {
      let u = 0, v = 0;
      while (u === 0) u = r();
      while (v === 0) v = r();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    r.weighted = (obj) => {
      const keys = Object.keys(obj).filter((k) => obj[k] > 0);
      const tot = keys.reduce((s, k) => s + obj[k], 0);
      let x = r() * tot;
      for (const k of keys) { x -= obj[k]; if (x <= 0) return k; }
      return keys[keys.length - 1];
    };
    r.shuffle = (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a2[i], a2[j]] = [a2[j], a2[i]]; }
      return a2;
    };
    return r;
  }

  /* ---------- estadísticas ---------- */
  const STATS = ['saque', 'resto', 'volea', 'bandeja', 'vibora', 'remate', 'globo', 'defensa', 'fisico', 'mente'];
  const STAT_LABEL = {
    saque: 'Saque', resto: 'Resto', volea: 'Volea', bandeja: 'Bandeja', vibora: 'Víbora',
    remate: 'Remate', globo: 'Globo', defensa: 'Defensa', fisico: 'Físico', mente: 'Mente'
  };
  const STAT_HINT = {
    saque: 'Saques directos y presión en el primer golpe.',
    resto: 'Devolver el saque sin regalar la red.',
    volea: 'Juego en la red. Con pista rápida, más dañina.',
    bandeja: 'Golpe de control por arriba para no perder la red.',
    vibora: 'Bandeja agresiva con efecto. Más ganadores y más fallos.',
    remate: 'Potencia por arriba. Por 3 o por 4 con cristal vivo.',
    globo: 'Mandar a los rivales al fondo y recuperar la red.',
    defensa: 'Juego de fondo y salidas de pared.',
    fisico: 'Cuánto aguanta antes de cansarse. Importa con calor.',
    mente: 'Sangre fría en punto de oro, tie-break y bolas de set.'
  };
  // peso de cada estadística en la media
  const STAT_W = { saque: 0.8, resto: 0.9, volea: 1.6, bandeja: 1, vibora: 0.7, remate: 0.7, globo: 1.1, defensa: 1.4, fisico: 0.8, mente: 0.7 };
  const STAT_WSUM = STATS.reduce((s, k) => s + STAT_W[k], 0);

  /* ---------- reglas de talento: nadie es perfecto en todo ---------- */
  const ELITE = 88;              // a partir de aquí un techo es de élite
  const MAX_ELITE = 2;           // como mucho dos techos de élite
  const AIR_TRIO = ['volea', 'vibora', 'remate'];
  const AIR_CAP = 82;            // si uno del trío es de élite, los otros dos no pasan de aquí
  const BUDGET = 790;            // suma máxima de los diez techos

  function enforceTalent(ceil) {
    STATS.forEach((s) => { ceil[s] = clamp(Math.round(ceil[s]), 25, 99); });
    // trío aéreo: solo uno puede ser de élite
    const air = AIR_TRIO.slice().sort((a, b) => ceil[b] - ceil[a]);
    if (ceil[air[0]] >= ELITE) { ceil[air[1]] = Math.min(ceil[air[1]], AIR_CAP); ceil[air[2]] = Math.min(ceil[air[2]], AIR_CAP); }
    // como mucho dos techos de élite
    const elite = STATS.filter((s) => ceil[s] >= ELITE).sort((a, b) => ceil[b] - ceil[a]);
    elite.slice(MAX_ELITE).forEach((s) => { ceil[s] = ELITE - 1; });
    // presupuesto total
    let sum = STATS.reduce((s, k) => s + ceil[k], 0);
    let guard = 0;
    while (sum > BUDGET && guard++ < 400) {
      const s = STATS.slice().sort((a, b) => ceil[b] - ceil[a])[2 + (guard % 6)];
      if (ceil[s] > 30) { ceil[s]--; sum--; }
    }
    return ceil;
  }
  function talentOk(p) {
    const c = p.ceil;
    const elite = STATS.filter((s) => c[s] >= ELITE);
    if (elite.length > MAX_ELITE) return false;
    const airElite = AIR_TRIO.filter((s) => c[s] >= ELITE);
    if (airElite.length > 1) return false;
    if (airElite.length === 1 && AIR_TRIO.some((s) => s !== airElite[0] && c[s] > AIR_CAP)) return false;
    if (STATS.reduce((s, k) => s + c[k], 0) > BUDGET) return false;
    return STATS.every((s) => p.stats[s] <= c[s] + 0.001);
  }

  const ARCH = {
    pegador: { name: 'Pegador', d: { remate: 14, vibora: 10, saque: 6, bandeja: -2, volea: 0, globo: -10, defensa: -10, resto: -4, fisico: 2, mente: -6 } },
    redero: { name: 'Volea', d: { volea: 14, bandeja: 8, resto: 2, remate: -6, vibora: -4, globo: -6, defensa: -6, saque: 2, fisico: -2, mente: -2 } },
    muro: { name: 'Muro', d: { defensa: 14, globo: 10, resto: 6, mente: 4, remate: -12, vibora: -8, volea: -6, saque: -6, fisico: 2, bandeja: -4 } },
    tactico: { name: 'Táctico', d: { globo: 8, bandeja: 10, mente: 10, vibora: 2, remate: -8, fisico: -8, saque: -4, volea: 2, defensa: -4, resto: 2 } },
    fisico: { name: 'Físico', d: { fisico: 16, defensa: 6, saque: 4, remate: 2, globo: -8, bandeja: -8, mente: -6, vibora: -2, volea: -2, resto: -2 } },
    completo: { name: 'Completo', d: {} }
  };
  const ARCH_IDS = Object.keys(ARCH);

  /* ---------- nombres (inventados) ---------- */
  const FIRST = ['Álvaro', 'Javi', 'Marcos', 'Nacho', 'Pablo', 'Sergio', 'Lucas', 'Mateo', 'Dani', 'Iván', 'Hugo', 'Raúl', 'Tomás', 'Bruno', 'Adrián', 'Leo', 'Gonzalo', 'Rubén', 'Mario', 'Óscar', 'Santi', 'Fede', 'Matías', 'Franco', 'Joel', 'Ismael', 'Cristian', 'Eloy', 'Gael', 'Unai', 'Teo', 'Iker', 'Nico', 'Rodri', 'Joaquín', 'Lautaro', 'Thiago', 'Enzo', 'Aitor', 'Martín'];
  const LAST = ['Ortega', 'Salas', 'Ibáñez', 'Marín', 'Cuesta', 'Duarte', 'Lozano', 'Pizarro', 'Beltrán', 'Varela', 'Cortés', 'Rivas', 'Mendizábal', 'Aranda', 'Quesada', 'Sandoval', 'Barrios', 'Olmedo', 'Escobar', 'Zubiri', 'Peralta', 'Montero', 'Ferrer', 'Bravo', 'Roldán', 'Cabrera', 'Lasa', 'Echeverría', 'Ledesma', 'Valdés', 'Soler', 'Campos', 'Arana', 'Gallego', 'Heredia', 'Ruano', 'Villalba', 'Cienfuegos', 'Amaya', 'Orozco', 'Bermejo', 'Carrasco', 'Domínguez', 'Fontán', 'Garrido', 'Iturbe', 'Lombardi', 'Maldonado', 'Núñez', 'Pardo'];

  /* ---------- rasgos ---------- */
  const TRAITS = {
    rey_cristal: { name: 'Rey del cristal', good: true, desc: '+8 en defensa si el cristal es vivo.', mods: (c) => (c.bounce > 0.55 ? { defensa: 8 } : null) },
    bombazo: { name: 'Bombazo', good: true, desc: '+8 en remate si la pista es rápida.', mods: (c) => (c.speed > 0.55 ? { remate: 8 } : null) },
    muralla: { name: 'Muralla', good: true, desc: '+7 en defensa y globo si la pista es lenta.', mods: (c) => (c.speed < 0.45 ? { defensa: 7, globo: 7 } : null) },
    indoor: { name: 'Especialista indoor', good: true, desc: '+5 en remate, víbora y volea bajo techo.', mods: (c) => (c.indoor ? { remate: 5, vibora: 5, volea: 5 } : null) },
    marinero: { name: 'Marinero', good: true, desc: 'El viento no le afecta y gana globo con viento.', mods: (c) => (!c.indoor && c.wind >= 12 ? { globo: 4 + Math.min(12, c.wind / 2.5), bandeja: Math.min(6, c.wind / 4) } : null) },
    sangre_fria: { name: 'Sangre fría', good: true, desc: 'Crece en punto de oro, tie-break y bolas de set.', clutch: 4 },
    maraton: { name: 'Maratoniano', good: true, desc: 'Se cansa un 20% menos.', fatBase: 0.8 },
    bochorno: { name: 'Sufre con calor', good: false, desc: 'Con 28º o más pierde físico y se cansa más.', mods: (c) => (!c.indoor && c.temp >= 28 ? { fisico: -10 } : null), fat: (c) => (!c.indoor && c.temp >= 28 ? 1.25 : 1) },
    fragil: { name: 'Propenso a lesiones', good: false, desc: 'Se lesiona con más facilidad.', injury: 1.7 },
    nervioso: { name: 'Nervioso', good: false, desc: 'Se encoge en los puntos clave.', clutch: -4 }
  };
  const TRAIT_IDS = Object.keys(TRAITS);

  /* Puntos débiles ocultos: se descubren con el informe o durante el partido */
  const WEAKNESSES = {
    arriba: { name: 'Sufre con los globos', desc: 'Falla más por arriba: bandejas, víboras y remates.', hint: 'Más globos', counter: ['globo', 1], types: ['bandeja', 'vibora', 'remate'], mult: 2.3 },
    pies: { name: 'Le cuesta la bola a los pies', desc: 'Falla más voleas cuando la bola le llega baja.', hint: 'Menos globos: bola baja', counter: ['globo', -1], types: ['volea'], mult: 2.0, cond: (c) => ['chiquita', 'defensa', 'salida', 'resto', 'volea'].includes(c.incoming) },
    pared: { name: 'Defiende mal la pared', desc: 'Falla más las salidas de pared y bajadas.', hint: 'Buscar el por 3', counter: ['remate', 1], types: ['salida', 'defensa'], mult: 2.2 },
    resto: { name: 'Resto flojo', desc: 'Falla más al restar.', hint: 'Arriesgar con el saque', counter: ['saque', 1], types: ['resto'], mult: 2.6 },
    presion: { name: 'Se agobia con el ritmo', desc: 'Falla más si el rival juega a tope.', hint: 'Intensidad a tope', counter: ['ritmo', 1], types: null, mult: 1.0, cond: (c) => c.oppRitmo > 0 }
  };
  const WEAK_IDS = Object.keys(WEAKNESSES);
  const PERSONAS = {
    lider: { name: 'Líder', desc: 'Contagia confianza a su pareja al empezar.' },
    competidor: { name: 'Competidor', desc: 'Crece en semifinales y finales.' },
    temperamental: { name: 'Temperamental', desc: 'Se enfada si no juega y se frustra cuando falla.' },
    tranquilo: { name: 'Tranquilo', desc: 'No se viene abajo cuando las cosas van mal.' },
    ambicioso: { name: 'Ambicioso', desc: 'Cuando gana, pide más sueldo.' }
  };
  const PERSONA_IDS = Object.keys(PERSONAS);

  function rollTraits(rng, count) {
    const out = [];
    let tries = 0;
    while (out.length < count && tries++ < 14) {
      const id = rng.pick(TRAIT_IDS);
      if (out.includes(id)) continue;
      if (!TRAITS[id].good && out.some((x) => !TRAITS[x].good)) continue;
      out.push(id);
    }
    return out;
  }

  /* ---------- jugadores ---------- */
  function overallF(p) { return STATS.reduce((s, k) => s + p.stats[k] * STAT_W[k], 0) / STAT_WSUM; }
  function overall(p) { return Math.round(overallF(p)); }
  function ceilingF(p) { return STATS.reduce((s, k) => s + p.ceil[k] * STAT_W[k], 0) / STAT_WSUM; }
  function ceiling(p) { return Math.round(ceilingF(p)); }
  function valueOf(p) {
    const o = overallF(p), c = ceilingF(p);
    const youth = p.age <= 24 ? Math.max(0, c - o) * 90 * (25 - p.age) / 6 : 0;
    const oldPen = p.age > 30 ? (p.age - 30) * 600 : 0;
    const v = 900 + Math.pow(Math.max(0, o - 30), 2) * 11 + youth - oldPen;
    return Math.max(600, Math.round(v / 50) * 50);
  }
  function wageOf(p) { return Math.max(50, Math.round(Math.pow(Math.max(0, overallF(p) - 25), 1.6) * 0.9 / 10) * 10) + (p.wageBonus || 0); }
  function styleOf(p) {
    const s = p.stats;
    const atk = (s.remate + s.vibora + s.volea + s.bandeja) / 4;
    const def = (s.defensa + s.globo + s.resto) / 3;
    return atk - def > 6 ? 'ataque' : def - atk > 6 ? 'defensa' : 'mixto';
  }
  function bestStats(p, n) { return STATS.slice().sort((a, b) => p.stats[b] - p.stats[a]).slice(0, n || 2); }
  function weakest(p) { return STATS.slice().sort((a, b) => p.stats[a] - p.stats[b])[0]; }

  let idCounter = 0;
  function uid(rng, prefix) {
    idCounter++;
    return prefix + idCounter.toString(36) + Math.floor(rng() * 46656).toString(36);
  }

  // Distancia media entre lo que es y lo que puede llegar a ser, según la edad.
  const gapForAge = (age) => (age >= 27 ? 1 : (27 - age) * 2.6 + 1);

  /* o: { ovr, age, arch, talent (techo medio), side, traitChance } */
  function makePlayer(rng, o) {
    o = o || {};
    const arch = o.arch || rng.pick(ARCH_IDS);
    const age = o.age || rng.int(18, 33);
    const gap = gapForAge(age);
    const ovr = o.ovr != null ? o.ovr : 50;
    let talent = Math.max(o.talent != null ? o.talent : ovr + gap + rng.gauss() * 2, ovr + 1);
    const noise = {};
    STATS.forEach((s) => { noise[s] = rng.gauss() * 4.5; });
    let ceil = {};
    for (let k = 0; k < 8; k++) {
      ceil = {};
      STATS.forEach((s) => { ceil[s] = talent + (ARCH[arch].d[s] || 0) * 1.05 + noise[s]; });
      enforceTalent(ceil);
      const cf = STATS.reduce((s, x) => s + ceil[x] * STAT_W[x], 0) / STAT_WSUM;
      if (cf >= ovr + 1 || talent > 99) break;
      talent += ovr + 1.5 - cf;
    }
    const stats = {};
    STATS.forEach((s) => { stats[s] = ceil[s] - gap * (0.65 + rng() * 0.7); });
    // veteranos: el físico baja
    if (age > 30) stats.fisico -= (age - 30) * 2.2;
    // ajustar a la media pedida sin pasar del techo
    for (let k = 0; k < 6; k++) {
      const cur = STATS.reduce((s, x) => s + stats[x] * STAT_W[x], 0) / STAT_WSUM;
      const d = ovr - cur;
      if (Math.abs(d) < 0.2) break;
      STATS.forEach((s) => { stats[s] = clamp(stats[s] + d, 12, ceil[s]); });
    }
    STATS.forEach((s) => { stats[s] = Math.round(clamp(stats[s], 12, ceil[s]) * 10) / 10; });
    const first = o.first || rng.pick(FIRST);
    const last = o.last || rng.pick(LAST);
    const p = {
      id: uid(rng, 'p'), first, last, name: first + ' ' + last,
      age, arch, side: o.side || (rng() < 0.5 ? 'drive' : 'reves'),
      stats, ceil,
      fatigue: o.fatigue || 0,
      injury: null,
      traits: o.traits || rollTraits(rng, rng.chance(o.traitChance != null ? o.traitChance : 0.45) ? (rng.chance(0.25) ? 2 : 1) : 0),
      weak: o.weak !== undefined ? o.weak : (rng.chance(0.75) ? rng.pick(WEAK_IDS) : null),
      persona: o.persona || rng.pick(PERSONA_IDS), morale: 70, wageBonus: 0,
      look: { hair: rng.int(0, 5), hairCol: rng.int(0, 4), skin: rng.int(0, 4), beard: rng.chance(0.35) ? rng.int(1, 2) : 0, brow: rng.int(0, 2) },
      train: { focus: null, load: 'normal' },
      staff: { trainer: false, nutri: false },
      points: 0, titles: 0, matches: 0, wins: 0
    };
    p.train.focus = suggestFocus(p);
    return p;
  }
  /* Áreas de entrenamiento: los puntos de la semana caen al azar en los golpes del área */
  const AREAS = {
    ataque: { name: 'Ataque', stats: ['saque', 'volea', 'bandeja', 'vibora', 'remate'], budget: 3.2, desc: 'Saque, volea, bandeja, víbora y remate.' },
    defensa: { name: 'Defensa', stats: ['resto', 'globo', 'defensa'], budget: 2.4, desc: 'Resto, globo y defensa de pared.' },
    mente: { name: 'Mente', stats: ['mente'], budget: 1.3, desc: 'Sangre fría en los puntos clave.' },
    fisico: { name: 'Físico', stats: ['fisico'], budget: 1.3, desc: 'Aguante: se cansa menos.' }
  };
  const AREA_IDS = Object.keys(AREAS);
  const areaOfStat = (s) => AREA_IDS.find((a) => AREAS[a].stats.includes(s)) || 'ataque';
  // el área recomendada: la que más margen de mejora tiene, ponderada por importancia
  function suggestFocus(p) {
    const score = (a) => AREAS[a].stats.reduce((t, k) => t + Math.max(0, p.ceil[k] - p.stats[k]) * STAT_W[k], 0) / Math.sqrt(AREAS[a].stats.length);
    return AREA_IDS.slice().sort((a, b) => score(b) - score(a))[0];
  }


  /* ---------- pistas ---------- */
  const CITIES = [
    ['Sevilla', 33, 8, 0.15], ['Málaga', 27, 14, 0.2], ['Valencia', 26, 12, 0.25], ['Bilbao', 16, 12, 0.6],
    ['Madrid', 24, 10, 0.4], ['Barcelona', 23, 15, 0.35], ['Marbella', 29, 18, 0.15], ['Zaragoza', 24, 17, 0.3],
    ['Tenerife', 25, 20, 0.1], ['Palma', 27, 17, 0.2], ['Lisboa', 24, 16, 0.25], ['Oporto', 19, 14, 0.4],
    ['Buenos Aires', 18, 14, 0.4], ['Milán', 20, 8, 0.6], ['Dubái', 38, 12, 0.5], ['Miami', 31, 14, 0.2],
    ['Santiago', 17, 10, 0.5], ['Doha', 37, 10, 0.6], ['Roma', 26, 10, 0.35], ['París', 18, 12, 0.6]
  ];

  const TIERS = [
    { name: 'Tour Regional', short: 'Regional', event: 'Open', field: { mean: 40, sd: 5 }, prize: 1, pts: 1, at: 0 },
    { name: 'Tour Nacional', short: 'Nacional', event: 'Máster', field: { mean: 52, sd: 5 }, prize: 2.6, pts: 1.7, at: 400 },
    { name: 'Pro Tour', short: 'Pro', event: 'Gran Premio', field: { mean: 65, sd: 4.5 }, prize: 6, pts: 2.8, at: 1500 },
    { name: 'Major', short: 'Major', event: 'Major', field: { mean: 77, sd: 4 }, prize: 14, pts: 4.5, at: 3500 }
  ];
  function tierForPoints(pts) { let t = 0; TIERS.forEach((x, i) => { if (pts >= x.at) t = i; }); return t; }

  const NEUTRAL = { speed: 0.5, bounce: 0.5, indoor: true, temp: 22, wind: 0, ball: 'media' };
  function speedLabel(s) { return s < 0.36 ? 'Lenta' : s < 0.64 ? 'Media' : 'Rápida'; }
  function bounceLabel(b) { return b < 0.4 ? 'Rebote bajo' : b < 0.65 ? 'Rebote medio' : 'Cristal vivo'; }

  function makeTournament(rng, tier, usedCities) {
    let city, tries = 0;
    do { city = rng.pick(CITIES); } while (usedCities && usedCities.includes(city[0]) && tries++ < 20);
    const indoor = tier === 3 ? rng.chance(0.6) : rng.chance(city[3]);
    const ball = rng.pick(['nueva', 'nueva', 'usada']);
    const baseSpeed = indoor ? 0.45 + rng() * 0.4 : 0.2 + rng() * 0.65;
    const speed = clamp(baseSpeed + (ball === 'nueva' ? 0.06 : -0.07), 0.08, 0.95);
    const court = {
      indoor,
      speed: Math.round(speed * 100) / 100,
      bounce: Math.round((0.22 + rng() * 0.66) * 100) / 100,
      temp: indoor ? rng.int(20, 23) : Math.round(city[1] + rng.gauss() * 3.2),
      wind: indoor ? 0 : Math.max(0, Math.round(city[2] + rng.gauss() * 6)),
      ball
    };
    const T = TIERS[tier];
    return { id: uid(rng, 't'), tier, city: city[0], name: T.event + ' de ' + city[0], court, fee: Math.round(120 * T.prize / 10) * 10 };
  }

  function courtDeltas(c) {
    const sp = c.speed - 0.5, bo = c.bounce - 0.5;
    const wind = c.indoor ? 0 : clamp(c.wind / 30, 0, 1.2);
    const heat = c.indoor ? 0 : clamp((c.temp - 22) / 12, -1, 1.5);
    return {
      remate: 24 * sp + 8 * bo, vibora: 16 * sp, bandeja: 6 * sp - 10 * wind, volea: 16 * sp,
      saque: 12 * sp - 6 * wind, resto: -8 * sp, globo: -10 * sp - 14 * wind + 4 * bo,
      defensa: -18 * sp + 16 * bo, fisico: -12 * Math.max(0, heat), mente: 0
    };
  }
  function courtFatigue(c) {
    const heat = c.indoor ? 0 : clamp((c.temp - 22) / 12, -1, 1.5);
    return clamp(1 + 0.35 * Math.max(0, heat) + 0.25 * (0.5 - c.speed) - (c.indoor ? 0.05 : 0), 0.75, 1.6);
  }
  function traitMods(p, c) {
    const out = {};
    p.traits.forEach((id) => {
      const t = TRAITS[id]; const m = t && t.mods ? t.mods(c) : null;
      if (m) for (const k in m) out[k] = (out[k] || 0) + m[k];
    });
    return out;
  }
  function traitFatigue(p, c) {
    let f = 1;
    p.traits.forEach((id) => { const t = TRAITS[id]; if (!t) return; if (t.fatBase) f *= t.fatBase; if (t.fat) f *= t.fat(c); });
    return f;
  }
  function traitClutch(p) { return p.traits.reduce((s, id) => s + ((TRAITS[id] && TRAITS[id].clutch) || 0), 0); }
  function traitInjury(p) { return p.traits.reduce((s, id) => s * ((TRAITS[id] && TRAITS[id].injury) || 1), 1); }

  const fatigueFactor = (f) => 1 - 0.28 * Math.pow(clamp(f, 0, 100) / 100, 1.2);

  function effStats(p, c, fatigue) {
    const cd = courtDeltas(c), tm = traitMods(p, c);
    const ff = fatigueFactor(fatigue == null ? p.fatigue : fatigue);
    const out = {};
    STATS.forEach((s) => { out[s] = clamp((p.stats[s] * (1 + cd[s] / 55) + (tm[s] || 0)) * (s === 'mente' ? 1 : ff), 5, 99); });
    return out;
  }
  function playerFit(p, c) { return avg(STATS.map((s) => effStats(p, c, 0)[s])) - avg(STATS.map((s) => effStats(p, NEUTRAL, 0)[s])); }

  /* Valor de una pareja (para cuadros y comparaciones) */
  function pairRating(pl) {
    const side = pl[0].side !== pl[1].side ? 1.5 : -2;
    return avg(pl.map(overallF)) + side;
  }

  /* ============================================================
     PARTIDO PUNTO A PUNTO
     ============================================================ */

  /* Instrucciones del banquillo. Cada una tiene ventajas y riesgos. */
  const INSTR = {
    globo: { name: 'Globos', levels: ['Menos', 'Normal', 'Más'], desc: ['Juego más plano. Los rivales se quedan cómodos en la red.', 'Equilibrio entre globo y bola baja.', 'Mandar a los rivales al fondo para ganar la red. Si el globo no es bueno, se queda corto y lo rematan.'] },
    remate: { name: 'Remates', levels: ['Solo los claros', 'Normal', 'Buscar el por 3'], desc: ['Más bandejas de seguridad. Pocos ganadores, pocos fallos.', 'Remata cuando la bola lo pide.', 'Rematar más a menudo para cerrar puntos. Con poco remate, muchos fallos, y cansa.'] },
    volea: { name: 'Voleas', levels: ['Asegurar', 'Normal', 'Apretar'], desc: ['Voleas al centro y profundas. Casi sin errores, pero sin hacer daño.', 'Volea con criterio.', 'Voleas a los ángulos y fuerte. Más ganadores; con mala volea, más bolas fuera.'] },
    saque: { name: 'Saque', levels: ['Seguro', 'Normal', 'Arriesgar'], desc: ['Casi sin dobles faltas, pero el resto llega cómodo.', 'Saque con colocación.', 'Saque fuerte y a las esquinas. Más saques ganadores y más dobles faltas.'] },
    ritmo: { name: 'Intensidad', levels: ['Guardar fuerzas', 'Normal', 'A tope'], desc: ['Se cansan menos, pero presionan menos.', 'Ritmo de partido.', 'Más presión en cada bola. Se cansan bastante más y fallan algo más.'] }
  };
  const INSTR_IDS = Object.keys(INSTR);
  const TALKS = {
    motivar: { name: 'Motivar', desc: 'Sube la confianza de los dos. Útil si vienen de perder juegos.' },
    calmar: { name: 'Calmar', desc: 'Menos errores no forzados en los dos próximos juegos.' },
    recuperar: { name: 'Hidratar y recuperar', desc: 'Bajan algo el cansancio. Útil con calor o partido largo.' }
  };
  const defaultInst = () => ({ globo: 0, remate: 0, volea: 0, saque: 0, ritmo: 0, target: -1 });

  // probabilidades base [ganador, error] a nivel 60 contra 60
  const BASE = {
    resto: [0.03, 0.075], volea: [0.09, 0.055], bandeja: [0.035, 0.045], vibora: [0.12, 0.09],
    remate: [0.28, 0.12], globo: [0.02, 0.07], chiquita: [0.04, 0.07], defensa: [0.03, 0.06], salida: [0.07, 0.075]
  };
  const SHOT_STAT = { resto: 'resto', volea: 'volea', bandeja: 'bandeja', vibora: 'vibora', remate: 'remate', globo: 'globo', chiquita: 'defensa', defensa: 'defensa', salida: 'defensa', saque: 'saque' };
  const SHOT_LABEL = { saque: 'saque', resto: 'resto', volea: 'volea', bandeja: 'bandeja', vibora: 'víbora', remate: 'remate', globo: 'globo', chiquita: 'chiquita', defensa: 'bajada', salida: 'salida de pared' };
  // qué estadística del rival defiende cada golpe
  const DEF_STAT = { resto: 'volea', volea: 'defensa', bandeja: 'defensa', vibora: 'defensa', remate: 'defensa', globo: 'remate', chiquita: 'volea', defensa: 'volea', salida: 'volea' };
  let SENS_W = 48, SENS_E = 48, SENS_D = 56, SENS_P = 90, FORM = 5; // cuánto pesa cada punto de nivel
  const FAT_SHOT = { saque: 0.065, resto: 0.065, volea: 0.06, bandeja: 0.08, vibora: 0.1, remate: 0.13, globo: 0.065, chiquita: 0.06, defensa: 0.08, salida: 0.09 };

  /* team: { name, players:[p,p], inst, isUser } */
  function createMatch(A, B, court, rng, o) {
    o = o || {};
    const live = [A, B].map((T) => T.players.map((p, i) => {
      const mate = T.players[1 - i];
      let conf = clamp(((p.morale != null ? p.morale : 70) - 65) / 8, -3, 3);
      if (mate && mate.persona === 'lider') conf += 1;
      if (p.persona === 'competidor' && (o.round || 0) >= 2) conf += 2;
      return { fat: p.fatigue, conf, rhythm: 0, weakErr: 0, st: { shots: 0, winners: 0, errors: 0, byType: {} } };
    }));
    const m = {
      teams: [A, B], court, rng, live,
      sets: [], games: [0, 0], pts: [0, 0], tb: null, // tb: null | 'tb' | 'super'
      serveTeam: rng() < 0.5 ? 0 : 1, nextIdx: [0, 0], curServer: null, tbPoints: 0,
      flip: false, pause: null, done: false, winner: null,
      calm: [0, 0], points: 0, history: [], fast: !!o.fast, revealed: [[false, false], [false, false]], snaps: [],
      form: [rng.gauss() * FORM, rng.gauss() * FORM],
      golden: o.golden !== false
    };
    m.curServer = [m.serveTeam, m.nextIdx[m.serveTeam]];
    return m;
  }

  function effQ(m, team, idx, stat) {
    const p = m.teams[team].players[idx], L = m.live[team][idx];
    const e = effStats(p, m.court, L.fat);
    return e[stat] + L.conf + L.rhythm + m.form[team];
  }
  function isKeyPoint(m) {
    if (m.tb) return Math.max(m.pts[0], m.pts[1]) >= (m.tb === 'super' ? 8 : 5);
    const [a, b] = m.pts;
    if (a === 3 && b === 3) return true; // punto de oro
    const st = m.serveTeam, rt = 1 - st;
    if (m.pts[rt] === 3) return true;  // bola de break
    const g = m.games;
    if ((g[0] >= 5 || g[1] >= 5) && (a === 3 || b === 3)) return true; // bolas de set
    return false;
  }
  function clutchMod(m, team, idx) {
    if (!m.key) return 0;
    const p = m.teams[team].players[idx];
    return (effStats(p, m.court, 0).mente - 60) * 0.18 + traitClutch(p);
  }

  function shotOdds(m, team, idx, type, pressure, incoming) {
    const T = m.teams[team], ins = T.inst || defaultInst();
    const stat = SHOT_STAT[type];
    const q = effQ(m, team, idx, stat) + clutchMod(m, team, idx);
    const opp = 1 - team;
    const dq = avg([0, 1].map((i) => effQ(m, opp, i, DEF_STAT[type] || 'defensa')));
    let [w, e] = BASE[type];
    w *= Math.exp((q - 60) / SENS_W) * Math.exp(-(dq - 60) / SENS_D);
    e *= Math.exp(-(q - 60) / SENS_E);
    const overhead = type === 'remate' || type === 'vibora' || type === 'bandeja';
    if (pressure > 0) { e *= 1 + (overhead ? 1.2 : 0.9) * pressure; w *= 1 - (overhead ? 0.6 : 0.35) * pressure; }
    else if (pressure < 0) { e *= 1 + 0.6 * pressure; w *= 1 - 1.2 * pressure; }
    // instrucciones: nada sale gratis
    const lack = (lvl) => Math.max(0, lvl - q);
    if (type === 'volea') {
      if (ins.volea > 0) { w *= 1.55; e *= 1.25 + lack(68) / 22; }
      if (ins.volea < 0) { w *= 0.6; e *= 0.72; }
    }
    if (type === 'remate') {
      if (ins.remate > 0) { w *= 1.35; e *= 1.2 + lack(66) / 18; }
      if (ins.remate < 0) { w *= 0.92; e *= 0.82; }
    }
    if (type === 'vibora' && ins.remate > 0) { e *= 1.08; }
    if (type === 'globo') {
      if (ins.globo > 0) { e *= 1 + lack(62) / 22; }
    }
    if (ins.ritmo > 0) { w *= 1.16; e *= 1.03; }
    if (ins.ritmo < 0) { w *= 0.88; e *= 0.94; }
    if (m.calm[team] > 0) e *= 0.85;
    let weak = false;
    const wk = WEAKNESSES[m.teams[team].players[idx].weak];
    if (wk && (!wk.types || wk.types.includes(type)) && (!wk.cond || wk.cond({ incoming, oppRitmo: (m.teams[1 - team].inst || defaultInst()).ritmo }))) { e *= wk.mult; w *= 0.8; weak = true; }
    // si el rival ataca justo su punto débil, juega incómodo y falla más en todo
    if (wk && (m.teams[1 - team].inst || defaultInst())[wk.counter[0]] === wk.counter[1]) { e *= 1.15; w *= 0.92; if (!weak && m.rng() < 0.5) weak = true; }
    if (m.key) { const nerves = clutchMod(m, team, idx); e *= Math.exp(-nerves / 20); }
    w = clamp(w, 0.003, 0.7); e = clamp(e, 0.004, 0.6);
    if (w + e > 0.9) { const k = 0.9 / (w + e); w *= k; e *= k; }
    return { w, e, q, dq, weak };
  }

  function fatRate(m, team, idx) {
    const p = m.teams[team].players[idx];
    const ins = m.teams[team].inst || defaultInst();
    const fis = effStats(p, m.court, 0).fisico;
    return (1.3 - fis / 150) * courtFatigue(m.court) * traitFatigue(p, m.court) * (ins.ritmo > 0 ? 1.4 : ins.ritmo < 0 ? 0.72 : 1) * (p.staff && p.staff.nutri ? 0.78 : 1);
  }
  function addFat(m, team, idx, amount) {
    const L = m.live[team][idx];
    L.fat = clamp(L.fat + amount * fatRate(m, team, idx), 0, 100);
  }

  function pickHitter(m, team) {
    // el rival puede cargar el juego sobre uno de nosotros
    const opp = m.teams[1 - team].inst || defaultInst();
    if (opp.target === 0 || opp.target === 1) return m.rng() < 0.72 ? opp.target : 1 - opp.target;
    return m.rng() < 0.5 ? 0 : 1;
  }

  function stat(m, team, idx, type, kind) {
    const L = m.live[team][idx].st;
    const b = L.byType[type] || (L.byType[type] = { n: 0, w: 0, e: 0 });
    b.n++; L.shots++;
    if (kind === 'winner') { b.w++; L.winners++; }
    if (kind === 'error') { b.e++; L.errors++; }
  }
  function confDelta(m, team, idx, d) {
    const L = m.live[team][idx];
    const per = m.teams[team].players[idx].persona;
    if (d < 0 && per === 'tranquilo') d *= 0.5;
    if (d < 0 && per === 'temperamental') d *= 1.4;
    L.conf = clamp(L.conf + d, -6, 6);
  }

  /* Juega un punto. Devuelve el guion del punto para el 3D y el texto. */
  function playPoint(m) {
    if (m.done || m.pause) return null;
    const rng = m.rng;
    m.key = isKeyPoint(m);
    const st = m.curServer[0], si = m.curServer[1];
    const rt = 1 - st;
    const ptsSum = m.tb ? m.tbPoints : m.pts[0] + m.pts[1];
    // resta el de drive en los puntos pares y el de revés en los impares
    const rp = m.teams[rt].players;
    let ri = (ptsSum % 2 === 0) ? (rp[0].side === 'drive' ? 0 : rp[1].side === 'drive' ? 1 : 0) : (rp[0].side === 'reves' ? 0 : rp[1].side === 'reves' ? 1 : 1);
    if (rp[0].side === rp[1].side) ri = ptsSum % 2;
    const shots = [];
    const mode = [null, null];
    mode[st] = 'red'; mode[rt] = 'fondo';
    let winner = null, endText = '';
    const ins = m.teams[st].inst || defaultInst();

    // saque: primero y segundo
    const sq = effQ(m, st, si, 'saque') + clutchMod(m, st, si);
    const rq = effQ(m, rt, ri, 'resto');
    // quien saca sube a la red y tiene ventaja; un buen saque la aumenta
    let srvPressure = 0.3 + (sq - rq) / 70;
    for (let n = 1; n <= 2 && winner == null; n++) {
      let ace = (n === 1 ? 0.035 : 0.01) * Math.exp((sq - 60) / 20) * Math.exp(-(rq - 60) / 26);
      let fault = (n === 1 ? 0.095 : 0.016) * Math.exp(-(sq - 60) / 30);
      if (ins.saque > 0) { ace *= n === 1 ? 2.2 : 1.6; fault *= n === 1 ? 2.0 : 1.7; srvPressure += 0.15; }
      if (ins.saque < 0) { ace *= 0.6; fault *= n === 1 ? 0.6 : 0.7; srvPressure -= 0.15; }
      if (m.key) fault *= Math.exp(-clutchMod(m, st, si) / 18);
      addFat(m, st, si, FAT_SHOT.saque);
      const r = rng();
      if (r < fault) {
        shots.push({ t: st, i: si, type: 'saque', res: 'falta', n, mode: mode.slice() });
        stat(m, st, si, 'saque', n === 2 ? 'error' : null);
        if (n === 2) { winner = rt; endText = 'Doble falta de ' + m.teams[st].players[si].last; confDelta(m, st, si, -0.8); }
        continue;
      }
      if (r < fault + ace) {
        shots.push({ t: st, i: si, type: 'saque', res: 'winner', n, mode: mode.slice() });
        stat(m, st, si, 'saque', 'winner');
        winner = st; endText = 'Saque directo de ' + m.teams[st].players[si].last; confDelta(m, st, si, 0.6);
        break;
      }
      shots.push({ t: st, i: si, type: 'saque', res: 'ok', n, mode: mode.slice() });
      stat(m, st, si, 'saque', null);
      if (n === 2) srvPressure -= 0.25;
      break;
    }

    // peloteo
    if (winner == null) {
      let team = rt, idx = ri, incoming = 'saque', pressure = clamp(srvPressure, -0.4, 0.9);
      let lobQ = 0;
      for (let k = 0; k < 30 && winner == null; k++) {
        const myMode = mode[team], oppMode = mode[1 - team];
        const ti = m.teams[team].inst || defaultInst();
        let type, retreat = false;
        if (incoming === 'saque') {
          type = 'resto';
        } else if (incoming === 'globo' && myMode === 'red') {
          // globo contra mi pareja en la red: ¿se retrasa o ataca por arriba?
          const retreatP = clamp(0.14 + (lobQ - 58) / 40, 0.04, 0.7);
          if (rng() < retreatP) {
            retreat = true; mode[team] = 'fondo'; mode[1 - team] = 'red';
            type = rng() < 0.7 ? 'salida' : 'globo';
          } else {
            const wts = { bandeja: 0.55, vibora: 0.3, remate: 0.15 };
            if (ti.remate > 0) { wts.remate = 0.38; wts.vibora = 0.3; wts.bandeja = 0.32; }
            if (ti.remate < 0) { wts.remate = 0.05; wts.vibora = 0.25; wts.bandeja = 0.7; }
            if (pressure < -0.1) wts.remate += 0.2; // globo corto: invita al remate
            type = rng.weighted(wts);
          }
        } else if (myMode === 'red') {
          // con las dos parejas en la red, a veces se rompe el intercambio con un globo
          type = oppMode === 'red' && rng() < 0.3 + 0.08 * ti.globo ? 'globo' : 'volea';
        } else {
          // desde el fondo
          const hard = incoming === 'remate' || incoming === 'vibora';
          const wts = { globo: 0.42 + 0.3 * ti.globo, defensa: 0.36 - 0.1 * ti.globo, chiquita: oppMode === 'red' ? 0.22 : 0.04 };
          type = rng.weighted(wts);
          if (type === 'defensa' && (hard || rng() < 0.3)) type = 'salida';
        }
        const odds = shotOdds(m, team, idx, type, pressure, incoming);
        addFat(m, team, idx, FAT_SHOT[type]);
        if ((type === 'remate' || type === 'vibora') && ti.remate > 0) addFat(m, team, idx, 0.03);
        // ritmo del jugador al que cargan el juego
        const oppIns = m.teams[1 - team].inst || defaultInst();
        if (oppIns.target === idx) m.live[team][idx].rhythm = Math.min(4, m.live[team][idx].rhythm + 0.06);
        const r = rng();
        const shooter = m.teams[team].players[idx];
        if (r < odds.e) {
          const errKind = type === 'globo' || type === 'remate' || type === 'vibora' ? (rng() < 0.55 ? 'fuera' : 'red') : (rng() < 0.5 ? 'red' : 'fuera');
          shots.push({ t: team, i: idx, type, res: 'error', err: errKind, mode: mode.slice(), retreat });
          stat(m, team, idx, type, 'error');
          if (odds.weak) m.live[team][idx].weakErr++;
          winner = 1 - team;
          endText = 'Error de ' + SHOT_LABEL[type] + ' de ' + shooter.last + (errKind === 'red' ? ' (a la red)' : ' (fuera)');
          confDelta(m, team, idx, m.key ? -0.9 : -0.5);
          break;
        }
        if (r < odds.e + odds.w) {
          let por3 = false;
          if (type === 'remate' && rng() < 0.35 + (m.court.bounce - 0.5)) por3 = true;
          shots.push({ t: team, i: idx, type, res: 'winner', por3, mode: mode.slice(), retreat });
          stat(m, team, idx, type, 'winner');
          winner = team;
          endText = (por3 ? 'Remate por 3 de ' : 'Ganador de ' + SHOT_LABEL[type] + ' de ') + shooter.last;
          confDelta(m, team, idx, 0.6);
          break;
        }
        stat(m, team, idx, type, null);
        // la bola sigue: calidad del golpe
        let out = clamp(0.25 + (odds.q - odds.dq) / SENS_P, -0.4, 0.95);
        if (type === 'remate') out += 0.3;
        if (type === 'vibora') out += 0.18;
        if (type === 'volea') out += ti.volea > 0 ? 0.2 : 0.08;
        if (type === 'chiquita') out += 0.2;
        if (type === 'globo') { lobQ = odds.q + (ti.globo > 0 ? (odds.q >= 60 ? 14 : 4) : 0); out = odds.q < 56 && rng() < (ti.globo > 0 ? 0.6 : 0.45) ? -0.35 : clamp((lobQ - 55) / 30, -0.3, 0.7); }
        if (ti.ritmo > 0) out += 0.08;
        if (type === 'bandeja') out -= 0.05;
        // posiciones después del golpe
        // el globo hace correr hacia atrás a los de la red
        if (type === 'globo') [0, 1].forEach((i) => addFat(m, 1 - team, i, 0.05));
        // tras el globo suben a la red, sobre todo si saben volear
        if (type === 'globo' && mode[team] === 'fondo' && rng() < (avg([0, 1].map((i) => effQ(m, team, i, 'volea'))) >= 56 ? 0.8 : 0.4)) mode[team] = 'red';
        if (type === 'chiquita' && rng() < 0.6) mode[team] = 'red';
        if (type === 'resto' && rng() < 0.2) mode[team] = 'red';
        if ((type === 'defensa' || type === 'salida') && mode[1 - team] === 'fondo' && rng() < 0.5) mode[team] = 'red';
        shots.push({ t: team, i: idx, type, res: 'ok', mode: mode.slice(), retreat });
        incoming = type === 'resto' && rng() < 0.3 + 0.12 * ti.globo ? 'globo' : type;
        if (incoming === 'globo' && type === 'resto') lobQ = odds.q;
        pressure = out;
        team = 1 - team;
        idx = pickHitter(m, team);
      }
      if (winner == null) { // peloteo eterno: quien golpea acaba fallando
        const type = mode[team] === 'red' ? 'volea' : 'defensa';
        shots.push({ t: team, i: idx, type, res: 'error', err: 'red', mode: mode.slice() });
        stat(m, team, idx, type, 'error');
        winner = 1 - team; endText = 'Error de ' + SHOT_LABEL[type] + ' de ' + m.teams[team].players[idx].last + ' tras un peloteo larguísimo';
      }

    }
    // cansancio de fondo por punto
    [0, 1].forEach((t) => [0, 1].forEach((i) => addFat(m, t, i, 0.025)));
    const rec = { n: m.points, server: [st, si], receiver: [rt, ri], even: ptsSum % 2 === 0, shots, winner, text: endText, key: m.key, flip: m.flip };
    m.points++;
    scorePoint(m, winner, rec);
    m.history.push({ w: winner, t: endText });
    return rec;
  }

  /* Marcador: punto de oro, tie-break a 7, súper tie-break a 10, a dos sets.
     Pausas oficiales: cambio de lado en juegos impares; descanso de 90 s salvo
     tras el primer juego del set; 120 s entre sets. En tie-break se cambia
     de lado cada 6 puntos, sin descanso. */
  function scorePoint(m, w, rec) {
    rec.events = [];
    if (m.tb) {
      m.pts[w]++; m.tbPoints++;
      const target = m.tb === 'super' ? 10 : 7;
      if (m.pts[w] >= target && m.pts[w] - m.pts[1 - w] >= 2) {
        if (m.tb === 'super') {
          m.sets.push([m.pts[0], m.pts[1]]); m.sets[m.sets.length - 1].super = true;
          return finishMatch(m, w, rec);
        }
        m.games[w]++;
        return endSet(m, w, rec);
      }
      // saque en tie-break: uno el primero, luego de dos en dos
      if (m.tbPoints % 2 === 1) advanceServer(m);
      if (m.tbPoints % 6 === 0) { m.flip = !m.flip; rec.events.push('cambio'); }
      return;
    }
    m.pts[w]++;
    if (m.pts[w] >= 4) { // con punto de oro el primero en llegar a 4 gana el juego
      m.pts = [0, 0]; m.games[w]++;
      rec.events.push('juego');
      [0, 1].forEach((t) => {
        if (m.calm[t] > 0) m.calm[t]--;
        m.live[t].forEach((L) => { L.conf *= 0.9; });
      });
      const [a, b] = m.games;
      if ((a >= 6 || b >= 6) && Math.abs(a - b) >= 2) return endSet(m, a > b ? 0 : 1, rec);
      if (a === 7 || b === 7) return endSet(m, a > b ? 0 : 1, rec);
      advanceServer(m);
      if (a === 6 && b === 6) { m.tb = 'tb'; m.tbPoints = 0; rec.events.push('tiebreak'); }
      const total = a + b;
      if (total % 2 === 1) {
        m.flip = !m.flip;
        if (total === 1) rec.events.push('cambio');
        else { m.pause = { kind: 'cambio', secs: 90 }; rec.events.push('descanso'); }
      }
    }
  }
  function advanceServer(m) {
    m.nextIdx[m.serveTeam] = 1 - m.nextIdx[m.serveTeam];
    m.serveTeam = 1 - m.serveTeam;
    m.curServer = [m.serveTeam, m.nextIdx[m.serveTeam]];
  }
  function endSet(m, w, rec) {
    m.sets.push([m.games[0], m.games[1]]);
    rec.events.push('set');
    const won = [0, 0];
    m.sets.forEach((s) => { won[s[0] > s[1] ? 0 : 1]++; });
    if (won[w] === 2) return finishMatch(m, w, rec);
    m.games = [0, 0]; m.pts = [0, 0];
    const total = m.sets[m.sets.length - 1][0] + m.sets[m.sets.length - 1][1];
    if (total % 2 === 1) m.flip = !m.flip;
    m.tb = null; m.tbPoints = 0;
    advanceServer(m);
    if (won[0] === 1 && won[1] === 1) { m.tb = 'super'; rec.events.push('supertb'); }
    m.pause = { kind: 'set', secs: 120 };
    rec.events.push('descanso');
  }
  function finishMatch(m, w, rec) {
    m.done = true; m.winner = w; m.pause = null;
    rec.events.push('partido');
  }

  /* El banquillo da indicaciones en las pausas */
  function snapshot(m) {
    return { games: m.sets.reduce((a, s) => [a[0] + s[0], a[1] + s[1]], m.games.slice()), live: m.live.map((tl) => tl.map((L) => JSON.parse(JSON.stringify(L.st)))), inst: m.teams.map((T) => Object.assign({}, T.inst || defaultInst())) };
  }
  /* Qué ha pasado desde el último descanso: juegos y golpes ligados a cada instrucción */
  const INSTR_TYPES = { globo: ['globo'], remate: ['remate', 'vibora', 'bandeja'], volea: ['volea'], saque: ['saque'], ritmo: null };
  function sinceLast(m, team) {
    const prev = m.snaps[m.snaps.length - 1];
    if (!prev) return null;
    const now = snapshot(m);
    const tot = (live, types) => live[team].reduce((a, st) => {
      Object.keys(st.byType).forEach((k) => { if (!types || types.includes(k)) { a.w += st.byType[k].w; a.e += st.byType[k].e; } });
      return a;
    }, { w: 0, e: 0 });
    const delta = (types) => { const a = tot(now.live, types), b = tot(prev.live, types); return { w: a.w - b.w, e: a.e - b.e }; };
    const changed = INSTR_IDS.filter((k) => prev.inst[team][k] !== (m.snaps.length > 1 ? m.snaps[m.snaps.length - 2].inst[team][k] : 0));
    return {
      games: [now.games[team] - prev.games[team], now.games[1 - team] - prev.games[1 - team]],
      all: delta(null),
      changed: changed.map((k) => ({ k, level: prev.inst[team][k], d: delta(INSTR_TYPES[k]) }))
    };
  }
  function markSnapshot(m) { m.snaps.push(snapshot(m)); }

  function applyCoaching(m, team, inst, talk) {
    if (inst) m.teams[team].inst = Object.assign(defaultInst(), inst);
    if (talk === 'motivar') m.live[team].forEach((L) => { L.conf = clamp(L.conf + 2.5, -6, 6); });
    if (talk === 'calmar') { m.calm[team] = 2; m.live[team].forEach((L) => { if (L.conf < 0) L.conf *= 0.4; }); }
    if (talk === 'recuperar') m.live[team].forEach((L) => { L.fat = Math.max(0, L.fat - 5); });
  }
  function resume(m) { m.pause = null; }

  /* La máquina también entrena desde el banquillo */
  function aiInstructions(team, oppTeam, court) {
    const pl = team.players, op = oppTeam.players;
    const e = pl.map((p) => effStats(p, court || NEUTRAL, p.fatigue));
    const a = (k) => avg(e.map((x) => x[k]));
    const inst = defaultInst();
    if (a('remate') >= 68) inst.remate = 1; else if (a('remate') < 50) inst.remate = -1;
    if (a('volea') >= 68) inst.volea = 1; else if (a('volea') < 50) inst.volea = -1;
    if (a('globo') >= 66) inst.globo = 1; else if (a('globo') < 48) inst.globo = -1;
    if (a('saque') >= 68) inst.saque = 1; else if (a('saque') < 48) inst.saque = -1;
    const ov = op.map(overallF);
    if (Math.abs(ov[0] - ov[1]) >= 5) inst.target = ov[0] < ov[1] ? 0 : 1;
    return inst;
  }
  function aiAdjust(m, team) {
    const T = m.teams[team], ins = Object.assign(defaultInst(), T.inst);
    const by = (type) => m.live[team].reduce((s, L) => { const b = L.st.byType[type]; if (b) { s.w += b.w; s.e += b.e; } return s; }, { w: 0, e: 0 });
    const v = by('volea'), r = by('remate');
    if (v.e >= v.w + 3 && ins.volea > -1) ins.volea--;
    if (r.e >= r.w + 2 && ins.remate > -1) ins.remate--;
    const fat = avg(m.live[team].map((L) => L.fat));
    if (fat > 62) ins.ritmo = -1;
    let talk = null;
    const losing = m.games[team] < m.games[1 - team] || (m.sets.length && m.sets[m.sets.length - 1][team] < m.sets[m.sets.length - 1][1 - team]);
    if (fat > 55) talk = 'recuperar'; else if (losing) talk = 'motivar'; else talk = 'calmar';
    applyCoaching(m, team, ins, talk);
  }

  /* Consejos del ayudante en el banquillo para el jugador */
  function coachTips(m, team) {
    const tips = [];
    const T = m.teams[team], ins = T.inst || defaultInst();
    T.players.forEach((p, i) => {
      const L = m.live[team][i];
      const b = L.st.byType;
      const v = b.volea || { w: 0, e: 0 }, r = b.remate || { w: 0, e: 0 }, g = b.globo || { w: 0, e: 0 };
      if (v.e >= 3 && v.e > v.w + 1) tips.push(p.last + ' lleva ' + v.e + ' errores de volea' + (ins.volea > 0 ? ': con «Apretar» está arriesgando de más.' : '.'));
      if (r.e >= 2 && r.e > r.w) tips.push(p.last + ' falla remates (' + r.e + '). ' + (ins.remate > 0 ? 'Quizá mejor bajar a «Solo los claros».' : 'Que asegure con bandeja.'));
      if (r.w >= 3 && ins.remate <= 0) tips.push(p.last + ' está acertado arriba (' + r.w + ' remates ganadores). Puede buscar más el por 3.');
      if (g.e >= 3) tips.push(p.last + ' se queda corto con el globo: ' + g.e + ' fallos.');
      if (L.st.errors >= 5 && L.st.winners <= 1) tips.push(p.last + ' lleva ' + L.st.errors + ' errores y ' + L.st.winners + ' ganadores. Una charla para calmarle o un plan más seguro le ayudaría.');
      if (L.fat >= 65) tips.push(p.last + ' está muy cansado (' + Math.round(L.fat) + '%).');
      if (L.conf <= -3) tips.push(p.last + ' está tocado de confianza.');
    });
    const opp = m.teams[1 - team];
    opp.players.forEach((p, i) => {
      const L = m.live[1 - team][i];
      const wk = WEAKNESSES[p.weak];
      if (wk && !m.revealed[1 - team][i] && L.weakErr >= 2) {
        m.revealed[1 - team][i] = true;
        tips.unshift('Descubierto: ' + p.last + ' ' + wk.name.charAt(0).toLowerCase() + wk.name.slice(1) + '. Prueba «' + wk.hint + '».');
      }
      if (L.st.errors >= 6 && L.st.errors > L.st.winners * 2 && ins.target !== i) tips.push('El rival ' + p.last + ' está fallando mucho (' + L.st.errors + '). Podemos cargarle el juego.');
      if (ins.target === i && L.rhythm >= 3) tips.push(p.last + ' ha cogido ritmo de tanto recibir. Quizá toca repartir.');
    });
    if (!tips.length) tips.push('Todo en orden. Si el plan funciona, no lo toques.');
    return tips.slice(0, 4);
  }

  /* Partido completo sin mirar (cuadros de la máquina o «simular») */
  function simulateMatch(A, B, court, rng, o) {
    const m = createMatch(A, B, court, rng, Object.assign({ fast: true }, o));
    [0, 1].forEach((t) => { if (!m.teams[t].inst) m.teams[t].inst = aiInstructions(m.teams[t], m.teams[1 - t], court); });
    let guard = 0;
    while (!m.done && guard++ < 600) {
      playPoint(m);
      if (m.pause) {
        [0, 1].forEach((t) => { if (!m.teams[t].isUser || (o && o.autoCoachUser)) aiAdjust(m, t); });
        resume(m);
      }
    }
    return m;
  }

  function scoreLine(m) {
    return m.sets.map((s) => s[0] + '-' + s[1]).join(' ');
  }

  /* Tras el partido: cansancio y posibles lesiones */
  const INJURIES = [
    ['Sobrecarga en el gemelo', 1, 2], ['Molestias en el codo', 1, 3], ['Esguince de tobillo', 2, 4],
    ['Rotura fibrilar', 3, 5], ['Lumbalgia', 1, 3], ['Tendinitis en el hombro', 2, 4]
  ];
  function injuryRisk(p, fatigue, load) {
    const f = clamp(fatigue, 0, 100);
    let r = 0.004 + 0.035 * Math.pow(Math.max(0, f - 45) / 55, 2);
    if (load === 'intensa') r += 0.02;
    r *= traitInjury(p);
    if (p.staff && p.staff.trainer) r *= 0.65;
    if (p.staff && p.staff.nutri) r *= 0.75;
    if (p.age > 31) r *= 1 + (p.age - 31) * 0.12;
    return r;
  }
  function rollInjury(p, rng, risk) {
    if (p.injury || rng() >= risk) return null;
    const inj = rng.pick(INJURIES);
    p.injury = { name: inj[0], weeks: rng.int(inj[1], inj[2]) };
    return p.injury;
  }
  function applyMatchToPlayers(m, rng) {
    const injured = [];
    [0, 1].forEach((t) => m.teams[t].players.forEach((p, i) => {
      p.fatigue = clamp(m.live[t][i].fat, 0, 100);
      p.matches = (p.matches || 0) + 1;
      if (t === m.winner) p.wins = (p.wins || 0) + 1;
      const inj = rollInjury(p, rng, injuryRisk(p, p.fatigue) * 0.8);
      if (inj) injured.push({ p, inj });
    }));
    return injured;
  }

  /* ============================================================
     TORNEOS
     ============================================================ */
  const ROUND_NAMES = ['Octavos', 'Cuartos', 'Semifinales', 'Final'];
  const EXIT_LABEL = ['Octavos', 'Cuartos', 'Semifinales', 'Subcampeones', 'Campeones'];
  const PRIZE_BASE = [150, 400, 900, 2000, 4000];
  const POINTS_BASE = [10, 25, 50, 90, 150];
  function reward(tier, exitRound) {
    return {
      prize: Math.round(PRIZE_BASE[exitRound] * TIERS[tier].prize / 10) * 10,
      points: Math.round(POINTS_BASE[exitRound] * TIERS[tier].pts)
    };
  }

  function makeAIPair(rng, tier, idx) {
    const f = TIERS[tier].field;
    const base = f.mean + rng.gauss() * f.sd;
    const combos = [['pegador', 'muro'], ['redero', 'muro'], ['pegador', 'tactico'], ['fisico', 'redero'], ['completo', 'pegador'], ['tactico', 'muro'], ['completo', 'completo']];
    const archs = rng.pick(combos);
    const sides = rng.chance(0.85) ? (rng.chance(0.5) ? ['drive', 'reves'] : ['reves', 'drive']) : ['drive', 'drive'];
    const players = [0, 1].map((i) => makePlayer(rng, { arch: archs[i], side: sides[i], ovr: clamp(base + rng.gauss() * 2.5, 25, 92), fatigue: rng.int(0, 12), traitChance: 0.4 }));
    return { id: 'ai' + idx, isUser: false, players, name: players[0].last + ' / ' + players[1].last, inst: null };
  }

  /* userPairs: [{ id, pids, players, name }]. Se reparten en cuartos distintos. */
  function makeDraw(rng, tier, userPairs, rival) {
    const size = 16;
    const slots = new Array(size).fill(null);
    const places = [0, 8, 4, 12];
    userPairs.forEach((u, i) => { slots[places[i]] = Object.assign({ isUser: true }, u); });
    if (rival) slots[15] = rival;
    let k = 0;
    for (let i = 0; i < size; i++) if (!slots[i]) slots[i] = makeAIPair(rng, tier, k++);
    const byId = {};
    slots.forEach((p) => { byId[p.id] = p; });
    const first = [];
    for (let i = 0; i < size; i += 2) first.push({ a: slots[i].id, b: slots[i + 1].id, res: null });
    return { size, pairs: byId, rounds: [first], round: 0, done: false, champion: null, exit: {} };
  }

  function matchResultFrom(m) {
    return {
      sets: m.sets.map((s) => [s[0], s[1], !!s.super]), winner: m.winner,
      stats: m.live.map((tl) => tl.map((L) => ({ shots: L.st.shots, winners: L.st.winners, errors: L.st.errors, fat: Math.round(L.fat) }))),
      points: m.points
    };
  }

  /* Cierra un partido del cuadro (jugado en directo o simulado) */
  function recordMatch(draw, mi, m) {
    const match = draw.rounds[draw.round][mi];
    match.res = matchResultFrom(m);
    const win = m.winner === 0 ? match.a : match.b, lose = m.winner === 0 ? match.b : match.a;
    match.winnerId = win;
    draw.exit[lose] = draw.round;
  }
  // Simula todos los partidos pendientes de la ronda que no son del jugador
  function simulatePendingAI(draw, court, rng) {
    draw.rounds[draw.round].forEach((match, mi) => {
      if (match.res) return;
      const A = draw.pairs[match.a], B = draw.pairs[match.b];
      if (A.isUser || B.isUser) return;
      A.inst = null; B.inst = null;
      const m = simulateMatch(A, B, court, rng);
      A.players.forEach((p, i) => { p.fatigue = clamp(m.live[0][i].fat, 0, 100); });
      B.players.forEach((p, i) => { p.fatigue = clamp(m.live[1][i].fat, 0, 100); });
      recordMatch(draw, mi, m);
    });
  }
  function roundComplete(draw) { return draw.rounds[draw.round].every((x) => x.res); }
  function advanceRound(draw) {
    const winners = draw.rounds[draw.round].map((x) => x.winnerId);
    if (winners.length === 1) { draw.done = true; draw.champion = winners[0]; draw.exit[winners[0]] = 4; return; }
    const next = [];
    for (let i = 0; i < winners.length; i += 2) next.push({ a: winners[i], b: winners[i + 1], res: null });
    draw.rounds.push(next); draw.round++;
    // descanso entre rondas: recuperan un poco
    Object.keys(draw.pairs).forEach((id) => (draw.pairs[id].isUser ? [] : draw.pairs[id].players).forEach((p) => { p.fatigue = clamp(p.fatigue - 6 - (p.staff && p.staff.nutri ? 4 : 0), 0, 100); }));
  }

  /* ============================================================
     ENTRENAMIENTO SEMANAL
     ============================================================ */
  const LOADS = {
    descanso: { name: 'Descanso', gain: 0, fat: -22, risk: 0, desc: 'No progresa. Recupera mucho cansancio.' },
    suave: { name: 'Suave', gain: 0.6, fat: 3, risk: 0.3, desc: 'Progreso lento, apenas cansa.' },
    normal: { name: 'Normal', gain: 1, fat: 7, risk: 1, desc: 'Lo habitual.' },
    intensa: { name: 'Intensa', gain: 1.55, fat: 14, risk: 2.2, desc: 'Progresa mucho más, pero cansa y hay más riesgo de lesión.' }
  };
  /* ctx: { pistas (0..5) } */
  function trainWeek(p, ctx, rng) {
    ctx = ctx || {};
    const gains = {};
    if (p.injury) return { gains, injury: null, skipped: true };
    const L = LOADS[p.train.load] || LOADS.normal;
    const ageF = p.age <= 21 ? 1.15 : p.age <= 25 ? 1 : p.age <= 29 ? 0.75 : p.age <= 32 ? 0.45 : 0.25;
    const fatF = p.fatigue > 70 ? 0.5 : p.fatigue > 50 ? 0.8 : 1;
    const trainerF = p.staff && p.staff.trainer ? 1.3 : 1;
    const facF = 1 + 0.08 * (ctx.pistas || 0);
    if (!AREAS[p.train.focus]) p.train.focus = areaOfStat(p.train.focus);
    const area = AREAS[p.train.focus];
    const before = {};
    STATS.forEach((s) => { before[s] = p.stats[s]; });
    let total = area.budget * L.gain * ageF * fatF * trainerF * facF * (0.7 + rng() * 0.6);
    // se reparte en trozos de 0,25 entre los golpes del área, al azar y con más peso donde hay margen
    for (let guard = 0; total > 0.001 && guard < 200; guard++) {
      const open = area.stats.filter((k) => p.ceil[k] - p.stats[k] > 0.01);
      if (!open.length) break;
      const w = {}; open.forEach((k) => { w[k] = Math.min(12, p.ceil[k] - p.stats[k]) + 1; });
      const k = rng.weighted(w);
      const room = p.ceil[k] - p.stats[k];
      const chunk = Math.min(0.25, total);
      p.stats[k] = Math.min(p.ceil[k], p.stats[k] + chunk * clamp(room / 8, 0.35, 1));
      total -= chunk;
    }
    STATS.forEach((s) => { const d = Math.round(p.stats[s]) - Math.round(before[s]); if (d > 0) gains[s] = d; });
    p.lastGains = gains;
    const nutriF = p.staff && p.staff.nutri ? 0.7 : 1;
    p.fatigue = clamp(p.fatigue + (L.fat > 0 ? L.fat * nutriF : L.fat), 0, 100);
    const risk = injuryRisk(p, p.fatigue, p.train.load) * L.risk * 0.6;
    const injury = rollInjury(p, rng, risk);
    return { gains, injury };
  }
  /* ctx: { recup (0..5) } */
  function recoverWeek(p, ctx) {
    ctx = ctx || {};
    const before = p.fatigue;
    const rec = 26 + 4 * (ctx.recup || 0) + (p.staff && p.staff.nutri ? 12 : 0) + (p.stats.fisico - 50) / 8;
    p.fatigue = clamp(p.fatigue - rec, 0, 100);
    if (p.injury) {
      p.injury.weeks -= 1;
      if (p.injury.weeks <= 0) p.injury = null;
    }
    return before - p.fatigue;
  }
  /* Fin de temporada: cumplen años y los veteranos pierden algo de físico */
  function ageUp(p, rng) {
    p.age++;
    if (p.age > 30) {
      const d = (p.age - 30) * 0.8 + rng() * 1.5;
      p.ceil.fisico = Math.max(30, p.ceil.fisico - d);
      p.stats.fisico = Math.min(p.stats.fisico, p.ceil.fisico);
    }
  }

  /* ============================================================
     MERCADO Y PROMESAS
     ============================================================ */
  function makeMarket(rng, avgOvr, count, scout) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const ovr = clamp(avgOvr - 5 + rng.int(0, 14) + (scout || 0) * 1.5, 30, 88);
      out.push(makePlayer(rng, { ovr, age: rng.int(21, 33), traitChance: 0.5 }));
    }
    return out;
  }
  function makeProspects(rng, count, scout) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const age = rng.int(16, 19);
      const talent = clamp(68 + rng.gauss() * 7 + (scout || 0) * 2, 58, 92);
      const ovr = clamp(talent - gapForAge(age) - 2 + rng.gauss() * 3, 26, 60);
      out.push(makePlayer(rng, { ovr, age, talent, traitChance: 0.45 }));
    }
    return out;
  }

  /* Plantilla inicial del modo historia: seis jugadores de barrio */
  function makeStartingSquad(rng) {
    const specs = [
      { arch: 'pegador', ovr: 44, side: 'drive', age: 24 },
      { arch: 'muro', ovr: 43, side: 'reves', age: 27 },
      { arch: 'redero', ovr: 42, side: 'reves', age: 22 },
      { arch: 'tactico', ovr: 42, side: 'drive', age: 29 },
      { arch: 'fisico', ovr: 39, side: 'drive', age: 20 },
      { arch: 'completo', ovr: 36, side: 'reves', age: 18, talent: 74 }
    ];
    const used = [];
    return specs.map((s) => {
      let last; do { last = rng.pick(LAST); } while (used.includes(last));
      used.push(last);
      return makePlayer(rng, Object.assign({ traitChance: 0.5, last }, s));
    });
  }

  /* ============================================================
     MODO HISTORIA: de club modesto a la élite
     ============================================================ */
  const MENTOR = { name: 'Paco Robles', role: 'tu mentor, exentrenador del circuito' };
  const CHAPTERS = [
    {
      id: 'barrio', title: 'Un club de barrio', goal: 'Llega a cuartos de final en un torneo del Tour Regional.',
      intro: ['Así que tú eres el nuevo entrenador. Seis chavales, dos pistas y un bar con buena tortilla: eso es el club.', 'Aquí no ganas por tener a los mejores. Ganas leyendo el partido. En cada descanso puedes bajar al banquillo y cambiar el plan.', 'Si mandas apretar las voleas a alguien que volea mal, verás bolas en la valla. Todo tiene su precio.', 'Y ojo con Roldán y Salvatierra, los del club de La Ribera. Siempre están en los cuadros y nunca nos han tenido respeto.'],
      done: (S) => S.best.some((b) => b.tier === 0 && b.exit >= 1), reward: { money: 2000 }
    },
    {
      id: 'nombre', title: 'Hacerse un nombre', goal: 'Suma 400 puntos de club para entrar en el Tour Nacional.',
      intro: ['Buen comienzo. Ahora hay que sumar. Cada ronda que pasan tus parejas da puntos al club.', 'He hablado con unos ojeadores: desde hoy puedes fichar promesas. Chavales de 16 a 19 años con mucho techo y poco nivel. Ninguno es perfecto: el que tiene una volea de oro no tendrá también el mejor remate.'],
      unlock: 'promesas', done: (S) => S.points >= 400, reward: { money: 4000 }
    },
    {
      id: 'pro', title: 'Profesionalizar el club', goal: 'Llega a semifinales en un torneo del Tour Nacional.',
      intro: ['El Nacional es otra liga. Ya no basta con entrenar a ojo.', 'Puedes contratar un entrenador personal para cada jugador: entrena mejor y se lesiona menos. No es barato, así que elige bien a quién.'],
      unlock: 'trainer', done: (S) => S.best.some((b) => b.tier >= 1 && b.exit >= 2), reward: { money: 6000 }
    },
    {
      id: 'cuerpo', title: 'Cuidar el cuerpo', goal: 'Gana un torneo del Tour Nacional.',
      intro: ['Los partidos se ganan en el tercer día, cuando las piernas pesan.', 'Te presento a una nutricionista. Con ella tus jugadores se cansan menos, recuperan antes y se lesionan menos.'],
      unlock: 'nutri', done: (S) => S.best.some((b) => b.tier >= 1 && b.exit >= 4), reward: { money: 9000 }
    },
    {
      id: 'salto', title: 'El salto', goal: 'Suma 1.500 puntos para entrar en el Pro Tour.',
      intro: ['Campeones del Nacional. Ahora toca el gran salto.', 'En el Pro Tour los rivales leen tus instrucciones. Cargarle el juego a uno funciona... hasta que coge ritmo.'],
      done: (S) => S.points >= 1500, reward: { money: 15000 }
    },
    {
      id: 'mejores', title: 'Entre los mejores', goal: 'Juega una final del Pro Tour.',
      intro: ['Bienvenido al Pro Tour. Pistas centrales, cámaras y público.', 'Una final aquí te abre las puertas de los Major.', 'Roldán y Salvatierra también han subido. Si los encuentras en una final, que no se te escapen.'],
      done: (S) => S.best.some((b) => b.tier >= 2 && b.exit >= 3), reward: { money: 25000 }
    },
    {
      id: 'elite', title: 'La élite', goal: 'Gana un Major (necesitas 3.500 puntos para que te inviten).',
      intro: ['Lo que empezó en un club de barrio está a un paso de lo más alto.', 'Los Major solo invitan a los mejores clubes. Llega a 3.500 puntos y gana uno.'],
      done: (S) => S.best.some((b) => b.tier >= 3 && b.exit >= 4), reward: { money: 60000 }
    }
  ];
  const ENDING = ['Campeones de un Major. Desde un club de barrio.', 'Yo ya no tengo nada que enseñarte. El club es tuyo: sigue jugando, ficha promesas y defiende el título.'];

  return {
    STATS, STAT_LABEL, STAT_HINT, STAT_W, ARCH, ARCH_IDS, TRAITS, TIERS, ROUND_NAMES, EXIT_LABEL, NEUTRAL,
    ELITE, MAX_ELITE, AIR_TRIO, AIR_CAP, BUDGET, INSTR, INSTR_IDS, TALKS, LOADS, SHOT_LABEL, CHAPTERS, MENTOR, ENDING,
    clamp, avg, makeRng,
    overall, overallF, ceiling, ceilingF, valueOf, wageOf, styleOf, bestStats, weakest, makePlayer, suggestFocus, enforceTalent, talentOk,
    makeTournament, courtDeltas, courtFatigue, speedLabel, bounceLabel, tierForPoints, effStats, playerFit, pairRating,
    defaultInst, createMatch, playPoint, applyCoaching, resume, aiInstructions, aiAdjust, coachTips, simulateMatch, scoreLine,
    applyMatchToPlayers, injuryRisk, matchResultFrom,
    reward, makeDraw, makeAIPair, recordMatch, simulatePendingAI, roundComplete, advanceRound,
    setSens: (a, b, c, d, f) => { SENS_W = a; SENS_E = b; SENS_D = c; SENS_P = d; if (f != null) FORM = f; },
    AREAS, AREA_IDS, areaOfStat, WEAKNESSES, WEAK_IDS, PERSONAS, PERSONA_IDS, sinceLast, markSnapshot,
    trainWeek, recoverWeek, ageUp, makeMarket, makeProspects, makeStartingSquad
  };
});
