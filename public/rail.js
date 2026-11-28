// The ticket rail: a real 3D scene (three.js) with pendulum physics.
// Every saved record is a paper ticket clipped to a steel rail. Tickets swing, bump each other,
// and can be flicked with the mouse or a finger.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const el = document.getElementById('gl');
const LOW = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: el, antialias: devicePixelRatio < 2.5, powerPreference: 'high-performance' });
} catch (e) { document.documentElement.classList.add('no-gl'); window.Rail = null; throw e; }
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
let dprCap = LOW ? 2.25 : 2;
let curPR = Math.min(devicePixelRatio, dprCap);
renderer.setPixelRatio(curPR);
const MAXA = renderer.capabilities.getMaxAnisotropy();
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.setClearColor(0x090a09);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x090a09, 14, 34);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 128 }).texture;
scene.environmentIntensity = 0.5;
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

const RAIL_Y = 3.0, TW = 1.9, TH = 2.66, L = TH * 0.78;

// ---- kitchen wall: dark tile with grout ----
function tileTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d'); g.scale(2, 2);
  g.fillStyle = '#050605'; g.fillRect(0, 0, 512, 512);
  const tw = 128, th = 64;
  for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) {
    const ox = (y % 2) * tw / 2, v = 16 + Math.random() * 12;
    g.fillStyle = `rgb(${v},${v + 1},${v})`;
    g.fillRect(x * tw + ox + 2, y * th + 2, tw - 4, th - 4);
    const gr = g.createLinearGradient(0, y * th, 0, y * th + th);
    gr.addColorStop(0, 'rgba(255,255,255,.07)'); gr.addColorStop(.35, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x * tw + ox + 2, y * th + 2, tw - 4, th - 4);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 3.5); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAXA;
  return t;
}
const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.MeshStandardMaterial({ map: tileTexture(), roughness: 0.32, metalness: 0.1, envMapIntensity: 0.9 }));
wall.position.set(0, 3, -1.3); wall.receiveShadow = true; scene.add(wall);

// ---- rail ----
const steel = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.28, envMapIntensity: 1.6 });
const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 15, 40), steel);
rail.rotation.z = Math.PI / 2; rail.position.set(0, RAIL_Y, 0.15); rail.castShadow = true; scene.add(rail);
[-6.2, -2, 2, 6.2].forEach((x) => {
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 24), steel);
  arm.rotation.x = Math.PI / 2; arm.position.set(x, RAIL_Y, -0.55); arm.castShadow = true; scene.add(arm);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 32), steel);
  plate.rotation.x = Math.PI / 2; plate.position.set(x, RAIL_Y, -1.25); scene.add(plate);
});

// ---- lights: one warm lamp over the pass, cool fill ----
const lamp = new THREE.SpotLight(0xfff1dc, 260, 30, 0.62, 0.8, 1.6);
lamp.position.set(-1.5, 8.5, 6); lamp.target.position.set(0, 1.8, 0);
lamp.castShadow = true; lamp.shadow.mapSize.set(LOW ? 768 : 1024, LOW ? 768 : 1024); lamp.shadow.bias = -0.0004; lamp.shadow.radius = 5; lamp.shadow.normalBias = 0.02;
scene.add(lamp, lamp.target);
const fill = new THREE.DirectionalLight(0x9fb4c4, 0.5); fill.position.set(6, 2, 5); scene.add(fill);
scene.add(new THREE.HemisphereLight(0x303432, 0x050505, 0.8));

// ---- tickets ----
const TYPE = { delivery: 'DELIVERY', fridge_temp: 'TEMPERATURE', cooking_temp: 'COOKED TEMP', cleaning: 'CLEANING', handwash: 'HAND WASH', pest_check: 'PEST CHECK', discard: 'DISCARDED', staff_health: 'STAFF HEALTH', oil_change: 'OIL CHANGE' };
function wrap(g, text, x, y, w, lh, maxLines) {
  const words = String(text).split(/\s+/); const lines = []; let line = '';
  for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > w && line) { lines.push(line); line = wd; } else line = t; }
  lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; let l = lines[maxLines - 1]; while (g.measureText(l + '…').width > w && l.length) l = l.slice(0, -1); lines[maxLines - 1] = l.replace(/[\s.,:;]+$/, '') + '…'; }
  lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}
