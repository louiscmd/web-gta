// San Ventura Mini - people: simple block figures drawn with five instanced meshes for the whole crowd.
import * as THREE from 'three';

const SKIN = [0xf1c9a5, 0xd9a577, 0xb07c52, 0x7d5233, 0x5a3a24];
const SHIRT = [0xb23a48, 0x2e6f95, 0xe9c46a, 0x3a7d44, 0xf4f1de, 0x22223b, 0xe76f51, 0x8d99ae, 0x6a4c93, 0x1b998b, 0xd4a373, 0xffffff];
const PANTS = [0x1d2433, 0x3d405b, 0x4a4e69, 0x6b5b4b, 0x2f3e46, 0x0d0d0f];
const HAIR = [0x1a1410, 0x3b2a1a, 0x6e4b2a, 0xc9a66b, 0x8a8a8a];
const pick = (a) => a[(Math.random() * a.length) | 0];
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Crowd {
  constructor(scene, cap = 96) {
    this.cap = cap;
    this.people = [];
    this.free = [];
    for (let i = cap - 1; i >= 0; i--) this.free.push(i);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    const mk = (geo, n) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.castShadow = true; im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const z = new THREE.Matrix4().makeScale(0, 0, 0), c = new THREE.Color(1, 1, 1);
      for (let i = 0; i < n; i++) { im.setMatrixAt(i, z); im.setColorAt(i, c); }
      scene.add(im);
      return im;
    };
    this.torso = mk(new THREE.BoxGeometry(0.44, 0.62, 0.24).translate(0, 1.17, 0), cap);
    this.head = mk(new THREE.SphereGeometry(0.125, 10, 8).translate(0, 1.63, 0), cap);
    this.hair = mk(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.645, -0.012), cap);
    this.arms = mk(new THREE.BoxGeometry(0.11, 0.6, 0.12).translate(0, -0.27, 0), cap * 2);
    this.legs = mk(new THREE.BoxGeometry(0.17, 0.86, 0.19).translate(0, -0.43, 0), cap * 2);
    this._b = new THREE.Matrix4(); this._p = new THREE.Matrix4(); this._r = new THREE.Matrix4(); this._o = new THREE.Matrix4();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._c = new THREE.Color();
  }

  add(x, z, look = {}) {
    if (!this.free.length) return null;
    const p = { i: this.free.pop(), x, z, y: 0, h: Math.random() * 6.28, speed: 0, phase: Math.random() * 6, state: 'walk', hidden: false,
      wave: false, lie: 0, timer: 0, vx: 0, vz: 0 };
    const i = p.i, c = this._c;
    this.torso.setColorAt(i, c.set(look.shirt ?? pick(SHIRT)));
    this.arms.setColorAt(i * 2, c); this.arms.setColorAt(i * 2 + 1, c);
    this.head.setColorAt(i, c.set(look.skin ?? pick(SKIN)));
    this.hair.setColorAt(i, c.set(look.hair ?? pick(HAIR)));
    this.legs.setColorAt(i * 2, c.set(look.pants ?? pick(PANTS))); this.legs.setColorAt(i * 2 + 1, c);
    for (const m of [this.torso, this.arms, this.head, this.hair, this.legs]) m.instanceColor.needsUpdate = true;
    this.people.push(p);
    return p;
  }
  remove(p) {
    const k = this.people.indexOf(p);
    if (k < 0) return;
    this.people.splice(k, 1);
    p.state = 'gone';
    this._hide(p.i);
    this.free.push(p.i);
  }
  _hide(i) {
    const z = this._zero;
    this.torso.setMatrixAt(i, z); this.head.setMatrixAt(i, z); this.hair.setMatrixAt(i, z);
    this.arms.setMatrixAt(i * 2, z); this.arms.setMatrixAt(i * 2 + 1, z);
    this.legs.setMatrixAt(i * 2, z); this.legs.setMatrixAt(i * 2 + 1, z);
  }

  /** write every person's pose into the instance buffers */
  render(dt, time) {
    const b = this._b, pm = this._p, r = this._r, o = this._o;
    for (const p of this.people) {
      const i = p.i;
      if (p.hidden) { this._hide(i); continue; }
      p.phase += p.speed * dt * 2.9;
      const amp = Math.min(0.95, p.speed * 0.2), s = Math.sin(p.phase) * amp;
      const bob = Math.abs(Math.cos(p.phase)) * amp * 0.035;
      b.makeRotationY(p.h);
      if (p.lie > 0) { r.makeRotationX(-p.lie * 1.5); b.multiply(r); }
      b.setPosition(p.x, p.y + bob + p.lie * 0.14, p.z);
      this.torso.setMatrixAt(i, b); this.head.setMatrixAt(i, b); this.hair.setMatrixAt(i, b);
      const limb = (mesh, k, px, py, ang) => {
        pm.makeTranslation(px, py, 0);
        r.makeRotationX(ang);
        o.multiplyMatrices(b, pm).multiply(r);
        mesh.setMatrixAt(k, o);
      };
      limb(this.legs, i * 2, -0.11, 0.86, s);
      limb(this.legs, i * 2 + 1, 0.11, 0.86, -s);
      limb(this.arms, i * 2, -0.285, 1.44, -s * 0.8);
      limb(this.arms, i * 2 + 1, 0.285, 1.44, p.wave ? -2.7 + Math.sin(time * 9) * 0.3 : s * 0.8);
    }
    for (const m of [this.torso, this.arms, this.head, this.hair, this.legs]) m.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ pavements to stroll on
export function makeLoops(world) {
  const W = world.win, loops = [], inset = 2.6;
  for (const b of world.blocks) {
    if (b.x0 < W.x0 || b.x1 > W.x1 || b.z0 < W.z0 || b.z1 > 0 || b.x1 - b.x0 > 300) continue;
    loops.push({ x0: b.x0 + inset, z0: b.z0 + inset, x1: b.x1 - inset, z1: b.z1 - inset });
  }
  loops.push({ x0: -331.5, z0: -175.4, x1: -142, z1: -114.6 });       // round the seafront hotels
  loops.push({ x0: -85, z0: -175.4, x1: -9.3, z1: -114.6 });
  loops.push({ x0: W.x0 + 8, z0: -109, x1: W.x1 - 8, z1: -93 });      // the promenade
  for (const l of loops) l.c = [[l.x0, l.z0], [l.x1, l.z0], [l.x1, l.z1], [l.x0, l.z1]];
  return loops;
}

export function spawnWalker(crowd, loops) {
  const l = pick(loops), k = (Math.random() * 4) | 0, n = (k + 1) % 4, t = Math.random();
  const p = crowd.add(l.c[k][0] + (l.c[n][0] - l.c[k][0]) * t, l.c[k][1] + (l.c[n][1] - l.c[k][1]) * t);
  if (!p) return null;
  p.loop = l; p.dir = Math.random() < 0.5 ? 1 : -1;
  p.corner = p.dir > 0 ? n : k;
  p.pace = 1.15 + Math.random() * 0.7;
  p.side = (Math.random() - 0.5) * 1.6;                               // not everyone walks the same line
  return p;
}

export function updateWalker(p, dt, G, loops) {
  const world = G.world;
  if (p.state === 'down') {                                           // knocked over: lie there, then get up
    p.timer -= dt;
    p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= Math.exp(-4 * dt); p.vz *= Math.exp(-4 * dt);
    p.lie = Math.min(1, p.lie + dt * 5);
    p.speed = 0;
    if (p.timer <= 0) { p.state = 'walk'; }
    p.y = world.groundY(p.x, p.z);
    return;
  }
  if (p.lie > 0) p.lie = Math.max(0, p.lie - dt * 2);
  if (p.state === 'wait') { p.speed = 0; p.y = world.groundY(p.x, p.z); return; }

  // danger: a fast car close by and coming this way
  let threat = null;
  for (const c of G.cars) {
    if (c.sleep) continue;
    const dx = p.x - c.x, dz = p.z - c.z, d2 = dx * dx + dz * dz;
    if (d2 > 144 || c.speed < 5) continue;
    if ((dx * c.vx + dz * c.vz) / (Math.sqrt(d2) * c.speed + 0.01) > 0.75) { threat = c; break; }
  }
  if (threat && p.state !== 'flee') {
    p.state = 'flee'; p.timer = 1.6;
    const side = (p.x - threat.x) * -threat.vz + (p.z - threat.z) * threat.vx > 0 ? 1 : -1;   // jump clear sideways
    p.fh = Math.atan2(-threat.vz * side, threat.vx * side);
  }
  let tx, tz, speed = p.pace;
  if (p.state === 'flee') {
    p.timer -= dt;
    if (p.timer <= 0) p.state = 'walk';
    tx = p.x + Math.sin(p.fh) * 5; tz = p.z + Math.cos(p.fh) * 5; speed = 5.2;
  } else {
    const c = p.loop.c[p.corner];
    tx = c[0]; tz = c[1];
    if (Math.hypot(tx - p.x, tz - p.z) < 0.9) {                       // at a corner: turn, or cross the street
      const prev = p.loop.c[(p.corner - p.dir + 4) % 4];
      const hx = Math.sign(Math.round(c[0] - prev[0])), hz = Math.sign(Math.round(c[1] - prev[1]));
      let crossed = false;
      if (Math.random() < 0.4) {
        for (const l of loops) {
          if (l === p.loop) continue;
          for (let k = 0; k < 4; k++) {
            const ax = l.c[k][0] - c[0], az = l.c[k][1] - c[1];
            const along = ax * hx + az * hz, side = Math.abs(ax * hz - az * hx);
            if (along > 8 && along < 36 && side < 1.5) {
              p.loop = l;
              const a = l.c[(k + 1) % 4], b = l.c[(k + 3) % 4];
              const da = (a[0] - l.c[k][0]) * hx + (a[1] - l.c[k][1]) * hz, db = (b[0] - l.c[k][0]) * hx + (b[1] - l.c[k][1]) * hz;
              p.dir = da >= db ? 1 : -1;
              p.corner = k; crossed = true;
              break;
            }
          }
          if (crossed) break;
        }
      }
      if (!crossed) p.corner = (p.corner + p.dir + 4) % 4;
    }
  }
  const want = Math.atan2(tx - p.x, tz - p.z);
  p.h += wrap(want - p.h) * Math.min(1, dt * 7);
  p.speed += (speed - p.speed) * Math.min(1, dt * 6);
  p.x += Math.sin(p.h) * p.speed * dt; p.z += Math.cos(p.h) * p.speed * dt;
  p.y = world.groundY(p.x, p.z);
}

/** a car ran into this person */
export function knockDown(p, car) {
  p.state = 'down'; p.timer = 5 + Math.random() * 3; p.wave = false;
  p.vx = car.vx * 0.7; p.vz = car.vz * 0.7;
  p.h = Math.atan2(car.vx, car.vz) + Math.PI;
}
