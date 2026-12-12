// San Ventura Mini - game loop, controls, camera, heat / police, jobs, HUD, minimap and sound.
import * as THREE from 'three';
import { initMaterials } from './materials.js';
import { World } from './world.js';
import { Sky } from './sky.js';
import { Car, collideCars, driveTraffic, drivePolice, newTrafficAI, randomTrafficKind, updateLightBar } from './vehicles.js';
import { Crowd, makeLoops, spawnWalker, updateWalker, knockDown } from './people.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const P = (x, y) => ({ x, z: -y });                       // map metres (x east, y north) -> game ground coordinates
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pick = (a) => a[(Math.random() * a.length) | 0];
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ------------------------------------------------------------------ renderer
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 6000);
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

let world, sky, crowd, loops;
const cars = [];
const walkers = [];
const G = { world: null, cars, people: null, target: { x: 0, z: 0, vx: 0, vz: 0, speed: 0 } };
let state = 'loading';                                    // loading | title | play | pause
let time = 0;
const START = P(-192, 229);
const save = JSON.parse(localStorage.getItem('svmini') || '{}');
const player = { person: null, car: null, health: 100, money: save.money || 0, heat: 0, evade: 0, bust: 0, vy: 0, air: 0, hurtAt: -99, seen: false };
const cam = { yaw: Math.PI * 0.75, pitch: 0.28, dist: 5.5, mouseAt: -99, pos: new THREE.Vector3(), look: new THREE.Vector3() };
const keys = {};
const headlight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.5, 0.6, 1.2);

// ------------------------------------------------------------------ sound (all synthesised)
const Sound = {
  ctx: null,
  init() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = (this.ctx = new C());
    this.master = ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(ctx.destination);
    const voice = (type, freq) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = 0; o.connect(g); o.start();
      return { o, g };
    };
    this.eng = voice('sawtooth', 60);
    this.engLP = ctx.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 500;
    this.eng.g.connect(this.engLP); this.engLP.connect(this.master);
    this.eng2 = voice('square', 30); this.eng2.g.connect(this.engLP);
    this.horn = [voice('square', 415), voice('square', 349)];
    this.horn.forEach((h) => h.g.connect(this.master));
    this.siren = voice('triangle', 700); this.siren.g.connect(this.master);
    const len = ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const skid = ctx.createBufferSource(); skid.buffer = buf; skid.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 2.5;
    this.skid = ctx.createGain(); this.skid.gain.value = 0;
    skid.connect(bp); bp.connect(this.skid); this.skid.connect(this.master); skid.start();
  },
  set(g, v, t = 0.08) { if (this.ctx) g.gain.setTargetAtTime(v, this.ctx.currentTime, t); },
  thud(power) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 300 + power * 60;
    g.gain.value = clamp(power / 16, 0.08, 0.9);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.35);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(); s.stop(this.ctx.currentTime + 0.4);
  },
  notes(list, type = 'sine', vol = 0.16) {
    if (!this.ctx) return;
    list.forEach(([f, at, len]) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime + at;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + len + 0.05);
    });
  },
  good() { this.notes([[523, 0, 0.16], [659, 0.1, 0.16], [784, 0.2, 0.3]]); },
  bad() { this.notes([[330, 0, 0.2], [247, 0.16, 0.4]], 'triangle'); },
  blip() { this.notes([[880, 0, 0.1]], 'sine', 0.1); },
  coin() { this.notes([[988, 0, 0.09], [1319, 0.07, 0.22]], 'sine', 0.13); },
  update(dt) {
    if (!this.ctx) return;
    const c = player.car, live = state === 'play';
    if (c && live) {
      const sp = Math.abs(c.fwd), gear = (sp % 13) / 13;
      this.eng.o.frequency.setTargetAtTime(52 + gear * 62 + sp * 1.4 + Math.abs(c.thr) * 8, this.ctx.currentTime, 0.05);
      this.eng2.o.frequency.setTargetAtTime((52 + gear * 62 + sp * 1.4) / 2, this.ctx.currentTime, 0.05);
      this.engLP.frequency.setTargetAtTime(380 + sp * 30 + Math.abs(c.thr) * 500, this.ctx.currentTime, 0.1);
      this.set(this.eng.g, c.health > 0 ? 0.075 : 0); this.set(this.eng2.g, c.health > 0 ? 0.05 : 0);
      this.set(this.skid, clamp(((c.slip || 0) - 2.5) * 0.03, 0, 0.16) + (c.hand && sp > 6 ? 0.08 : 0));
    } else { this.set(this.eng.g, 0); this.set(this.eng2.g, 0); this.set(this.skid, 0); }
    const horn = live && c && keys.KeyH;
    this.horn.forEach((h) => this.set(h.g, horn ? 0.06 : 0, 0.01));
    let near = 1e9;
    for (const k of cars) if (k.siren) near = Math.min(near, Math.hypot(k.x - G.target.x, k.z - G.target.z));
    this.siren.o.frequency.setTargetAtTime(Math.floor(time * 1.6) % 2 ? 960 : 720, this.ctx.currentTime, 0.04);
    this.set(this.siren.g, live && near < 220 ? clamp(0.09 * (1 - near / 220), 0, 0.09) : 0, 0.2);
  },
};

// ------------------------------------------------------------------ HUD
const hud = {
  tipT: 0, toastT: 0, money: -1,
  tip(text, secs = 3.5) { $('tip').textContent = text; $('tip').style.opacity = 1; this.tipT = secs; },
  toast(title, sub = '', kind = 'good', secs = 3.2) {
    const t = $('toast');
    t.className = 'hud ' + kind; t.querySelector('h2').textContent = title; t.querySelector('p').textContent = sub;
    t.style.opacity = 1; this.toastT = secs;
  },
  prompt(html) { const p = $('prompt'); if (html) { if (p._h !== html) { p.innerHTML = html; p._h = html; } p.style.display = 'block'; } else p.style.display = 'none'; },
  mission(name, obj, timeText, low) {
    const m = $('mission');
    if (!name) { m.style.display = 'none'; return; }
    m.style.display = 'block';
    $('mname').textContent = name; $('mobj').textContent = obj;
    $('mtime').textContent = timeText || ''; $('mtime').className = low ? 'low' : '';
  },
  update(dt) {
    if (this.tipT > 0 && (this.tipT -= dt) <= 0) $('tip').style.opacity = 0;
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('toast').style.opacity = 0;
    if (this.money !== player.money) {
      const m = $('money');
      m.textContent = '$' + player.money.toLocaleString('en-US');
      if (this.money >= 0) { m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); }
      this.money = player.money;
    }
    const lvl = Math.min(5, Math.floor(player.heat));
    $('heat').querySelectorAll('b').forEach((b, i) => b.classList.toggle('on', i < lvl));
    $('heat').classList.toggle('cool', lvl > 0 && !player.seen);
    $('hpbar').firstElementChild.style.width = clamp(player.health, 0, 100) + '%';
    const c = player.car;
    $('carrow').style.display = c ? 'flex' : 'none';
    $('speed').style.display = c ? 'block' : 'none';
    if (c) {
      $('carbar').firstElementChild.style.width = clamp(c.health, 0, 100) + '%';
      $('kmh').textContent = Math.round(Math.abs(c.fwd) * 3.6);
    }
    const h = sky.hours;
    $('clock').textContent = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
  },
};
function addMoney(n) {
  player.money = Math.max(0, Math.round(player.money + n));
  save.money = player.money;
  localStorage.setItem('svmini', JSON.stringify(save));
}

