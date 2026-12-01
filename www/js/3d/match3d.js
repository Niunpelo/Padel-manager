/*
 * Padel Manager · partido en 3D
 * Pista 20 x 10 m con cristal, malla, red y focos. Reproduce en 3D los
 * puntos que decide el motor (engine.js): cada golpe, quién lo da y cómo acaba.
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
      { sides: ['drive', 'reves'], kit: { shirt: 0x14306e, trim: 0xe4ef3a, shorts: 0x0d1a38, racket: '#e4ef3a' } },
      { sides: ['drive', 'reves'], kit: { shirt: 0xf4f4f2, trim: 0xd8262f, shorts: 0x1b1b1f, racket: '#d8262f' } }
    ],
    onShot: () => {}, onFx: () => {}, manual: false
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
  const P = [[], []];
  [0, 1].forEach((team) => {
    [0, 1].forEach((k) => {
      const kit = Object.assign({ skin: skinTones[team * 2 + k], hair: hairTones[team * 2 + k] }, o.teams[team].kit);
      const body = makePlayer(kit);
      scene.add(body.root);
      P[team].push({
        team, k, body, side: (o.teams[team].sides || ['drive', 'reves'])[k],
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), target: new THREE.Vector3(),
        speedNow: 0, lateralNow: 0, runPhase: R() * 6, swing: null, facing: 0, maxSpeed: 5.6, boost: 1, active: false
      });
    });
  });
  const players = P[0].concat(P[1]);
  let flip = false;
  const sgnOf = (t) => (t === 0 ? -1 : 1) * (flip ? -1 : 1); // en qué mitad (x) juega cada pareja
  const rightZ = (t) => -sgnOf(t);                            // z de la derecha mirando a la red
  const homeZ = (p) => (p.side === 'drive' ? 1 : -1) * rightZ(p.team) * 2.4;

  /* --- física de la bola --- */
  const B = { p: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(), live: false, por3: false };
  function physStep(s) {
    s.v.y -= G * DT;
    s.v.multiplyScalar(1 - 0.06 * DT);
    const prevX = s.p.x;
    s.p.addScaledVector(s.v, DT);
    let ev = null;
    if ((prevX < 0) !== (s.p.x < 0) && s.p.y < NET_H + BALL_R && Math.abs(s.p.z) < 5) {
      s.p.x = prevX; s.v.x *= -0.15; s.v.z *= 0.3; s.v.y *= 0.2; ev = { type: 'net' };
    }
    if (s.p.y < BALL_R && s.v.y < 0) {
      s.p.y = BALL_R; s.v.y = -s.v.y * 0.72; s.v.x *= 0.82; s.v.z *= 0.82;
      ev = { type: 'floor', half: s.p.x < 0 ? -1 : 1 };
    }
    const ex = 10 - BALL_R;
    if (Math.abs(s.p.x) > ex && s.p.y < 4 && Math.abs(s.p.z) < 5.2) {
      const glass = s.p.y < 3;
      s.p.x = Math.sign(s.p.x) * ex; s.v.x = -s.v.x * (glass ? 0.72 : 0.25); s.v.multiplyScalar(glass ? 0.95 : 0.6);
      ev = ev || { type: glass ? 'glass' : 'mesh' };
    }
    const ez = 5 - BALL_R;
    if (Math.abs(s.p.z) > ez && Math.abs(s.p.x) < 10.2) {
      const ax = Math.abs(s.p.x);
      const glassH = ax > 8 ? 3 : ax > 6 ? 2 : 0;
      const topH = ax > 8 ? 4 : 3;
      if (s.p.y < topH) {
        const glass = s.p.y < glassH;
        s.p.z = Math.sign(s.p.z) * ez; s.v.z = -s.v.z * (glass ? 0.72 : 0.25); if (!glass) s.v.multiplyScalar(0.6);
        ev = ev || { type: glass ? 'glass' : 'mesh' };
      }
    }
    if (Math.abs(s.p.x) > 11.5 || Math.abs(s.p.z) > 6.5 || s.p.y < -1) ev = { type: 'out' };
    return ev;
  }

  /* --- trayectorias --- */
  const rnd = (a, b) => a + (b - a) * R();
  function solve(from, target, T, netCheck) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 25; i++) {
      v.set((target.x - from.x) / T, (BALL_R - from.y + 0.5 * G * T * T) / T, (target.z - from.z) / T);
      if (!netCheck) break;
      const tn = (0 - from.x) / v.x;
      if (!(tn > 0 && tn < T)) break;
      const yn = from.y + v.y * tn - 0.5 * G * tn * tn;
      if (yn > NET_H + 0.16) break;
      T += 0.06;
    }
    return v.multiplyScalar(1.02);
  }
  const FLIGHT = { saque: [0.9, 1.05], resto: [0.9, 1.15], volea: [0.7, 0.9], bandeja: [0.95, 1.1], vibora: [0.7, 0.85], remate: [0.45, 0.55], globo: [1.8, 2.2], chiquita: [1.0, 1.2], defensa: [0.9, 1.15], salida: [0.95, 1.2] };
  const catOf = (type) => (type === 'bandeja' || type === 'vibora' || type === 'remate' ? 'air' : type === 'volea' ? 'volley' : 'ground');

  function targetFor(type, cat, half, R, attempt, receiverZ) {
    const wide = attempt > 6 ? 1.6 : 1;
    const z = clamp((receiverZ != null ? receiverZ : 0) + rnd(-1.3, 1.3) * wide, -4.3, 4.3);
    const f = FLIGHT[type] || [0.9, 1.1];
    let x, T = rnd(f[0], f[1]);
    if (cat === 'air') { x = rnd(8.0, 9.4); T = rnd(1.75, 2.2); }
    else if (type === 'saque') { x = rnd(3.6, 6.4); }
    else if (type === 'chiquita') x = rnd(2.4, 4.2);
    else if (type === 'remate') x = rnd(5.0, 7.2);
    else if (type === 'globo') { x = rnd(8.2, 9.5); T = rnd(1.8, 2.2); }
    else if (cat === 'volley') x = rnd(6.5, 9.4);
    else x = rnd(5.5, 9.4);
    return { target: new THREE.Vector3(half * x, 0, z), T };
  }

  // Busca dónde puede golpear el siguiente jugador según su tipo de golpe
  function findContact(v, team, nextType, Rp) {
    const s = { p: B.p.clone(), v: v.clone() };
    const half = sgnOf(team), cat = catOf(nextType);
    let bounces = 0, wall = false;
    const cands = [];
    for (let k = 1; k <= 600; k++) {
      const ev = physStep(s);
      if (ev) {
        if (ev.type === 'floor') { if (ev.half !== half) return null; bounces++; if (bounces >= 2) break; }
        else if (ev.type === 'glass' || ev.type === 'mesh') { if (bounces === 0) break; wall = true; }
        else if (ev.type === 'net' || ev.type === 'out') break;
      }
      if (s.p.x * half < 0.6) continue;
      const ax = Math.abs(s.p.x), y = s.p.y;
      let ok = false;
      if (cat === 'air') ok = bounces === 0 && ax > 2.5 && ax < 9.3 && y > 1.95 && y < 2.95 && s.v.y < 0;
      else if (cat === 'volley') ok = bounces === 0 && ax > 1.3 && ax < 6.8 && y > 0.5 && y < 1.7;
      else ok = bounces === 1 && y > 0.35 && y < 1.35 && ax < 9.8;
      if (ok) cands.push({ t: k * DT, steps: k, p: s.p.clone(), wall });
    }
    if (!cands.length) return null;
    const reach = (c) => Math.max(0, Math.hypot(Rp.pos.x - c.p.x, Rp.pos.z - c.p.z) - 0.6) / 6.2 + 0.2 <= c.t;
    let pool = cands.filter(reach);
    if (nextType === 'salida') { const w = pool.filter((c) => c.wall); if (w.length) pool = w; }
    if (!pool.length) return Object.assign({ cheat: true }, cands[cands.length - 1]);
    if (cat === 'ground') return pool[Math.floor(pool.length * rnd(0.15, 0.6))];
    return pool[0];
  }

  /* --- ejecución del punto --- */
  const PT = { rec: null, k: 0, phase: 'idle', until: 0, contact: null, resolve: null, steps: 0, endAt: 0 };
  let simT = 0;
  const modes = ['red', 'fondo'];

  function place(p, x, z) { p.pos.set(x, 0, z); p.target.set(x, 0, z); p.vel.set(0, 0, 0); p.swing = null; p.active = false; p.boost = 1; }

  function setupPoint(rec) {
    flip = !!rec.flip;
    const [st, si] = rec.server, [rt, ri] = rec.receiver;
    const server = P[st][si], spart = P[st][1 - si];
    const recv = P[rt][ri], rpart = P[rt][1 - ri];
    const zs = (rec.even ? 1 : -1) * rightZ(st) * 2.3;
    place(server, sgnOf(st) * 8.4, zs);
    place(spart, sgnOf(st) * 3.2, -zs * 1.05);
    place(recv, sgnOf(rt) * 8.7, -zs * 1.12);
    place(rpart, sgnOf(rt) * 6.6, zs);
    players.forEach((p) => { p.facing = sgnOf(p.team) < 0 ? 0 : Math.PI; });
    modes[st] = 'red'; modes[rt] = 'fondo';
    B.live = false; B.por3 = false; B.v.set(0, 0, 0);
    trailPos.length = 0;
  }
  function toss(k) {
    const sh = PT.rec.shots[k];
    const sv = P[sh.t][sh.i];
    B.p.set(sv.pos.x - sgnOf(sh.t) * 0.2, 0.95, sv.pos.z + rightZ(sh.t) * 0.45);
    B.v.set(0, 0, 0); B.live = false;
    PT.phase = 'toss'; PT.until = simT + 0.75; PT.k = k;
    sv.swing = { t0: PT.until - 0.55 * 0.62, dur: 0.62, kind: 'forehand' };
  }

  function formation() {
    players.forEach((p) => {
      if (p.active) return;
      const depth = modes[p.team] === 'red' ? 3.3 : 8.2;
      let z = homeZ(p) + clamp(B.p.z * 0.3, -1, 1);
      const mate = P[p.team][1 - p.k];
      if (mate.active) z = clamp(mate.target.z * 0.35 + (homeZ(p) > 0 ? 1.8 : -1.8), -4, 4);
      p.target.set(sgnOf(p.team) * depth, 0, clamp(z, -4.2, 4.2));
    });
  }

  function hit(k) {
    const rec = PT.rec, sh = rec.shots[k];
    const hitter = P[sh.t][sh.i];
    hitter.active = false;
    modes[0] = sh.mode[0]; modes[1] = sh.mode[1];
    const half = -sgnOf(sh.t);       // mitad rival
    o.onShot(sh, k, rec);
    B.live = true;
    const next = rec.shots[k + 1];
    if (sh.res === 'ok' && next && next.type !== 'saque') {
      const Rp = P[next.t][next.i];
      let plan = null;
      for (let a = 0; a < 16 && !plan; a++) {
        const { target, T } = targetFor(sh.type, catOf(next.type), half, Rp, a, Rp.pos.z);
        const v = solve(B.p, target, T, true);
        const c = findContact(v, next.t, next.type, Rp);
        if (c) plan = { v, c };
      }
      if (!plan) { // sin solución limpia: bola profunda y el siguiente llega como pueda
        const v = solve(B.p, new THREE.Vector3(half * 7.5, 0, Rp.pos.z), 1.0, true);
        plan = { v, c: findContact(v, next.t, 'resto', Rp) || { steps: 120, t: 1, p: new THREE.Vector3(half * 8, 1, Rp.pos.z), cheat: true } };
      }
      B.v.copy(plan.v);
      const c = plan.c;
      const ov = catOf(next.type) === 'air';
      const hand = ov ? 1 : ((c.p.z - Rp.pos.z) * rightZ(next.t) >= -0.3 ? 1 : -1);
      Rp.active = true;
      Rp.boost = c.cheat ? 1.8 : 1.15;
      Rp.target.set(c.p.x + sgnOf(next.t) * (ov ? 0.3 : 0.25), 0, clamp(c.p.z - rightZ(next.t) * (ov ? 0.2 : 0.58) * hand, -4.8, 4.8));
      Rp.swing = { t0: simT + c.t - 0.55 * 0.62, dur: 0.62, kind: ov ? 'overhead' : hand > 0 ? 'forehand' : 'backhand' };
      PT.phase = 'flight'; PT.steps = 0; PT.contact = c; PT.k = k + 1;
      return;
    }
    // golpe final: ganador, error o falta de saque
    let v;
    if (sh.res === 'winner') {
      const opp = P[1 - sh.t];
      const zs = [-4.2, 4.2, -2.8, 2.8].sort((a, b) => Math.min(...opp.map((p) => Math.abs(p.pos.z - b))) - Math.min(...opp.map((p) => Math.abs(p.pos.z - a))));
      const z = zs[0];
      const f = FLIGHT[sh.type] || [0.8, 1];
      let x = sh.type === 'remate' ? rnd(5.5, 7.2) : sh.type === 'chiquita' ? rnd(2.4, 3.4) : sh.type === 'globo' ? 9.6 : sh.type === 'saque' ? rnd(5, 6.4) : rnd(6.5, 9.2);
      v = solve(B.p, new THREE.Vector3(half * x, 0, sh.type === 'saque' ? Math.sign(-B.p.z || 1) * rnd(3.2, 4.2) : z), rnd(f[0], f[1]), true);
      B.por3 = !!sh.por3;
      // los rivales intentan llegar, pero no llegan
      const land = new THREE.Vector3(half * x, 0, z);
      opp.forEach((p) => { p.active = true; p.target.lerpVectors(p.pos, land, 0.55); });
    } else {
      const err = sh.res === 'falta' ? (R() < 0.5 ? 'red' : 'larga') : sh.err;
      const z = clamp(B.p.z + rnd(-2, 2), -4, 4);
      if (err === 'red') {
        v = solve(B.p, new THREE.Vector3(half * rnd(3, 5), 0, z), 0.6, false);
        const tn = (0 - B.p.x) / v.x;
        for (let i = 0; i < 20; i++) { const yn = B.p.y + v.y * tn - 0.5 * G * tn * tn; if (yn < NET_H - 0.2) break; v.y -= 0.35; }
      } else if (err === 'larga') {
        v = solve(B.p, new THREE.Vector3(half * rnd(7.3, 8.6), 0, Math.sign(-B.p.z || 1) * rnd(1, 3.5)), 1.0, true);
      } else if (sh.type === 'globo' || sh.type === 'remate') {
        v = solve(B.p, new THREE.Vector3(half * rnd(13, 15), 0, z), sh.type === 'globo' ? 2.1 : 0.7, true);
      } else if (R() < 0.5) {
        v = solve(B.p, new THREE.Vector3(half * rnd(11.2, 12.5), 0, z), rnd(0.8, 1.0), true);
      } else {
        v = solve(B.p, new THREE.Vector3(half * rnd(4, 8), 0, Math.sign(z || 1) * 6.4), rnd(0.7, 0.9), true);
      }
    }
    B.v.copy(v);
    if (sh.res === 'falta') { PT.phase = 'fault'; PT.until = simT + 1.6; PT.k = k + 1; return; }
    PT.phase = 'end'; PT.until = simT + 2.2;
  }

  function stepPoint() {
    simT += DT;
    if (PT.phase === 'idle' || PT.phase === 'done') return;
    if (PT.phase === 'toss') {
      const left = PT.until - simT;
      const k = clamp(1 - left / 0.75, 0, 1);
      B.p.y = k < 0.45 ? 0.95 - (k / 0.45) * 0.9 : 0.05 + ((k - 0.45) / 0.55) * 0.75;
      if (left <= 0) { B.p.y = 0.8; hit(PT.k); }
      return;
    }
    if (B.live) {
      const ev = physStep(B);
      if (ev && ev.type === 'floor' && B.por3 && PT.phase === 'end') { B.v.y = 12; B.v.z = Math.sign(B.p.z || 1) * 8; B.por3 = false; }
      if (ev && ev.type === 'out') B.live = false;
      if (ev && (ev.type === 'glass' || ev.type === 'mesh')) o.onFx(ev.type);
    }
    if (PT.phase === 'flight') {
      PT.steps++;
      if (PT.steps >= PT.contact.steps) hit(PT.k);
      return;
    }
    if (PT.phase === 'fault' && simT >= PT.until) { toss(PT.k); return; }
    if (PT.phase === 'end' && simT >= PT.until) finishPoint();
  }
  function finishPoint() {
    PT.phase = 'done';
    players.forEach((p) => { p.active = false; });
    const r = PT.resolve; PT.resolve = null;
    if (r) r();
  }

  function stepPlayers(dt) {
    if (PT.phase !== 'idle' && PT.phase !== 'done') formation();
    players.forEach((p) => {
      const d = new THREE.Vector3().subVectors(p.target, p.pos); d.y = 0;
      const dist = d.length();
      const vmax = p.maxSpeed * p.boost;
      const want = dist > 0.04 ? d.multiplyScalar(Math.min(vmax, dist * 4.5) / dist) : d.set(0, 0, 0);
      p.vel.lerp(want, clamp(dt * 8, 0, 1));
      p.pos.addScaledVector(p.vel, dt);
      const h = sgnOf(p.team);
      p.pos.x = h < 0 ? clamp(p.pos.x, -9.75, -0.4) : clamp(p.pos.x, 0.4, 9.75);
      p.pos.z = clamp(p.pos.z, -4.8, 4.8);
      p.speedNow = p.vel.length();
      p.runPhase += dt * (4 + p.speedNow * 2.3);
      p.lateralNow = lerp(p.lateralNow, clamp((p.vel.z * rightZ(p.team)) / 5, -1, 1), dt * 5);
      const base = h < 0 ? 0 : Math.PI;
      const toBall = Math.atan2(-(B.p.z - p.pos.z), B.p.x - p.pos.x);
      let dyaw = Math.atan2(Math.sin(toBall - base), Math.cos(toBall - base));
      dyaw = clamp(dyaw, -0.9, 0.9) * 0.6;
      const diff = Math.atan2(Math.sin(base + dyaw - p.facing), Math.cos(base + dyaw - p.facing));
      p.facing += diff * clamp(dt * 6, 0, 1);
      p.body.root.position.copy(p.pos);
      p.body.root.rotation.y = p.facing;
    });
  }

  /* --- cámaras --- */
  const cams = {
    tv: { pos: new THREE.Vector3(-17.5, 9.6, 0), look: new THREE.Vector3(1.4, 0, 0), fov: 40 },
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
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    renderer.setSize(w, h); if (composer) composer.setSize(w, h);
    camera.aspect = w / h;
    const port = w / h < 1;
    cams.tv.fov = port ? 60 : 40; cams.tv.pos.set(port ? -14.5 : -17.5, port ? 13.5 : 9.6, 0); cams.tv.look.set(port ? 0.4 : 1.4, 0, 0);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();

  let excite = 0;
  function syncVisuals() {
    ball.position.copy(B.p);
    trailPos.unshift(B.p.clone()); if (trailPos.length > 40) trailPos.pop();
    trail.forEach((m, i) => { const q = trailPos[i * 2 + 2]; m.visible = !!q && B.live; if (q) m.position.copy(q); });
    players.forEach((p) => posePlayer(p, simT));
    excite = Math.max(0, excite - 0.01);
    updateCrowd(simT, excite);
  }
  function draw() { if (composer) composer.render(); else renderer.render(scene, camera); }

  let acc = 0, last = performance.now(), running = !o.manual, paused = false, speed = 1;
  function advance(sec) {
    acc += sec;
    let guard = 0;
    while (acc >= DT && guard++ < 2000) { stepPoint(); stepPlayers(DT); acc -= DT; }
  }
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!paused && !document.hidden) { advance(dt * speed); placeCamera(false); syncVisuals(); draw(); }
    requestAnimationFrame(loop);
  }
  placeCamera(true);
  if (running) requestAnimationFrame(loop);

  // pose inicial: los cuatro en su sitio
  setupPoint({ server: [0, 0], receiver: [1, 0], even: true, flip: false, shots: [] });
  syncVisuals(); draw();

  const api = {
    /* Reproduce un punto del motor. Devuelve una promesa que se cumple al terminar. */
    playPoint(rec) {
      return new Promise((resolve) => {
        if (PT.resolve) PT.resolve();
        setupPoint(rec);
        PT.rec = rec; PT.resolve = resolve;
        toss(0);
        if (rec.key) excite = 0.6;
      });
    },
    skipPoint() { if (PT.resolve) { B.live = false; finishPoint(); } },
    celebrate() { excite = 1; },
    setSpeed(s) { speed = s; },
    setPaused(v) { paused = !!v; last = performance.now(); },
    setCamera(n) { if (cams[n]) { camName = n; placeCamera(true); } },
    // modo captura: avanza el tiempo a mano
    step(sec) { advance(sec); placeCamera(true); syncVisuals(); draw(); },
    tick(sec) { advance(sec); },
    get phase() { return PT.phase; },
    get shotIndex() { return PT.k; },
    dispose() {
      running = false;
      window.removeEventListener('resize', resize);
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  };
  return api;
}
