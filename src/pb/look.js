// pode powerbomb: how things look. the living room, pode, the hungry guys, the glass, and the big booms.
import * as THREE from 'three';
import { toon, ink, inkFade, makeJelly } from './toon.js';
export { buildPodeToon } from './toon.js';

const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
// everything in the room is drawn with cartoon shading
const std = (color, o = {}) => { const { roughness, metalness, ...rest } = o; return toon(color, rest); };

// ---------------- the living room ----------------
export function buildRoom(scene, A) {
  const g = new THREE.Group(); scene.add(g);
  const L = A.left, R = A.right, W = R - L;

  const floorTex = canvasTex(512, 512, (x, w, h) => {
    const r = rnd(7);
    for (let i = 0; i < 8; i++) {
      const base = 120 + r() * 30;
      x.fillStyle = `rgb(${base + 40},${base - 10},${base - 60})`;
      x.fillRect(0, i * 64, w, 64);
      x.strokeStyle = 'rgba(40,20,5,0.55)'; x.lineWidth = 3; x.strokeRect(0, i * 64, w, 64);
      const cut = (i % 2 ? 0.35 : 0.75) * w;
      x.beginPath(); x.moveTo(cut, i * 64); x.lineTo(cut, i * 64 + 64); x.stroke();
      x.strokeStyle = 'rgba(60,30,10,0.18)'; x.lineWidth = 1;
      for (let k = 0; k < 6; k++) { x.beginPath(); const yy = i * 64 + 6 + r() * 52; x.moveTo(0, yy); x.bezierCurveTo(w * 0.3, yy + r() * 6 - 3, w * 0.6, yy + r() * 6 - 3, w, yy); x.stroke(); }
    }
  }, [W / 2.5, 4]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 4, 16), std(0xffffff, { map: floorTex, roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set((L + R) / 2, 0, 4.5); floor.receiveShadow = true;
  g.add(floor);

  // rug under the action
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.2), std(0xffffff, {
    map: canvasTex(512, 160, (x, w, h) => {
      x.fillStyle = '#7a1f2b'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#e8c070'; x.lineWidth = 6; x.strokeRect(10, 10, w - 20, h - 20);
      x.strokeStyle = '#2f4a6a'; x.lineWidth = 4; x.strokeRect(24, 24, w - 48, h - 48);
      x.fillStyle = '#e8c070';
      for (let i = 0; i < 9; i++) { x.beginPath(); x.arc(56 + i * 50, h / 2, 9, 0, 7); x.fill(); }
    }), roughness: 0.95,
  }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(-1.2, 0.005, -0.1); rug.receiveShadow = true;
  g.add(rug);

  // back wall with wallpaper
  const paper = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#d9c9a3'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#cbb68a';
    for (let i = 0; i < 4; i++) x.fillRect(i * 64 + 26, 0, 12, h);
    x.fillStyle = '#b89c66';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.beginPath(); x.ellipse(i * 64 + 32, j * 64 + 32, 7, 10, 0, 0, 7); x.fill(); }
  }, [W / 1.6, 2.2]);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 4, 4.6), std(0xffffff, { map: paper, roughness: 0.9 }));
  back.position.set((L + R) / 2, 2.3, -2.6); back.receiveShadow = true; g.add(back);
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 4, 0.18, 0.06), std(0x5a3a22)); base.position.set((L + R) / 2, 0.09, -2.56); g.add(base);
  // no ceiling: the room is open to the sky, where the hypercube turns (see buildHypercube)
  const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 4, 0.14, 0.1), std(0x5a3a22)); trim.position.set((L + R) / 2, 4.6, -2.55); g.add(trim);

  // end walls; the left one has the door the hungry guys come through
  for (const [x, rot] of [[L, Math.PI / 2], [R, -Math.PI / 2]]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(8, 4.6), std(0xffffff, { map: paper.clone(), roughness: 0.9 }));
    w.material.map.repeat.set(3.5, 2.2); w.material.map.needsUpdate = true;
    w.rotation.y = rot; w.position.set(x, 2.3, 0.5); w.receiveShadow = true; g.add(w);
  }
  const doorFrame = new THREE.Group();
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), new THREE.MeshBasicMaterial({ color: 0x120a06 }));
  dark.rotation.y = Math.PI / 2; dark.position.set(L + 0.01, 1.3, 0); doorFrame.add(dark);
  for (const [z, h, y] of [[-0.85, 2.7, 1.35], [0.85, 2.7, 1.35]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), std(0x6b4423)); p.position.set(L + 0.05, y, z); doorFrame.add(p); }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.82), std(0x6b4423)); lintel.position.set(L + 0.05, 2.66, 0); doorFrame.add(lintel);
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.55, 1.55), std(0x8a5a33)); doorLeaf.position.set(L + 0.75, 1.28, -0.95); doorLeaf.rotation.y = -1.1; doorFrame.add(doorLeaf);
  g.add(doorFrame);

  // window with the night outside
  const win = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshBasicMaterial({
    map: canvasTex(256, 170, (x, w, h) => {
      const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0b1636'); gr.addColorStop(1, '#2b3a6b'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff'; const r = rnd(3); for (let i = 0; i < 40; i++) x.fillRect(r() * w, r() * h * 0.7, 1.5, 1.5);
      x.fillStyle = '#f4efd0'; x.beginPath(); x.arc(w * 0.78, h * 0.25, 14, 0, 7); x.fill();
      x.fillStyle = '#121a2e'; for (let i = 0; i < 9; i++) { const bw = 20 + r() * 20, bh = 30 + r() * 60; x.fillRect(i * 30, h - bh, bw, bh); }
      x.fillStyle = '#ffd36a'; for (let i = 0; i < 25; i++) x.fillRect(r() * w, h - r() * 70, 3, 4);
    }),
  }));
  sky.position.set(-3.2, 2.45, -2.58); win.add(sky);
  for (const [w, h, x, y] of [[2.6, 0.1, -3.2, 3.3], [2.6, 0.1, -3.2, 1.6], [0.1, 1.8, -4.45, 2.45], [0.1, 1.8, -1.95, 2.45], [0.06, 1.6, -3.2, 2.45], [2.4, 0.06, -3.2, 2.45]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), std(0xf2ead8)); b.position.set(x, y, -2.55); win.add(b);
  }
  g.add(win);

  // pode's wooden shelf, like the one in the corner of his original picture: chunky brown wood,
  // a raised frame around a dark inset panel on each door, an open shelf up top
  const shelf = new THREE.Group();
  const wood = std(0x5e3519), woodDark = std(0x3a200d), woodLight = std(0x6e3f1d), inset = std(0x24130a);
  const SW = 2.2, SH = 1.55, SD = 0.55;
  const carcass = new THREE.Mesh(new THREE.BoxGeometry(SW, SH, SD), wood); carcass.position.set(0, SH / 2 + 0.08, 0); shelf.add(carcass);
  const top = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.16, 0.09, SD + 0.1), woodLight); top.position.set(0, SH + 0.125, 0.02); shelf.add(top);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.06, 0.1, SD + 0.04), woodDark); plinth.position.set(0, 0.05, 0.01); shelf.add(plinth);
  // the open shelf near the top, with a few things on it
  const nook = new THREE.Mesh(new THREE.BoxGeometry(SW - 0.22, 0.36, 0.02), inset); nook.position.set(0, SH - 0.2, SD / 2 + 0.002); nook.userData.noInk = true; shelf.add(nook);
  const board = new THREE.Mesh(new THREE.BoxGeometry(SW - 0.2, 0.05, 0.12), woodLight); board.position.set(0, SH - 0.4, SD / 2 + 0.05); shelf.add(board);
  for (const [x, h, c] of [[-0.75, 0.26, 0xb0402a], [-0.66, 0.3, 0x2f5a8a], [-0.57, 0.24, 0xd9a440], [-0.49, 0.28, 0x3f7a4a]]) {
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.22), std(c)); book.position.set(x, SH - 0.37 + h / 2, SD / 2 - 0.1); shelf.add(book);
  }
  const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 16), std(0x8a5a2a)); jar.position.set(0.55, SH - 0.27, SD / 2 - 0.1); shelf.add(jar);
  const bean = std(0x6b4423);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), bean); b.scale.set(1.3, 0.8, 1); b.position.set(0.28 + i * 0.05, SH - 0.355, SD / 2 - 0.02 + (i % 2) * 0.03); shelf.add(b); }
  // two doors, each a raised frame around a dark inset panel
  for (const sx of [-1, 1]) {
    const cx = sx * (SW / 4 - 0.02), dw = SW / 2 - 0.16, dh = SH - 0.62;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(dw, dh, 0.06), woodLight); frame.position.set(cx, 0.12 + dh / 2 + 0.06, SD / 2 + 0.03); shelf.add(frame);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(dw - 0.2, dh - 0.2, 0.03), inset); panel.position.set(cx, 0.12 + dh / 2 + 0.06, SD / 2 + 0.065); panel.userData.noInk = true; shelf.add(panel);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), std(0xd9b46a)); knob.position.set(sx < 0 ? cx + dw / 2 - 0.08 : cx - dw / 2 + 0.08, 0.12 + dh / 2 + 0.06, SD / 2 + 0.09); shelf.add(knob);
  }
  shelf.position.set(2.45, 0, -2.25); shelf.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } }); ink(shelf, 0.022); g.add(shelf);

  const tvStand = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.5), std(0x2a2a2e)); tvStand.position.set(-5.6, 0.25, -2.2); ink(tvStand, 0.02); g.add(tvStand);
  const tv = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.08), std(0x111111)); tv.position.set(-5.6, 1.0, -2.25); g.add(tv);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.78), new THREE.MeshBasicMaterial({
    map: canvasTex(256, 144, (x, w, h) => {
      x.fillStyle = '#10203a'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#3cff7a'; x.lineWidth = 4; x.beginPath(); x.moveTo(10, h - 20);
      const r = rnd(11); let y = h - 30; for (let i = 0; i < 24; i++) { y = Math.max(20, Math.min(h - 20, y - 4 + r() * 8 - 2 * Math.sin(i))); x.lineTo(10 + i * 10, y); } x.stroke();
      x.fillStyle = '#ffffff'; x.font = 'bold 22px monospace'; x.fillText('$pode', 12, 28);
    }),
  }));
  screen.position.set(-5.6, 1.0, -2.205); g.add(screen);

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.45, 16), std(0x8c8c8c)); pot.position.set(0.45, 0.23, -2.15); ink(pot, 0.02); g.add(pot);
  const leafM = std(0x3a7a2a, { side: THREE.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.9, 5), leafM);
    leaf.position.set(0.45 + Math.cos(i * 0.7) * 0.12, 0.8, -2.15 + Math.sin(i * 0.7) * 0.12);
    leaf.rotation.set(Math.sin(i * 1.3) * 0.5, 0, Math.cos(i * 1.7) * 0.6);
    g.add(leaf);
  }
  const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.7, 8), std(0x333333, { metalness: 0.6 })); lampPole.position.set(-0.9, 0.85, -2.2); g.add(lampPole);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.32, 0.35, 16, 1, true), std(0xf3e2b0, { side: THREE.DoubleSide, emissive: 0x806020, emissiveIntensity: 0.4 })); shade.position.set(-0.9, 1.8, -2.2); ink(shade, 0.015); g.add(shade);
  const lampLight = new THREE.PointLight(0xffc97a, 4, 7, 1.6); lampLight.position.set(-0.9, 1.7, -1.9); g.add(lampLight);

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.5), new THREE.MeshBasicMaterial({
    map: canvasTex(384, 128, (x, w, h) => {
      x.fillStyle = '#1b1b1b'; x.fillRect(0, 0, w, h); x.strokeStyle = '#c9a24a'; x.lineWidth = 8; x.strokeRect(4, 4, w - 8, h - 8);
      x.fillStyle = '#f0e0d6'; x.font = 'bold 34px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('[pode industries]', w / 2, h / 2);
    }),
  }));
  sign.position.set(1.6, 3.1, -2.57); g.add(sign);
  return { group: g, lampLight };
}