// ------------------------------------------------------------------ markers, tokens, smoke
const markers = [];
function makeMarker(pos, color, r = 2.2) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.5, 40, 1, true), mat);
  ring.position.y = 0.25;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, 60, 12, 1, true), mat.clone());
  beam.material.opacity = 0.2; beam.position.y = 30;
  g.add(ring, beam);
  g.position.set(pos.x, world.groundY(pos.x, pos.z), pos.z);
  scene.add(g);
  const m = { g, ring, pos: { x: pos.x, z: pos.z }, r, color, visible: true };
  markers.push(m);
  return m;
}
function moveMarker(m, pos, show = true) {
  m.pos.x = pos.x; m.pos.z = pos.z;
  m.g.position.set(pos.x, world.groundY(pos.x, pos.z), pos.z);
  m.g.visible = m.visible = show;
}
const tokens = [];
function makeTokens() {
  const spots = [P(0, -201), P(-26, -190), P(26, -178), P(0, -90), P(-300, 30), P(-150, 14), P(-60, 100), P(-331.5, 145), P(-9.3, 150),
    P(-113, 140), P(-354, 302), P(-130.5, 493.5), P(-11, 229), P(-233, 398), P(-108, 325), P(-250, 60), P(-354, 420), P(-200, 101)];
  const geo = new THREE.OctahedronGeometry(0.42);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffc233, emissive: 0xff9a00, emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.25, flatShading: true });
  const got = new Set(save.tokens || []);
  spots.forEach((s, i) => {
    if (got.has(i) || world.insideBuilding(s.x, s.z, 0.6)) return;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(s.x, world.groundY(s.x, s.z) + 1.15, s.z);
    scene.add(m);
    tokens.push({ i, m, x: s.x, z: s.z });
  });
  tokens.total = spots.length;
}
const smoke = [];
function makeSmoke() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d'), gr = cx.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  for (let i = 0; i < 36; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x555555, transparent: true, opacity: 0, depthWrite: false }));
    s.visible = false; scene.add(s);
    smoke.push({ s, life: 0 });
  }
}
function puff(x, y, z, dark) {
  const p = smoke.find((q) => q.life <= 0);
  if (!p) return;
  p.life = 1; p.s.visible = true; p.s.position.set(x, y, z);
  p.s.material.color.setScalar(dark ? 0.12 : 0.5);
  p.vx = (Math.random() - 0.5) * 0.8; p.vz = (Math.random() - 0.5) * 0.8;
}

// ------------------------------------------------------------------ spawning
function addCar(kind, pos, heading, opts = {}) {
  const c = new Car(kind, pos.x, pos.z, heading, scene, opts.paint);
  Object.assign(c, opts.set || {});
  cars.push(c);
  return c;
}
function removeCar(c) {
  const i = cars.indexOf(c);
  if (i >= 0) cars.splice(i, 1);
  c.dispose(scene);
}
function spawnParked(keepClear) {
  const W = world.win, kinds = ['sedan', 'sedan', 'hatch', 'hatch', 'coupe', 'van', 'pickup'];
  const rows = [];                                           // [x0, z0, x1, z1, heading]
  for (const b of world.blocks) {
    if (b.x0 < W.x0 || b.x1 > W.x1 || b.z0 < W.z0 || b.z1 > 0 || b.x1 - b.x0 > 300) continue;
    const o = 1.15;
    rows.push([b.x0 + 14, b.z1 + o, b.x1 - 14, b.z1 + o, -Math.PI / 2]);     // south kerb: traffic heads west
    rows.push([b.x0 + 14, b.z0 - o, b.x1 - 14, b.z0 - o, Math.PI / 2]);      // north kerb: east
    rows.push([b.x0 - o, b.z0 + 14, b.x0 - o, b.z1 - 14, Math.PI]);          // west kerb: north
    rows.push([b.x1 + o, b.z0 + 14, b.x1 + o, b.z1 - 14, 0]);                // east kerb: south
  }
  rows.push([W.x0 + 30, -179.15, W.x1 - 20, -179.15, Math.PI / 2]);          // Ocean Avenue, sea side
  for (const [x0, z0, x1, z1, h] of rows) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 6.4);
    for (let i = 0; i < n; i++) {
      if (Math.random() > 0.13) continue;
      const t = (i + 0.5) / n, pos = { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t };
      if (keepClear.some((k) => dist(k, pos) < 11)) continue;
      addCar(pick(kinds), pos, h);
    }
  }
}
function spawnTraffic(n) {
  for (let k = 0; k < n; k++) {
    for (let tries = 0; tries < 20; tries++) {
      const a = pick(world.nodes), b = pick(a.nb), t = 0.2 + Math.random() * 0.6;
      const ai = newTrafficAI(a, b);
      const ux = (b.x - a.x), uz = (b.z - a.z), len = Math.hypot(ux, uz);
      const pos = { x: a.x + ux * t - (uz / len) * ai.lane, z: a.z + uz * t + (ux / len) * ai.lane };
      if (dist(pos, G.target) < 70 || cars.some((c) => dist(c, pos) < 12)) continue;
      addCar(randomTrafficKind(), pos, Math.atan2(ux, uz), { set: { driver: 'ai', parked: false, ai } });
      break;
    }
  }
}
function spawnPolice() {
  const T = G.target;
  let best = null, bs = -1;
  for (const n of world.nodes) {
    const d = dist(n, T);
    if (d < 100 || d > 330 || cars.some((c) => dist(c, n) < 9)) continue;
    const s = (world.clearLine(n.x, n.z, T.x, T.z) ? 0 : 200) + 330 - d + Math.random() * 60;
    if (s > bs) { bs = s; best = n; }
  }
  if (!best) return;
  const c = addCar('police', best, Math.atan2(T.x - best.x, T.z - best.z), { set: { driver: 'police', parked: false } });
  c.ai = { think: 0, sees: false, node: null, reverse: 0, wedge: 0, lastSteer: 0, atGoal: false };
}
function standDown(c) {                                      // a police car goes back on patrol as ordinary traffic
  const a = world.nearestNode(c.x, c.z);
  c.driver = 'ai'; c.siren = false; c.hand = false;
  c.ai = newTrafficAI(a, pick(a.nb));
  c.ai.cruise = 9;
}
function walkerAt(x, z, flee) {
  const p = spawnWalker(crowd, loops);
  if (!p) return null;
  let bd = 1e9;
  for (const l of loops) l.c.forEach((c, k) => { const d = Math.hypot(c[0] - x, c[1] - z); if (d < bd) { bd = d; p.loop = l; p.corner = k; } });
  p.x = x; p.z = z;
  if (flee) { p.state = 'flee'; p.timer = 3; p.fh = flee; }
  walkers.push(p);
  return p;
}

