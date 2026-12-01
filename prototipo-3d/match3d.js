/*
 * Padel Manager · partido en 3D
 * Pista 20 x 10 m con cristal, malla, red y focos; cuatro jugadores
 * que se mueven y golpean según la física real de la bola.
 *
 * Ejes: x = largo de la pista (-10 .. 10), z = ancho (-5 .. 5), y = altura.
 * La pareja 0 juega en x < 0 y la pareja 1 en x > 0.
 */
import * as THREE from 'three';
import { RoomEnvironment } from './vendor/addons/environments/RoomEnvironment.js';
import { EffectComposer } from './vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/addons/postprocessing/OutputPass.js';

const G = 9.81;
const BALL_R = 0.034;
const DT = 1 / 120;
const NET_H = 0.88;

/* ---------- utilidades ---------- */
function rng(seed) {
  let s = seed >>> 0 || 1;
  const r = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  r.range = (a, b) => a + (b - a) * r();
  r.chance = (p) => r() < p;
  return r;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.color !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
  return t;
}

/* ---------- texturas ---------- */
function turfTexture(color) {
  const PPM = 102.4; // píxeles por metro
  return canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    // fibras de césped
    for (let i = 0; i < 140000; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const l = Math.random();
      g.fillStyle = l < 0.5 ? 'rgba(255,255,255,' + (0.03 + Math.random() * 0.06) + ')' : 'rgba(0,10,40,' + (0.04 + Math.random() * 0.08) + ')';
      g.fillRect(x, y, 1 + Math.random() * 2, 1);
    }
    // zonas gastadas con arena (fondo de pista y zona de saque)
    const worn = (x, y, r, a) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(190,210,240,' + a + ')'); gr.addColorStop(1, 'rgba(190,210,240,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    };
    [[1.6, 2.5], [1.6, 7.5], [18.4, 2.5], [18.4, 7.5], [6.5, 2.5], [6.5, 7.5], [13.5, 2.5], [13.5, 7.5]].forEach(([mx, mz]) => worn(mx * PPM, mz * PPM, 2.2 * PPM, 0.10));
    // líneas (5 cm)
    g.strokeStyle = 'rgba(255,255,255,0.93)'; g.lineWidth = 0.05 * PPM;
    const L = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1 * PPM, y1 * PPM); g.lineTo(x2 * PPM, y2 * PPM); g.stroke(); };
    L(10 - 6.95, 0, 10 - 6.95, 10); L(10 + 6.95, 0, 10 + 6.95, 10);
    L(10 - 6.95 - 0.2, 5, 10 + 6.95 + 0.2, 5);
    // raya central sigue 20 cm tras la línea de saque
  });
}
function wireTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h);
    g.moveTo(-w / 2, h / 2); g.lineTo(w / 2, -h / 2); g.moveTo(w / 2, h * 1.5); g.lineTo(w * 1.5, h / 2);
    g.moveTo(w / 2, -h / 2); g.lineTo(w * 1.5, h / 2); g.moveTo(-w / 2, h / 2); g.lineTo(w / 2, h * 1.5);
    g.stroke();
  }, { repeat: [1, 1], color: false });
}
function netTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 6;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [10 / 0.045, NET_H / 0.045], color: false });
}
function ledTexture(text, accent) {
  const t = canvasTex(2048, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#071a44'); gr.addColorStop(0.5, '#0c2a6b'); gr.addColorStop(1, '#071a44');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.font = 'italic 900 78px Arial Narrow, Arial, sans-serif'; g.textBaseline = 'middle';
    let x = 30;
    while (x < w) {
      g.fillStyle = accent; g.fillText(text, x, h / 2 + 4);
      x += g.measureText(text).width + 50;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 25, h / 2, 9, 0, 7); g.fill();
    }
    // píxeles LED
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
    for (let xx = 0; xx < w; xx += 4) g.fillRect(xx, 0, 1, h);
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
function racketFaceTexture(color) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h);
    g.fillStyle = color; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(0, h * 0.62); g.lineTo(w, h * 0.38); g.lineTo(w, h * 0.5); g.lineTo(0, h * 0.74); g.fill();
    g.globalAlpha = 1; g.fillStyle = '#05060a';
    for (let y = 30; y < h - 20; y += 22) for (let x = 30 + ((y / 22) % 2) * 11; x < w - 20; x += 22) { g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); }
  });
}

