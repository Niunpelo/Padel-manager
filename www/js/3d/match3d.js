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
import { ShaderPass } from './vendor/addons/postprocessing/ShaderPass.js';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/addons/utils/SkeletonUtils.js';

/* Personajes con esqueleto (glTF con animaciones Idle y Run, esqueleto de Mixamo) */
export function loadCharacter(url) {
  return new Promise((resolve, reject) => new GLTFLoader().load(url, resolve, undefined, reject));
}
function makeSkinnedPlayer(gltf, kit) {
  const root = new THREE.Group();
  const model = SkeletonUtils.clone(gltf.scene);
  model.rotation.y = Math.PI / 2; // los modelos de Mixamo miran a +z; nuestros jugadores, a +x
  root.add(model);
  const tint = new THREE.Color(kit.shirt);
  model.traverse((n) => {
    if (n.isMesh) {
      n.castShadow = true; n.frustumCulled = false;
      n.material = n.material.clone();
      if (n.material.color) n.material.color.lerp(tint, 0.45);
    }
  });
  const bone = (name) => { let b = null; model.traverse((n) => { if (!b && n.isBone && n.name.replace('mixamorig:', '').replace('mixamorig', '') === name) b = n; }); return b; };
  const B = { spine: bone('Spine1'), rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'), lArm: bone('LeftArm'), hips: bone('Hips') };
  const mixer = new THREE.AnimationMixer(model);
  const clip = (n) => gltf.animations.find((a) => a.name.toLowerCase() === n);
  const idle = mixer.clipAction(clip('idle')), run = mixer.clipAction(clip('run'));
  idle.play(); run.play(); run.setEffectiveWeight(0);
  // pala en la mano derecha (compensando la escala del hueso)
  const racket = new THREE.Group();
  const geo = new THREE.ExtrudeGeometry(racketShape(), { depth: 0.032, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 2, curveSegments: 24 });
  geo.translate(0, 0, -0.016);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 0.14) / 0.28, (uv.getY(i) + 0.42) / 0.32);
  const face = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: racketFaceTexture(kit.racket), roughness: 0.3 }), new THREE.MeshStandardMaterial({ color: kit.racket, roughness: 0.25, metalness: 0.4 })]);
  face.castShadow = true; racket.add(face);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.14, 10), new THREE.MeshStandardMaterial({ color: 0x15161a })); grip.position.y = -0.01; racket.add(grip);
  if (B.rHand) {
    model.updateMatrixWorld(true);
    const ws = new THREE.Vector3(); B.rHand.getWorldScale(ws);
    racket.scale.setScalar(1 / (ws.x || 1));
    racket.position.set(0, 0.08 / (ws.x || 1), 0.02 / (ws.x || 1));
    racket.rotation.set(0, 0, Math.PI);
    B.rHand.add(racket);
  }
  return { root, skinned: true, mixer, idle, run, bones: B, racket };
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function poseSkinned(p, t, dt) {
  const b = p.body;
  const w = clamp(p.speedNow / 3.5, 0, 1);
  b.run.setEffectiveWeight(w); b.idle.setEffectiveWeight(1 - w);
  b.run.timeScale = 0.6 + w * 0.6;
  b.mixer.update(dt);
  const s = p.swing;
  if (s) {
    const k = (t - s.t0) / s.dur;
    if (k >= 0 && k <= 1) {
      const back = smooth(clamp(k / 0.5, 0, 1)), fwd = smooth(clamp((k - 0.45) / 0.4, 0, 1));
      const B = b.bones;
      const add = (bone, x, y, z) => { if (!bone) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.multiply(_q); };
      if (s.kind === 'overhead') {
        add(B.rArm, 0, 0, -lerp(0, 2.2, back) + fwd * 1.8);
        add(B.rFore, 0, 0, -lerp(0, 1.2, back) * (1 - fwd));
        add(B.spine, 0, lerp(0, -0.5, back) + fwd * 0.9, 0);
      } else {
        const dir = s.kind === 'backhand' ? -1 : 1;
        add(B.spine, 0, (lerp(0, -0.8, back) + fwd * 1.5) * dir, 0);
        add(B.rArm, lerp(0, -0.9, back) * dir + fwd * 1.6 * dir, 0, -0.9);
        add(B.rFore, 0, 0, -0.4);
      }
    } else if (k > 1) p.swing = null;
  } else {
    // pala preparada delante
    const B = b.bones;
    if (B.rArm) { _q.setFromEuler(_e.set(0.3, 0, -0.9 + w * 0.5)); B.rArm.quaternion.multiply(_q); }
    if (B.rFore) { _q.setFromEuler(_e.set(0, -0.9 + w * 0.4, 0)); B.rFore.quaternion.multiply(_q); }
  }
}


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
function turfDetail() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * w, y = Math.random() * h, l = Math.random();
      g.strokeStyle = l < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y + 2 + Math.random() * 3); g.stroke();
    }
  }, { repeat: [80, 40], color: false });
}
function ballTexture() {
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#e6f53a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = 'rgba(255,255,200,' + Math.random() * 0.25 + ')'; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 5;
    g.beginPath();
    for (let x = 0; x <= w; x += 2) { const y = h / 2 + Math.sin((x / w) * Math.PI * 4) * h * 0.28; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
  });
}
function blobTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}
function logoTexture(text) {
  return canvasTex(1024, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = 'italic 900 86px Arial Narrow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillText(text, w / 2, h / 2 + 4);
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
// Perfil de revolución: puntos [radio, altura] de arriba abajo
function lathe(pts, segs) {
  const v = pts.slice().reverse().map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  return new THREE.LatheGeometry(v, segs || 20);
}
let fabricBump = null;
function fabricTexture() {
  if (fabricBump) return fabricBump;
  fabricBump = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) { g.fillStyle = 'rgba(255,255,255,' + (0.08 + Math.random() * 0.08) + ')'; g.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x += 2) { g.fillStyle = 'rgba(0,0,0,' + (0.06 + Math.random() * 0.06) + ')'; g.fillRect(x, 0, 1, h); }
  }, { repeat: [6, 6], color: false });
  return fabricBump;
}
function racketShape() {
  const s = new THREE.Shape();
  const cy = -0.255, rx = 0.13, ry = 0.15, n = 48;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const sx = Math.sin(t), cyy = Math.cos(t);
    const x = rx * Math.sign(sx) * Math.pow(Math.abs(sx), 0.8) * (cyy > 0 ? 1 - 0.12 * cyy : 1);
    const y = cy + ry * cyy;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  return s;
}