// ------------------------------------------------------------------ heat and police
function addHeat(n, why) {
  const before = Math.floor(player.heat);
  player.heat = clamp(player.heat + n, 0, 5.4);
  player.evade = 0;
  if (Math.floor(player.heat) > before) { hud.tip(why + ' Police are on their way.'); Sound.bad(); }
}
function clearHeat() {
  player.heat = 0; player.evade = 0; player.bust = 0; player.seen = false;
  const pol = cars.filter((c) => c.driver === 'police');
  pol.forEach((c, i) => (i < 2 && dist(c, G.target) > 40 ? standDown(c) : removeCar(c)));
}
function updateHeat(dt) {
  const lvl = Math.floor(player.heat);
  const police = cars.filter((c) => c.driver === 'police');
  if (lvl < 1) return;
  const alive = police.filter((c) => c.health > 0);
  player.spawnT = (player.spawnT || 0) - dt;
  if (alive.length < lvl && player.spawnT <= 0) { spawnPolice(); player.spawnT = 2.5; }
  for (const c of police) if (c.health <= 0 && dist(c, G.target) > 120) removeCar(c);
  player.seen = alive.some((c) => c.ai.sees && dist(c, G.target) < 95);
  if (player.seen) player.evade = 0;
  else if ((player.evade += dt) > 9 + lvl * 3) {
    clearHeat();
    hud.toast('Lost them', 'The heat is off.', 'good', 2.4);
    Sound.good();
    return;
  }
  // caught: slow or on foot with a patrol car right beside you
  const slow = G.target.speed < 2.5;
  const close = alive.some((c) => dist(c, G.target) < 6.5 && c.speed < 5);
  player.bust = slow && close ? player.bust + dt : Math.max(0, player.bust - dt * 2);
  if (player.bust > 2.2) setback('Busted', 'The fine came out of your pocket.', Math.min(player.money, 100 + Math.round(player.money * 0.15)));
}
/** busted or knocked out: pay, lose the job, start again at the corner */
function setback(title, sub, cost) {
  if (player.down) return;
  player.down = true;
  hud.toast(title, cost ? `${sub} -$${cost}` : sub, 'bad', 3.4);
  Sound.bad();
  $('fade').style.opacity = 1;
  if (mission) endMission(false, null, true);
  setTimeout(() => {
    addMoney(-cost);
    if (player.car) leaveCar(true);
    clearHeat();
    player.health = 100;
    const p = player.person;
    p.x = START.x; p.z = START.z; p.lie = 0; p.state = 'walk';
    cam.yaw = Math.PI * 0.75;
    $('fade').style.opacity = 0;
    player.down = false;
  }, 1300);
}

// ------------------------------------------------------------------ getting in and out
function nearestCar(maxD) {
  let best = null, bd = maxD;
  const p = player.person;
  for (const c of cars) {
    const d = Math.min(Math.hypot(c.circle(0).x - p.x, c.circle(0).z - p.z), Math.hypot(c.circle(1).x - p.x, c.circle(1).z - p.z), dist(c, p));
    if (d < bd && !(c.driver === 'police' && c.health > 0)) { bd = d; best = c; }
  }
  return best;
}
function enterCar(c) {
  const p = player.person;
  if (c.driver === 'ai') {                                   // someone is driving it: they get out and run
    const lx = Math.cos(c.h), lz = -Math.sin(c.h);
    walkerAt(c.x + lx * 1.7, c.z + lz * 1.7, Math.atan2(lx, lz));
    addHeat(1, 'You took a car.');
  }
  c.driver = 'player'; c.parked = false; c.ai = null; c.thr = 0; c.steer = 0;
  player.car = c;
  p.hidden = true; p.inCar = true; p.speed = 0;
  cam.dist = 8.6;
  Sound.blip();
  if (mission && MISSION_LOGIC[mission.id].onEnter) MISSION_LOGIC[mission.id].onEnter(c);
}
function leaveCar(force) {
  const c = player.car, p = player.person;
  if (!c) return;
  if (!force && c.speed > 7) { hud.tip('Slow down first.'); return; }
  const lx = Math.cos(c.h), lz = -Math.sin(c.h);              // driver's side is the car's left
  for (const s of [1, -1]) {
    const x = c.x + lx * 1.75 * s, z = c.z + lz * 1.75 * s;
    if (!world.insideBuilding(x, z, 0.4) || s === -1) { p.x = x; p.z = z; break; }
  }
  world.collide(p, 0.35, false);
  p.h = c.h; p.hidden = false; p.inCar = false;
  c.driver = null; c.thr = 0; c.hand = false; c.steer = 0;
  player.car = null;
  cam.dist = 5.5;
}