const TEX_S = innerWidth >= 700 ? 4 : 3; // 2048 px wide on desktop, 1536 on phones
function ticketTexture(d, serial) {
  const W = 512, H = Math.round(512 * TH / TW), S = TEX_S, c = document.createElement('canvas'); c.width = W * S; c.height = H * S; const g = c.getContext('2d', { alpha: false }); g.scale(S, S);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#efe9db'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(60,50,30,${Math.random() * 0.04})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  const INK = '#0c0c0b';
  g.fillStyle = INK;
  g.font = '500 26px "JetBrains Mono", monospace'; g.fillText('HANGTAG', 32, 64); g.textAlign = 'right'; g.fillText('№ ' + String(serial).padStart(3, '0'), W - 32, 64); g.textAlign = 'left';
  g.fillRect(32, 88, W - 64, 4);
  const t = TYPE[d.type] || String(d.type).toUpperCase().replace('_', ' ');
  g.font = '800 88px "Bricolage Grotesque", sans-serif';
  const tw = g.measureText(t).width, sz = Math.min(88, Math.floor(88 * (W - 64) / tw));
  g.font = `800 ${sz}px "Bricolage Grotesque", sans-serif`;
  let y = 176; g.fillText(t, 32, y);
  g.font = '400 56px "Instrument Serif", serif'; g.fillStyle = INK; g.fillText(d.time || '', 32, y + 70);
  g.fillStyle = INK; g.font = '500 46px "JetBrains Mono", monospace';
  wrap(g, d.summary, 32, y + 156, W - 64, 62, 4);
  g.font = '500 32px "JetBrains Mono", monospace'; g.fillStyle = INK; g.fillText('BY ' + String(d.by || '').toUpperCase(), 32, H - 148);
  if (d.flag) { g.fillStyle = INK; g.fillRect(32, H - 130, W - 64, 46); g.fillStyle = '#efe9db'; g.font = '500 24px "JetBrains Mono", monospace'; g.fillText(d.flag.toUpperCase().slice(0, 26), 44, H - 98); }
  g.fillStyle = INK;
  for (let x = 32, i = 0; x < W - 44; i++) { const w = 3 + ((i * 7 + serial) % 4); g.fillRect(x, H - 72, w, 40); x += w + 3 + ((i * 3) % 3); }
  if (d.sample) { g.save(); g.translate(W - 172, H - 142); g.rotate(-0.3); g.strokeStyle = 'rgba(12,12,11,.6)'; g.lineWidth = 5; g.strokeRect(-125, -40, 250, 80); g.fillStyle = 'rgba(12,12,11,.6)'; g.font = '800 54px "Bricolage Grotesque"'; g.textAlign = 'center'; g.fillText('SAMPLE', 0, 18); g.restore(); }
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = MAXA; tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter; return tx;
}
function ticketShape() {
  const s = new THREE.Shape(), n = 14, w = TW, h = TH;
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, -h);
  for (let i = 0; i < n; i++) { const x = w / 2 - ((i + 0.5) / n) * w; s.lineTo(x, -h + 0.07); s.lineTo(w / 2 - ((i + 1) / n) * w, -h); }
  s.lineTo(-w / 2, 0);
  const geo = new THREE.ShapeGeometry(s);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + h) / h);
  return geo;
}
const GEO = ticketShape();
const paperBack = new THREE.MeshStandardMaterial({ color: 0xd9d3c4, roughness: 0.95, side: THREE.BackSide });
const clipGeo = new THREE.BoxGeometry(0.34, 0.2, 0.09);
let serialCounter = 0;
const tickets = [];

function makeTicket(d) {
  const group = new THREE.Group();
  const serial = ++serialCounter + (d.serial || 0);
  const front = new THREE.Mesh(GEO, new THREE.MeshStandardMaterial({ map: ticketTexture(d, d.n || serial), roughness: 0.92, metalness: 0, side: THREE.FrontSide, envMapIntensity: 0.35 }));
  const back = new THREE.Mesh(GEO, paperBack);
  front.castShadow = true; front.receiveShadow = true; back.castShadow = true;
  front.position.set(0, -0.12, 0); back.position.copy(front.position);
  const clip = new THREE.Mesh(clipGeo, steel); clip.position.set(0, -0.02, 0.0); clip.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.026, 12, 28), steel); ring.position.set(0, 0.04, 0); ring.rotation.y = Math.PI / 2;
  group.add(front, back, clip, ring);
  scene.add(group);
  return { id: d.id, group, th: 0, w: 0, ph: 0, wp: 0, slot: 0, x: 0, dragging: false, seed: Math.random() * 10, mats: [front.material] };
}
function dispose(t) { scene.remove(t.group); t.mats.forEach((m) => { m.map && m.map.dispose(); m.dispose(); }); }