/* ---------- jugador articulado ---------- */
function makePlayer(kit) {
  const skin = new THREE.MeshStandardMaterial({ color: kit.skin, roughness: 0.62 });
  const shirt = new THREE.MeshStandardMaterial({ color: kit.shirt, roughness: 0.78 });
  const trim = new THREE.MeshStandardMaterial({ color: kit.trim, roughness: 0.7 });
  const shorts = new THREE.MeshStandardMaterial({ color: kit.shorts, roughness: 0.85 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  const sole = new THREE.MeshStandardMaterial({ color: kit.trim, roughness: 0.5 });
  const hair = new THREE.MeshStandardMaterial({ color: kit.hair, roughness: 0.9 });

  const cap = (r, l, m) => { const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 14), m); me.castShadow = true; return me; };
  const sph = (r, m) => { const me = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), m); me.castShadow = true; return me; };

  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.94; root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.17, 0.24, 16), shorts);
  pelvis.scale.z = 0.72; pelvis.position.y = -0.04; pelvis.castShadow = true; hips.add(pelvis);

  const spine = new THREE.Group(); spine.position.y = 0.08; hips.add(spine);
  const torso = cap(0.165, 0.3, shirt); torso.scale.set(0.72, 1, 1.05); torso.position.y = 0.25; spine.add(torso);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.05, 18, 1, true), trim);
  stripe.scale.set(0.72, 1, 1.05); stripe.position.y = 0.28; spine.add(stripe);
  const neck = cap(0.05, 0.06, skin); neck.position.y = 0.5; spine.add(neck);
  const head = new THREE.Group(); head.position.y = 0.62; spine.add(head);
  const skull = sph(0.105, skin); skull.scale.set(1, 1.12, 0.92); head.add(skull);
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hair);
  hairM.scale.set(1.02, 1.08, 0.97); hairM.position.set(-0.01, 0.015, 0); hairM.rotation.z = 0.25; head.add(hairM);
  if (kit.longHair) { const tail = cap(0.04, 0.16, hair); tail.position.set(-0.11, -0.05, 0); tail.rotation.z = -0.3; head.add(tail); }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 24), trim); band.rotation.x = Math.PI / 2; band.scale.set(1, 0.92, 1); band.position.y = 0.045; head.add(band);
  const nose = sph(0.018, skin); nose.position.set(0.1, 0, 0); head.add(nose);

  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.42, 0.205 * side); spine.add(sh);
    const sleeve = cap(0.06, 0.06, shirt); sleeve.position.y = -0.05; sh.add(sleeve);
    const upper = cap(0.045, 0.2, skin); upper.position.y = -0.14; sh.add(upper);
    const el = new THREE.Group(); el.position.y = -0.27; sh.add(el);
    const fore = cap(0.04, 0.19, skin); fore.position.y = -0.12; el.add(fore);
    const wrist = cap(0.043, 0.02, white); wrist.position.y = -0.2; el.add(wrist);
    const hand = new THREE.Group(); hand.position.y = -0.26; el.add(hand);
    hand.add(sph(0.045, skin));
    return { sh, el, hand };
  }
  const R = arm(1), L = arm(-1);

  function leg(side) {
    const hp = new THREE.Group(); hp.position.set(0, -0.05, 0.095 * side); hips.add(hp);
    const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.2, 14), shorts); shortLeg.position.y = -0.1; shortLeg.castShadow = true; hp.add(shortLeg);
    const thigh = cap(0.068, 0.28, skin); thigh.position.y = -0.21; hp.add(thigh);
    const kn = new THREE.Group(); kn.position.y = -0.42; hp.add(kn);
    const shin = cap(0.055, 0.28, skin); shin.position.y = -0.19; kn.add(shin);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.05, 0.12, 12), white); sock.position.y = -0.34; sock.castShadow = true; kn.add(sock);
    const ank = new THREE.Group(); ank.position.y = -0.42; kn.add(ank);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.085, 0.1, 2, 1, 1), white); shoe.position.set(0.05, -0.02, 0); shoe.castShadow = true; ank.add(shoe);
    const sl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.105), sole); sl.position.set(0.05, -0.065, 0); ank.add(sl);
    return { hp, kn, ank };
  }
  const LL = leg(-1), RL = leg(1);

  // pala
  const racket = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.15, 10), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }));
  grip.position.y = -0.02; racket.add(grip);
  const faceMat = new THREE.MeshStandardMaterial({ map: racketFaceTexture(kit.racket), roughness: 0.35, metalness: 0.1 });
  const rimMat = new THREE.MeshStandardMaterial({ color: kit.racket, roughness: 0.3, metalness: 0.3 });
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.035, 32), [rimMat, faceMat, faceMat]);
  face.scale.set(1, 1, 1.12); face.rotation.x = Math.PI / 2; face.position.y = -0.24; face.castShadow = true;
  racket.add(face);
  const throat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.03), rimMat); throat.position.y = -0.1; racket.add(throat);
  R.hand.add(racket); racket.rotation.set(0, 0, 0);

  root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  return { root, hips, spine, head, R, L, LL, RL, racket };
}

/* Pose del jugador: correr, preparado, golpes. */
function posePlayer(p, t) {
  const b = p.body;
  const run = clamp(p.speedNow / 5, 0, 1);
  const ph = p.runPhase;
  const crouch = 0.35 + 0.15 * (1 - run);

  // piernas
  const sw = Math.sin(ph) * 0.95 * run;
  const lateral = p.lateralNow;
  b.LL.hp.rotation.z = crouch + sw; b.RL.hp.rotation.z = crouch - sw;
  b.LL.kn.rotation.z = -(crouch * 1.6) - Math.max(0, -Math.sin(ph)) * 1.2 * run;
  b.RL.kn.rotation.z = -(crouch * 1.6) - Math.max(0, Math.sin(ph)) * 1.2 * run;
  b.LL.ank.rotation.z = crouch * 0.6; b.RL.ank.rotation.z = crouch * 0.6;
  b.LL.hp.rotation.x = 0.12 + lateral * 0.25; b.RL.hp.rotation.x = -0.12 + lateral * 0.25;
  b.hips.position.y = 0.94 - crouch * 0.13 + Math.abs(Math.cos(ph)) * 0.045 * run;
  b.spine.rotation.z = -(0.18 + run * 0.15);
  b.spine.rotation.y = 0; b.spine.rotation.x = -lateral * 0.12;

  // brazos en posición de espera
  b.L.sh.rotation.set(-0.25, 0, 0.5 - sw * 0.6);
  b.L.el.rotation.set(0, 0, 1.2);
  b.R.sh.rotation.set(0.35, 0, 0.55 + sw * 0.6);
  b.R.el.rotation.set(0, 0, 1.15);
  b.racket.rotation.set(-0.3, 0, 1.4);

  // golpe en curso
  const s = p.swing;
  if (s) {
    const k = (t - s.t0) / s.dur; // 0 .. 1, impacto en 0.55
    if (k >= 0 && k <= 1) {
      const back = smooth(clamp(k / 0.5, 0, 1));
      const fwd = smooth(clamp((k - 0.45) / 0.4, 0, 1));
      if (s.kind === 'overhead') {
        const up = lerp(back, 1 - fwd * 0.8, fwd);
        b.R.sh.rotation.set(0.3, 0, lerp(0.5, 3.0, back) - fwd * 1.6);
        b.R.el.rotation.set(0, 0, lerp(1.1, 1.9, back) * (1 - fwd) + 0.15 * fwd);
        b.L.sh.rotation.set(-0.2, 0, lerp(0.5, 2.6, back) * (1 - fwd * 0.7));
        b.spine.rotation.y = lerp(0, -0.7, back) + fwd * 1.1;
        b.spine.rotation.z = -0.1 * up - fwd * 0.4;
        b.racket.rotation.set(0, 0, lerp(1.4, 2.4, back) * (1 - fwd));
      } else {
        const dir = s.kind === 'backhand' ? -1 : 1;
        const twist = lerp(0, -1.0 * dir, back) + fwd * 1.9 * dir;
        b.spine.rotation.y = twist;
        if (dir > 0) {
          b.R.sh.rotation.set(lerp(0.35, 1.35, back) - fwd * 0.5, lerp(0, 1.0, back) - fwd * 2.2, lerp(0.55, 0.9, back) + fwd * 0.7);
          b.R.el.rotation.set(0, 0, lerp(1.15, 0.35, back));
        } else {
          b.R.sh.rotation.set(lerp(0.35, -0.9, back) + fwd * 2.2, lerp(0, -1.2, back) + fwd * 2.0, lerp(0.55, 1.2, back));
          b.R.el.rotation.set(0, 0, lerp(1.15, 0.6, back) - fwd * 0.4);
          b.L.sh.rotation.set(-0.25 - back * 0.6 + fwd * 0.6, 0, 0.5 + back * 0.8);
        }
        b.racket.rotation.set(-0.3, 0, lerp(1.4, 0.4, back));
      }
    } else if (k > 1) p.swing = null;
  }
}