function makePlayer(kit, look) {
  look = look || {};
  const bump = fabricTexture();
  const skin = new THREE.MeshStandardMaterial({ color: kit.skin, roughness: 0.55 });
  const cloth = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r || 0.82, bumpMap: bump, bumpScale: 0.6 });
  const shirt = cloth(kit.shirt), trim = cloth(kit.trim, 0.7), shorts = cloth(kit.shorts, 0.85);
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  const sole = new THREE.MeshStandardMaterial({ color: kit.trim, roughness: 0.5 });
  const hair = new THREE.MeshStandardMaterial({ color: kit.hair, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.6 });

  const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };
  const sph = (r, mat, sx, sy, sz) => { const m = mesh(new THREE.SphereGeometry(r, 18, 12), mat); m.scale.set(sx || 1, sy || 1, sz || 1); return m; };

  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.95; root.add(hips);

  // pantalón: cintura y perneras
  const pelvis = mesh(lathe([[0.15, 0.08], [0.158, 0.0], [0.168, -0.08], [0.16, -0.13]], 22), shorts);
  pelvis.scale.set(0.7, 1, 1); hips.add(pelvis);

  const spine = new THREE.Group(); spine.position.y = 0.06; hips.add(spine);
  // torso con pecho, cintura y hombros
  const torso = mesh(lathe([[0.06, 0.5], [0.13, 0.47], [0.185, 0.42], [0.19, 0.34], [0.175, 0.22], [0.155, 0.1], [0.158, 0.0], [0.176, -0.08]], 24), shirt);
  torso.scale.set(0.66, 1, 1); spine.add(torso);
  const stripe = mesh(new THREE.CylinderGeometry(0.192, 0.186, 0.035, 24, 1, true), trim);
  stripe.scale.set(0.66, 1, 1); stripe.position.y = 0.3; spine.add(stripe);
  const collar = mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 18), trim);
  collar.rotation.x = Math.PI / 2; collar.scale.set(1, 0.8, 1); collar.position.y = 0.49; spine.add(collar);
  const neck = mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.1, 12), skin); neck.position.y = 0.53; spine.add(neck);

  // cabeza
  const head = new THREE.Group(); head.position.y = 0.66; spine.add(head);
  const skull = mesh(lathe([[0, 0.125], [0.05, 0.12], [0.085, 0.09], [0.098, 0.04], [0.096, -0.01], [0.085, -0.05], [0.065, -0.085], [0.035, -0.105], [0, -0.11]], 20), skin);
  skull.scale.set(1.08, 1, 0.92); head.add(skull);
  const nose = mesh(new THREE.ConeGeometry(0.016, 0.04, 8), skin); nose.rotation.z = -Math.PI / 2; nose.position.set(0.108, -0.005, 0); head.add(nose);
  [-1, 1].forEach((s) => {
    const eye = sph(0.011, dark); eye.position.set(0.09, 0.022, s * 0.033); head.add(eye);
    const brow = mesh(new THREE.BoxGeometry(0.012, 0.008, 0.034), hair); brow.position.set(0.094, 0.045, s * 0.033); brow.rotation.x = s * 0.15; head.add(brow);
    const ear = sph(0.022, skin, 0.5, 1, 0.35); ear.position.set(-0.005, 0.0, s * 0.092); head.add(ear);
  });
  if (look.cap) {
    const capTop = mesh(new THREE.SphereGeometry(0.104, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), trim);
    capTop.scale.set(1.1, 0.85, 0.96); capTop.position.y = 0.04; head.add(capTop);
    const brim = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 16, 1, false, -Math.PI / 2, Math.PI), trim);
    brim.scale.set(1.25, 1, 1.05); brim.position.set(0.075, 0.045, 0); brim.rotation.z = -0.12; head.add(brim);
  } else {
    const top = mesh(new THREE.SphereGeometry(0.104, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair);
    top.scale.set(1.12, 1.0, 0.98); top.position.set(-0.008, 0.03, 0); top.rotation.z = 0.2; head.add(top);
    const back = sph(0.09, hair, 0.9, 0.85, 1.02); back.position.set(-0.045, 0.0, 0); head.add(back);
    const band = mesh(new THREE.TorusGeometry(0.098, 0.012, 6, 24), trim);
    band.rotation.x = Math.PI / 2; band.scale.set(1.1, 0.95, 1); band.position.y = 0.06; head.add(band);
  }

  function arm(side) {
    const sh = new THREE.Group(); sh.position.set(0, 0.41, 0.2 * side); spine.add(sh);
    sh.add(sph(0.062, shirt));
    const sleeve = mesh(lathe([[0.064, 0.0], [0.062, -0.06], [0.058, -0.12]], 14), shirt); sh.add(sleeve);
    const upper = mesh(lathe([[0.05, -0.08], [0.052, -0.13], [0.043, -0.24], [0.038, -0.28]], 12), skin); sh.add(upper);
    const el = new THREE.Group(); el.position.y = -0.28; sh.add(el);
    el.add(sph(0.038, skin));
    const fore = mesh(lathe([[0.039, 0.0], [0.041, -0.06], [0.03, -0.2], [0.026, -0.23]], 12), skin); el.add(fore);
    const band = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 12), white); band.position.y = -0.2; el.add(band);
    const hand = new THREE.Group(); hand.position.y = -0.255; el.add(hand);
    hand.add(sph(0.04, skin, 0.9, 1.25, 0.8));
    return { sh, el, hand };
  }
  const R = arm(1), L = arm(-1);

  function leg(side) {
    const hp = new THREE.Group(); hp.position.set(0, -0.06, 0.09 * side); hips.add(hp);
    const shortLeg = mesh(lathe([[0.09, 0.02], [0.094, -0.1], [0.098, -0.2]], 16), shorts); hp.add(shortLeg);
    const thigh = mesh(lathe([[0.082, -0.08], [0.08, -0.18], [0.068, -0.3], [0.052, -0.42]], 14), skin); hp.add(thigh);
    const kn = new THREE.Group(); kn.position.y = -0.43; hp.add(kn);
    kn.add(sph(0.05, skin));
    const calf = mesh(lathe([[0.05, 0.0], [0.06, -0.09], [0.054, -0.18], [0.036, -0.32]], 14), skin); kn.add(calf);
    const sock = mesh(new THREE.CylinderGeometry(0.04, 0.038, 0.12, 12), white); sock.position.y = -0.37; kn.add(sock);
    const ank = new THREE.Group(); ank.position.y = -0.43; kn.add(ank);
    const shoe = mesh(new THREE.CapsuleGeometry(0.045, 0.17, 4, 10), white);
    shoe.rotation.z = Math.PI / 2; shoe.scale.set(0.95, 1, 1.12); shoe.position.set(0.05, -0.015, 0); ank.add(shoe);
    const sl = mesh(new THREE.BoxGeometry(0.27, 0.022, 0.095), sole); sl.position.set(0.05, -0.056, 0); ank.add(sl);
    const swoosh = mesh(new THREE.BoxGeometry(0.12, 0.018, 0.102), sole); swoosh.position.set(0.04, -0.01, 0); swoosh.rotation.z = 0.25; ank.add(swoosh);
    return { hp, kn, ank };
  }
  const LL = leg(-1), RL = leg(1);

  // pala con forma de lágrima, agujeros y empuñadura
  const racket = new THREE.Group();
  const grip = mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.14, 10), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 }));
  grip.position.y = -0.01; racket.add(grip);
  const geo = new THREE.ExtrudeGeometry(racketShape(), { depth: 0.032, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 2, curveSegments: 24 });
  geo.translate(0, 0, -0.016);
  const faceMat = new THREE.MeshStandardMaterial({ map: racketFaceTexture(kit.racket), roughness: 0.3, metalness: 0.15 });
  const rimMat = new THREE.MeshStandardMaterial({ color: kit.racket, roughness: 0.25, metalness: 0.4 });
  // las tapas de la extrusión usan la textura en coordenadas del plano: la ajustamos a la cabeza de la pala
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 0.14) / 0.28, (uv.getY(i) + 0.42) / 0.32);
  const face = mesh(geo, [faceMat, rimMat]); racket.add(face);
  const throat = mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), rimMat); throat.position.y = -0.085; racket.add(throat);
  R.hand.add(racket);

  root.userData.parts = { hips, spine, head };
  return { root, hips, spine, head, R, L, LL, RL, racket };
}