let narrow = false;
function slotX(i) { const s = TW * 1.14; const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1); return k * s; } // newest centre, then right, left...
function maxTickets() { return narrow ? 5 : 7; }

function setTickets(list) {
  const want = list.slice(0, maxTickets());
  const have = new Map(tickets.map((t) => [t.id, t]));
  const keep = new Set(want.map((d) => d.id));
  for (let i = tickets.length - 1; i >= 0; i--) if (!keep.has(tickets[i].id)) { dispose(tickets[i]); tickets.splice(i, 1); }
  want.forEach((d, i) => {
    let t = have.get(d.id);
    if (!t || !tickets.includes(t)) {
      t = makeTicket(d); tickets.push(t);
      t.x = slotX(i); t.group.position.set(t.x, RAIL_Y + (reduce ? 0 : 7), 0.15);
      t.th = (Math.random() - 0.5) * 0.5;
      const tl = { y: t.group.position.y };
      const delay = reduce ? 0 : 0.25 + i * 0.11;
      if (reduce) t.group.position.y = RAIL_Y;
      else window.gsap.to(t.group.position, { y: RAIL_Y, duration: 0.9, delay, ease: 'power3.in', onComplete: () => { t.w += (Math.random() < 0.5 ? -1 : 1) * 0.9; kick(t, 0.35); } });
    }
    t.slot = i;
    window.gsap.to(t, { x: slotX(i), duration: 0.8, ease: 'power3.out', onUpdate: () => { t.group.position.x = t.x; } });
  });
  tickets.sort((a, b) => a.slot - b.slot);
}
function kick(src, amt) { // neighbours feel it
  tickets.forEach((t) => { const d = Math.abs(t.x - src.x); if (t !== src && d < TW * 1.4) t.w += Math.sign(t.x - src.x || 1) * amt * (1 - d / (TW * 1.4)); });
}
function impulse(a) { tickets.forEach((t) => { t.w += (Math.random() - 0.5) * 2 * a; }); }

// ---- physics: damped pendulum per ticket, coupled to neighbours ----
const G = 17, C = 0.7, K = 0.9;
function step(dt, time) {
  const order = tickets.slice().sort((a, b) => a.x - b.x);
  for (let i = 0; i < order.length; i++) {
    const t = order[i];
    if (t.dragging) continue;
    const l = order[i - 1], r = order[i + 1];
    let acc = -G * Math.sin(t.th) - C * t.w;
    if (l) acc += K * (l.th - t.th) * (Math.abs(t.x - l.x) < TW * 1.3 ? 1 : 0);
    if (r) acc += K * (r.th - t.th) * (Math.abs(t.x - r.x) < TW * 1.3 ? 1 : 0);
    acc += Math.sin(time * 0.7 + t.seed) * 0.35;                // slow draught from the extractor
    t.w += acc * dt; t.th += t.w * dt;
    t.wp += (-12 * t.ph - 2.2 * t.wp + t.w * 0.6) * dt; t.ph += t.wp * dt; // little twist toward the camera
    if (Math.abs(t.th) > 0.8) { t.th = Math.sign(t.th) * 0.8; t.w *= -0.3; }
  }
  tickets.forEach((t) => { t.group.rotation.z = t.th; t.group.rotation.x = t.ph * 0.5; t.group.rotation.y = t.ph * 0.35; });
}