// ---------------- pode ----------------
function podeSkin() {
  return canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = '#4a7f33'; x.fillRect(0, 0, w, h);
    const r = rnd(42);
    x.fillStyle = 'rgba(120,170,70,0.25)'; for (let i = 0; i < 200; i++) x.fillRect(r() * w, r() * h, 3, 3);
    x.fillStyle = '#5b3a1a';
    for (let i = 0; i < 46; i++) { const y = h * (0.35 + r() * 0.6); x.beginPath(); x.arc(r() * w, y, 5 + r() * 7, 0, 7); x.fill(); }
  });
}
export function buildPode(scene) {
  const skin = std(0xffffff, { map: podeSkin(), roughness: 0.7 });
  const green = std(0x4a7f33, { roughness: 0.7 });
  const parts = {};
  const torso = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.47, 32, 24), skin); body.scale.set(1.05, 0.98, 0.95); body.castShadow = true; torso.add(body);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 14), std(0xf2d31b, { roughness: 0.35 }));
    eye.position.set(s * 0.17, 0.27, 0.34); torso.add(eye);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.014, 8, 24), std(0x111111)); rim.position.copy(eye.position); rim.position.z += 0.02; torso.add(rim);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), std(0x0a0a0a, { roughness: 0.2 })); pupil.position.set(s * 0.17, 0.27, 0.45); torso.add(pupil);
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 8, 24, Math.PI * 0.8), std(0x1a1a1a)); smile.rotation.z = Math.PI * 1.1; smile.position.set(0, 0.12, 0.42); torso.add(smile);
  scene.add(torso); parts.torso = torso;
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.14, 6, 12);
  for (const [k, z] of [['thighL', 0.2], ['thighR', -0.2]]) { const m = new THREE.Mesh(legGeo, green); m.castShadow = true; m.userData.z = z; scene.add(m); parts[k] = m; }
  for (const [k, z] of [['shinL', 0.2], ['shinR', -0.2]]) {
    const g = new THREE.Group();
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.12, 6, 12), green); shin.position.y = 0.05; g.add(shin);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), green); foot.scale.set(1.1, 0.28, 0.75); foot.position.set(0.02, -0.11, 0); g.add(foot);
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    g.userData.z = z; scene.add(g); parts[k] = g;
  }
  const arms = new THREE.Group();
  for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 6, 12), green); a.position.set(0, 0, s * 0.46); a.castShadow = true; arms.add(a); }
  scene.add(arms); parts.arms = arms;
  return parts;
}

// ---------------- the hungry guys ----------------
const SHIRTS = [0xd94a3a, 0x3a6fd9, 0xe0a030, 0x8a4ad9, 0x2fa38a, 0xe06aa0, 0x6a6a6a];
const SKIN = [0xf1c9a5, 0xd9a47a, 0xa8714a, 0x7a4b2e, 0x5a3420, 0xffdcc0];
const PANTS = [0x2b3a5a, 0x3a2b1e, 0x1e1e1e, 0x4a5a3a];
export function buildEnemy(scene, en) {
  const r = rnd(en.look + 1);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const shirt = std(pick(SHIRTS), { roughness: 0.9, transparent: true });
  const skin = std(pick(SKIN), { roughness: 0.7, transparent: true });
  const pants = std(pick(PANTS), { roughness: 0.9, transparent: true });
  const mats = [shirt, skin, pants];
  const torso = new THREE.Group();
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.6, 28, 20), shirt); belly.scale.set(1.08, 1, 0.95); belly.castShadow = true; torso.add(belly);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.03, 6, 30), std(0xffffff, { transparent: true })); stripe.rotation.x = Math.PI / 2; stripe.scale.set(1.08, 0.95, 1); stripe.position.y = -0.15; torso.add(stripe); mats.push(stripe.material);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.36, 6, 10), skin); arm.position.set(s * 0.64, -0.02, 0.12); arm.rotation.z = s * 0.35; arm.castShadow = true; torso.add(arm);
  }
  const head = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 18), skin); skull.castShadow = true; head.add(skull);
  const hairM = std(pick([0x1a1208, 0x4a2e12, 0xc9a25a, 0x8a8a8a, 0x2a1a0a]), { transparent: true }); mats.push(hairM);
  if (r() < 0.6) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hairM); cap.position.y = 0.03; head.add(cap); }
  const eyes = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), std(0xffffff, { transparent: true })); w.position.set(s * 0.11, 0.07, 0.25); head.add(w); mats.push(w.material);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), std(0x111111, { transparent: true })); p.position.set(s * 0.11, 0.07, 0.31); p.userData.noInk = true; head.add(p); mats.push(p.material);
    const x1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.022, 0.02), std(0x111111, { transparent: true })); x1.position.set(s * 0.11, 0.07, 0.32); x1.rotation.z = 0.8; x1.visible = false; x1.userData.noInk = true; head.add(x1); mats.push(x1.material);
    const x2 = x1.clone(); x2.rotation.z = -0.8; head.add(x2);
    eyes.push({ w, p, x1, x2 });
  }
  const mouth = new THREE.Group(); mouth.position.set(0, -0.1, 0.27);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), std(0x3a0a0a, { transparent: true })); hole.scale.set(1.2, 0.5, 1); hole.userData.noInk = true; mouth.add(hole); mats.push(hole.material);
  for (let i = -2; i <= 2; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.02), std(0xffffff, { transparent: true })); t.position.set(i * 0.042, 0.05, 0.01); t.userData.noInk = true; mouth.add(t); mats.push(t.material); }
  head.add(mouth);
  const fades = [inkFade(torso, 0.026), inkFade(head, 0.022)];
  scene.add(torso); scene.add(head);
  const legs = [];
  for (const z of [0.22, -0.22]) {
    const g = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.26, 6, 10), pants); leg.position.y = 0.03; g.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.2), std(0x222222, { transparent: true })); shoe.position.set(0.05, -0.22, 0); g.add(shoe); mats.push(shoe.material);
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    fades.push(inkFade(g, 0.02));
    g.userData.z = z; scene.add(g); legs.push(g);
  }
  // big bellies get the most jiggle
  const belly2 = new THREE.Group(); torso.add(belly2);
  for (const ch of [...torso.children]) if (ch !== belly2) belly2.add(ch);
  const jelly = makeJelly({ k: 115, c: 2.8, squash: 0.038, sway: 0.03, max: 0.55 });
  const hj = makeJelly({ k: 160, c: 3.5, squash: 0.02, sway: 0.03 });
  return {
    torso, head, legs, mouth, eyes, mats, jelly,
    wobble(dt, en) { jelly.step(dt, en.torso.position.x, en.torso.position.y); jelly.apply(belly2, 1); hj.step(dt, en.head.position.x, en.head.position.y); const sy = 1 + hj.s, sx = 1 / Math.sqrt(Math.max(0.3, sy)); head.scale.set(sx, sy, sx); head.rotation.z += hj.r; },
    fade(a) { for (const f of fades) f(a); }, dispose() { for (const o of [torso, head, ...legs]) scene.remove(o); },
  };
}

// ---------------- the glass table ----------------
export function buildTable(scene, A, sectorX, SW) {
  const g = new THREE.Group(); scene.add(g);
  const metal = std(0x9aa3ad, { metalness: 0.85, roughness: 0.3 });
  const legH = A.tableH - 0.05;
  for (const x of [A.tableX - A.tableW + 0.06, A.tableX + A.tableW - 0.06]) for (const z of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, legH, 10), metal); leg.position.set(x, legH / 2, z); leg.castShadow = true; ink(leg, 0.012); g.add(leg);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(A.tableW * 2, 0.04, 0.04), metal);
  for (const z of [-0.45, 0.45]) { const r = rail.clone(); r.position.set(A.tableX, A.tableH - 0.07, z); g.add(r); }
  const sectors = [];
  for (let i = 0; i < A.sectors; i++) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xbfeaf5, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.42, map: tex, clearcoat: 1, clearcoatRoughness: 0.05 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(SW * 2 - 0.01, 0.09, 1.0), mat);
    m.position.set(sectorX(i), A.tableH, 0);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.9 }));
    m.add(edges);
    g.add(m);
    sectors.push({ mesh: m, canvas: c, tex, seed: i * 97 + 13 });
    drawCracks(sectors[i], 100);
  }
  // new game plus: an upgraded table gets its own tint (tempered, bulletproof, hypercube glass ...)
  const setTint = (tint) => { for (const sec of sectors) { sec.mesh.material.color.set(tint); sec.mesh.children[0].material.color.set(tint).lerp(new THREE.Color(0xffffff), 0.5); } };
  return { group: g, sectors, drawCracks, setTint };
}
function drawCracks(sec, hp) {
  const x = sec.canvas.getContext('2d'); const w = 128, h = 128;
  x.clearRect(0, 0, w, h); x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
  const dmg = 1 - hp / 100;
  if (dmg <= 0) { sec.tex.needsUpdate = true; return; }
  const r = rnd(sec.seed);
  x.strokeStyle = '#5c7a86'; x.lineWidth = 1.5;
  const cx = 30 + r() * 68, cy = 30 + r() * 68;
  const rays = Math.round(4 + dmg * 12);
  for (let i = 0; i < rays; i++) {
    let px = cx, py = cy, a = r() * 7;
    x.beginPath(); x.moveTo(px, py);
    const len = 20 + dmg * 90 * r();
    for (let s = 0; s < len; s += 8) { a += (r() - 0.5) * 0.7; px += Math.cos(a) * 8; py += Math.sin(a) * 8; x.lineTo(px, py); }
    x.stroke();
  }
  if (dmg > 0.4) for (let k = 0; k < 3; k++) { x.beginPath(); x.arc(cx, cy, 8 + k * 12 * dmg + r() * 6, r() * 3, r() * 3 + 2); x.stroke(); }
  sec.tex.needsUpdate = true;
}