// ------------------------------------------------------------------ jobs
const JOBS = {
  courier: { name: 'Parcel Dash', color: 0x3fa7ff, at: P(-170, 228.2), blurb: 'four parcels against the clock' },
  taxi: { name: 'Cab Shift', color: 0xffc400, at: P(-100, 175.6), blurb: 'drive three fares' },
  race: { name: 'Grid Sprint', color: 0xff4fd8, at: P(-227.6, 262), blurb: 'a timed lap of downtown' },
  getaway: { name: 'Hot Wheels', color: 0xff5340, at: P(-30, 494.6), blurb: 'deliver a car the police want' },
};
const GARAGE = { at: P(-180, 402.6), color: 0x39d98a };
let mission = null;
let objective = null;                                        // the yellow marker of the current step
function setObjective(pos, r = 3) {
  if (!pos) { moveMarker(objective, objective.pos, false); return; }
  objective.r = r;
  objective.ring.scale.set(r / 2.2, 1, r / 2.2);
  moveMarker(objective, pos, true);
}
function who() { return player.car || player.person; }
function reached(pos, r) { return dist(who(), pos) < r; }
function startMission(id) {
  const J = JOBS[id];
  mission = { id, name: J.name, t: 0, text: '', timer: null };
  J.marker.g.visible = J.marker.visible = false;
  MISSION_LOGIC[id].start(mission);
  hud.toast(J.name, mission.text, 'good', 2.6);
  Sound.blip();
}
function endMission(won, sub, quiet) {
  const m = mission, J = JOBS[m.id];
  if (MISSION_LOGIC[m.id].end) MISSION_LOGIC[m.id].end(m, won);
  mission = null;
  setObjective(null);
  hud.mission(null);
  J.cool = 12;
  if (quiet) return;
  if (won) { hud.toast('Job done', sub, 'good'); Sound.good(); } else { hud.toast('Job failed', sub || '', 'bad'); Sound.bad(); }
}
const MISSION_LOGIC = {
  // ---- four parcels to four front doors
  courier: {
    start(m) {
      let from = JOBS.courier.at;
      const pool = world.buildings.filter((b) => b.inner && b.z < -200);
      m.stops = [];
      for (let i = 0; i < 4; i++) {
        const c = pool.filter((b) => !m.stops.includes(b) && dist(b.door, from) > 70 && dist(b.door, from) < 240);
        const b = pick(c.length ? c : pool);
        m.stops.push(b); from = b.door;
      }
      m.i = 0; m.earned = 0;
      m.timer = 30 + dist(JOBS.courier.at, m.stops[0].door) / 3.4;
      m.text = 'Take the parcel to the marked front door.';
      setObjective(m.stops[0].door, 2.6);
    },
    update(m, dt) {
      m.timer -= dt;
      if (m.timer <= 0) return endMission(false, 'Out of time.');
      const d = m.stops[m.i].door;
      m.text = `Parcel ${m.i + 1} of 4: get to the marked door.`;
      if (reached(d, player.car ? 5.5 : 2.8) && G.target.speed < 4) {
        const pay = 40 + Math.round(Math.min(m.timer, 45) * 2);
        m.timer = Math.min(m.timer, 45);                       // spare time does not pile up from stop to stop
        m.earned += pay; addMoney(pay); Sound.coin();
        hud.tip(`Delivered. +$${pay}`);
        if (++m.i >= 4) return endMission(true, `Four parcels delivered. $${m.earned} earned.`);
        m.timer += 22 + dist(d, m.stops[m.i].door) / 3.4;
        setObjective(m.stops[m.i].door, 2.6);
      }
    },
  },
  // ---- three taxi fares
  taxi: {
    start(m) {
      const spot = P(-108, 179.15);
      m.cab = cars.find((c) => c.kind === 'taxi' && !c.driver && c.health > 50 && dist(c, spot) < 30)
        || addCar('taxi', spot, Math.PI / 2);
      m.cab.health = 100; m.cab.keep = true;
      m.fare = 0; m.earned = 0; m.stage = 'cab'; m.away = 0;
      m.text = 'Get in the cab.';
      setObjective(m.cab, 3);
    },
    newFare(m) {
      const pool = world.buildings.filter((b) => b.inner && b.z < -200 && dist(b.door, m.cab) > 60);
      const a = pick(pool);
      const pool2 = pool.filter((b) => dist(b.door, a.door) > 150);
      m.from = a.door; m.to = pick(pool2.length ? pool2 : pool).door;
      m.rider = crowd.add(m.from.x, m.from.z);
      if (m.rider) { m.rider.state = 'wait'; m.rider.wave = true; m.rider.y = world.groundY(m.from.x, m.from.z); m.rider.h = 0; }
      m.stage = 'pickup';
      setObjective(m.from, 5);
    },
    onEnter(c) { if (mission.stage === 'cab' && c === mission.cab) MISSION_LOGIC.taxi.newFare(mission); },
    update(m, dt) {
      if (m.cab.health <= 0) return endMission(false, 'The cab is wrecked.');
      if (m.stage === 'cab') { setObjective(m.cab, 3); return; }
      if (player.car !== m.cab) {
        m.text = 'Get back in the cab.';
        if ((m.away += dt) > 25) return endMission(false, 'You left the cab.');
        return;
      }
      m.away = 0;
      const stopped = m.cab.speed < 1.2;
      if (m.stage === 'pickup') {
        m.text = `Fare ${m.fare + 1} of 3: pick up the passenger who is waving.`;
        if (m.rider) m.rider.h = Math.atan2(m.cab.x - m.rider.x, m.cab.z - m.rider.z);
        if (reached(m.from, 7) && stopped) {
          if (m.rider) crowd.remove(m.rider);
          m.rider = null; m.stage = 'drop'; m.ride = 0; m.bumps = 0;
          m.par = dist(m.from, m.to) / 9 + 14;
          setObjective(m.to, 5); Sound.blip();
        }
      } else {
        m.ride += dt;
        m.text = `Fare ${m.fare + 1} of 3: drive to the marked address.`;
        if (reached(m.to, 7) && stopped) {
          const base = 30 + Math.round(dist(m.from, m.to) * 0.5);
          const tip = Math.max(0, Math.round(base * 0.6 * clamp(1.4 - m.ride / m.par, 0, 1)) - m.bumps * 12);
          addMoney(base + tip); m.earned += base + tip; Sound.coin();
          hud.tip(tip > 0 ? `Fare $${base} + $${tip} tip` : `Fare $${base}. No tip.`);
          walkerAt(m.to.x, m.to.z);
          if (++m.fare >= 3) return endMission(true, `Shift over. $${m.earned} earned.`);
          MISSION_LOGIC.taxi.newFare(m);
        }
      }
    },
    onBump(m) { if (m.stage === 'drop') { m.bumps++; hud.tip('Passenger: "Hey, watch it!"', 1.8); } },
    end(m) { if (m.rider) crowd.remove(m.rider); m.cab.keep = false; },
  },
  // ---- a lap of the grid
  race: {
    start(m) {
      const N = (x, y) => P(x, y);
      m.cps = [N(-242.4, 313.6), N(-242.4, 409.1), N(-242.4, 508.7), N(-119.2, 508.7), N(0, 508.7), N(0, 409.1), N(0, 313.6), N(0, 214),
        N(-119.2, 214), N(-242.4, 214), N(-242.4, 268)];
      m.i = 0; m.clock = 0; m.go = false;
      m.text = player.car ? 'Drive through the first gate to start the clock.' : 'Get a car, then drive through the first gate.';
      setObjective(m.cps[0], 9);
    },
    update(m, dt) {
      if (m.go) m.clock += dt;
      else if ((m.t += dt) > 90) return endMission(false, 'You never started.');
      m.timerText = m.clock.toFixed(1) + ' s';
      m.text = `Gate ${Math.min(m.i + 1, m.cps.length)} of ${m.cps.length}` + (save.bestRace ? `  ·  best ${save.bestRace.toFixed(1)} s` : '');
      if (player.car && reached(m.cps[m.i], 10)) {
        m.go = true; Sound.blip();
        if (++m.i >= m.cps.length) {
          const t = m.clock, medal = t < 66 ? ['Gold', 600] : t < 80 ? ['Silver', 350] : t < 100 ? ['Bronze', 180] : ['Finished', 50];
          if (!save.bestRace || t < save.bestRace) save.bestRace = t;
          addMoney(medal[1]);
          return endMission(true, `${medal[0]}: ${t.toFixed(1)} s. +$${medal[1]}`);
        }
        setObjective(m.cps[m.i], 9);
      }
    },
  },
  // ---- deliver a wanted car to the pier
  getaway: {
    start(m) {
      const spot = P(-22, 497.85);
      cars.filter((c) => !c.driver && dist(c, spot) < 8).forEach(removeCar);
      m.car = addCar('coupe', spot, Math.PI / 2, { paint: 0xc81e1e });
      m.car.keep = true; m.stage = 'get';
      m.text = 'Get in the red coupe.';
      setObjective(m.car, 3);
    },
    onEnter(c) {
      const m = mission;
      if (c !== m.car || m.stage !== 'get') return;
      m.stage = 'run';
      player.heat = Math.max(player.heat, 3.2); player.evade = 0;
      hud.tip('The car is on a police list. They are coming.');
      setObjective(P(0, -185), 9);
    },
    update(m) {
      if (m.car.health <= 0) return endMission(false, 'The coupe is wrecked.');
      if (m.stage === 'get') { setObjective(m.car, 3); return; }
      m.text = player.car === m.car ? 'Take it to the pavilion at the end of the pier.' : 'Get back in the red coupe.';
      if (player.car === m.car && m.car.z > 166 && Math.abs(m.car.x) < 30 && m.car.speed < 6) {
        const pay = 400 + Math.round(m.car.health * 6);
        addMoney(pay);
        clearHeat();
        const c = m.car;
        leaveCar(true);
        c.keep = false; c.parked = true;
        return endMission(true, `Delivered in ${Math.round(c.health)}% condition. +$${pay}`);
      }
    },
    end(m) { m.car.keep = false; },
  },
};
function updateMissions(dt) {
  for (const J of Object.values(JOBS)) {
    if (J.cool > 0 && (J.cool -= dt) <= 0 && !mission) J.marker.g.visible = J.marker.visible = true;
    else if (!mission && !(J.cool > 0)) J.marker.g.visible = J.marker.visible = true;
    else if (mission) J.marker.g.visible = J.marker.visible = false;
  }
  if (mission) {
    const L = MISSION_LOGIC[mission.id];
    L.update(mission, dt);
    if (mission) {
      const tt = mission.timer != null ? fmtTime(Math.max(0, mission.timer)) : mission.timerText;
      hud.mission(mission.name, mission.text, tt, mission.timer != null && mission.timer < 10);
    }
  }
}
function interactions() {
  const w = who(), slow = G.target.speed < 4;
  let prompt = null, act = null;
  if (!mission) {
    for (const [id, J] of Object.entries(JOBS)) {
      if (J.marker.visible && dist(w, J.at) < J.marker.r + (player.car ? 2 : 0.6) && slow) {
        prompt = `<kbd>E</kbd> ${J.name}: ${J.blurb}`;
        act = () => startMission(id);
      }
    }
  }
  if (player.car && dist(w, GARAGE.at) < 5 && slow) {
    const cost = 150, c = player.car;
    if (player.seen) prompt = 'The garage will not help while the police can see you.';
    else if (c.health > 99 && player.heat < 1) prompt = 'Garage: nothing to fix.';
    else if (player.money < cost) prompt = `Garage: repair and respray costs $${cost}.`;
    else {
      prompt = `<kbd>E</kbd> Garage: repair, respray and lose the heat for $${cost}`;
      act = () => { addMoney(-cost); c.health = 100; c.respray(); clearHeat(); hud.toast('Good as new', 'Repaired and resprayed.', 'good', 2.2); Sound.good(); };
    }
  }
  if (!prompt && !player.car) {
    const c = nearestCar(3.4);
    if (c) prompt = `<kbd>F</kbd> ${c.driver === 'ai' ? 'take this car' : 'get in'}`;
  } else if (!prompt && player.car && player.car.health <= 0) prompt = '<kbd>F</kbd> the car is wrecked: get out';
  hud.prompt(state === 'play' ? prompt : null);
  if (act && keys._E) act();
  keys._E = false;
}