// ---- pointer: brush past to push, grab to flick ----
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.15);
let grab = null, last = { x: 0, t: 0 }, vel = 0;
function worldAt(ev) {
  const r = el.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); const p = new THREE.Vector3(); return ray.ray.intersectPlane(plane, p) ? p : null;
}
function hit(ev) {
  const r = el.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const objs = tickets.flatMap((t) => t.group.children.slice(0, 1)); const h = ray.intersectObjects(objs, false)[0];
  return h ? tickets.find((t) => t.group.children[0] === h.object) : null;
}
let lastMove = { x: 0, t: 0 };
addEventListener('pointermove', (ev) => {
  if (!railLive()) return;
  const p = worldAt(ev); if (!p) return;
  const now = performance.now();
  if (grab) {
    const th = Math.max(-0.8, Math.min(0.8, Math.asin(Math.max(-1, Math.min(1, (p.x - grab.group.position.x) / L)))));
    vel = (th - grab.th) / Math.max(0.008, (now - last.t) / 1000); grab.th = th; grab.w = 0; last.t = now; return;
  }
  const dt = (now - lastMove.t) / 1000; const vx = dt > 0 && dt < 0.2 ? (p.x - lastMove.x) / dt : 0; lastMove = { x: p.x, t: now };
  if (Math.abs(vx) > 0.5 && p.y > RAIL_Y - TH && p.y < RAIL_Y) tickets.forEach((t) => { if (Math.abs(t.x - p.x) < TW * 0.6) { t.w += Math.max(-1.3, Math.min(1.3, vx * 0.2)); kick(t, vx * 0.05); } });
});
el.addEventListener('pointerdown', (ev) => { if (!railLive()) return; const t = hit(ev); if (t) { grab = t; t.dragging = true; last.t = performance.now(); vel = 0; document.body.classList.add('grabbing'); } });
const release = () => { if (grab) { grab.dragging = false; grab.w = Math.max(-4, Math.min(4, vel)); kick(grab, grab.w * 0.12); grab = null; document.body.classList.remove('grabbing'); } };
addEventListener('pointerup', release); addEventListener('pointercancel', release);
function railLive() { return el.style.pointerEvents !== 'none'; }

// ---- camera: tied to scroll (story) and to the station pose ----
const pose = { p: 1 }; // 0 = far, 1 = station
function layoutCamera() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  camera.aspect = w / h; narrow = camera.aspect < 0.85; camera.fov = narrow ? 44 : 34; camera.updateProjectionMatrix();
}
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function place() {
  const p = pose.p, tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const Hs = narrow ? 3.7 : 3.05;                  // half-height of the view at the station pose
  const ly = 0.64, zs = Hs / tanH;                 // rail near the top, tickets end near mid-screen
  const z = zs + (1 - p) * 5.5, y = THREE.MathUtils.lerp(4.6, ly + 0.15, p), look = THREE.MathUtils.lerp(2.2, ly, p);
  const sway = -3.6 * (1 - ss(0.82, 1, p)) * (narrow ? 0.45 : 1);
  camera.position.set(sway, y, z); camera.lookAt(sway * 0.35, look, 0);
}
let rz = 0; addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { layoutCamera(); place(); }); });
layoutCamera(); place();

let t0 = performance.now(), running = true, tm = 0;
function frame(now) {
  const dt = Math.max(0.001, Math.min(0.033, (now - t0) / 1000)); t0 = now; tm += dt;
  if (!reduce) step(dt, tm); else tickets.forEach((t) => { t.group.rotation.set(0, 0, 0); });
  const c0 = performance.now(); place(); renderer.render(scene, camera); perf.n++; perf.ms += performance.now() - c0;
  adapt(now);
  if (running && !covered) requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) { t0 = performance.now(); requestAnimationFrame(frame); } });
let slow = 0, prevT = 0, born = performance.now();
// quality only drops when frames really are slow: under about 36 fps for 90 frames in a row
function adapt(now) {
  const raw = prevT ? now - prevT : 16; prevT = now;
  if (now - born < 3000 || raw > 250) return;       // warm-up and tab switches do not count
  if (raw > 24) slow++; else slow = Math.max(0, slow - 3);
  if (slow >= 40 && curPR > 1) {
    slow = 0; curPR = Math.max(1, curPR * 0.8); renderer.setPixelRatio(curPR); layoutCamera();
  }
}
const perf = { n: 0, ms: 0 }; window.__perf = perf;
// the report page is opaque and covers the canvas, so stop drawing while it is on screen
const rep = document.getElementById('report');
let covered = false;
function checkCover() { const c = rep && rep.getBoundingClientRect().top <= 0; if (c !== covered) { covered = c; if (!c && running) { t0 = performance.now(); requestAnimationFrame(frame); } } }
addEventListener('scroll', checkCover, { passive: true });
requestAnimationFrame(frame);

window.Rail = { setTickets, impulse, pose, kick, camera, tickets };
Promise.all(['800 40px "Bricolage Grotesque"', '500 26px "JetBrains Mono"', '500 38px "JetBrains Mono"', '400 30px "Instrument Serif"'].map((f) => document.fonts.load(f))).catch(() => {}).then(() => { window.dispatchEvent(new Event('rail-ready')); });
if (window.__entriesPending) window.dispatchEvent(new Event('rail-ready'));