/* Pose del jugador: espera, carrera, saltito de espera y golpes. */
function posePlayer(p, t) {
  const b = p.body;
  const run = clamp(p.speedNow / 5, 0, 1);
  const ph = p.runPhase;
  const crouch = 0.32 + 0.14 * (1 - run);
  const sw = Math.sin(ph) * 0.9 * run;
  const lateral = p.lateralNow;

  // saltito de espera (split step) cuando golpea el rival
  let hop = 0;
  if (p.split != null) { const k = (t - p.split) / 0.32; if (k >= 0 && k <= 1) hop = Math.sin(k * Math.PI); }

  b.LL.hp.rotation.z = crouch + sw; b.RL.hp.rotation.z = crouch - sw;
  b.LL.kn.rotation.z = -(crouch * 1.7) - Math.max(0, -Math.sin(ph)) * 1.3 * run - hop * 0.3;
  b.RL.kn.rotation.z = -(crouch * 1.7) - Math.max(0, Math.sin(ph)) * 1.3 * run - hop * 0.3;
  b.LL.ank.rotation.z = crouch * 0.7; b.RL.ank.rotation.z = crouch * 0.7;
  const spread = 0.16 + lateral * 0.25 + hop * 0.1;
  b.LL.hp.rotation.x = spread; b.RL.hp.rotation.x = -spread + lateral * 0.5;
  b.hips.position.y = 0.95 - crouch * 0.14 + Math.abs(Math.cos(ph)) * 0.05 * run + hop * 0.07;
  b.spine.rotation.z = -(0.16 + run * 0.18);
  b.spine.rotation.y = Math.sin(ph) * 0.12 * run; b.spine.rotation.x = -lateral * 0.12;
  b.head.rotation.z = 0.12 + run * 0.1;

  // espera: pala delante a la altura del pecho, la otra mano en el corazón de la pala
  if (run > 0.35) {
    b.L.sh.rotation.set(-0.15, 0, 0.35 - sw * 0.9);
    b.L.el.rotation.set(0, 0, 1.3);
    b.R.sh.rotation.set(0.15, 0, 0.35 + sw * 0.9);
    b.R.el.rotation.set(0, 0, 1.25);
    b.racket.rotation.set(-0.2, 0, 1.3);
  } else {
    b.L.sh.rotation.set(0.55, 0, 0.75);
    b.L.el.rotation.set(0, 0, 1.35);
    b.R.sh.rotation.set(-0.25, 0, 0.8);
    b.R.el.rotation.set(0, 0, 1.15);
    b.racket.rotation.set(0.1, 0.3, 1.65);
  }

  const s = p.swing;
  if (s) {
    const k = (t - s.t0) / s.dur; // impacto hacia 0.55
    if (k >= 0 && k <= 1) {
      const back = smooth(clamp(k / 0.5, 0, 1));
      const fwd = smooth(clamp((k - 0.45) / 0.4, 0, 1));
      if (s.kind === 'overhead') {
        b.R.sh.rotation.set(0.3, 0, lerp(0.6, 3.0, back) - fwd * 1.6);
        b.R.el.rotation.set(0, 0, lerp(1.1, 1.9, back) * (1 - fwd) + 0.15 * fwd);
        b.L.sh.rotation.set(-0.2, 0, lerp(0.6, 2.7, back) * (1 - fwd * 0.7));
        b.L.el.rotation.set(0, 0, 0.3);
        b.spine.rotation.y = lerp(0, -0.8, back) + fwd * 1.2;
        b.spine.rotation.z = -0.05 - fwd * 0.45;
        b.racket.rotation.set(0, 0, lerp(1.4, 2.4, back) * (1 - fwd));
        b.hips.position.y += Math.sin(clamp(k, 0, 1) * Math.PI) * 0.06;
      } else {
        const dir = s.kind === 'backhand' ? -1 : 1;
        b.spine.rotation.y = lerp(0, -1.0 * dir, back) + fwd * 1.9 * dir;
        if (dir > 0) {
          b.R.sh.rotation.set(lerp(0.35, 1.35, back) - fwd * 0.5, lerp(0, 1.0, back) - fwd * 2.2, lerp(0.55, 0.9, back) + fwd * 0.7);
          b.R.el.rotation.set(0, 0, lerp(1.15, 0.35, back));
          b.L.sh.rotation.set(-0.3, 0, 0.6 + back * 0.4 - fwd * 0.6);
        } else {
          b.R.sh.rotation.set(lerp(0.35, -0.9, back) + fwd * 2.2, lerp(0, -1.2, back) + fwd * 2.0, lerp(0.55, 1.2, back));
          b.R.el.rotation.set(0, 0, lerp(1.15, 0.6, back) - fwd * 0.4);
          b.L.sh.rotation.set(-0.25 - back * 0.6 + fwd * 0.6, 0, 0.5 + back * 0.8);
        }
        b.racket.rotation.set(-0.3, 0, lerp(1.4, 0.4, back));
        // flexión de piernas al golpear
        b.hips.position.y -= Math.sin(clamp(k, 0, 1) * Math.PI) * 0.05;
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
  const V = Object.assign({ tier: 3, indoor: true, time: 'night', wind: 0 }, o.venue || {});
  const outdoor = !V.indoor;
  const SKY = { day: ['#7fb4ea', '#cfe3f5', 0xfff4e0, 3.2, [12, 22, 8]], sunset: ['#2b3a6b', '#f0a060', 0xffb070, 2.4, [-18, 7, 10]] };

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(o.pixelRatio);
  renderer.shadowMap.enabled = o.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  if (outdoor) {
    const sky = SKY[V.time === 'sunset' ? 'sunset' : 'day'];
    scene.background = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, sky[0]); gr.addColorStop(0.75, sky[1]); gr.addColorStop(1, sky[1]); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    scene.fog = new THREE.Fog(new THREE.Color(sky[1]), 40, 110);
  } else {
    scene.background = new THREE.Color(0x05070d);
    scene.fog = new THREE.Fog(0x05070d, 30, 70);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);

  /* --- suelo --- */
  const arenaFloor = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), new THREE.MeshStandardMaterial({ color: outdoor ? (V.time === 'sunset' ? 0x7a6f66 : 0x5f646a) : 0x1a2232, roughness: 0.95 }));
  arenaFloor.rotation.x = -Math.PI / 2; arenaFloor.position.y = -0.005; arenaFloor.receiveShadow = true; scene.add(arenaFloor);
  const detail0 = turfDetail();
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(24, 13.6), new THREE.MeshStandardMaterial({ map: turfTexture(V.apron || (V.color ? '#1f5e3f' : '#1b3f86')), roughness: 0.95, bumpMap: detail0, bumpScale: 1.2 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.002; apron.receiveShadow = true; scene.add(apron);
  const detail = turfDetail();
  const court = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.MeshStandardMaterial({ map: turfTexture(V.color || o.court.color), roughness: 0.92, metalness: 0, bumpMap: detail, bumpScale: 1.4 }));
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
        if (R() > FILL) continue;
        crowd.push({ g, x: x + R.range(-0.08, 0.08), y: 1.05 + r * 0.45 + 0.45, z: r * 0.85 + 0.45 });
      }
    }
    if (V.tier >= 1) {
      const led = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), new THREE.MeshBasicMaterial({ map: ledTexture('PADEL MANAGER · ' + ['OPEN', 'MÁSTER', 'GRAN PREMIO', 'MAJOR'][V.tier], '#e4ef3a') }));
      led.material.map.repeat.set(len / 20, 1); led.position.set(0, 0.45, -0.02); led.material.toneMapped = false; led.material.color.setScalar(outdoor ? 1 : 1.15); g.add(led);
    }
    return g;
  }
  // el club crece: de cuatro gradas de barrio a un estadio lleno
  const ROWS = [2, 4, 7, 9][V.tier], FILL = [0.35, 0.6, 0.85, 0.94][V.tier];
  stand(0, 7.6, V.tier === 0 ? 12 : 30, 0, ROWS);
  if (V.tier >= 1) stand(0, -7.6, 30, Math.PI, ROWS);
  if (V.tier >= 2) stand(13.6, 0, 18, Math.PI / 2, ROWS - 1);
  if (outdoor) {
    // alrededores: muro bajo, árboles y edificios lejanos
    const wall = new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.9 });
    const trunk = new THREE.MeshStandardMaterial({ color: 0x6b5236, roughness: 0.9 });
    const leaf = new THREE.MeshStandardMaterial({ color: V.time === 'sunset' ? 0x2f5a3a : 0x3f7a45, roughness: 0.85 });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, rr = 26 + R() * 8;
      const x = Math.cos(a) * rr * 1.2, z = Math.sin(a) * rr * 0.8;
      const h = 4 + R() * 4;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, h, 7), trunk); tr.position.set(x, h / 2, z); tr.castShadow = true; arena.add(tr);
      const cr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 + R(), 1), leaf); cr.position.set(x, h + 0.8, z); cr.scale.y = 0.8; cr.castShadow = true; arena.add(cr);
    }
    const bld = new THREE.MeshStandardMaterial({ color: V.time === 'sunset' ? 0x5a5260 : 0xcfd3da, roughness: 0.95 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.2, rr = 60 + R() * 15;
      const w = 6 + R() * 10, h = 6 + R() * 16;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.7), bld); b.position.set(Math.cos(a) * rr, h / 2, Math.sin(a) * rr); arena.add(b);
    }
    [[0, 12], [0, -12]].forEach(([x, z]) => { const mw = new THREE.Mesh(new THREE.BoxGeometry(40, 1.2, 0.3), wall); mw.position.set(x, 0.6, z); mw.receiveShadow = true; arena.add(mw); });
  }
  // banderas en las esquinas: se mueven con el viento
  const flags = [];
  if (outdoor) {
    const pole = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.4 });
    const cloth = [0xe4ef3a, 0xffffff, 0x1e55c6, 0xd8262f];
    [[-11.5, 6.8], [11.5, 6.8], [-11.5, -6.8], [11.5, -6.8]].forEach(([x, z], i) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 7, 8), pole); p.position.set(x, 3.5, z); arena.add(p);
      const geo = new THREE.PlaneGeometry(1.4, 0.9, 12, 4); geo.translate(0.7, 0, 0);
      const fl = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: cloth[i], side: THREE.DoubleSide, roughness: 0.8 }));
      fl.position.set(x, 6.4, z); fl.castShadow = true; arena.add(fl);
      flags.push({ mesh: fl, base: geo.attributes.position.array.slice(), ph: R() * 6 });
    });
  }
  function updateFlags(t) {
    const w = clamp(V.wind / 25, 0.08, 1.2);
    flags.forEach((f) => {
      const pos = f.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const bx = f.base[i * 3], by = f.base[i * 3 + 1];
        const k = bx / 1.4;
        pos.setZ(i, Math.sin(t * (3 + w * 5) + k * 5 + f.ph) * 0.22 * k * (0.4 + w));
        pos.setX(i, bx * (0.55 + 0.45 * Math.min(1, w)));
        pos.setY(i, by - (1 - Math.min(1, w)) * k * 0.5);
      }
      pos.needsUpdate = true;
      f.mesh.rotation.y = 0.6;
    });
  }
  // público instanciado
  const bodyGeo = lathe([[0.07, 0.36], [0.17, 0.3], [0.19, 0.2], [0.17, 0.0], [0.16, -0.22]], 10);
  bodyGeo.scale(1, 1, 0.75);
  const headGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const hairGeo = new THREE.SphereGeometry(0.105, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowd.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowd.length);
  const hairs = new THREE.InstancedMesh(hairGeo, new THREE.MeshStandardMaterial({ roughness: 0.95 }), crowd.length);
  const hairCols = [0x1a1410, 0x2b1d14, 0x4a3020, 0x6b5a3a, 0x9a9a9a, 0x14110f];
  const palette = [0xe9e9e9, 0x1d3f8f, 0x24262b, 0xd23a3a, 0xe4ef3a, 0x3a7a4a, 0x8a5cc7, 0xf08a2c, 0x5aa9e6, 0x111111, 0xc7c7c7];
  const skins = [0xf1c7a5, 0xd9a47c, 0xb57a52, 0x8a5636, 0xf4d2b6];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const crowdBase = [];
  crowd.forEach((c, i) => {
    c.g.updateMatrixWorld(true);
    v.set(c.x, c.y, c.z).applyMatrix4(c.g.matrixWorld);
    const yaw = c.g.rotation.y + Math.PI;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    crowdBase.push({ x: v.x, y: v.y, z: v.z, q: q.clone(), ph: R() * 6.28, amp: R.chance(0.3) ? 0.06 : 0.015, s: 0.88 + R() * 0.24 });
    hairs.setColorAt(i, new THREE.Color(hairCols[Math.floor(R() * hairCols.length)]));
    bodies.setColorAt(i, new THREE.Color(palette[Math.floor(R() * palette.length)]).multiplyScalar(0.5));
    heads.setColorAt(i, new THREE.Color(skins[Math.floor(R() * skins.length)]).multiplyScalar(0.6));
  });
  function updateCrowd(t, excite) {
    crowdBase.forEach((c, i) => {
      const j = Math.max(0, Math.sin(t * 7 + c.ph)) * c.amp * (1 + excite * 4);
      sc.setScalar(c.s);
      m4.compose(v.set(c.x, c.y + j, c.z), c.q, sc); bodies.setMatrixAt(i, m4);
      m4.compose(v.set(c.x, c.y + 0.47 * c.s + j, c.z), c.q, sc); heads.setMatrixAt(i, m4);
      m4.compose(v.set(c.x, c.y + 0.49 * c.s + j, c.z), c.q, sc); hairs.setMatrixAt(i, m4);
    });
    sc.setScalar(1);
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; hairs.instanceMatrix.needsUpdate = true;
  }
  arena.add(bodies, heads, hairs);

  // techo con focos (solo bajo techo)
  if (!outdoor) {
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); lampMat.color.setScalar(6);
  const truss = new THREE.MeshStandardMaterial({ color: 0x0a0b0f, roughness: 0.7, metalness: 0.5 });
  [-1, 1].forEach((sz) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.3, 0.3), truss); beam.position.set(0, 11, sz * 6.5); arena.add(beam);
    for (let i = -2; i <= 2; i++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.5), lampMat); lamp.position.set(i * 4.6, 10.8, sz * 6.5); arena.add(lamp);
    }
  });
  }
  const spots = [];
  if (outdoor) {
    const sky = SKY[V.time === 'sunset' ? 'sunset' : 'day'];
    scene.add(new THREE.HemisphereLight(V.time === 'sunset' ? 0xffc89a : 0xcfe3ff, 0x6a6458, V.time === 'sunset' ? 0.9 : 1.3));
    const sun = new THREE.DirectionalLight(sky[2], sky[3]);
    sun.position.set(...sky[4]); sun.target.position.set(0, 0, 0);
    if (o.shadows) {
      sun.castShadow = true; sun.shadow.mapSize.set(o.quality === 'high' ? 2048 : 1024, o.quality === 'high' ? 2048 : 1024);
      const c = sun.shadow.camera; c.left = -14; c.right = 14; c.top = 10; c.bottom = -10; c.near = 1; c.far = 60;
      sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
    }
    scene.add(sun, sun.target);
    renderer.toneMappingExposure = V.time === 'sunset' ? 1.0 : 0.78;
  } else scene.add(new THREE.HemisphereLight(0xb8c8ff, 0x1a2030, 0.6));
  (outdoor ? [] : [[-6, 6.5], [6, 6.5], [-6, -6.5], [6, -6.5]]).forEach(([x, z], i) => {
    const sp = new THREE.SpotLight(0xfff6ea, 125, 40, 0.62, 0.6, 1.6);
    sp.position.set(x, 10.8, z); sp.target.position.set(x * 0.45, 0, -z * 0.15);
    if (o.shadows && i < (o.quality === 'high' ? 4 : 2)) {
      sp.castShadow = true; sp.shadow.mapSize.set(2048, 2048); sp.shadow.bias = -0.0004; sp.shadow.normalBias = 0.02; sp.shadow.radius = 3;
      sp.shadow.camera.near = 4; sp.shadow.camera.far = 25;
    }
    scene.add(sp, sp.target); spots.push(sp);
  });
  const logo = logoTexture('PADEL MANAGER');
  [-1, 1].forEach((sx) => {
    const lg = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.52), new THREE.MeshBasicMaterial({ map: logo, transparent: true, depthWrite: false, opacity: 0.7 }));
    lg.position.set(sx * 10.0, 0.42, 0); lg.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2; scene.add(lg);
  });
  // los cristales reflejan el pabellón de verdad (gradas y focos), no un estudio genérico
  try {
    const cubeRT = new THREE.WebGLCubeRenderTarget(o.quality === 'high' ? 256 : 128, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(0.1, 80, cubeRT);
    cubeCam.position.set(0, 1.6, 0); scene.add(cubeCam);
    updateCrowd(0, 0);
    cubeCam.update(renderer, scene);
    scene.environment = pmrem.fromCubemap(cubeRT.texture).texture;
    scene.environmentIntensity = 1.1;
    scene.remove(cubeCam); cubeRT.dispose();
  } catch (e) { /* sin reflejos del pabellón: se queda el entorno genérico */ }

  /* --- bola --- */
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.6, 24, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), emissive: 0x4a5200, emissiveIntensity: 0.5, roughness: 0.75 }));
  ball.castShadow = true; scene.add(ball);
  const trail = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * (1.1 - i * 0.06), 10, 8), new THREE.MeshBasicMaterial({ color: 0xf4ff8a, transparent: true, opacity: 0.4 * (1 - i / 14), depthWrite: false }));
    scene.add(m); trail.push(m);
  }
  const trailPos = [];
  const blobTex = blobTexture();
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
  const ballBlob = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), blobMat.clone());
  ballBlob.rotation.x = -Math.PI / 2; ballBlob.position.y = 0.004; scene.add(ballBlob);


  /* --- jugadores --- */
  const skinTones = [0xe7b48f, 0xc98e66, 0xf0c39f, 0xa86e48];
  const hairTones = [0x2b1d14, 0x14110f, 0x5a3a20, 0x3a2a1a];
  const P = [[], []];
  [0, 1].forEach((team) => {
    [0, 1].forEach((k) => {
      const kit = Object.assign({ skin: skinTones[team * 2 + k], hair: hairTones[team * 2 + k] }, o.teams[team].kit);
      const body = o.character ? makeSkinnedPlayer(o.character, kit) : makePlayer(kit, { cap: R() < 0.45 });
      scene.add(body.root);
      const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), blobMat);
      blob.rotation.x = -Math.PI / 2; blob.position.y = 0.003; scene.add(blob);
      body.blob = blob;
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
  // el de drive juega a la derecha y el de revés a la izquierda; si los dos son del mismo lado, se reparten
  const homeZ = (p) => { const mate = P[p.team][1 - p.k]; const right = mate && mate.side === p.side ? p.k === 0 : p.side === 'drive'; return (right ? 1 : -1) * rightZ(p.team) * 2.4; };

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
  const FLIGHT = { saque: [0.78, 0.92], resto: [0.9, 1.15], volea: [0.7, 0.9], bandeja: [0.95, 1.1], vibora: [0.7, 0.85], remate: [0.45, 0.55], globo: [1.8, 2.2], chiquita: [1.0, 1.2], defensa: [0.9, 1.15], salida: [0.95, 1.2] };
  const catOf = (type) => (type === 'bandeja' || type === 'vibora' || type === 'remate' ? 'air' : type === 'volea' ? 'volley' : 'ground');

  function targetFor(type, cat, half, R, attempt, receiverZ, box) {
    const wide = attempt > 6 ? 1.6 : 1;
    let z = clamp((receiverZ != null ? receiverZ : 0) + rnd(-1.3, 1.3) * wide, -4.3, 4.3);
    if (type === 'saque' && box) z = box * rnd(0.7, 4.2); // dentro del cuadro de saque cruzado
    const f = FLIGHT[type] || [0.9, 1.1];
    let x, T = rnd(f[0], f[1]);
    if (cat === 'air') { x = rnd(8.0, 9.4); T = rnd(1.75, 2.2); }
    else if (type === 'saque') { x = rnd(4.3, 6.6); }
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
    // el sacador bota la bola detrás de la línea de saque y le pega por debajo de la cintura
    B.p.set(sv.pos.x - sgnOf(sh.t) * 0.35, 1.0, sv.pos.z + rightZ(sh.t) * 0.4);
    B.v.set(0, 0, 0); B.live = false;
    PT.phase = 'toss'; PT.until = simT + 0.9; PT.k = k; PT.tossLen = 0.9;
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
    P[1 - sh.t].forEach((q) => { q.split = simT + 0.04; });
    B.live = true;
    const next = rec.shots[k + 1];
    if (sh.res === 'ok' && next && next.type !== 'saque') {
      const Rp = P[next.t][next.i];
      let plan = null;
      for (let a = 0; a < 16 && !plan; a++) {
        const box = sh.type === 'saque' ? -Math.sign(B.p.z || 1) : 0;
        const { target, T } = targetFor(sh.type, catOf(next.type), half, Rp, a, Rp.pos.z, box);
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
    if (sh.res === 'falta' && rec.shots[k + 1]) { PT.phase = 'fault'; PT.until = simT + 1.6; PT.k = k + 1; return; }
    PT.phase = 'end'; PT.until = simT + 2.2;
  }

  function stepPoint() {
    simT += DT;
    if (PT.phase === 'idle' || PT.phase === 'done') return;
    if (PT.phase === 'toss') {
      const left = PT.until - simT;
      const k = clamp(1 - left / PT.tossLen, 0, 1);
      // cae desde la mano (aceleración real), bota y sube hasta la altura de golpeo
      if (k < 0.5) B.p.y = 1.0 - 0.97 * Math.pow(k / 0.5, 2);
      else { const u = (k - 0.5) / 0.5; B.p.y = 0.03 + 0.62 * Math.sin(u * Math.PI * 0.62) / Math.sin(Math.PI * 0.62); }
      if (left <= 0) { B.p.y = 0.62; hit(PT.k); }
      return;
    }
    if (B.live) {
      const ev = physStep(B);
      if (ev && ev.type === 'floor' && B.por3 && PT.phase === 'end') { B.v.y = 12; B.v.z = Math.sign(B.p.z || 1) * 8; B.por3 = false; }
      if (ev && ev.type === 'out') B.live = false;
      if (ev && ev.type !== 'out') o.onFx(ev.type, Math.min(1, B.v.length() / 18));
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
      p.body.blob.position.set(p.pos.x, 0.003, p.pos.z); p.body.blob.rotation.z = p.facing;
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
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: o.quality === 'high' ? 4 : 0 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.5, 0.92));
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(d * vec2(1.0, 1.15))); c.rgb *= mix(0.72, 1.0, v); c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.18); gl_FragColor = c; }'
    }));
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
    trail.forEach((m, i) => { const q = trailPos[i + 1]; m.visible = !!q && B.live && q.distanceTo(B.p) < 2.5; if (q) m.position.copy(q); });
    const hb = clamp(B.p.y / 3, 0, 1);
    ballBlob.position.set(B.p.x, 0.004, B.p.z); ballBlob.scale.setScalar(0.6 + hb * 1.4); ballBlob.material.opacity = 0.9 - hb * 0.7;
    const now = performance.now(), fdt = Math.min(0.1, (now - (syncVisuals.last || now)) / 1000) * speed; syncVisuals.last = now;
    players.forEach((p) => { if (p.body.skinned) poseSkinned(p, simT, manualDt != null ? manualDt : fdt); else posePlayer(p, simT); });
    excite = Math.max(0, excite - 0.01);
    updateCrowd(simT, excite);
    if (flags.length) updateFlags(simT);
  }
  function draw() { if (composer) composer.render(); else renderer.render(scene, camera); }

  let acc = 0, last = performance.now(), running = !o.manual, paused = false, speed = 1, manualDt = null;
  function advance(sec) {
    acc += sec;
    let guard = 0;
    while (acc >= DT && guard++ < 2000) {
      try { stepPoint(); stepPlayers(DT); }
      catch (e) { if (window.console) console.warn('punto 3D interrumpido', e); B.live = false; finishPoint(); }
      acc -= DT;
    }
    // si un punto se alarga más de la cuenta, se cierra
    if (PT.resolve && PT.phase !== 'done' && simT - PT.start > 60) { B.live = false; finishPoint(); }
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
        PT.rec = rec; PT.resolve = resolve; PT.start = simT;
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
    step(sec) { advance(sec); placeCamera(true); manualDt = sec; syncVisuals(); manualDt = null; draw(); },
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
