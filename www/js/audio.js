/* Padel Manager · sonido y vibración
   Todo se sintetiza con Web Audio: no hay archivos de sonido. */
window.PM_AUDIO = (function () {
  'use strict';
  let ctx = null, master = null, sfx = null, amb = null, mus = null, noise = null;
  let crowd = null, crowdGain = null, musicTimer = null, musicOn = false;
  const opt = { sound: true, music: true, haptics: true };

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = 0.8; sfx.connect(master);
    amb = ctx.createGain(); amb.gain.value = 0.6; amb.connect(master);
    mus = ctx.createGain(); mus.gain.value = 0.16; mus.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const ready = () => ctx && opt.sound;

  function noiseHit(t, o) {
    const src = ctx.createBufferSource(); src.buffer = noise;
    src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.value = o.freq; f.Q.value = o.q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack || 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(o.out || sfx);
    src.start(t, Math.random() * 1.5); src.stop(t + o.dur + 0.05);
  }
  function tone(t, o) {
    const osc = ctx.createOscillator(); osc.type = o.wave || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack || 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(o.out || sfx);
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  /* --- efectos de pista --- */
  function hit(power) {
    if (!ready()) return;
    const t = ctx.currentTime, p = Math.max(0.3, Math.min(1, power || 0.6));
    noiseHit(t, { freq: 1500 + p * 900, q: 1.6, dur: 0.05 + p * 0.03, gain: 0.5 * p });
    tone(t, { f0: 950 + p * 300, f1: 260, dur: 0.06, gain: 0.35 * p, wave: 'triangle' });
  }
  function bounce(power) {
    if (!ready()) return;
    const t = ctx.currentTime, p = Math.max(0.15, Math.min(1, power || 0.5));
    tone(t, { f0: 190, f1: 85, dur: 0.07, gain: 0.35 * p });
    noiseHit(t, { type: 'lowpass', freq: 900, dur: 0.035, gain: 0.25 * p });
  }
  function glass(power) {
    if (!ready()) return;
    const t = ctx.currentTime, p = Math.max(0.3, Math.min(1, power || 0.6));
    noiseHit(t, { freq: 650, q: 2, dur: 0.08, gain: 0.45 * p });
    tone(t, { f0: 330, f1: 300, dur: 0.28, gain: 0.18 * p });
    tone(t, { f0: 1180, f1: 1100, dur: 0.16, gain: 0.06 * p });
  }
  function mesh(power) {
    if (!ready()) return;
    const t = ctx.currentTime, p = Math.max(0.3, Math.min(1, power || 0.6));
    for (let i = 0; i < 5; i++) noiseHit(t + i * 0.035, { freq: 2600 + Math.random() * 1200, q: 3, dur: 0.06, gain: 0.22 * p * (1 - i / 6) });
  }
  function net() {
    if (!ready()) return;
    noiseHit(ctx.currentTime, { type: 'lowpass', freq: 420, dur: 0.14, gain: 0.35 });
  }
  function fx(type, power) {
    if (type === 'floor') bounce(power);
    else if (type === 'glass') glass(power);
    else if (type === 'mesh') mesh(power);
    else if (type === 'net') net();
  }

  /* --- público --- */
  function applause(strength, dur) {
    if (!ready()) return;
    const t0 = ctx.currentTime, s = Math.max(0.2, Math.min(1.5, strength || 0.6));
    const d = dur || 1.6 + s;
    const n = Math.round(70 * s * d);
    for (let i = 0; i < n; i++) {
      const tt = t0 + Math.pow(Math.random(), 1.6) * d;
      const fade = 1 - (tt - t0) / d;
      noiseHit(tt, { freq: 900 + Math.random() * 1800, q: 1.2, dur: 0.02 + Math.random() * 0.03, gain: 0.05 * s * Math.max(0.15, fade), out: amb });
    }
    // grito del público en los puntos grandes
    if (s > 0.9) noiseHit(t0, { freq: 500, q: 0.8, dur: 1.2, attack: 0.15, gain: 0.12 * s, out: amb });
  }
  function crowdStart(level) {
    if (!ctx) return;
    crowdStop();
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
    const f2 = ctx.createBiquadFilter(); f2.type = 'highpass'; f2.frequency.value = 120;
    crowdGain = ctx.createGain(); crowdGain.gain.value = opt.sound ? 0.05 * (level || 1) : 0;
    src.connect(f); f.connect(f2); f2.connect(crowdGain); crowdGain.connect(amb);
    src.start(); crowd = src;
  }
  function crowdLevel(level) { if (crowdGain && ctx) crowdGain.gain.setTargetAtTime(opt.sound ? 0.05 * level : 0, ctx.currentTime, 0.3); }
  function crowdStop() { if (crowd) { try { crowd.stop(); } catch (e) { /* ya parado */ } crowd = null; crowdGain = null; } }

  /* --- interfaz --- */
  function tap() { if (!ready()) return; tone(ctx.currentTime, { f0: 1800, f1: 1400, dur: 0.025, gain: 0.05 }); }
  function win() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.09, { f0: f, dur: 0.35, gain: 0.12, wave: 'triangle' }));
  }

  /* --- música de menús: acordes suaves que se repiten --- */
  const CHORDS = [[220, 277, 330, 415], [196, 247, 294, 370], [175, 220, 262, 330], [196, 247, 294, 392]];
  function playChord(i) {
    const t = ctx.currentTime;
    CHORDS[i % CHORDS.length].forEach((f, k) => {
      const osc = ctx.createOscillator(); osc.type = k === 0 ? 'sine' : 'triangle'; osc.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
      osc.connect(lp); lp.connect(g); g.connect(mus);
      osc.start(t); osc.stop(t + 4.4);
    });
  }
  function music(on) {
    musicOn = !!on;
    if (!ctx) return;
    clearInterval(musicTimer); musicTimer = null;
    if (musicOn && opt.music) {
      let i = 0; playChord(i++);
      musicTimer = setInterval(() => { if (document.hidden) return; playChord(i++); }, 4000);
    }
  }

  /* --- vibración --- */
  function haptic(kind) {
    if (!opt.haptics) return;
    const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
    try {
      if (H) { if (kind === 'big') H.notification({ type: 'SUCCESS' }); else H.impact({ style: kind === 'light' ? 'LIGHT' : 'MEDIUM' }); }
      else if (navigator.vibrate) navigator.vibrate(kind === 'big' ? [30, 60, 40] : kind === 'light' ? 12 : 25);
    } catch (e) { /* sin vibración */ }
  }

  function set(o) {
    Object.assign(opt, o);
    if (crowdGain && ctx) crowdGain.gain.value = opt.sound ? crowdGain.gain.value : 0;
    music(musicOn);
  }
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });

  return { init, hit, fx, applause, crowdStart, crowdLevel, crowdStop, tap, win, music, haptic, set };
})();