// ---------------- effects ----------------
export function makeFx(scene) {
  const list = [];
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xcff4ff, roughness: 0.05, transparent: true, opacity: 0.6, clearcoat: 1 });
  function add(o) { list.push(o); return o; }
  function sparkle(x, y, n = 24, color = 0xe8fbff) {
    const geo = new THREE.BufferGeometry(); const pos = new Float32Array(n * 3); const vel = [];
    for (let i = 0; i < n; i++) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = (Math.random() - 0.5) * 0.6; vel.push([(Math.random() - 0.5) * 6, Math.random() * 5 + 1, (Math.random() - 0.5) * 4]); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.07, transparent: true, depthWrite: false }));
    scene.add(pts);
    add({ t: 0, dur: 1.1, step(dt) {
      for (let i = 0; i < n; i++) { vel[i][1] -= 12 * dt; pos[i * 3] += vel[i][0] * dt; pos[i * 3 + 1] = Math.max(0.02, pos[i * 3 + 1] + vel[i][1] * dt); pos[i * 3 + 2] += vel[i][2] * dt; }
      geo.attributes.position.needsUpdate = true; pts.material.opacity = 1 - this.t / this.dur;
    }, end() { scene.remove(pts); geo.dispose(); } });
  }
  function puff(x, y, color = 0xd8cbb0, n = 10, size = 0.35) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(size * (0.6 + Math.random() * 0.6), 10, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }));
      m.position.set(x + (Math.random() - 0.5) * 0.5, y + Math.random() * 0.2, (Math.random() - 0.5) * 0.6);
      const v = [(Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5)];
      scene.add(m);
      add({ t: 0, dur: 0.9 + Math.random() * 0.5, step(dt) { m.position.x += v[0] * dt; m.position.y += v[1] * dt; m.position.z += v[2] * dt; m.scale.multiplyScalar(1 + dt * 1.4); m.material.opacity = 0.6 * (1 - this.t / this.dur); }, end() { scene.remove(m); } });
    }
  }
  // the big one
  function nuke(x, onFlash) {
    const grp = new THREE.Group(); grp.position.set(x, 0, 0); scene.add(grp);
    const hot = (o = {}) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, ...o });
    const fireMat = hot({ color: 0xfff6c8 });
    const fire = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), fireMat); fire.position.y = 0.8; grp.add(fire);
    // the cloud is a pile of billows: a column for the stem, a ring and a dome for the cap
    const billows = [];
    const ball = new THREE.SphereGeometry(1, 18, 12);
    function billow(kind, a, k) { const m = new THREE.Mesh(ball, hot({ color: 0xffffff })); m.userData = { kind, a, k, j: Math.random() }; grp.add(m); billows.push(m); }
    for (let i = 0; i < 6; i++) billow('stem', i * 1.3, i / 5);
    for (let i = 0; i < 12; i++) billow('ring', (i / 12) * Math.PI * 2, 0);
    for (let i = 0; i < 7; i++) billow('dome', (i / 7) * Math.PI * 2, 1);
    billow('top', 0, 0);
    const ringMat = hot({ color: 0xfff6d0, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 48), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; grp.add(ring);
    const light = new THREE.PointLight(0xffa040, 90, 30, 1.2); light.position.set(0, 2, 2); grp.add(light);
    const c = new THREE.Color();
    // white hot, then yellow, orange, red, then dark smoke
    const ramp = [[1.0, 0.97, 0.85], [1.0, 0.82, 0.3], [1.0, 0.5, 0.08], [0.8, 0.2, 0.05], [0.28, 0.22, 0.2]];
    function heatColor(h, out) { const f = Math.min(0.999, Math.max(0, 1 - h)) * (ramp.length - 1); const i = Math.floor(f), u = f - i; const A = ramp[i], B = ramp[i + 1]; return out.setRGB(A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u, THREE.SRGBColorSpace); }
    if (onFlash) onFlash();
    add({ t: 0, dur: 7, step() {
      const t = this.t;
      const k = Math.min(1, t / 0.45);
      fire.scale.setScalar(0.3 + k * 2.4); fireMat.opacity = Math.max(0, 1 - t / 1.0);
      const rise = 1 - Math.pow(1 - Math.min(1, t / 1.8), 2);
      const top = 0.5 + rise * 2.3;
      const fade = Math.max(0, 1 - Math.max(0, t - 3.6) / 3.4);
      for (const m of billows) {
        const u = m.userData, wob = Math.sin(t * 3 + u.j * 9) * 0.06;
        let heat = Math.max(0, 1 - t / (3.2 + u.j));
        if (u.kind === 'stem') { m.position.set(Math.sin(u.a + t) * 0.12, 0.3 + u.k * top * 0.85, 0); m.scale.setScalar((0.55 + 0.25 * (1 - u.k)) * (0.5 + rise * 0.6) + wob); heat *= 1.15; }
        else if (u.kind === 'ring') { const r = 0.4 + rise * 1.25; m.position.set(Math.cos(u.a + t * 0.25) * r, top + 0.05, Math.sin(u.a + t * 0.25) * r * 0.55); m.scale.setScalar((0.35 + rise * 0.5) + wob); }
        else if (u.kind === 'dome') { const r = 0.2 + rise * 0.75; m.position.set(Math.cos(u.a - t * 0.2) * r, top + 0.45 * rise, Math.sin(u.a - t * 0.2) * r * 0.6); m.scale.setScalar((0.35 + rise * 0.5) + wob); heat *= 0.95; }
        else { m.position.set(0, top + 0.7 * rise, 0); m.scale.setScalar(0.4 + rise * 0.55 + wob); }
        m.material.color.copy(heatColor(heat, c));
        m.material.opacity = fade * Math.min(1, t / 0.25);
      }
      ring.scale.setScalar(1 + t * 9); ringMat.opacity = Math.max(0, 1 - t / 1.1);
      light.intensity = 90 * Math.max(0, 1 - t / 1.8);
    }, end() { scene.remove(grp); } });
  }
  function shardMesh(body) {
    const he = body.shapes[0].halfExtents;
    const m = new THREE.Mesh(new THREE.BoxGeometry(he.x * 2, he.y * 2, he.z * 2), glassMat);
    m.castShadow = false; scene.add(m); return m;
  }
  function step(dt) {
    for (const o of [...list]) { o.t += dt; o.step(dt); if (o.t >= o.dur) { o.end(); list.splice(list.indexOf(o), 1); } }
  }
  return { sparkle, puff, nuke, shardMesh, step, glassMat };
}