/* ---------- escena ---------- */
export function createPadelMatch3D(container, opts = {}) {
  const o = Object.assign({
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    shadows: true, bloom: true, seed: 7, quality: 'high',
    court: { color: '#2462c9', indoor: true },
    teams: [
      { name: 'RUIZ / MOLINA', short: 'RUI', players: ['Ruiz', 'Molina'], kit: { shirt: 0x14306e, trim: 0xe4ef3a, shorts: 0x0d1a38, racket: '#e4ef3a' } },
      { name: 'ORTEGA / VIDAL', short: 'ORT', players: ['Ortega', 'Vidal'], kit: { shirt: 0xf4f4f2, trim: 0xd8262f, shorts: 0x1b1b1f, racket: '#d8262f' } }
    ],
    onEvent: () => {}, manual: false
  }, opts);
  const R = rng(o.seed);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(o.pixelRatio);
  renderer.shadowMap.enabled = o.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070d);
  scene.fog = new THREE.Fog(0x05070d, 30, 70);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);

  /* --- suelo --- */
  const arenaFloor = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.9 }));
  arenaFloor.rotation.x = -Math.PI / 2; arenaFloor.position.y = -0.005; arenaFloor.receiveShadow = true; scene.add(arenaFloor);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(24, 13.6), new THREE.MeshStandardMaterial({ map: turfTexture('#1b3f86'), roughness: 0.95 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.002; apron.receiveShadow = true; scene.add(apron);
  const court = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.MeshStandardMaterial({ map: turfTexture(o.court.color), roughness: 0.92, metalness: 0 }));
  court.rotation.x = -Math.PI / 2; court.receiveShadow = true; scene.add(court);

  /* --- cerramiento --- */
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.05 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xa9d8ec, roughness: 0.2, transparent: true, opacity: 0.35 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.45, metalness: 0.7 });
  const wire = wireTexture();
  const meshMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.6, roughness: 0.5, alphaMap: wire, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
  const enclosure = new THREE.Group(); scene.add(enclosure);

  function glassPanel(w, h, x, z, rotY) {
    const g = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h, 0.012), glassMat); pane.position.y = h / 2; g.add(pane);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.02, 0.014), edgeMat); edge.position.y = h - 0.01; g.add(edge);
    g.position.set(x, 0, z); g.rotation.y = rotY; enclosure.add(g); return g;
  }
  function meshPanel(w, h, x, y0, z, rotY) {
    const tex = wire.clone(); tex.needsUpdate = true; tex.repeat.set(w / 0.05, h / 0.05);
    const m = meshMat.clone(); m.alphaMap = tex;
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    pl.position.set(x, y0 + h / 2, z); pl.rotation.y = rotY; pl.castShadow = true; enclosure.add(pl);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), steel); frameTop.position.set(0, h / 2, 0); pl.add(frameTop);
    const frameBot = frameTop.clone(); frameBot.position.y = -h / 2; pl.add(frameBot);
  }
  function post(x, z, h) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.08), steel); p.position.set(x, h / 2, z); p.castShadow = true; enclosure.add(p);
  }
  [-1, 1].forEach((s) => {
    // fondo: 5 cristales de 2 m y malla encima
    for (let i = 0; i < 5; i++) glassPanel(2, 3, s * 10.03, -4 + i * 2, Math.PI / 2);
    meshPanel(10, 1, s * 10.03, 3, 0, Math.PI / 2);
    for (let i = 0; i <= 5; i++) post(s * 10.08, -5 + i * 2, 4);
    // laterales
    [-1, 1].forEach((side) => {
      const z = side * 5.03;
      glassPanel(2, 3, s * 9, z, 0); glassPanel(2, 2, s * 7, z, 0);
      meshPanel(2, 1, s * 9, 3, z, 0); meshPanel(2, 1, s * 7, 2, z, 0);
      meshPanel(6, 3, s * 3, 0, z, 0);
      [10, 8, 6, 4, 2].forEach((xx) => post(s * xx, side * 5.08, xx >= 8 ? 4 : 3));
    });
  });
  post(0, 5.08, 3); post(0, -5.08, 3);

  /* --- red --- */
  const netMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, alphaMap: netTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 });
  const net = new THREE.Mesh(new THREE.PlaneGeometry(10, NET_H), netMat); net.rotation.y = Math.PI / 2; net.position.y = NET_H / 2; net.castShadow = true; scene.add(net);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 })); tape.position.y = NET_H; tape.castShadow = true; scene.add(tape);
  [-5.05, 5.05].forEach((z) => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 12), steel); p.position.set(0, 0.475, z); scene.add(p); });

  /* --- pabellón: gradas, público, LED, focos --- */
  const arena = new THREE.Group(); scene.add(arena);
  const standMat = new THREE.MeshStandardMaterial({ color: 0x10141d, roughness: 0.85 });
  const crowd = [];
  function stand(cx, cz, len, rotY, rows) {
    const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rotY; arena.add(g);
    for (let r = 0; r < rows; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(len, 0.45, 0.85), standMat);
      step.position.set(0, 0.6 + r * 0.45 - 0.225 + 0.45, r * 0.85 + 0.42); step.receiveShadow = true; g.add(step);
      for (let x = -len / 2 + 0.3; x < len / 2 - 0.2; x += 0.55) {
        if (R() < 0.12) continue;
        crowd.push({ g, x: x + R.range(-0.08, 0.08), y: 1.05 + r * 0.45 + 0.45, z: r * 0.85 + 0.45 });
      }
    }
    const led = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), new THREE.MeshBasicMaterial({ map: ledTexture('PADEL MANAGER · MASTER FINAL', '#e4ef3a') }));
    led.material.map.repeat.set(len / 20, 1); led.position.set(0, 0.45, -0.02); led.material.toneMapped = false; led.material.color.setScalar(1.15); g.add(led);
    return g;
  }
  stand(0, 7.6, 30, 0, 9);
  stand(0, -7.6, 30, Math.PI, 9);
  stand(13.6, 0, 18, Math.PI / 2, 8);
  // público instanciado
  const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.3, 4, 8);
  const headGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowd.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowd.length);
  const palette = [0xe9e9e9, 0x1d3f8f, 0x24262b, 0xd23a3a, 0xe4ef3a, 0x3a7a4a, 0x8a5cc7, 0xf08a2c, 0x5aa9e6, 0x111111, 0xc7c7c7];
  const skins = [0xf1c7a5, 0xd9a47c, 0xb57a52, 0x8a5636, 0xf4d2b6];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const crowdBase = [];
  crowd.forEach((c, i) => {
    c.g.updateMatrixWorld(true);
    v.set(c.x, c.y, c.z).applyMatrix4(c.g.matrixWorld);
    const yaw = c.g.rotation.y + Math.PI;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    crowdBase.push({ x: v.x, y: v.y, z: v.z, q: q.clone(), ph: R() * 6.28, amp: R.chance(0.3) ? 0.06 : 0.015 });
    bodies.setColorAt(i, new THREE.Color(palette[Math.floor(R() * palette.length)]).multiplyScalar(0.5));
    heads.setColorAt(i, new THREE.Color(skins[Math.floor(R() * skins.length)]).multiplyScalar(0.6));
  });
  function updateCrowd(t, excite) {
    crowdBase.forEach((c, i) => {
      const j = Math.max(0, Math.sin(t * 7 + c.ph)) * c.amp * (1 + excite * 4);
      m4.compose(v.set(c.x, c.y + j, c.z), c.q, sc); bodies.setMatrixAt(i, m4);
      m4.compose(v.set(c.x, c.y + 0.4 + j, c.z), c.q, sc); heads.setMatrixAt(i, m4);
    });
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
  }
  arena.add(bodies, heads);

  // techo con focos
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); lampMat.color.setScalar(6);
  const truss = new THREE.MeshStandardMaterial({ color: 0x0a0b0f, roughness: 0.7, metalness: 0.5 });
  [-1, 1].forEach((sz) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.3, 0.3), truss); beam.position.set(0, 11, sz * 6.5); arena.add(beam);
    for (let i = -2; i <= 2; i++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.5), lampMat); lamp.position.set(i * 4.6, 10.8, sz * 6.5); arena.add(lamp);
    }
  });
  scene.add(new THREE.HemisphereLight(0x9fb8ff, 0x10131a, 0.35));
  const spots = [];
  [[-6, 6.5], [6, 6.5], [-6, -6.5], [6, -6.5]].forEach(([x, z], i) => {
    const sp = new THREE.SpotLight(0xfff6ea, 125, 40, 0.62, 0.6, 1.6);
    sp.position.set(x, 10.8, z); sp.target.position.set(x * 0.45, 0, -z * 0.15);
    if (o.shadows && i < (o.quality === 'high' ? 4 : 2)) {
      sp.castShadow = true; sp.shadow.mapSize.set(2048, 2048); sp.shadow.bias = -0.0004; sp.shadow.normalBias = 0.02; sp.shadow.radius = 3;
      sp.shadow.camera.near = 4; sp.shadow.camera.far = 25;
    }
    scene.add(sp, sp.target); spots.push(sp);
  });

  /* --- bola --- */
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.6, 24, 16), new THREE.MeshStandardMaterial({ color: 0xe8ff3a, emissive: 0x6d7a00, emissiveIntensity: 0.6, roughness: 0.55 }));
  ball.castShadow = true; scene.add(ball);
  const trail = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * (1.1 - i * 0.06), 10, 8), new THREE.MeshBasicMaterial({ color: 0xf4ff8a, transparent: true, opacity: 0.4 * (1 - i / 14), depthWrite: false }));
    scene.add(m); trail.push(m);
  }
  const trailPos = [];

  /* --- jugadores --- */
  const skinTones = [0xe7b48f, 0xc98e66, 0xf0c39f, 0xa86e48];
  const hairTones = [0x2b1d14, 0x14110f, 0x5a3a20, 0x3a2a1a];
  const players = [];
  [0, 1].forEach((team) => {
    [0, 1].forEach((k) => {
      const kit = Object.assign({ skin: skinTones[team * 2 + k], hair: hairTones[team * 2 + k] }, o.teams[team].kit);
      const body = makePlayer(kit);
      scene.add(body.root);
      const sgn = team === 0 ? -1 : 1;
      const p = {
        team, k, body, name: o.teams[team].players[k],
        pos: new THREE.Vector3(sgn * 7, 0, (k === 0 ? 1 : -1) * 2.5 * (team === 0 ? 1 : -1)),
        vel: new THREE.Vector3(), target: new THREE.Vector3(), speedNow: 0, lateralNow: 0, runPhase: R() * 6, swing: null,
        facing: team === 0 ? 0 : Math.PI, maxSpeed: 5.6
      };
      p.target.copy(p.pos); players.push(p);
    });
  });
  const rightVec = (team) => (team === 0 ? 1 : -1); // z del lado derecho

  /* --- física de la bola --- */
  const B = { p: new THREE.Vector3(), v: new THREE.Vector3(), live: false, hitter: null, bounces: 0, wallAfterBounce: false, spin: 0 };

  // Avanza el estado s ({p,v,bounces,...}) un paso. Devuelve evento o null.
  function physStep(s) {
    s.v.y -= G * DT;
    s.v.multiplyScalar(1 - 0.06 * DT);
    const prevX = s.p.x;
    s.p.addScaledVector(s.v, DT);
    let ev = null;
    // red
    if ((prevX < 0) !== (s.p.x < 0) && s.p.y < NET_H + BALL_R && Math.abs(s.p.z) < 5) {
      s.p.x = prevX; s.v.x *= -0.15; s.v.z *= 0.3; s.v.y *= 0.2; ev = { type: 'net' };
    }
    // suelo
    if (s.p.y < BALL_R && s.v.y < 0) {
      s.p.y = BALL_R; s.v.y = -s.v.y * 0.72; s.v.x *= 0.82; s.v.z *= 0.82;
      ev = { type: 'floor', side: s.p.x < 0 ? 0 : 1 };
    }
    // paredes de fondo
    const ex = 10 - BALL_R;
    if (Math.abs(s.p.x) > ex && s.p.y < 4 && Math.abs(s.p.z) < 5.2) {
      const glass = s.p.y < 3;
      s.p.x = Math.sign(s.p.x) * ex; s.v.x = -s.v.x * (glass ? 0.72 : 0.25); s.v.multiplyScalar(glass ? 0.95 : 0.6);
      ev = ev || { type: glass ? 'glass' : 'mesh', side: s.p.x < 0 ? 0 : 1 };
    }
    // laterales
    const ez = 5 - BALL_R;
    if (Math.abs(s.p.z) > ez && Math.abs(s.p.x) < 10.2) {
      const ax = Math.abs(s.p.x);
      const glassH = ax > 8 ? 3 : ax > 6 ? 2 : 0;
      const topH = ax > 8 ? 4 : 3;
      if (s.p.y < topH) {
        const glass = s.p.y < glassH;
        s.p.z = Math.sign(s.p.z) * ez; s.v.z = -s.v.z * (glass ? 0.72 : 0.25); if (!glass) s.v.multiplyScalar(0.6);
        ev = ev || { type: glass ? 'glass' : 'mesh', side: s.p.x < 0 ? 0 : 1 };
      }
    }
    if (Math.abs(s.p.x) > 11 || Math.abs(s.p.z) > 6) ev = { type: 'out' };
    return ev;
  }

  /* --- marcador --- */
  const score = { pts: [0, 0], games: [[4, 3], [5, 5]], set: 1, server: 1, serverIdx: 0, golden: true, serveSide: 1 };
  const PT = ['0', '15', '30', '40', 'AD'];
  function scoreText() { return { pts: score.pts.map((x) => PT[Math.min(x, 3)]), games: score.games, server: score.server }; }

  /* --- lógica del punto --- */
  const st = { t: 0, phase: 'idle', phaseT: 0, plan: null, excite: 0, shots: 0, lastShot: '', mode: ['back', 'back'], camShake: 0 };

  function emit(type, data) { o.onEvent(Object.assign({ type, score: scoreText(), t: st.t }, data || {})); }

  function startPoint() {
    const sv = score.server, side = score.serveSide; // 1: lado derecho del sacador
    const sSgn = sv === 0 ? -1 : 1;
    const rv = 1 - sv;
    players.forEach((p) => { p.swing = null; p.vel.set(0, 0, 0); });
    const server = players[sv * 2 + score.serverIdx];
    const partner = players[sv * 2 + 1 - score.serverIdx];
    const zs = side * rightVec(sv) * 2.4;
    server.pos.set(sSgn * 8.3, 0, zs);
    partner.pos.set(sSgn * 3.2, 0, -zs * 1.05);
    const recv = players.filter((p) => p.team === rv);
    // el que resta está en diagonal
    const diagZ = -zs;
    const rA = recv[0], rB = recv[1];
    const rcv = Math.sign(rA.pos.z || 1) === Math.sign(diagZ) ? rA : rB;
    const rpt = rcv === rA ? rB : rA;
    rcv.pos.set(-sSgn * 8.8, 0, diagZ * 1.15);
    rpt.pos.set(-sSgn * 6.6, 0, -diagZ * 1.0);
    players.forEach((p) => { p.target.copy(p.pos); });
    st.mode[sv] = 'net'; st.mode[rv] = 'back';
    // bote y saque
    B.p.set(server.pos.x - sSgn * 0.15, 0.9, server.pos.z + rightVec(sv) * 0.45);
    B.v.set(0, 0, 0); B.live = false; B.hitter = server; B.bounces = 0;
    st.phase = 'serve'; st.phaseT = 0; st.shots = 0; st.plan = null; trailPos.length = 0;
    server.swing = { t0: st.t + 0.55, dur: 0.6, kind: 'forehand' };
    emit('serve', { player: server.name });
  }

  function hitBall(p, kind) {
    const team = p.team, s = team === 0 ? 1 : -1;
    const from = B.p.clone();
    const opp = 1 - team;
    let target, tFlight, label;
    const ax = Math.abs(from.x);
    if (st.phase === 'serve') {
      const diagZ = -Math.sign(from.z) * R.range(1.0, 3.8);
      target = new THREE.Vector3(s * R.range(3.5, 6.4), 0, diagZ); tFlight = R.range(0.95, 1.1); label = 'Saque';
    } else if (kind === 'overhead') {
      if (R.chance(0.35) && ax < 6) { target = new THREE.Vector3(s * R.range(5.5, 7.8), 0, R.range(-3.5, 3.5)); tFlight = R.range(0.42, 0.5); label = 'Remate'; }
      else { target = new THREE.Vector3(s * R.range(7.2, 9.0), 0, R.range(-4, 4)); tFlight = R.range(0.95, 1.15); label = R.chance(0.5) ? 'Bandeja' : 'Víbora'; }
    } else if (kind === 'volley') {
      target = new THREE.Vector3(s * R.range(4.5, 8.8), 0, R.range(-4.2, 4.2)); tFlight = R.range(0.7, 0.95); label = 'Volea';
    } else {
      const oppAtNet = st.mode[opp] === 'net';
      if (oppAtNet && R.chance(ax > 7 ? 0.5 : 0.3)) { target = new THREE.Vector3(s * R.range(8.4, 9.6), 0, R.range(-4, 4)); tFlight = R.range(1.85, 2.25); label = 'Globo'; }
      else if (oppAtNet && R.chance(0.35)) { target = new THREE.Vector3(s * R.range(2.2, 4.0), 0, R.range(-4, 4)); tFlight = R.range(1.0, 1.25); label = 'Chiquita'; }
      else { target = new THREE.Vector3(s * R.range(5.5, 9.4), 0, R.range(-4.2, 4.2)); tFlight = R.range(0.9, 1.2); label = ax > 8.6 && B.wallAfterBounce ? 'Salida de pared' : 'Derecha'; }
      if (kind === 'backhand' && label === 'Derecha') label = 'Revés';
    }
    // error no forzado
    const err = st.phase !== 'serve' && R.chance(0.06 + st.shots * 0.01);
    if (err) {
      if (R.chance(0.5)) { target.x = -s * 0.6; tFlight *= 0.8; }
      else { target.x = s * R.range(11.5, 13); }
    }
    // velocidad inicial (con margen de red)
    let v = new THREE.Vector3();
    for (let i = 0; i < 25; i++) {
      v.set((target.x - from.x) / tFlight, (target.y + BALL_R - from.y + 0.5 * G * tFlight * tFlight) / tFlight, (target.z - from.z) / tFlight);
      const tn = (0 - from.x) / v.x;
      if (err || tn <= 0 || tn > tFlight) break;
      const yn = from.y + v.y * tn - 0.5 * G * tn * tn;
      if (yn > NET_H + 0.18) break;
      tFlight += 0.06;
    }
    v.multiplyScalar(1.03); // compensa el rozamiento del aire
    B.v.copy(v); B.live = true; B.hitter = p; B.bounces = 0; B.wallAfterBounce = false;
    st.shots++; st.lastShot = label;
    // posiciones tácticas
    if (label === 'Globo') { st.mode[team] = 'net'; st.mode[opp] = 'back'; }
    else if (kind === 'volley' || kind === 'overhead' || label === 'Saque') st.mode[team] = 'net';
    else if (R.chance(0.4)) st.mode[team] = 'net';
    if (label === 'Chiquita') st.mode[opp] = 'net';
    emit('shot', { player: p.name, team, label, speed: Math.round(v.length() * 3.6) });
    planDefense();
  }

  // Predice la trayectoria y busca quién y dónde puede devolverla.
  function planDefense() {
    const team = 1 - B.hitter.team;
    const sim = { p: B.p.clone(), v: B.v.clone(), bounces: 0, wall: false };
    const cands = [];
    let steps = 0;
    for (; steps < 480; steps++) {
      const ev = physStep(sim);
      const t = (steps + 1) * DT;
      if (ev) {
        if (ev.type === 'floor') { if (ev.side !== team) break; sim.bounces++; if (sim.bounces >= 2) break; }
        else if (ev.type === 'glass' || ev.type === 'mesh') { if (sim.bounces === 0) break; sim.wall = true; }
        else if (ev.type === 'net' || ev.type === 'out') break;
      }
      const onSide = team === 0 ? sim.p.x < -0.8 : sim.p.x > 0.8;
      if (!onSide) continue;
      const ax = Math.abs(sim.p.x), y = sim.p.y;
      let kind = null;
      if (sim.bounces === 0 && ax > 1.4 && ax < 6.8 && y > 0.55 && y < 1.7) kind = 'volley';
      else if (sim.bounces === 0 && ax > 2 && ax < 8.8 && y > 2.0 && y < 2.75 && sim.v.y < 0) kind = 'overhead';
      else if (sim.bounces === 1 && y > 0.4 && y < 1.35 && ax < 9.85) kind = 'ground';
      if (kind) cands.push({ t, p: sim.p.clone(), kind, wall: sim.wall, steps: steps + 1 });
    }
    st.plan = null;
    const teamPl = players.filter((p) => p.team === team);
    const options = [];
    cands.forEach((c) => {
      teamPl.forEach((pl) => {
        const d = Math.hypot(pl.pos.x - c.p.x, pl.pos.z - c.p.z);
        const need = Math.max(0, d - 0.7) / pl.maxSpeed + 0.18;
        if (need <= c.t) options.push({ c, pl, d });
      });
    });
    if (!options.length) return;
    const pick = (k) => options.filter((x) => x.c.kind === k);
    const volleys = pick('volley'), smashes = pick('overhead'), grounds = pick('ground');
    let ch = null;
    if (volleys.length && R.chance(0.85)) ch = volleys[0];
    else if (smashes.length && R.chance(0.85)) ch = smashes[Math.floor(smashes.length / 2)];
    else if (grounds.length) {
      const wall = grounds.filter((x) => x.c.wall);
      const pool = wall.length && R.chance(0.6) ? wall : grounds;
      ch = pool[Math.floor(pool.length * R.range(0.1, 0.6))];
    } else ch = options[0];
    // a veces no llega (bola ganadora)
    if (ch.d > 3 && R.chance(0.12)) return;
    const pl = ch.pl;
    const rv = rightVec(team);
    const fore = ch.c.kind === 'overhead' ? 1 : (ch.c.p.z - pl.pos.z) * rv > -0.2 ? 1 : -1;
    const kind = ch.c.kind === 'overhead' ? 'overhead' : ch.c.kind === 'volley' ? (fore > 0 ? 'volley' : 'volley') : fore > 0 ? 'forehand' : 'backhand';
    st.plan = { pl, steps: ch.c.steps, stepCount: 0, kind, swingKind: ch.c.kind === 'overhead' ? 'overhead' : fore > 0 ? 'forehand' : 'backhand', at: ch.c.p.clone(), fore };
    const off = ch.c.kind === 'overhead' ? 0.25 : 0.62;
    pl.target.set(ch.c.p.x - (team === 0 ? 0.35 : -0.35), 0, ch.c.p.z - rv * fore * off);
    pl.swing = { t0: st.t + ch.c.t - 0.55 * 0.62, dur: 0.62, kind: st.plan.swingKind };
  }

  function endPoint(winner, why) {
    if (st.phase !== 'rally' && st.phase !== 'serve') return;
    st.phase = 'end'; st.phaseT = 0; st.plan = null; st.excite = 1;
    const l = 1 - winner;
    const a = score.pts[winner], b = score.pts[l];
    let gameWon = false;
    if (a >= 3 && b >= 3 && score.golden) gameWon = true;
    else if (a >= 3 && a > b) gameWon = true;
    score.pts[winner]++;
    if (gameWon) {
      score.pts = [0, 0]; score.games[score.set][winner]++;
      score.server = 1 - score.server; score.serveSide = 1;
    } else score.serveSide = -score.serveSide;
    emit('point', { winner, why, teamName: o.teams[winner].name, gameWon, shots: st.shots, last: st.lastShot });
  }

  function stepLogic() {
    st.t += DT; st.phaseT += DT;
    st.excite = Math.max(0, st.excite - DT * 0.5);
    if (st.phase === 'idle') { if (st.phaseT > 0.4) startPoint(); return; }
    if (st.phase === 'end') {
      if (B.live) { const ev = physStep(B); if (ev && ev.type === 'out') B.live = false; }
      players.forEach((p) => { p.target.set(p.team === 0 ? -6 : 6, 0, p.k === 0 ? 2 : -2); });
      if (st.phaseT > 2.6) startPoint();
      return;
    }
    if (st.phase === 'serve') {
      // bote previo al saque
      if (st.phaseT < 0.55) { const k = st.phaseT / 0.55; B.p.y = 0.9 - Math.sin(k * Math.PI) * 0.0 + (k < 0.5 ? -k * 1.6 : -(1 - k) * 1.6); B.p.y = Math.max(BALL_R, B.p.y); return; }
      B.p.y = 0.8; hitBall(B.hitter, 'serve'); st.phase = 'rally'; return;
    }
    // rally
    if (st.plan) {
      st.plan.stepCount++;
      if (st.plan.stepCount >= st.plan.steps) {
        const pl = st.plan.pl, k = st.plan.kind;
        st.plan = null; hitBall(pl, k === 'forehand' || k === 'backhand' ? (k) : k);
        return;
      }
    }
    const ev = physStep(B);
    if (!ev) return;
    const hitTeam = B.hitter.team, recv = 1 - hitTeam;
    if (ev.type === 'net') { emit('fx', { label: 'Red' }); }
    if (ev.type === 'floor') {
      if (ev.side === hitTeam) return endPoint(recv, B.bounces === 0 ? 'Error' : 'Error');
      B.bounces++;
      if (B.bounces >= 2) return endPoint(hitTeam, B.wallAfterBounce ? 'Ganador tras cristal' : 'Ganador');
    }
    if (ev.type === 'glass' || ev.type === 'mesh') {
      if (ev.side === recv && B.bounces === 0) return endPoint(recv, 'Fuera');
      if (B.bounces >= 1) { B.wallAfterBounce = true; emit('fx', { label: ev.type === 'glass' ? 'Cristal' : 'Malla' }); }
    }
    if (ev.type === 'out') {
      if (B.bounces >= 1) return endPoint(hitTeam, 'Por 3');
      return endPoint(recv, 'Fuera');
    }
  }

  function formation(p) {
    if (st.plan && st.plan.pl === p) return;
    if (st.phase === 'serve' && st.phaseT < 0.6) return;
    const sgn = p.team === 0 ? -1 : 1;
    const depth = st.mode[p.team] === 'net' ? 3.3 : 8.2;
    let z = (p.k === 0 ? 1 : -1) * 2.4 * rightVec(p.team) * -1;
    z = -z;
    // seguir la bola lateralmente
    z += clamp(B.p.z * 0.35, -1.2, 1.2);
    const partner = players.find((x) => x.team === p.team && x !== p);
    if (st.plan && st.plan.pl === partner) { // cubrir el hueco del compañero
      z = clamp(-partner.target.z * 0.6 + (partner.target.z > 0 ? -2.6 : 2.6) * 0.5, -4, 4);
    }
    p.target.set(sgn * depth, 0, clamp(z, -4.2, 4.2));
  }

  function stepPlayers(dt) {
    players.forEach((p) => {
      formation(p);
      const d = new THREE.Vector3().subVectors(p.target, p.pos); d.y = 0;
      const dist = d.length();
      const want = dist > 0.05 ? d.multiplyScalar(Math.min(p.maxSpeed, dist * 4) / dist) : d.set(0, 0, 0);
      p.vel.lerp(want, clamp(dt * 7, 0, 1));
      p.pos.addScaledVector(p.vel, dt);
      p.pos.x = p.team === 0 ? clamp(p.pos.x, -9.75, -0.4) : clamp(p.pos.x, 0.4, 9.75);
      p.pos.z = clamp(p.pos.z, -4.75, 4.75);
      p.speedNow = p.vel.length();
      p.runPhase += dt * (4 + p.speedNow * 2.3);
      const fwd = p.team === 0 ? 1 : -1;
      p.lateralNow = lerp(p.lateralNow, clamp((p.vel.z * rightVec(p.team)) / 5, -1, 1), dt * 5);
      // orientación: hacia la red, girando hacia la bola
      const toBall = Math.atan2(-(B.p.z - p.pos.z), B.p.x - p.pos.x);
      let base = p.team === 0 ? 0 : Math.PI;
      let dyaw = Math.atan2(Math.sin(toBall - base), Math.cos(toBall - base));
      dyaw = clamp(dyaw, -0.9, 0.9) * 0.6;
      if (p.speedNow > 3 && Math.abs(p.vel.x) > Math.abs(p.vel.z)) { const runYaw = Math.atan2(-p.vel.z, p.vel.x); const dd = Math.atan2(Math.sin(runYaw - base), Math.cos(runYaw - base)); if (Math.abs(dd) > 2) dyaw = 0; }
      p.facing = lerp(p.facing, base + dyaw, clamp(dt * 6, 0, 1));
      p.body.root.position.copy(p.pos);
      p.body.root.rotation.y = p.facing;
      void fwd;
    });
  }

  /* --- cámaras --- */
  const cams = {
    tv: { pos: new THREE.Vector3(-16, 8.4, 0), look: new THREE.Vector3(2.2, 0.2, 0), fov: 40 },
    lateral: { pos: new THREE.Vector3(0, 11.5, 12.8), look: new THREE.Vector3(0, 0, 0.6), fov: 50 },
    fondo: { pos: new THREE.Vector3(-12.2, 2.7, -2.0), look: new THREE.Vector3(3, 0.9, 0.6), fov: 50 },
    cenital: { pos: new THREE.Vector3(0.01, 27, 0), look: new THREE.Vector3(0, 0, 0), fov: 40 }
  };
  let camName = o.camera || 'tv';
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function placeCamera(instant) {
    const c = cams[camName];
    const pos = c.pos.clone(), look = c.look.clone();
    if (camName === 'tv') { pos.z += clamp(B.p.z * 0.35, -1.5, 1.5); look.z += B.p.z * 0.25; look.x += clamp(B.p.x * 0.12, -1.5, 1.5); }
    if (camName === 'lateral') { pos.x += clamp(B.p.x * 0.35, -3, 3); look.x += B.p.x * 0.4; }
    if (instant) { camPos.copy(pos); camLook.copy(look); }
    else { camPos.lerp(pos, 0.06); camLook.lerp(look, 0.08); }
    camera.position.copy(camPos); camera.lookAt(camLook);
    if (camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
  }

  /* --- render --- */
  let composer = null;
  if (o.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.5, 0.92));
    composer.addPass(new OutputPass());
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h); if (composer) composer.setSize(w, h);
    camera.aspect = w / h;
    // en vertical abrimos el plano para que quepa la pista
    const port = w / h < 1; cams.tv.fov = port ? 60 : 40; cams.tv.pos.set(port ? -13.5 : -16, port ? 12.5 : 8.4, 0); cams.tv.look.set(port ? 0.8 : 2.2, 0, 0);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();

  function syncVisuals() {
    ball.position.copy(B.p);
    trailPos.unshift(B.p.clone()); if (trailPos.length > 40) trailPos.pop();
    trail.forEach((m, i) => { const p = trailPos[i * 2 + 2]; m.visible = !!p && B.live; if (p) m.position.copy(p); });
    players.forEach((p) => posePlayer(p, st.t));
    updateCrowd(st.t, st.excite);
  }

  let acc = 0, last = performance.now(), running = !o.manual;
  function advance(sec) {
    acc += sec;
    while (acc >= DT) {
      stepLogic(); stepPlayers(DT); acc -= DT;
    }
  }
  function render() { placeCamera(false); syncVisuals(); if (composer) composer.render(); else renderer.render(scene, camera); }
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    advance(dt * (api.speed || 1)); render();
    requestAnimationFrame(loop);
  }
  placeCamera(true);
  if (running) requestAnimationFrame(loop);

  const api = {
    speed: 1,
    setCamera(n) { if (cams[n]) { camName = n; placeCamera(true); } },
    // modo captura: avanza sin tiempo real
    step(sec) { advance(sec); placeCamera(true); syncVisuals(); if (composer) composer.render(); else renderer.render(scene, camera); },
    waitFor(pred, maxSec = 30) { let s = 0; while (s < maxSec && !pred(st)) { advance(DT); s += DT; } placeCamera(true); syncVisuals(); if (composer) composer.render(); else renderer.render(scene, camera); return s; },
    state: st, ball: B, score,
    dispose() { running = false; renderer.dispose(); container.removeChild(renderer.domElement); }
  };
  return api;
}