// ------------------------------------------------------------------ player
function updateOnFoot(dt) {
  const p = player.person;
  if (p.state === 'down') {
    p.timer -= dt; p.lie = Math.min(1, p.lie + dt * 5); p.speed = 0;
    p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= Math.exp(-4 * dt); p.vz *= Math.exp(-4 * dt);
    if (p.timer <= 0) p.state = 'walk';
  } else {
    if (p.lie > 0) p.lie = Math.max(0, p.lie - dt * 2.5);
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    let mx = -Math.sin(cam.yaw) * f + Math.cos(cam.yaw) * s, mz = -Math.cos(cam.yaw) * f - Math.sin(cam.yaw) * s;
    const len = Math.hypot(mx, mz);
    const top = keys.ShiftLeft || keys.ShiftRight ? 7.4 : 4.4;
    if (len > 0.01) {
      mx /= len; mz /= len;
      p.h += wrap(Math.atan2(mx, mz) - p.h) * Math.min(1, dt * 12);
      p.speed += (top - p.speed) * Math.min(1, dt * 8);
      p.x += mx * p.speed * dt; p.z += mz * p.speed * dt;
    } else p.speed += (0 - p.speed) * Math.min(1, dt * 10);
    if (keys.Space && player.air === 0) { player.vy = 4.6; player.air = 0.001; }
  }
  world.collide(p, 0.35, true);
  for (const c of cars) {                                    // cars are solid; moving ones hurt
    if (Math.abs(c.x - p.x) + Math.abs(c.z - p.z) > 8) continue;
    for (let i = 0; i < 2; i++) {
      const q = c.circle(i), dx = p.x - q.x, dz = p.z - q.z, rr = c.radius + 0.3, d = Math.hypot(dx, dz);
      if (d >= rr || d < 1e-4) continue;
      p.x += (dx / d) * (rr - d); p.z += (dz / d) * (rr - d);
      const v = c.vx * (dx / d) + c.vz * (dz / d);              // how fast the car is coming at the player
      if (v > 3.5 && time - player.hurtAt > 0.8) {
        player.hurtAt = time;
        player.health -= v * 3.2;
        p.state = 'down'; p.timer = 1.6; p.vx = c.vx * 0.6; p.vz = c.vz * 0.6;
        Sound.thud(v);
      }
    }
  }
  const gy = world.groundY(p.x, p.z);
  if (player.air > 0) {
    player.vy -= 13 * dt; player.air += player.vy * dt;
    if (player.air <= 0) { player.air = 0; player.vy = 0; }
  }
  p.y += (gy - p.y) * Math.min(1, dt * 18);
  p.jump = player.air;
}
function updateDriving(dt) {
  const c = player.car;
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const s = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
  c.thr = f;
  c.steer += (s - c.steer) * Math.min(1, dt * (s === 0 ? 7 : 4.5));
  c.hand = !!keys.Space;
  const p = player.person;
  p.x = c.x; p.z = c.z; p.y = c.y;
}
function updateCamera(dt) {
  const w = who(), c = player.car;
  if (state !== 'play') cam.yaw += dt * 0.05;                 // slow drift behind the title card
  if (keys.ArrowLeft) { cam.yaw += dt * 1.8; cam.mouseAt = time; }
  if (keys.ArrowRight) { cam.yaw -= dt * 1.8; cam.mouseAt = time; }
  if (c && time - cam.mouseAt > 1.4 && c.speed > 2) {
    const back = c.fwd < -1 ? c.h : c.h + Math.PI;
    cam.yaw += wrap(back - cam.yaw) * Math.min(1, dt * 2.6);
    cam.pitch += (0.2 - cam.pitch) * Math.min(1, dt * 1.5);
  }
  const want = (c ? 8.2 + c.speed * 0.07 : 5.2) * (state === 'play' ? 1 : 2.4);
  cam.dist += (want - cam.dist) * Math.min(1, dt * 4);
  const ty = (c ? c.y + 1.45 : player.person.y + 1.5 + (player.air || 0));
  const cp = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * cp, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * cp;
  let d = cam.dist;
  for (let t = 0.6; t <= cam.dist; t += 0.4) {                // do not let buildings come between camera and player
    if (world.insideBuilding(w.x + dx * t, w.z + dz * t, 0.35)) { d = Math.max(0.6, t - 0.5); break; }
  }
  cam.look.set(w.x, ty, w.z);
  const k = Math.min(1, dt * 14);
  cam.pos.x += (w.x + dx * d - cam.pos.x) * k; cam.pos.y += (ty + dy * d - cam.pos.y) * k; cam.pos.z += (w.z + dz * d - cam.pos.z) * k;
  if (cam.pos.distanceTo(cam.look) > cam.dist + 12) cam.pos.set(w.x + dx * d, ty + dy * d, w.z + dz * d);
  camera.position.copy(cam.pos);
  camera.lookAt(cam.look);
  camera.fov += ((c ? 62 + Math.min(16, c.speed * 0.35) : 62) - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ events from the physics
function handleEvents(events) {
  for (const e of events) {
    const mine = player.car && (e.car === player.car || e.a === player.car || e.b === player.car);
    if (e.type === 'crash') {
      if (mine) { Sound.thud(e.impact); if (e.impact > 15) player.health -= (e.impact - 15) * 2; if (mission && mission.id === 'taxi' && e.impact > 5) MISSION_LOGIC.taxi.onBump(mission); }
    } else if (e.type === 'carhit') {
      const other = e.a === player.car ? e.b : e.a;
      if (mine) {
        Sound.thud(e.impact);
        if (other.driver === 'police') { if (e.impact > 5) addHeat(0.5, 'You rammed a patrol car.'); }
        else if (e.impact > 4.5) addHeat(other.driver === 'ai' ? 0.4 : 0.2, 'Reckless driving.');
        if (other.driver === 'ai' && other.ai && e.impact > 3.5) { other.ai.panic = 5 + Math.random() * 4; other.ai.mode = Math.random() < 0.5 ? 'flee' : 'stop'; }
        if (mission && mission.id === 'taxi' && e.impact > 4) MISSION_LOGIC.taxi.onBump(mission);
      } else if (dist(e.a, G.target) < 60) Sound.thud(e.impact * 0.4);
    } else if (e.type === 'prop') {
      if (mine) { Sound.thud(4 + e.prop.knock); addHeat(e.prop.knock > 8 ? 0.25 : 0.1, 'Property damage.'); }
    } else if (e.type === 'ped') {
      if (mine) { Sound.thud(8); addHeat(1, 'You hit someone.'); }
    }
  }
}
function carsVersusPeople(events) {
  for (const c of cars) {
    if (c.sleep || c.speed < 2.8) continue;
    for (const p of walkers) {
      if (p.state === 'down' || p.state === 'gone' || Math.abs(p.x - c.x) + Math.abs(p.z - c.z) > 6) continue;
      for (let i = 0; i < 2; i++) {
        const q = c.circle(i);
        if (Math.hypot(p.x - q.x, p.z - q.z) < c.radius + 0.25) { knockDown(p, c); events.push({ type: 'ped', car: c }); break; }
      }
    }
  }
}

// ------------------------------------------------------------------ minimap
const mapS = 2;
let mapCv, mapX0, mapZ0;
function drawStaticMap() {
  const W = world.win;
  mapX0 = W.x0 - 70; mapZ0 = W.z0 - 70;
  mapCv = document.createElement('canvas');
  mapCv.width = (W.x1 + 110 - mapX0) * mapS; mapCv.height = (235 - mapZ0) * mapS;
  const c = mapCv.getContext('2d');
  const R = (x0, z0, x1, z1, col) => { c.fillStyle = col; c.fillRect((x0 - mapX0) * mapS, (z0 - mapZ0) * mapS, (x1 - x0) * mapS, (z1 - z0) * mapS); };
  R(mapX0, mapZ0, W.x1 + 110, 235, '#3a4039');
  R(mapX0, 3, W.x1 + 110, 235, '#1d566b');
  R(mapX0, -90, W.x1 + 110, 3, '#cdbd8e');
  R(mapX0, -112, W.x1 + 110, -90, '#a5a297');
  R(mapX0, -178, W.x1 + 110, -112, '#8b897f');
  for (const r of world.data.roads) R(r.x0, -r.y1, r.x1, -r.y0, '#4c4d53');
  for (const b of world.blocks) if (b.x1 - b.x0 < 300) R(b.x0, b.z0, b.x1, b.z1, '#8b897f');
  for (const z of world.data.zones) if (z.kind === 'park') R(z.x0, -z.y1, z.x1, -z.y0, '#4f7a4a');
  for (const f of world.data.far) R(f[0] - f[2] / 2, -f[1] - f[3] / 2, f[0] + f[2] / 2, -f[1] + f[3] / 2, '#6c6d68');
  for (const b of world.buildings) R(b.x0, b.z0, b.x1, b.z1, '#c9c2ae');
  R(-8, 0, 8, 180, '#9a7447'); R(-30, 165, 30, 205, '#9a7447');
  c.fillStyle = 'rgba(10,12,16,.5)';                          // outside the play area
  c.fillRect(0, 0, (W.x0 - mapX0) * mapS, mapCv.height); c.fillRect((W.x1 - mapX0) * mapS, 0, mapCv.width, (1 - mapZ0) * mapS);
  c.fillRect((W.x0 - mapX0) * mapS, 0, (W.x1 - W.x0) * mapS, (W.z0 - mapZ0) * mapS);
}
function blips() {
  const list = [];
  for (const J of Object.values(JOBS)) if (J.marker.visible) list.push({ ...J.at, col: '#' + J.color.toString(16).padStart(6, '0'), r: 6, edge: true });
  list.push({ ...GARAGE.at, col: '#39d98a', r: 5, sq: true });
  if (objective.visible) list.push({ ...objective.pos, col: '#ffe14d', r: 7, edge: true });
  for (const c of cars) if (c.driver === 'police' && c.health > 0) list.push({ x: c.x, z: c.z, col: Math.floor(time * 4) % 2 ? '#ff4040' : '#4aa3ff', r: 5 });
  return list;
}
function drawMinimap() {
  const cv = $('mini').firstElementChild, c = cv.getContext('2d'), R = cv.width / 2, zoom = 0.82;
  const w = who();
  const a = -Math.PI / 2 - Math.atan2(-Math.cos(cam.yaw), -Math.sin(cam.yaw));
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#1d566b'; c.fillRect(0, 0, cv.width, cv.height);
  c.translate(R, R); c.rotate(a); c.scale(zoom, zoom);
  c.drawImage(mapCv, -(w.x - mapX0) * mapS, -(w.z - mapZ0) * mapS);
  c.setTransform(1, 0, 0, 1, 0, 0);
  const ca = Math.cos(a), sa = Math.sin(a);
  for (const b of blips()) {
    let x = (b.x - w.x) * mapS * zoom, z = (b.z - w.z) * mapS * zoom;
    let sx = x * ca - z * sa, sz = x * sa + z * ca;
    const d = Math.hypot(sx, sz), lim = R - 14;
    if (d > lim) { if (!b.edge) continue; sx *= lim / d; sz *= lim / d; }
    c.fillStyle = b.col; c.strokeStyle = '#111'; c.lineWidth = 3;
    c.beginPath();
    if (b.sq) c.rect(R + sx - b.r, R + sz - b.r, b.r * 2, b.r * 2); else c.arc(R + sx, R + sz, b.r * 1.6, 0, 6.3);
    c.stroke(); c.fill();
  }
  const h = player.car ? player.car.h : player.person.h;                                               // player arrow
  c.translate(R, R); c.rotate(-(h - (cam.yaw + Math.PI)));
  c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(0, -15); c.lineTo(10, 11); c.lineTo(0, 5); c.lineTo(-10, 11); c.closePath(); c.stroke(); c.fill();
  c.setTransform(1, 0, 0, 1, 0, 0);
}
function drawBigMap() {
  const cv = $('bigmap').firstElementChild, c = cv.getContext('2d');
  cv.width = mapCv.width; cv.height = mapCv.height;
  c.drawImage(mapCv, 0, 0);
  const px = (p) => [(p.x - mapX0) * mapS, (p.z - mapZ0) * mapS];
  c.font = '700 22px Segoe UI, sans-serif'; c.textAlign = 'center';
  const label = (p, text, col) => {
    const [x, y] = px(p);
    c.fillStyle = col; c.strokeStyle = '#111'; c.lineWidth = 4;
    c.beginPath(); c.arc(x, y, 12, 0, 6.3); c.stroke(); c.fill();
    c.lineWidth = 5; c.strokeText(text, x, y - 20); c.fillStyle = '#fff'; c.fillText(text, x, y - 20);
  };
  for (const J of Object.values(JOBS)) label(J.at, J.name, '#' + J.color.toString(16).padStart(6, '0'));
  label(GARAGE.at, 'Garage', '#39d98a');
  if (objective.visible) label(objective.pos, 'Objective', '#ffe14d');
  const [x, y] = px(who());
  c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 5;
  c.beginPath(); c.arc(x, y, 14, 0, 6.3); c.stroke(); c.fill();
  c.lineWidth = 5; c.strokeText('You', x, y + 40); c.fillText('You', x, y + 40);
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), fpsT = 0, fpsN = 0, hudT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fpsT += dt; fpsN++;
  if (fpsT > 0.5) { $('fps').textContent = `${Math.round(fpsN / fpsT)} fps`; fpsT = 0; fpsN = 0; }
  if (state === 'pause') { renderer.render(scene, camera); return; }
  time += dt;
  const playing = state === 'play';

  if (playing && !player.down) { if (player.car) updateDriving(dt); else updateOnFoot(dt); }
  const w = who();
  G.target.x = w.x; G.target.z = w.z;
  G.target.vx = player.car ? player.car.vx : 0; G.target.vz = player.car ? player.car.vz : 0;
  G.target.speed = player.car ? player.car.speed : player.person.speed;

  const events = [];
  for (const c of cars) {
    if (c.driver === 'ai') driveTraffic(c, dt, G);
    else if (c.driver === 'police') drivePolice(c, dt, G);
    c.update(dt, world, events);
    updateLightBar(c, time);
    c.lights.visible = sky.night > 0.35 && !!c.driver;
    if (c.health < 45 && !c.sleep && Math.random() < dt * (c.health <= 0 ? 9 : 4) && dist(c, w) < 120)
      puff(c.x + Math.sin(c.h) * c.T.len * 0.4, c.y + 0.9, c.z + Math.cos(c.h) * c.T.len * 0.4, c.health <= 0);
  }
  collideCars(cars, events);
  carsVersusPeople(events);
  for (const p of walkers) updateWalker(p, dt, G, loops);
  if (playing) {
    handleEvents(events);
    updateHeat(dt);
    updateMissions(dt);
    interactions();
    if (time - player.hurtAt > 6 && player.health < 100) player.health = Math.min(100, player.health + dt * 2);
    if (player.health <= 0 && !player.down) setback('Knocked out', 'The clinic sent a bill.', Math.min(player.money, 150));
    for (let i = tokens.length - 1; i >= 0; i--) {             // gold tokens
      const t = tokens[i];
      t.m.rotation.y = time * 2; t.m.position.y = world.groundY(t.x, t.z) + 1.15 + Math.sin(time * 3 + t.i) * 0.12;
      if (dist(t, w) < (player.car ? 3 : 1.5)) {
        scene.remove(t.m); tokens.splice(i, 1);
        save.tokens = [...(save.tokens || []), t.i];
        addMoney(100); Sound.coin();
        const found = tokens.total - tokens.length;
        hud.tip(`Gold token ${found} of ${tokens.total}. +$100`);
        if (!tokens.length) { addMoney(1000); hud.toast('All tokens found', '+$1,000', 'good'); }
      }
    }
    // keep the streets busy: recycle wrecks and strays far from the player
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c === player.car || c.keep || c.driver === 'police') continue;
      if ((c.driver === 'ai' && (c.health <= 0 || c.ai.stuck > 8.5) && dist(c, w) > 90) || (!c.driver && !c.parked && c.health <= 0 && dist(c, w) > 140)) {
        const wasAI = c.driver === 'ai';
        removeCar(c);
        if (wasAI) spawnTraffic(1);
      }
    }
  }
  for (const m of markers) if (m.visible) { m.ring.rotation.y = time * 0.8; m.ring.material.opacity = 0.42 + Math.sin(time * 4) * 0.14; }
  for (const s of smoke) if (s.life > 0) {
    s.life -= dt * 0.7;
    s.s.position.x += s.vx * dt; s.s.position.z += s.vz * dt; s.s.position.y += dt * 1.6;
    const k = 1 - s.life; s.s.scale.setScalar(0.6 + k * 2.6); s.s.material.opacity = Math.max(0, s.life) * 0.5;
    if (s.life <= 0) s.s.visible = false;
  }

  // the player's figure: lift while jumping
  const pp = player.person;
  const baseY = pp.y;
  pp.y = baseY + (player.air || 0);
  crowd.render(dt, time);
  pp.y = baseY;

  updateCamera(dt);
  if (window.__aerial) { const a = window.__aerial; camera.position.set(a.x, a.h, a.z); camera.lookAt(a.x, 0, a.z - 0.01); }
  sky.update(playing ? dt : 0, cam.look, 150);
  world.update(dt, time, sky.night);
  const c = player.car;
  if (c && sky.night > 0.2) {
    headlight.intensity = 260 * sky.night;
    headlight.position.set(c.x + Math.sin(c.h) * 2, c.y + 0.9, c.z + Math.cos(c.h) * 2);
    headlight.target.position.set(c.x + Math.sin(c.h) * 22, 0, c.z + Math.cos(c.h) * 22);
  } else headlight.intensity = 0;
  Sound.update(dt);
  if ((hudT += dt) > 0.05) { hudT = 0; hud.update(0.05); drawMinimap(); }
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ input
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (state !== 'play') { if (e.code === 'Enter' && state !== 'loading') resume(); return; }
  if (e.code === 'KeyE') keys._E = true;
  if (e.code === 'KeyF' && !player.down) { if (player.car) leaveCar(false); else { const c = nearestCar(3.4); if (c) enterCar(c); } }
  if (e.code === 'KeyM') { const b = $('bigmap'); const on = b.style.display !== 'flex'; b.style.display = on ? 'flex' : 'none'; if (on) drawBigMap(); }
  if (e.code === 'KeyN') { sky.hours = (sky.hours + 2) % 24; hud.tip('Two hours later.'); }
  if (e.code === 'Escape' || e.code === 'KeyP') pause();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });
let dragging = false;
function lockMouse() { try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* drag to look instead */ } }
canvas.addEventListener('mousedown', () => { dragging = true; if (state === 'play' && document.pointerLockElement !== canvas) lockMouse(); });
window.addEventListener('mouseup', () => { dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (state !== 'play' || (document.pointerLockElement !== canvas && !dragging)) return;
  cam.yaw -= e.movementX * 0.0026;
  cam.pitch = clamp(cam.pitch + e.movementY * 0.0022, -0.12, 1.25);
  cam.mouseAt = time;
});
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas && state === 'play' && !window.__noAutoPause) pause(); });
function pause() {
  if (state !== 'play') return;
  state = 'pause';
  document.exitPointerLock?.();
  $('cover').style.display = 'flex'; $('cover').classList.remove('solid');
  $('play').textContent = 'Resume';
  $('note').textContent = 'Paused';
  if (Sound.ctx) Sound.ctx.suspend();
}
function resume() {
  Sound.init();
  if (Sound.ctx) Sound.ctx.resume();
  $('cover').style.display = 'none';
  $('bigmap').style.display = 'none';
  const first = state === 'title';
  state = 'play';
  last = performance.now();
  lockMouse();
  if (first) hud.tip('Walk to a coloured beam and press E for a job, or press F by any car.', 7);
}
$('play').addEventListener('click', resume);

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('load').querySelector('i');
  const data = await (await fetch('assets/world.json')).json();
  await initMaterials(renderer);
  sky = new Sky(scene, renderer);
  world = new World(scene, data);
  G.world = world;
  await world.load((f) => { bar.style.width = Math.round(f * 100) + '%'; });
  crowd = new Crowd(scene, 96);
  G.people = crowd.people;
  loops = makeLoops(world);
  player.person = crowd.add(START.x, START.z, { shirt: 0xd7263d, pants: 0x1b2a41, skin: 0xd9a577, hair: 0x1a1410 });
  player.person.y = world.groundY(START.x, START.z);
  G.target.x = START.x; G.target.z = START.z;
  for (let i = 0; i < 58; i++) { const p = spawnWalker(crowd, loops); if (p) walkers.push(p); }

  for (const J of Object.values(JOBS)) J.marker = makeMarker(J.at, J.color);
  GARAGE.marker = makeMarker(GARAGE.at, GARAGE.color, 3.2);
  objective = makeMarker(START, 0xffe14d, 2.2);
  moveMarker(objective, START, false);
  makeTokens();
  makeSmoke();
  scene.add(headlight, headlight.target);

  const clear = [...Object.values(JOBS).map((j) => j.at), GARAGE.at, P(-186, 224.85), P(-108, 179.15), P(-22, 497.85)];
  spawnParked(clear);
  addCar('sedan', P(-186, 224.85), -Math.PI / 2, { paint: 0x1d3557 });       // a car by the start corner
  addCar('taxi', P(-108, 179.15), Math.PI / 2);
  spawnTraffic(16);
  drawStaticMap();

  cam.pos.set(START.x + 20, 14, START.z + 20);
  $('load').style.display = 'none';
  document.querySelector('.keys').style.display = 'block';
  $('play').style.display = 'inline-block';
  $('cover').classList.remove('solid');
  state = 'title';
  window.__game = { player, cars, walkers, world, sky, cam, keys, scene, renderer, JOBS, get mission() { return mission; }, get state() { return state; },
    resume, enterCar, leaveCar, startMission, addHeat, nearestCar };
  renderer.setAnimationLoop(frame);
}
boot().catch((err) => {
  console.error(err);
  $('loadtxt').textContent = 'Could not load: ' + err.message;
});