// ---------- the sky above pode's room: a 5-dimensional hypercube (a penteract) ----------
// 32 corners (every mix of +-1 in five dimensions) and 80 edges (corners that differ in one coordinate).
// each frame it turns in several 5D planes, then is projected 5D -> 4D -> 3D with perspective, like a shadow of a shadow.
function glowTex(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const cx = cv.getContext('2d'); const g = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner); g.addColorStop(0.18, mid); g.addColorStop(0.5, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = g; cx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the 5D hypercube (a penteract): 32 corners, 80 edges, 80 square faces, turning through five dimensions and squashed down to 3D.
// drawn as thick glowing tubes with glass faces, glowing corners, energy pulses racing along the edges, and a burning core
export function buildHypercube(scene, { x = 0, y = 12.5, z = -5, size = 2.6 } = {}) {
  const N = 5, V = 1 << N;
  const verts = [];
  for (let i = 0; i < V; i++) verts.push(Array.from({ length: N }, (_, d) => ((i >> d) & 1 ? 1 : -1)));
  const edges = [];
  for (let i = 0; i < V; i++) for (let d = 0; d < N; d++) { const j = i ^ (1 << d); if (j > i) edges.push([i, j, d]); }
  const faces = [];
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { const A = 1 << a, B = 1 << b; for (let i = 0; i < V; i++) if (!(i & A) && !(i & B)) faces.push([i, i | A, i | A | B, i | B, a, b]); }
  const nbr = verts.map((_, i) => edges.map((e, k) => (e[0] === i || e[1] === i ? k : -1)).filter((k) => k >= 0));
  const dimCol = [0x5ff4ff, 0xff4fd8, 0xffd84a, 0x7dff6a, 0x9a7bff].map((c) => new THREE.Color(c));
  const group = new THREE.Group(); group.position.set(x, y, z); scene.add(group);
  const spin = new THREE.Group(); group.add(spin);
  const add = (o) => { spin.add(o); return o; };
  const fadeable = [];
  const glowMat = (opts) => { const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, ...opts }); m.userData.base = opts.opacity ?? 1; fadeable.push(m); return m; };
  // edges: a bright core tube and a wide soft one around it
  const tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const tubes = add(new THREE.InstancedMesh(tubeGeo, glowMat({ opacity: 1 }), edges.length));
  const haze = add(new THREE.InstancedMesh(tubeGeo, glowMat({ opacity: 0.16 }), edges.length));
  // glass faces, tinted by which pair of dimensions they lie in
  const fPos = new Float32Array(faces.length * 12), fCol = new Float32Array(faces.length * 12), fIdx = [];
  faces.forEach(([, , , , a, b], k) => { const c = dimCol[a].clone().lerp(dimCol[b], 0.5); for (let v = 0; v < 4; v++) fCol.set([c.r, c.g, c.b], k * 12 + v * 3); fIdx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3); });
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3)); fGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3)); fGeo.setIndex(fIdx);
  add(new THREE.Mesh(fGeo, glowMat({ vertexColors: true, opacity: 0.075, side: THREE.DoubleSide })));
  // corners: hot white beads with a halo
  const nodeGeo = new THREE.SphereGeometry(1, 14, 10);
  const nodes = add(new THREE.InstancedMesh(nodeGeo, glowMat({ color: 0xffffff, opacity: 1 }), V));
  const tex = glowTex();
  const haloPos = new Float32Array(V * 3), haloCol = new Float32Array(V * 3);
  const haloGeo = new THREE.BufferGeometry(); haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3)); haloGeo.setAttribute('color', new THREE.BufferAttribute(haloCol, 3));
  const haloMat = new THREE.PointsMaterial({ size: 0.4 * size, map: tex, vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
  haloMat.userData.base = 0.7; fadeable.push(haloMat);
  add(new THREE.Points(haloGeo, haloMat));
  // energy pulses that run along the edges and hop to a neighbouring edge at each corner
  const PN = 36, pulses = [];
  for (let i = 0; i < PN; i++) pulses.push({ e: (Math.random() * edges.length) | 0, u: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, v: 0.5 + Math.random() * 0.9 });
  const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3);
  const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.34 * size, map: tex, vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 1 });
  pMat.userData.base = 1; fadeable.push(pMat);
  add(new THREE.Points(pGeo, pMat));
  // the core: a burning star, a spinning crystal, and two rings at odd angles so it reads as a solid thing in 3D
  const coreSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,255,255,1)', 'rgba(255,120,240,0.5)'), color: 0xffffff, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  coreSpr.material.opacity = 0.55; coreSpr.material.userData.base = 0.55; fadeable.push(coreSpr.material);
  coreSpr.scale.setScalar(2.2 * size); group.add(coreSpr);
  const crystal = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34 * size, 0), glowMat({ color: 0xff8af0, opacity: 0.55, wireframe: true })));
  const rings = [];
  for (const [rx, ry, c] of [[1.1, 0.3, 0x5ff4ff], [-0.4, 1.2, 0xffd84a], [0.2, -0.6, 0xff4fd8]]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(2.55 * size, 0.012 * size, 6, 120), glowMat({ color: c, opacity: 0.55 }));
    r.rotation.set(rx, ry, 0); group.add(r); rings.push(r);
  }
  const light = new THREE.PointLight(0xc070ff, 6, 18 * size, 1.6); group.add(light);

  // stars, and a few far nebula smudges, all above the walls
  const starN = 1400, sp = new Float32Array(starN * 3), sc = new Float32Array(starN * 3);
  for (let i = 0; i < starN; i++) {
    sp[i * 3] = (Math.random() - 0.5) * 80; sp[i * 3 + 1] = 5.2 + Math.random() * 34; sp[i * 3 + 2] = -10 - Math.random() * 30;
    const t = Math.random(), c = new THREE.Color().setHSL(0.55 + t * 0.35, 0.6, 0.75 + Math.random() * 0.25);
    sc[i * 3] = c.r; sc[i * 3 + 1] = c.g; sc[i * 3 + 2] = c.b;
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.12, vertexColors: true, fog: false, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }));
  const skyGroup = new THREE.Group(); scene.add(skyGroup); skyGroup.add(stars);
  for (const [nx, ny, nc] of [[-12, 16, 0x5a2a8a], [10, 20, 0x1f5a7a], [0, 27, 0x7a2a5a], [-4, 34, 0x2a3a8a]]) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const cx = cv.getContext('2d'); const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
    const cc = new THREE.Color(nc); gr.addColorStop(0, `rgba(${cc.r * 255 | 0},${cc.g * 255 | 0},${cc.b * 255 | 0},0.55)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(nx, ny, -34); skyGroup.add(m);
  }

  // rotate in 5D: each pair of axes turns at its own slow rate
  const planes = [[0, 3, 0.31], [1, 4, 0.23], [2, 3, 0.17], [0, 4, 0.13], [1, 2, 0.11], [3, 4, 0.19]];
  const p5 = verts.map((v) => v.slice());
  const out = verts.map(() => new THREE.Vector3()), depth = new Float32Array(V);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), mid = new THREE.Vector3(), dir = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  let lastT = 0, fade = 1;
  function step(t) {
    const dt = Math.min(0.05, Math.max(0, t - lastT)); lastT = t;
    for (let i = 0; i < V; i++) {
      const v = p5[i]; for (let d = 0; d < N; d++) v[d] = verts[i][d];
      for (const [a, b, w] of planes) { const th = t * w, c = Math.cos(th), s = Math.sin(th); const va = v[a], vb = v[b]; v[a] = va * c - vb * s; v[b] = va * s + vb * c; }
      // 5D -> 4D -> 3D, each a perspective divide along the extra axis
      const k5 = 3 / (3 - v[4] * 0.9);
      const w4 = v[3] * k5, k4 = 3 / (3 - w4 * 0.9);
      out[i].set(v[0] * k5 * k4 * size, v[1] * k5 * k4 * size, v[2] * k5 * k4 * size);
      depth[i] = k5 * k4; // >1: nearer in the hidden dimensions, drawn fatter and brighter
    }
    const beat = 0.5 + 0.5 * Math.sin(t * 2.2);
    edges.forEach(([i, j, d], k) => {
      const a = out[i], b = out[j];
      mid.addVectors(a, b).multiplyScalar(0.5); dir.subVectors(b, a); const L = dir.length() || 1e-4; dir.multiplyScalar(1 / L);
      q.setFromUnitVectors(UP, dir);
      const dd = (depth[i] + depth[j]) * 0.5, r = 0.02 * size * Math.min(1.9, dd * dd);
      sv.set(r, L, r); m4.compose(mid, q, sv); tubes.setMatrixAt(k, m4);
      sv.set(r * 3.6, L, r * 3.6); m4.compose(mid, q, sv); haze.setMatrixAt(k, m4);
      col.copy(dimCol[d]).multiplyScalar(0.4 + 0.45 * Math.min(1.5, dd) * (0.85 + 0.15 * beat)); tubes.setColorAt(k, col); haze.setColorAt(k, col);
    });
    tubes.instanceMatrix.needsUpdate = haze.instanceMatrix.needsUpdate = true; tubes.instanceColor.needsUpdate = haze.instanceColor.needsUpdate = true;
    for (let i = 0; i < V; i++) {
      const r = 0.045 * size * Math.min(1.8, depth[i] * depth[i]);
      sv.set(r, r, r); m4.compose(out[i], q.identity(), sv); nodes.setMatrixAt(i, m4);
      haloPos.set([out[i].x, out[i].y, out[i].z], i * 3);
      col.setHSL((0.55 + i / V * 0.4 + t * 0.03) % 1, 0.9, 0.55 + 0.1 * depth[i]); haloCol.set([col.r, col.g, col.b], i * 3);
    }
    nodes.instanceMatrix.needsUpdate = true; haloGeo.attributes.position.needsUpdate = true; haloGeo.attributes.color.needsUpdate = true;
    faces.forEach((f, k) => { for (let v = 0; v < 4; v++) { const o = out[f[v]]; fPos[k * 12 + v * 3] = o.x; fPos[k * 12 + v * 3 + 1] = o.y; fPos[k * 12 + v * 3 + 2] = o.z; } });
    fGeo.attributes.position.needsUpdate = true;
    pulses.forEach((p, n) => {
      p.u += dt * p.v;
      if (p.u >= 1) { // reached a corner: hop to another edge from it
        const [i, j] = edges[p.e]; const at = p.dir > 0 ? j : i;
        const opts = nbr[at].filter((k) => k !== p.e); p.e = opts[(Math.random() * opts.length) | 0];
        p.dir = edges[p.e][0] === at ? 1 : -1; p.u = 0;
      }
      const [i, j, d] = edges[p.e], uu = p.dir > 0 ? p.u : 1 - p.u;
      const a = out[i], b = out[j];
      pPos[n * 3] = a.x + (b.x - a.x) * uu; pPos[n * 3 + 1] = a.y + (b.y - a.y) * uu; pPos[n * 3 + 2] = a.z + (b.z - a.z) * uu;
      col.copy(dimCol[d]).lerp(new THREE.Color(1, 1, 1), 0.55); pCol.set([col.r, col.g, col.b], n * 3);
    });
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
    // a slow tumble in plain 3D on top of the 5D turning, so it never looks flat
    spin.rotation.set(Math.sin(t * 0.13) * 0.5, t * 0.09, Math.sin(t * 0.07) * 0.3);
    crystal.rotation.set(t * 0.7, t * 1.1, 0);
    rings.forEach((r, i) => { r.rotation.z = t * (0.2 + i * 0.13) * (i % 2 ? -1 : 1); });
    coreSpr.scale.setScalar(size * (1.3 + 0.35 * beat));
    light.intensity = (4 + 3 * beat) * fade;
    stars.rotation.y = Math.sin(t * 0.02) * 0.05;
  }
  function setFade(f) { fade = f; for (const m of fadeable) m.opacity = m.userData.base * f; }
  step(0);
  return { group, sky: skyGroup, step, setFade };
}


// ---------- the space stage: floating glass tables, the boss table, glass-shard bullets, the tether ----------
export function buildSpaceLook(scene, origin) {
  const root = new THREE.Group(); root.position.copy(origin); scene.add(root); root.visible = false;
  const glassMat = (tint, opacity = 0.5) => new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.05, transparent: true, opacity, clearcoat: 1, emissive: tint, emissiveIntensity: 0.25 });
  const metal = std(0xb7c0ca, { metalness: 0.8, roughness: 0.3 });
  function makeTable(scale, tint, boss) {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5 * scale, 0.12 * scale, 0.9 * scale), glassMat(tint, boss ? 0.6 : 0.5));
    top.add(new THREE.LineSegments(new THREE.EdgesGeometry(top.geometry), new THREE.LineBasicMaterial({ color: boss ? 0xff4d6d : 0x9ff3ff, toneMapped: false })));
    g.add(top);
    for (const x of [-0.65, 0.65]) for (const z of [-0.36, 0.36]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * scale, 0.04 * scale, 0.7 * scale, 8), metal);
      leg.position.set(x * scale, -0.38 * scale, z * scale); g.add(leg);
    }
    if (boss) {
      // the boss glass table has a face: two angry glowing eyes on its front edge
      const eyeM = new THREE.MeshBasicMaterial({ color: 0xff2d55, toneMapped: false });
      for (const x of [-0.35, 0.35]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.11 * scale, 12, 8), eyeM); e.position.set(x * scale, 0.02 * scale, 0.47 * scale); e.scale.set(1.4, 0.55, 0.5); g.add(e);
        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.32 * scale, 0.04 * scale, 0.04 * scale), eyeM); brow.position.set(x * scale, 0.1 * scale, 0.48 * scale); brow.rotation.z = x < 0 ? -0.45 : 0.45; g.add(brow);
      }
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.25 * scale, 0.03 * scale, 8, 48), new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: 0.6, toneMapped: false }));
      halo.rotation.x = Math.PI / 2; halo.position.y = -0.05 * scale; g.add(halo); g.userData.halo = halo;
    }
    g.rotation.x = 0.5; // tilted toward the camera so the glass top reads
    root.add(g);
    return g;
  }
  // THE MONSTROUS GLASS TABLE: a two-tier slab of jagged glass on six spider legs, five eyes, a jaw of glass teeth,
  // a red core burning inside it and a crown of shards circling it
  function makeMonster() {
    const g = new THREE.Group();
    const red = 0xff3a2a, glass = glassMat(0xff7a5a, 0.5);
    const top = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.26, 2.3), glass); g.add(top);
    top.add(new THREE.LineSegments(new THREE.EdgesGeometry(top.geometry), new THREE.LineBasicMaterial({ color: red, toneMapped: false })));
    const tier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 1.5), glassMat(0xff9a6a, 0.45)); tier.position.y = 0.62; g.add(tier);
    tier.add(new THREE.LineSegments(new THREE.EdgesGeometry(tier.geometry), new THREE.LineBasicMaterial({ color: 0xffb070, toneMapped: false })));
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.5, 8), std(0x2a1c1a, { metalness: 0.9, roughness: 0.3 })); post.position.y = 0.36; g.add(post);
    // jagged spikes of broken glass all round the edges and up out of the top tier
    const spikeM = glassMat(0xffc0a0, 0.7);
    const rs = (() => { let k = 7; return () => ((k = (k * 16807) % 2147483647) / 2147483647); })();
    for (let i = 0; i < 26; i++) {
      const h = 0.35 + rs() * 0.9, c = new THREE.Mesh(new THREE.ConeGeometry(0.09 + rs() * 0.1, h, 4), spikeM);
      const edge = rs();
      if (i < 16) { const along = (rs() - 0.5) * 4.2; c.position.set(along, 0.12 + h / 2, edge < 0.5 ? 1.12 : -1.12); c.rotation.x = (edge < 0.5 ? 1 : -1) * (0.3 + rs() * 0.5); }
      else { c.position.set((rs() - 0.5) * 2.4, 0.72 + h / 2, (rs() - 0.5) * 1.3); c.rotation.z = (rs() - 0.5) * 0.6; }
      g.add(c);
    }
    // the jaw: glass teeth hanging off the front edge, on a hinge so it can gnash
    const jaw = new THREE.Group(); jaw.position.set(0, -0.13, 1.15); g.add(jaw);
    for (let i = 0; i < 11; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.5 + (i % 3) * 0.15, 4), spikeM); t.rotation.x = Math.PI; t.position.set(-1.5 + i * 0.3, -0.3, 0); jaw.add(t); }
    // five eyes along the front, the middle one huge
    const eyeM = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }), pupM = new THREE.MeshBasicMaterial({ color: 0x1a0000 });
    const eyes = [];
    for (const [ex, er] of [[-1.55, 0.13], [-0.85, 0.17], [0, 0.27], [0.85, 0.17], [1.55, 0.13]]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(er, 14, 10), eyeM); e.position.set(ex, 0.05, 1.17); e.scale.z = 0.5; g.add(e);
      const p = new THREE.Mesh(new THREE.SphereGeometry(er * 0.45, 10, 8), pupM); p.position.set(ex, 0.05, 1.17 + er * 0.42); p.scale.set(0.5, 1.2, 0.4); g.add(p);
      eyes.push(e);
    }
    // the core
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,240,220,1)', 'rgba(255,60,20,0.6)'), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    core.scale.setScalar(2.4); g.add(core);
    // six legs, each a thigh and a shin, splayed out like a spider's
    const legM = std(0x3a2422, { metalness: 0.85, roughness: 0.35 });
    const legs = [];
    for (const [lx, lz] of [[-1.9, 0.9], [-1.9, -0.9], [0, 1.0], [0, -1.0], [1.9, 0.9], [1.9, -0.9]]) {
      const hip = new THREE.Group(); hip.position.set(lx, -0.1, lz); g.add(hip);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 1.1, 8), legM); thigh.position.y = -0.55; hip.add(thigh);
      const knee = new THREE.Group(); knee.position.y = -1.1; hip.add(knee);
      const shin = new THREE.Mesh(new THREE.ConeGeometry(0.08, 1.3, 8), legM); shin.rotation.x = Math.PI; shin.position.y = -0.65; knee.add(shin);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.35, 4), spikeM); claw.rotation.x = Math.PI; claw.position.y = -1.35; knee.add(claw);
      hip.rotation.z = (lx < -0.5 ? 0.55 : lx > 0.5 ? -0.55 : 0) ; hip.rotation.x = lz > 0 ? 0.45 : -0.45;
      knee.rotation.z = lx < -0.5 ? -0.9 : lx > 0.5 ? 0.9 : 0; knee.rotation.x = lz > 0 ? -0.5 : 0.5;
      legs.push({ hip, knee, base: hip.rotation.z, side: lx });
    }
    // a crown of shards circling overhead
    const crown = new THREE.Group(); crown.position.y = 1.2; g.add(crown);
    for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: 0xffd0b0, toneMapped: false })); const a = i / 14 * Math.PI * 2; c.position.set(Math.cos(a) * 2.3, Math.sin(i * 1.7) * 0.2, Math.sin(a) * 1.3); c.scale.set(1, 2.2, 1); crown.add(c); }
    g.rotation.x = 0.32;
    g.userData = { jaw, eyes, legs, core, crown };
    root.add(g);
    return g;
  }
  // THE STORM TABLE: a huge round banquet table of storm glass with a Great-Red-Spot vortex spinning in its top,
  // a crown of lightning rods, a ring of glass chairs, and eyes in the storm
  function makeStorm() {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.24, 48), glassMat(0xf0b070, 0.45)); g.add(top);
    top.add(new THREE.LineSegments(new THREE.EdgesGeometry(top.geometry, 30), new THREE.LineBasicMaterial({ color: 0xffd08a, toneMapped: false })));
    // the storm in the glass: a spinning disc with the red spot's swirl drawn on it
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(2.05, 64), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, map: (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
      for (let i = 0; i < 9; i++) { cx.strokeStyle = ['#c2462a', '#e8885a', '#f6d0a0', '#8a2a18'][i % 4]; cx.lineWidth = 10 - i * 0.6; cx.beginPath(); for (let a = 0; a < Math.PI * 5; a += 0.08) { const r = 8 + a * (14 + i * 0.7); cx.lineTo(128 + Math.cos(a + i * 0.7) * r * 0.9, 128 + Math.sin(a + i * 0.7) * r * 0.62); } cx.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })() }));
    swirl.rotation.x = -Math.PI / 2; swirl.position.y = 0.13; g.add(swirl);
    // a second, smaller tier, and lightning rods up out of it
    const tier = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.2, 32), glassMat(0xffd0a0, 0.45)); tier.position.y = 0.55; g.add(tier);
    const rodM = new THREE.MeshBasicMaterial({ color: 0xfff2b0, toneMapped: false });
    const rods = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const r = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.9 + (i % 2) * 0.5, 5), rodM); r.position.set(Math.cos(a) * 1.0, 1.05 + (i % 2) * 0.25, Math.sin(a) * 1.0); g.add(r); rods.push(r); }
    // the eyes of the storm, round the rim
    const eyeM = new THREE.MeshBasicMaterial({ color: 0xffe14a, toneMapped: false }), pupM = new THREE.MeshBasicMaterial({ color: 0x2a0a00 });
    const eyes = [];
    for (const a of [-0.55, -0.2, 0.2, 0.55]) { const e = new THREE.Mesh(new THREE.SphereGeometry(a === -0.2 || a === 0.2 ? 0.26 : 0.17, 14, 10), eyeM); e.position.set(Math.sin(a) * 2.3, 0.02, Math.cos(a) * 2.3); e.scale.z = 0.5; g.add(e); const p = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), pupM); p.position.copy(e.position).multiplyScalar(1.04); p.scale.set(0.5, 1.4, 0.4); g.add(p); eyes.push(e); }
    // one fat central leg into the clouds, wrapped in a spiral of glass
    const legM = std(0x4a2e22, { metalness: 0.8, roughness: 0.4 });
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.6, 2.4, 16), legM); leg.position.y = -1.3; g.add(leg);
    const coil = new THREE.Mesh(new THREE.TorusKnotGeometry(0.55, 0.05, 90, 6, 1, 6), glassMat(0xffc080, 0.7)); coil.position.y = -1.3; coil.scale.y = 2.0; g.add(coil);
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,220,1)', 'rgba(255,150,40,0.55)'), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    core.scale.setScalar(3); core.position.y = 0.3; g.add(core);
    g.rotation.x = 0.45;
    g.userData = { swirl, rods, eyes, core, coil };
    root.add(g);
    return g;
  }
  // THE SIDEWAYS TABLE: a frosted glass table frozen on its side, spinning like Uranus, with icicles hanging off it,
  // cold blue eyes and a frost glow. once it splits, each half is drawn as half a table
  function makeIce(half) {
    const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
    const ice = glassMat(0xbfefff, 0.5), frost = new THREE.MeshBasicMaterial({ color: 0xe8fbff, toneMapped: false });
    const w = half ? 1.6 : 3.4;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, 1.8), ice); top.position.x = half ? (half > 0 ? 0.8 : -0.8) : 0; spin.add(top);
    top.add(new THREE.LineSegments(new THREE.EdgesGeometry(top.geometry), new THREE.LineBasicMaterial({ color: 0x9fe8ff, toneMapped: false })));
    // legs sticking out sideways, frosted
    for (const lx of half ? [half > 0 ? 1.4 : -1.4] : [-1.4, 1.4]) for (const lz of [-0.7, 0.7]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 1.3, 6), ice); l.position.set(lx, -0.75, lz); spin.add(l); }
    // icicles along the edges
    const rs = (() => { let k = half ? 31 : 13; return () => ((k = (k * 16807) % 2147483647) / 2147483647); })();
    for (let i = 0; i < (half ? 7 : 14); i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.4 + rs() * 0.6, 5), frost); c.rotation.x = Math.PI; c.position.set(top.position.x + (rs() - 0.5) * w * 0.95, -0.12 - 0.25, (rs() < 0.5 ? -0.85 : 0.85)); spin.add(c); }
    // a jagged crack edge on a half
    if (half) for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 4), frost); c.rotation.z = (half > 0 ? 1 : -1) * Math.PI / 2; c.position.set(0, 0, -0.7 + i * 0.35); spin.add(c); }
    // eyes, cold blue
    const eyeM = new THREE.MeshBasicMaterial({ color: 0x5ad8ff, toneMapped: false });
    for (const ex of half ? [top.position.x] : [-0.6, 0.6]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), eyeM); e.position.set(ex, 0.05, 0.92); e.scale.z = 0.5; spin.add(e); const p = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0x00182a })); p.position.set(ex, 0.05, 1.0); spin.add(p); }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(235,250,255,1)', 'rgba(110,210,255,0.5)'), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(half ? 3 : 4.6); g.add(glow);
    spin.rotation.z = Math.PI / 2; // on its side
    g.scale.setScalar(1.3);
    g.userData = { spin, glow };
    root.add(g);
    return g;
  }
  let twinMesh = null;
  // super sling mode: a glowing whirl ring round pode while he winds the fat dude up, brighter the harder it gets
  const whirl = new THREE.Group(); root.add(whirl);
  const whirlRings = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.06, 96, 1, 0, Math.PI * (1.2 + i * 0.25)), new THREE.MeshBasicMaterial({ color: [0x7affd0, 0xffe14d, 0xff6ad5][i], transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    whirl.add(m); return m;
  });
  // a small minion table: a little glass end table with an angry eye
  function makeMinion() {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 20), glassMat(0xffd09a, 0.55)); g.add(top);
    top.add(new THREE.LineSegments(new THREE.EdgesGeometry(top.geometry, 30), new THREE.LineBasicMaterial({ color: 0xffb060, toneMapped: false })));
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const l = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), metal); l.position.set(Math.cos(a) * 0.3, -0.24, Math.sin(a) * 0.3); g.add(l); }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff4a1a, toneMapped: false })); eye.position.set(0, 0, 0.43); eye.scale.z = 0.5; g.add(eye);
    g.rotation.x = 0.5;
    root.add(g);
    return g;
  }
  // lightning: a faint warning column, then a white-hot jagged bolt
  const boltMat = new THREE.MeshBasicMaterial({ color: 0xfffbe0, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const warnMat = new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const boltMeshes = [];
  function boltShape() {
    const pts = []; let x = 0;
    for (let y = 5; y >= -5; y -= 0.6) { x = Math.max(-0.35, Math.min(0.35, x + (Math.random() - 0.5) * 0.5)); pts.push(new THREE.Vector3(x, y, 0.5)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.07, 5, false);
  }
  function syncStrikes(S) {
    const ks = S.strikes || [];
    while (boltMeshes.length < ks.length) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 9), warnMat.clone()); const b = new THREE.Mesh(boltShape(), boltMat.clone()); root.add(w, b); boltMeshes.push({ w, b }); }
    boltMeshes.forEach((m, i) => {
      const k = ks[i];
      m.w.visible = m.b.visible = !!k;
      if (!k) return;
      m.w.position.set(k.x, 0, 0.2); m.b.position.set(k.x, 0, 0);
      m.w.material.opacity = k.warn > 0 ? 0.12 + 0.18 * (1 - k.warn) + Math.sin(S.t * 30) * 0.04 : 0.35;
      m.b.visible = k.warn <= 0; m.b.material.opacity = Math.max(0, k.hot / 0.35);
      if (k.warn <= 0 && !k.shaped) { m.b.geometry.dispose(); m.b.geometry = boltShape(); k.shaped = true; }
    });
  }
  const tableMeshes = new Map();
  // a red outline closes in on whatever is about to fire, so its glass can be dodged on purpose
  const TELL = 0.42, tells = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 40), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })); m.visible = false; m.renderOrder = 5; root.add(m); return m; });
  function syncTells(S) { let n = 0; const put = (x, y, r, c) => { const m = tells[n++]; if (!m) return; const u = 1 - c / TELL; m.visible = true; m.position.set(x, y, 0.9); m.scale.setScalar(r * (1.6 - 0.6 * u)); m.material.opacity = 0.35 + 0.65 * u; }; for (const tb of S.tables) if (tb.hp > 0 && tb.cool > 0 && tb.cool < TELL && ['aim', 'spread', 'ring', 'burst'].includes(tb.pattern)) put(tb.x, tb.y, tb.minion ? 0.8 : 1.35, tb.cool); const b = S.boss; if (b && b.hp > 0 && b.cool > 0 && b.cool < TELL) put(b.x - (b.monster ? 2 : 0), b.y, b.monster ? 1.2 : 2.1, b.cool); for (; n < tells.length; n++) tells[n].visible = false; }
  let bossMesh = null;
  // glass shards: one instanced mesh, glowing so they read against space
  const MAXB = 700;
  const shard = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xcffaff, toneMapped: false }), MAXB);
  shard.count = 0; root.add(shard);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1);
  // the tether from pode to the fat dude
  const tetherGeo = new THREE.BufferGeometry(); tetherGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const tether = new THREE.Line(tetherGeo, new THREE.LineBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.8, toneMapped: false }));
  root.add(tether);
  // the arena's edge, faint
  const W = 8, H = 4.5;
  const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(W * 2, H * 2)), new THREE.LineBasicMaterial({ color: 0x6ff7ff, transparent: true, opacity: 0.18, toneMapped: false }));
  root.add(frame);
  function sync(S, tint, t) {
    const live = new Set();
    for (const tb of S.tables) {
      live.add(tb.id);
      let m = tableMeshes.get(tb.id);
      if (!m) { m = tb.minion ? makeMinion() : makeTable(1.25, tint, false); tableMeshes.set(tb.id, m); }
      m.position.set(tb.x, tb.y, 0); m.rotation.y = Math.sin(t * 1.3 + tb.id) * 0.5; m.rotation.z = Math.sin(t + tb.id) * 0.15;
      const hurt = 1 - tb.hp / tb.max; m.children[0].material.opacity = 0.5 - hurt * 0.25;
    }
    for (const [id, m] of tableMeshes) if (!live.has(id)) { root.remove(m); tableMeshes.delete(id); }
    syncStrikes(S); syncTells(S);
    { const f = S.flail || 0, w = S.wind || 0, r = 1.0 + 0.9 * f + 0.3 * w;
      whirl.visible = f > 0.05 && S.guy && S.guy.mode === 'held';
      if (whirl.visible) {
        whirl.position.set(S.pode.x, S.pode.y, 0.1); whirl.scale.setScalar(r);
        whirlRings.forEach((m, i) => { m.material.opacity = f * (0.22 + 0.5 * w) * (1 - i * 0.25); m.rotation.z = (S.guy.ang || 0) - (i * 0.5 + 0.4) * (S.windDir || 1); m.scale.setScalar(1 - i * 0.06); });
      } }
    // the sideways table and (once it splits) its other half
    const iceSync = (b, m) => { m.position.set(b.x, b.y, -0.4); m.userData.spin.rotation.x = b.spin || 0; m.userData.glow.scale.setScalar((b.half ? 3 : 4.6) + Math.sin(t * 5) * 0.3 + (b.stage >= 4 ? 0.8 : 0)); };
    if (S.twin && S.twin.hp > 0) { if (!twinMesh) twinMesh = makeIce(-1); iceSync(S.twin, twinMesh); } else if (twinMesh) { root.remove(twinMesh); twinMesh = null; }
    if (S.boss && S.boss.hp > 0 && S.boss.ice) {
      if (bossMesh && bossMesh.userData.half !== !!S.boss.half) { root.remove(bossMesh); bossMesh = null; }
      if (!bossMesh) { bossMesh = makeIce(S.boss.half ? 1 : 0); bossMesh.userData.half = !!S.boss.half; }
      iceSync(S.boss, bossMesh);
    } else if (S.boss && S.boss.hp > 0 && S.boss.jupiter) {
      if (!bossMesh) bossMesh = makeStorm();
      const b = S.boss, u = bossMesh.userData, rage = b.stage >= 4;
      bossMesh.position.set(b.x, b.y, -0.5);
      bossMesh.rotation.z = Math.sin(t * 0.4) * 0.06 + (rage ? Math.sin(t * 28) * 0.015 : 0);
      u.swirl.rotation.z = -t * (0.8 + b.stage * 0.5);
      u.coil.rotation.y = t * 1.5;
      u.rods.forEach((r, i) => { r.scale.y = 1 + Math.max(0, Math.sin(t * 6 + i)) * (b.stage >= 2 ? 0.35 : 0.1); });
      u.eyes.forEach((e, i) => { e.scale.y = Math.sin(t * 1.1 + i * 2.3) > 0.97 ? 0.1 : 1; });
      u.core.scale.setScalar(2.6 + b.stage * 0.5 + Math.sin(t * (rage ? 12 : 4)) * 0.4);
      const up = S.tables.filter((x) => x.minion && x.hp > 0).length;
      u.core.material.color.setHSL(up >= 3 ? 0.13 : 0.03, 1, 0.6); // gold while its minions shield it, red-hot once they're down
    } else if (S.boss && S.boss.hp > 0 && S.boss.monster) {
      if (!bossMesh) bossMesh = makeMonster();
      const b = S.boss, u = bossMesh.userData, rage = b.stage >= 4;
      bossMesh.position.set(b.x, b.y - (b.stomp || 0) * 0.25, -0.4);
      bossMesh.rotation.y = -0.35 + Math.sin(t * 0.5) * 0.15; bossMesh.rotation.z = Math.sin(t * 0.4) * 0.06 + (rage ? Math.sin(t * 30) * 0.015 : 0);
      u.jaw.rotation.x = 0.15 + Math.max(0, Math.sin(t * (rage ? 9 : 4))) * (0.35 + b.stage * 0.1);
      u.legs.forEach((l, i) => { const ph = t * (rage ? 5 : 3) + i * 1.3; l.hip.rotation.z = l.base + Math.sin(ph) * 0.12 + (b.stomp || 0) * (l.side < 0 ? -0.3 : 0.3); });
      u.eyes.forEach((e, i) => { const blink = Math.sin(t * 1.3 + i * 2.1) > 0.97 ? 0.1 : 1; e.scale.y = blink; });
      u.core.scale.setScalar(2 + b.stage * 0.4 + Math.sin(t * (rage ? 14 : 5)) * 0.3);
      u.crown.rotation.y = t * (0.6 + b.stage * 0.35);
      bossMesh.scale.setScalar(0.95);
    } else if (S.boss && S.boss.hp > 0) {
      if (!bossMesh) bossMesh = makeTable(2.4, tint, true);
      const b = S.boss;
      bossMesh.position.set(b.x, b.y, 0); bossMesh.rotation.y = Math.sin(t * 0.7) * 0.35; bossMesh.rotation.z = Math.sin(t * 0.5) * 0.1;
      bossMesh.userData.halo.rotation.z = t * (b.stage === 3 ? 3 : b.stage === 2 ? 2 : 1);
      bossMesh.scale.setScalar(1 + (b.stage === 3 ? Math.sin(t * 18) * 0.02 : 0));
    } else if (bossMesh) { root.remove(bossMesh); bossMesh = null; }
    shard.count = Math.min(MAXB, S.bullets.length);
    for (let i = 0; i < shard.count; i++) {
      const b = S.bullets[i];
      q.setFromAxisAngle(zAxis, Math.atan2(b.vy, b.vx) + t * 4);
      sc.set(b.r * 2.6, b.r * 1.25, b.r * 1.25); pv.set(b.x, b.y, 0.6);
      m4.compose(pv, q, sc); shard.setMatrixAt(i, m4);
    }
    shard.instanceMatrix.needsUpdate = true;
    const tp = tetherGeo.attributes.position;
    tp.setXYZ(0, S.pode.x, S.pode.y, 0.2); tp.setXYZ(1, S.guy.x, S.guy.y, 0.2); tp.needsUpdate = true;
    tether.material.opacity = S.guy.mode === 'held' ? 0.85 : 0.4;
  }
  function clear() { for (const [, m] of tableMeshes) root.remove(m); tableMeshes.clear(); if (bossMesh) { root.remove(bossMesh); bossMesh = null; } if (twinMesh) { root.remove(twinMesh); twinMesh = null; } shard.count = 0; for (const m of tells) m.visible = false; for (const m of boltMeshes) m.w.visible = m.b.visible = false; }
  return { root, sync, clear };
}

// ---------- Mars: round 2. rust dunes, a butterscotch sky, a small blue sunset (Mars sunsets are blue), two lumpy moons, blowing dust ----------
export function buildMarsLook(scene, origin) {
  const root = new THREE.Group(); root.position.copy(origin); root.visible = false; scene.add(root);
  const W = 8, H = 4.5, groundY = -H - 1.0;
  // the sky: a gradient from dark rust overhead to a bright dusty horizon
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(220, 90), new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, map: canvasTex(4, 256, (cx, w, h) => {
    const g = cx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1c0a10'); g.addColorStop(0.35, '#5a2218'); g.addColorStop(0.7, '#c2683a'); g.addColorStop(0.86, '#e8a46a'); g.addColorStop(1, '#f0c08a');
    cx.fillStyle = g; cx.fillRect(0, 0, w, h);
  }) }));
  sky.position.set(0, groundY + 30, -60); root.add(sky);
  // the sun, small and blue-white, low over the hills
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(240,250,255,1)', 'rgba(120,170,255,0.55)'), transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  sun.scale.setScalar(9); sun.position.set(-26, groundY + 8, -56); root.add(sun);
  // Phobos and Deimos
  const rock = (r, c) => { const geo = new THREE.IcosahedronGeometry(r, 2); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k); } geo.computeVertexNormals(); return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c, fog: false })); };
  const phobos = rock(2.2, 0x7d6a5e); phobos.position.set(20, groundY + 30, -55); root.add(phobos);
  const deimos = rock(1.1, 0x9a8676); deimos.position.set(-10, groundY + 36, -56); root.add(deimos);
  // far hills: two jagged silhouettes, the nearer one darker
  for (const [z, col, hgt, seed] of [[-50, '#7a3420', 9, 3], [-40, '#4a1c14', 6, 11]]) {
    const tex = canvasTex(1024, 128, (cx, w, h) => {
      let k = seed; const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
      cx.fillStyle = col; cx.beginPath(); cx.moveTo(0, h);
      let y = h * 0.5; for (let x = 0; x <= w; x += 16) { y = Math.max(h * 0.08, Math.min(h * 0.85, y + (r() - 0.5) * 34)); cx.lineTo(x, y); }
      cx.lineTo(w, h); cx.closePath(); cx.fill();
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(220, hgt * 2.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthWrite: false }));
    m.position.set(0, groundY + hgt * 1.25 - 0.5, z); root.add(m);
  }
  // the ground: rolling rust dunes with craters, stretching off to the hills
  const gw = 160, gd = 70, gGeo = new THREE.PlaneGeometry(gw, gd, 160, 70);
  gGeo.rotateX(-Math.PI / 2);
  const gp = gGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    let y = Math.sin(x * 0.18 + z * 0.07) * 0.5 + Math.sin(x * 0.05 - z * 0.2) * 0.9 + Math.sin(x * 0.6 + z * 0.4) * 0.08;
    for (const [cx, cz, cr] of [[-6, -6, 3], [9, -14, 5], [-18, -22, 6], [4, 2, 2], [22, -6, 4]]) { const d = Math.hypot(x - cx, z - cz) / cr; if (d < 1.3) y += d < 1 ? -(1 - d * d) * cr * 0.18 : (1.3 - d) * cr * 0.25; }
    gp.setY(i, y * (z < 6 ? 1 : 0.4));
  }
  gGeo.computeVertexNormals();
  const ground = new THREE.Mesh(gGeo, new THREE.MeshLambertMaterial({ color: 0x8a4630, map: canvasTex(256, 256, (cx, w, h) => {
    cx.fillStyle = '#b4542e'; cx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = Math.random(); cx.fillStyle = v < 0.5 ? 'rgba(120,40,20,0.35)' : 'rgba(230,140,90,0.3)'; cx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2); }
  }, [24, 10]) }));
  ground.position.set(0, groundY, -gd / 2 + 8); root.add(ground);
  // scattered boulders
  for (let i = 0; i < 40; i++) { const b = rock(0.2 + Math.random() * 0.8, 0x6a2a18); b.material = new THREE.MeshLambertMaterial({ color: 0x6a2c1a }); const x = (Math.random() - 0.5) * 60, z = 4 - Math.random() * 40; b.position.set(x, groundY + 0.1, z); b.rotation.set(Math.random() * 3, Math.random() * 3, 0); root.add(b); }
  // light: warm low sun and a dusty fill
  const hemi = new THREE.HemisphereLight(0xffc49a, 0x2a0e08, 0.85); root.add(hemi);
  const key = new THREE.DirectionalLight(0xffd8b8, 1.1); key.position.set(-20, 14, 10); root.add(key); root.add(key.target);
  // blowing dust
  const DN = 900, dp = new Float32Array(DN * 3), dv = new Float32Array(DN);
  for (let i = 0; i < DN; i++) { dp[i * 3] = (Math.random() - 0.5) * 60; dp[i * 3 + 1] = groundY + Math.random() * 14; dp[i * 3 + 2] = 6 - Math.random() * 40; dv[i] = 1 + Math.random() * 3; }
  const dGeo = new THREE.BufferGeometry(); dGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dGeo, new THREE.PointsMaterial({ color: 0xf0a070, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false }));
  root.add(dust);
  let last = 0;
  function step(t) {
    const dt = Math.min(0.05, Math.max(0, t - last)); last = t;
    for (let i = 0; i < DN; i++) { let x = dp[i * 3] - dv[i] * dt * 2.2; if (x < -30) x += 60; dp[i * 3] = x; dp[i * 3 + 1] += Math.sin(t * 2 + i) * dt * 0.2; }
    dGeo.attributes.position.needsUpdate = true;
    phobos.rotation.y = t * 0.05; deimos.rotation.y = -t * 0.08;
  }
  return { root, step };
}


// ---------- Jupiter: round 3. floating in the storm clouds: banded cloud decks scrolling past, the Great Red Spot,
// Io and Europa in the sky, far-off lightning flickering in the clouds ----------
export function buildJupiterLook(scene, origin) {
  const root = new THREE.Group(); root.position.copy(origin); root.visible = false; scene.add(root);
  const bandTex = (seed, alpha) => canvasTex(512, 256, (cx, w, h) => {
    let k = seed; const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
    const cols = ['#e8cfa8', '#c88a5a', '#f2e2c4', '#a8603a', '#dcb48a', '#8a4a2c', '#f6ead6', '#b87848'];
    let y = 0;
    while (y < h) { const bh = 8 + r() * 30; cx.fillStyle = cols[Math.floor(r() * cols.length)]; cx.globalAlpha = alpha; cx.fillRect(0, y, w, bh + 1); y += bh; }
    // swirls and eddies along the band edges
    cx.globalAlpha = alpha * 0.5;
    for (let i = 0; i < 140; i++) { const x = r() * w, yy = r() * h, rr = 3 + r() * 14; cx.strokeStyle = r() < 0.5 ? '#fff4e0' : '#7a3a20'; cx.lineWidth = 1 + r() * 2; cx.beginPath(); cx.ellipse(x, yy, rr * 2.2, rr * 0.6, 0, 0, Math.PI * 1.5); cx.stroke(); }
    cx.globalAlpha = 1;
  }, [2, 1]);
  // the sky: a hazy amber gradient
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(240, 110), new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, map: canvasTex(4, 256, (cx, w, h) => {
    const g = cx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0e0a14'); g.addColorStop(0.3, '#3a2230'); g.addColorStop(0.6, '#a2684a'); g.addColorStop(0.85, '#e6b88a'); g.addColorStop(1, '#f4dcb8');
    cx.fillStyle = g; cx.fillRect(0, 0, w, h);
  }) }));
  sky.position.set(0, 18, -70); root.add(sky);
  // Io and Europa
  const moon = (r, c1, c2, x, y) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), new THREE.MeshLambertMaterial({ fog: false, map: canvasTex(128, 64, (cx, w, h) => { cx.fillStyle = c1; cx.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { cx.fillStyle = c2; cx.globalAlpha = 0.5; cx.beginPath(); cx.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 0, 7); cx.fill(); } }) }));
    m.position.set(x, y, -62); root.add(m); return m;
  };
  const io = moon(2.4, '#e8d060', '#b0601a', -24, 22), europa = moon(1.7, '#e8e4dc', '#9a7a5a', 22, 27);
  // the Great Red Spot, a slow swirl on a far cloud bank
  const spot = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, map: (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
    const g = cx.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, '#d0583a'); g.addColorStop(0.6, '#b24a2c'); g.addColorStop(0.85, 'rgba(200,110,70,0.6)'); g.addColorStop(1, 'rgba(200,110,70,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) { cx.strokeStyle = i % 2 ? 'rgba(255,220,180,0.55)' : 'rgba(120,30,10,0.5)'; cx.lineWidth = 4; cx.beginPath(); for (let a = 0; a < Math.PI * 4; a += 0.1) { const r = 6 + a * 8 + i * 3; cx.lineTo(128 + Math.cos(a + i) * r, 128 + Math.sin(a + i) * r * 0.55); } cx.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })() }));
  spot.rotation.x = -Math.PI / 2 + 0.25; spot.position.set(16, -9.6, -46); spot.scale.set(1.6, 1, 1); root.add(spot); // lying in the far cloud deck
  // cloud decks: layers of banded cloud below and behind, each scrolling at its own speed
  const decks = [];
  for (const [y, z, w, d, sp, seed, a] of [[-10, -55, 260, 60, 0.004, 3, 1], [-8.5, -30, 200, 50, 0.008, 7, 0.95], [-7.2, -12, 160, 40, 0.014, 11, 0.9], [-6.2, 2, 120, 26, 0.024, 19, 0.85]]) {
    const t = bandTex(seed, a); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 60, 10), new THREE.MeshLambertMaterial({ map: t, transparent: a < 1, depthWrite: a >= 1 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, y, z);
    const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 0.15 + seed) * 0.6 + Math.sin(p.getY(i) * 0.3) * 0.4);
    m.geometry.computeVertexNormals();
    root.add(m); decks.push({ m, t, sp });
  }
  // far lightning flickering inside the clouds
  const flash = new THREE.PointLight(0xfff0d0, 0, 60, 1.5); flash.position.set(0, -6, -20); root.add(flash);
  const flashGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,235,1)', 'rgba(255,220,160,0.35)'), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  flashGlow.scale.setScalar(26); flashGlow.position.set(0, -7, -25); root.add(flashGlow);
  // light: warm, hazy
  root.add(new THREE.HemisphereLight(0xffe2c0, 0x5a3020, 1.0));
  const key = new THREE.DirectionalLight(0xfff0dc, 1.0); key.position.set(10, 16, 12); root.add(key); root.add(key.target);
  // drifting haze
  const HN = 700, hp = new Float32Array(HN * 3), hv = new Float32Array(HN);
  for (let i = 0; i < HN; i++) { hp[i * 3] = (Math.random() - 0.5) * 70; hp[i * 3 + 1] = -6 + Math.random() * 16; hp[i * 3 + 2] = 4 - Math.random() * 40; hv[i] = 1 + Math.random() * 2.5; }
  const hGeo = new THREE.BufferGeometry(); hGeo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
  root.add(new THREE.Points(hGeo, new THREE.PointsMaterial({ color: 0xffe0b8, size: 0.08, transparent: true, opacity: 0.5, depthWrite: false })));
  let last = 0, nextFlash = 2, fl = 0;
  function step(t) {
    const dt = Math.min(0.05, Math.max(0, t - last)); last = t;
    for (const d of decks) d.t.offset.x = (d.t.offset.x + dt * d.sp) % 1;
    spot.rotation.z = -t * 0.05;
    io.rotation.y = t * 0.03; europa.rotation.y = -t * 0.02;
    for (let i = 0; i < HN; i++) { let x = hp[i * 3] - hv[i] * dt * 2.5; if (x < -35) x += 70; hp[i * 3] = x; }
    hGeo.attributes.position.needsUpdate = true;
    nextFlash -= dt;
    if (nextFlash <= 0) { nextFlash = 1.5 + Math.random() * 4; fl = 1; flash.position.x = flashGlow.position.x = (Math.random() - 0.5) * 50; }
    fl = Math.max(0, fl - dt * 5);
    const f = fl * (0.6 + 0.4 * Math.sin(t * 90));
    flash.intensity = f * 40; flashGlow.material.opacity = f * 0.6;
  }
  function bolt() { fl = 1.4; flash.position.x = flashGlow.position.x = (Math.random() - 0.5) * 20; }
  return { root, step, bolt };
}

// ---------- the wormhole: what's inside the hypercube. a neon tunnel pode is shot down between levels ----------
export function buildWarp(scene, origin) {
  const root = new THREE.Group(); root.position.copy(origin); root.visible = false; scene.add(root);
  const neon = ['#5ff4ff', '#ff4fd8', '#ffd84a', '#7dff6a', '#9a7bff'];
  const ringTex = canvasTex(64, 512, (cx, w, h) => {
    cx.fillStyle = '#05020c'; cx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { cx.fillStyle = neon[(y / 16) % neon.length]; cx.globalAlpha = 0.55 + ((y / 16) % 3) * 0.15; cx.fillRect(0, y, w, 3); }
    cx.globalAlpha = 0.35; cx.fillStyle = '#ffffff';
    for (let x = 0; x < w; x += 16) cx.fillRect(x, 0, 1, h);
    cx.globalAlpha = 1;
  }, [10, 6]);
  const streakTex = canvasTex(256, 512, (cx, w, h) => {
    cx.clearRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) { const x = Math.random() * w, y = Math.random() * h, l = 20 + Math.random() * 90; const g = cx.createLinearGradient(x, y, x, y + l); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, neon[i % neon.length]); cx.fillStyle = g; cx.fillRect(x, y, 2, l); }
  }, [4, 3]);
  const mk = (r, tex, op) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 160, 48, 1, true), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, opacity: op, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = Math.PI / 2; m.position.z = -70; root.add(m); return m;
  };
  const tunnel = mk(3.4, ringTex, 0.9), streaks = mk(2.6, streakTex, 0.9);
  // little hypercubes tumbling past
  const cubes = [];
  const cubeGeo = (() => {
    const pts = [], s = 0.5, t = 0.25;
    const box = (k) => { const c = [[-k, -k, -k], [k, -k, -k], [k, k, -k], [-k, k, -k], [-k, -k, k], [k, -k, k], [k, k, k], [-k, k, k]]; for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) pts.push(...c[a], ...c[b]); return c; };
    const o = box(s), i = box(t); for (let k = 0; k < 8; k++) pts.push(...o[k], ...i[k]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return g;
  })();
  for (let i = 0; i < 14; i++) {
    const m = new THREE.LineSegments(cubeGeo, new THREE.LineBasicMaterial({ color: neon[i % neon.length], transparent: true, opacity: 0.9, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    m.userData = { a: Math.random() * 6.28, r: 1.2 + Math.random() * 1.6, z: -Math.random() * 120, s: 0.6 + Math.random() * 1.6 };
    m.scale.setScalar(m.userData.s); root.add(m); cubes.push(m);
  }
  // the light at the end of it, tinted for where pode's headed
  const end = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  end.scale.setScalar(14); end.position.z = -110; root.add(end);
  function setDest(color) { end.material.color.set(color); }
  function step(dt, t, speed = 1) {
    tunnel.material.map.offset.y = (tunnel.material.map.offset.y + dt * 1.6 * speed) % 1;
    streaks.material.map.offset.y = (streaks.material.map.offset.y + dt * 3.2 * speed) % 1;
    tunnel.rotation.y += dt * 0.6; streaks.rotation.y -= dt * 1.1;
    for (const c of cubes) {
      const u = c.userData; u.z += dt * 38 * speed; if (u.z > 8) { u.z -= 125; u.a = Math.random() * 6.28; }
      u.a += dt * 0.8; c.position.set(Math.cos(u.a) * u.r, Math.sin(u.a) * u.r, u.z);
      c.rotation.x += dt * 2.1; c.rotation.y += dt * 1.7;
    }
    end.scale.setScalar(14 + Math.sin(t * 8) * 1.5);
  }
  return { root, step, setDest };
}


// ---------- Uranus: round 4. the pale blue-green ice giant tipped on its side, its faint rings standing up on end,
// Miranda and Ariel, a cold teal haze, and ice crystals blowing past (which way depends on the wind) ----------
export function buildUranusLook(scene, origin) {
  const root = new THREE.Group(); root.position.copy(origin); root.visible = false; scene.add(root);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(240, 110), new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, map: canvasTex(4, 256, (cx, w, h) => {
    const g = cx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#02060c'); g.addColorStop(0.45, '#0a2230'); g.addColorStop(0.8, '#2f6a78'); g.addColorStop(1, '#7cc4c8');
    cx.fillStyle = g; cx.fillRect(0, 0, w, h);
  }) }));
  sky.position.set(0, 10, -70); root.add(sky);
  // stars
  const SN = 600, sp = new Float32Array(SN * 3);
  for (let i = 0; i < SN; i++) { sp[i * 3] = (Math.random() - 0.5) * 140; sp[i * 3 + 1] = -10 + Math.random() * 60; sp[i * 3 + 2] = -66; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  root.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfefff, size: 0.18, fog: false, transparent: true, opacity: 0.8 })));
  // Uranus itself: big, soft, faintly banded, with its rings standing on end
  const planet = new THREE.Group(); planet.position.set(-17, 13, -58); planet.scale.setScalar(0.72); root.add(planet); // up and to the left, out from behind the boss
  const body = new THREE.Mesh(new THREE.SphereGeometry(13, 64, 48), new THREE.MeshLambertMaterial({ fog: false, map: canvasTex(256, 128, (cx, w, h) => {
    const g = cx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#3f8e96'); g.addColorStop(0.5, '#6fc0c4'); g.addColorStop(1, '#3a8088'); cx.fillStyle = g; cx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) { cx.fillStyle = i % 2 ? 'rgba(220,255,255,0.10)' : 'rgba(10,60,70,0.14)'; cx.fillRect(i * w / 14, 0, w / 28, h); }
    const p = cx.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, h * 0.45); p.addColorStop(0, 'rgba(230,255,255,0.35)'); p.addColorStop(1, 'rgba(230,255,255,0)'); cx.fillStyle = p; cx.fillRect(0, 0, w, h); // the pole, facing the sun
  }) }));
  body.rotation.z = Math.PI / 2; planet.add(body);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(170,240,240,0.5)', 'rgba(120,210,220,0.2)'), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(40); planet.add(halo);
  for (const [r, w, op] of [[17, 0.35, 0.75], [18.6, 0.6, 0.5], [20.6, 0.25, 0.85]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + w, 160), new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: op, side: THREE.DoubleSide, fog: false, depthWrite: false, toneMapped: false }));
    ring.rotation.set(0.15, 0.85, 0); planet.add(ring); // standing up on end round the planet: Uranus is on its side
  }
  // Miranda and Ariel
  for (const [r, x, y] of [[1.6, -22, 18], [1.1, -8, 26]]) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), new THREE.MeshLambertMaterial({ color: 0xb8c8cc, fog: false })); m.position.set(x, y, -60); root.add(m); }
  // a faint icy floor of cloud far below
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(200, 80), new THREE.MeshLambertMaterial({ color: 0x1c4650, map: canvasTex(256, 64, (cx, w, h) => { cx.fillStyle = '#1c4650'; cx.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { cx.fillStyle = i % 2 ? 'rgba(120,200,210,0.12)' : 'rgba(5,30,40,0.25)'; cx.fillRect(0, Math.random() * h, w, 1 + Math.random() * 4); } }, [3, 2]) }));
  deck.rotation.x = -Math.PI / 2; deck.position.set(0, -9, -30); root.add(deck);
  root.add(new THREE.HemisphereLight(0xd8fbff, 0x16323a, 1.0));
  const key = new THREE.DirectionalLight(0xeaffff, 1.0); key.position.set(-8, 10, 12); root.add(key); root.add(key.target);
  // ice crystals in the wind
  const CN = 700, cp = new Float32Array(CN * 3), cv = new Float32Array(CN);
  for (let i = 0; i < CN; i++) { cp[i * 3] = (Math.random() - 0.5) * 60; cp[i * 3 + 1] = -7 + Math.random() * 16; cp[i * 3 + 2] = 5 - Math.random() * 30; cv[i] = 2 + Math.random() * 4; }
  const cGeo = new THREE.BufferGeometry(); cGeo.setAttribute('position', new THREE.BufferAttribute(cp, 3));
  root.add(new THREE.Points(cGeo, new THREE.PointsMaterial({ color: 0xf0ffff, size: 0.07, transparent: true, opacity: 0.75, depthWrite: false })));
  let last = 0, wind = 1, windNow = 1;
  function step(t) {
    const dt = Math.min(0.05, Math.max(0, t - last)); last = t;
    windNow += (wind - windNow) * Math.min(1, dt * 1.5);
    for (let i = 0; i < CN; i++) { let x = cp[i * 3] + windNow * cv[i] * dt * 1.6; if (x > 30) x -= 60; if (x < -30) x += 60; cp[i * 3] = x; cp[i * 3 + 1] += Math.sin(t * 1.3 + i) * dt * 0.15; }
    cGeo.attributes.position.needsUpdate = true;
    body.rotation.x = t * 0.03;
  }
  return { root, step, setWind(d) { wind = d; } };
}
