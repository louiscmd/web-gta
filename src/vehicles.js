// San Ventura Mini - cars: simple original models built in code, arcade driving physics, traffic and police AI.
// (Metropolis took its vehicles from Epic's City Sample, which cannot leave Unreal, so these are made here.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

//            len   wid   wb    top  accel grip  mass  body shape: trunk / belt / hood / roof heights, cabin rear / front, roof rear / front (fractions of len)
export const CAR_TYPES = {
  sedan:  { len: 4.6, wid: 1.84, wb: 2.75, max: 37, acc: 6.6, grip: 9.0, mass: 1.4, trunk: 0.86, belt: 0.92, hood: 0.8, roof: 1.42, cr: -0.33, cf: 0.2, rr: -0.2, rf: 0.07 },
  coupe:  { len: 4.4, wid: 1.88, wb: 2.6, max: 52, acc: 9.8, grip: 10.5, mass: 1.3, trunk: 0.8, belt: 0.84, hood: 0.7, roof: 1.24, cr: -0.36, cf: 0.14, rr: -0.16, rf: 0.02 },
  hatch:  { len: 3.9, wid: 1.74, wb: 2.5, max: 33, acc: 6.0, grip: 9.0, mass: 1.1, trunk: 0.95, belt: 0.95, hood: 0.82, roof: 1.48, cr: -0.47, cf: 0.24, rr: -0.4, rf: 0.1 },
  van:    { len: 5.2, wid: 2.0, wb: 3.2, max: 29, acc: 4.6, grip: 7.5, mass: 2.3, trunk: 1.05, belt: 1.05, hood: 0.98, roof: 2.05, cr: -0.49, cf: 0.36, rr: -0.48, rf: 0.27 },
  pickup: { len: 5.3, wid: 1.98, wb: 3.3, max: 33, acc: 5.6, grip: 8.0, mass: 2.0, trunk: 0.98, belt: 1.0, hood: 0.95, roof: 1.72, cr: -0.05, cf: 0.27, rr: 0.0, rf: 0.16 },
};
CAR_TYPES.taxi = { ...CAR_TYPES.sedan, paint: 0xe2a400, sign: 'taxi' };
CAR_TYPES.police = { ...CAR_TYPES.sedan, max: 45, acc: 9.2, grip: 10.5, mass: 1.6, paint: 0xe8e8ea, sign: 'police' };
const PAINTS = [0x8c1c13, 0x1d3557, 0x2a6f4e, 0xd8d8d4, 0x1b1b1e, 0x7d8597, 0xc77d26, 0x4a2c6f, 0x9aa7ad, 0x0f5c7a, 0x6b3a1f, 0xb8b8b0];
const TRAFFIC_KINDS = ['sedan', 'sedan', 'sedan', 'hatch', 'hatch', 'coupe', 'van', 'pickup', 'taxi'];

const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.55, flatShading: true });
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.9 });
const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const barRed = new THREE.MeshBasicMaterial({ color: 0xff2222, toneMapped: false });
const barBlue = new THREE.MeshBasicMaterial({ color: 0x2255ff, toneMapped: false });
const barOff = new THREE.MeshStandardMaterial({ color: 0x333338, roughness: 0.4 });
const geoCache = new Map();
let wheelGeo = null;

function paintGeo(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
function slab(points, width, color) {                           // side profile (z, y) pushed out to the car's width
  const s = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
  g.rotateY(-Math.PI / 2).translate(width / 2, 0, 0);
  return paintGeo(g, color);
}
function cube(w, h, l, x, y, z, color) {
  return paintGeo(new THREE.BoxGeometry(w, h, l).translate(x, y, z), color);
}

function carGeometry(kind, paint) {
  const k = kind + ':' + paint;
  if (geoCache.has(k)) return geoCache.get(k);
  const T = CAR_TYPES[kind], L = T.len, W = T.wid, h = L / 2;
  const parts = [];
  parts.push(slab([[-h + 0.06, 0.3], [-h, 0.56], [-h + 0.05, T.trunk], [T.cr * L, T.belt], [T.cf * L, T.belt],
    [h - 0.3, T.hood], [h, 0.62], [h - 0.06, 0.3]], W, paint));
  parts.push(slab([[T.cr * L, T.belt - 0.02], [T.rr * L, T.roof], [T.rf * L, T.roof], [T.cf * L, T.belt - 0.02]], W * 0.9, 0x10171c));   // glass
  parts.push(cube(W * 0.86, 0.06, (T.rf - T.rr) * L + 0.06, 0, T.roof + 0.02, ((T.rf + T.rr) / 2) * L, paint));                        // roof
  parts.push(cube(W + 0.04, 0.16, 0.22, 0, 0.42, h - 0.06, 0x18181a), cube(W + 0.04, 0.16, 0.22, 0, 0.42, -h + 0.06, 0x18181a));       // bumpers
  for (const s of [-1, 1]) {
    parts.push(cube(0.36, 0.13, 0.06, s * (W / 2 - 0.28), 0.66, h - 0.02, 0xf2f0e4));                                                  // headlights
    parts.push(cube(0.34, 0.12, 0.06, s * (W / 2 - 0.26), 0.7, -h + 0.02, 0x8c0f0f));                                                  // tail lights
  }
  if (kind === 'pickup') parts.push(cube(W - 0.14, 0.05, L * 0.4, 0, 0.62, -L * 0.27, 0x202022));
  if (T.sign === 'taxi') parts.push(cube(0.5, 0.16, 0.22, 0, T.roof + 0.13, -0.05 * L, 0xf7f3d0));
  if (T.sign === 'police') {
    parts.push(cube(W + 0.02, 0.3, L * 0.3, 0, 0.62, -0.03 * L, 0x15171c));                                                            // dark doors
  }
  const g = mergeGeometries(parts, false);
  g.computeVertexNormals();
  geoCache.set(k, g);
  return g;
}

const lightsGeo = new Map();
function nightLightsGeo(T) {
  if (lightsGeo.has(T.len)) return lightsGeo.get(T.len);
  const h = T.len / 2, parts = [];
  for (const s of [-1, 1]) {
    parts.push(cube(0.38, 0.15, 0.03, s * (T.wid / 2 - 0.28), 0.66, h + 0.02, 0xfff4cc));
    parts.push(cube(0.36, 0.14, 0.03, s * (T.wid / 2 - 0.26), 0.7, -h - 0.02, 0xff1a10));
  }
  const g = mergeGeometries(parts, false);
  lightsGeo.set(T.len, g);
  return g;
}

export class Car {
  constructor(kind, x, z, heading, scene, paint) {
    this.kind = kind;
    this.T = CAR_TYPES[kind];
    this.paint = this.T.paint !== undefined ? this.T.paint : paint !== undefined ? paint : PAINTS[(Math.random() * PAINTS.length) | 0];
    this.x = x; this.z = z; this.h = heading;
    this.vx = 0; this.vz = 0; this.y = 0;
    this.steer = 0; this.thr = 0; this.hand = false;      // controls: steer -1..1 (+ = left), thr -1..1
    this.health = 100;
    this.driver = null;                                   // 'player' | 'ai' | 'police' | null
    this.parked = true;
    this.radius = this.T.wid / 2 + 0.1;
    this.sleep = 0;
    this.honk = 0;
    this.ai = null;
    this.siren = false;
    this.mesh = new THREE.Group();
    const body = new THREE.Mesh(carGeometry(kind, this.paint), bodyMat);
    body.castShadow = true;
    this.body = body;
    this.mesh.add(body);
    if (!wheelGeo) wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateZ(Math.PI / 2);
    this.wheels = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (this.T.wid / 2 - 0.1), 0.33, (sz * this.T.wb) / 2);
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      pivot.add(w);
      this.mesh.add(pivot);
      this.wheels.push({ pivot, w, front: sz > 0 });
    }
    this.lights = new THREE.Mesh(nightLightsGeo(this.T), lightMat);
    this.lights.visible = false;
    this.mesh.add(this.lights);
    if (this.T.sign === 'police') {
      this.bar = [new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.2), barOff), new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.2), barOff)];
      this.bar[0].position.set(-0.3, this.T.roof + 0.11, -0.2);
      this.bar[1].position.set(0.3, this.T.roof + 0.11, -0.2);
      this.mesh.add(...this.bar);
    }
    this.mesh.rotation.order = 'YXZ';
    scene.add(this.mesh);
    this.sync(0);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwd() { return this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h); }
  dispose(scene) { scene.remove(this.mesh); }
  /** a new colour, never the one it has now */
  respray() {
    const others = PAINTS.filter((p) => p !== this.paint);
    this.paint = others[(Math.random() * others.length) | 0];
    this.body.geometry = carGeometry(this.kind, this.paint);
  }

  /** the two collision circles (front and rear) */
  circle(i) {
    const o = (i ? -1 : 1) * this.T.len * 0.27;
    return { x: this.x + Math.sin(this.h) * o, z: this.z + Math.cos(this.h) * o, o };
  }

  update(dt, world, events) {
    if (this.parked && !this.driver && this.speed < 0.05) { this.sleep = 1; return; }
    this.sleep = 0;
    const T = this.T, alive = this.health > 0;
    let f0 = Math.sin(this.h), f1 = Math.cos(this.h);
    let vf = this.vx * f0 + this.vz * f1;
    const thr = alive ? this.thr : 0;
    if (thr > 0) vf += vf < -0.3 ? 16 * dt * thr : T.acc * thr * (1 - Math.pow(clamp(vf / T.max, 0, 1), 1.6)) * dt;
    else if (thr < 0) vf += vf > 0.3 ? 19 * dt * thr : vf > -9 ? T.acc * 0.55 * thr * dt : 0;
    const rolling = (this.driver ? 0.35 : 2.6) + 0.004 * vf * vf;                    // an empty car rolls to a stop
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), rolling * dt);
    if (this.hand) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);

    // steering: bicycle model, yaw rate capped by tyre grip
    const maxSteer = 0.58 - 0.47 * Math.pow(clamp(Math.abs(vf) / 45, 0, 1), 0.6);
    let om = (vf * Math.tan(this.steer * maxSteer)) / T.wb;
    const omMax = ((this.hand ? 1.7 : 1.0) * (T.grip * 1.45)) / Math.max(Math.abs(vf), 4);
    om = clamp(om, -omMax, omMax);
    this.h = wrap(this.h + om * dt);
    this.om = om;

    f0 = Math.sin(this.h); f1 = Math.cos(this.h);
    const r0 = -f1, r1 = f0;
    let vr = this.vx * r0 + this.vz * r1;
    const lat = (this.hand ? 2.2 : Math.abs(vr) > 5 ? T.grip * 0.45 : T.grip);
    vr *= Math.exp(-lat * dt);
    this.slip = Math.abs(vr);
    this.vx = f0 * vf + r0 * vr; this.vz = f1 * vf + r1 * vr;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // world collisions: two circles against walls, buildings and props
    for (let i = 0; i < 2; i++) {
      const c = this.circle(i), p = { x: c.x, z: c.z };
      const sp = this.speed;
      world.collide(p, this.radius, true, (nx, nz, prop) => {
        if (prop) {
          if (prop.knock && sp >= prop.knock) {                                       // flatten it and carry on
            world.knock(prop, this.vx, this.vz);
            const loss = prop.knock > 8 ? 0.72 : 0.95;
            this.vx *= loss; this.vz *= loss;
            if (prop.knock > 8) this.health -= 5;
            events.push({ type: 'prop', car: this, prop });
            return false;
          }
          if (!prop.solid) return true;
        }
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          this.vx -= nx * vn * 1.15; this.vz -= nz * vn * 1.15;
          this.vx *= 0.985; this.vz *= 0.985;
          const lever = Math.sin(this.h) * c.o * nz - Math.cos(this.h) * c.o * nx;    // spin away from the wall
          this.h = wrap(this.h + clamp(lever * -vn * 0.006, -0.12, 0.12));
          if (-vn > 2.5) {
            this.health -= (-vn - 2.5) * 1.9;
            events.push({ type: 'crash', car: this, impact: -vn });
          }
        }
        return true;
      });
      this.x += p.x - c.x; this.z += p.z - c.z;
    }
    this.sync(dt, world);
  }

  sync(dt, world) {
    if (world) {
      const f0 = Math.sin(this.h), f1 = Math.cos(this.h), a = this.T.wb / 2;
      const yf = world.groundY(this.x + f0 * a, this.z + f1 * a), yr = world.groundY(this.x - f0 * a, this.z - f1 * a);
      const k = Math.min(1, dt * 14);
      this.yf = (this.yf ?? yf) + (yf - (this.yf ?? yf)) * k;
      this.yr = (this.yr ?? yr) + (yr - (this.yr ?? yr)) * k;
      this.y = (this.yf + this.yr) / 2;
      this.mesh.rotation.x = -Math.atan2(this.yf - this.yr, this.T.wb);
      this.mesh.rotation.z = clamp((this.om || 0) * this.fwd * 0.0035, -0.07, 0.07);
      const spin = (this.fwd * dt) / 0.33;
      for (const w of this.wheels) { w.w.rotation.x += spin; if (w.front) w.pivot.rotation.y = this.steer * 0.5; }
    }
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = this.h;
  }
}

/** car against car: push apart, trade momentum, report the impact */
export function collideCars(cars, events) {
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (a.sleep && b.sleep) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (dx * dx + dz * dz > 36) continue;
      for (let ci = 0; ci < 2; ci++) for (let cj = 0; cj < 2; cj++) {
        const p = a.circle(ci), q = b.circle(cj);
        const ex = q.x - p.x, ez = q.z - p.z, rr = a.radius + b.radius, d2 = ex * ex + ez * ez;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), nx = ex / d, nz = ez / d, pen = rr - d;
        const ma = a.T.mass, mb = b.T.mass, ia = mb / (ma + mb), ib = ma / (ma + mb);
        a.x -= nx * pen * ia; a.z -= nz * pen * ia; b.x += nx * pen * ib; b.z += nz * pen * ib;
        const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rv < 0) {
          const jn = (-(1.25) * rv) / (1 / ma + 1 / mb);
          a.vx -= (jn / ma) * nx; a.vz -= (jn / ma) * nz; b.vx += (jn / mb) * nx; b.vz += (jn / mb) * nz;
          a.h = wrap(a.h + clamp((Math.sin(a.h) * p.o * nz - Math.cos(a.h) * p.o * nx) * rv * 0.004 * ia, -0.1, 0.1));
          b.h = wrap(b.h - clamp((Math.sin(b.h) * q.o * nz - Math.cos(b.h) * q.o * nx) * rv * 0.004 * ib, -0.1, 0.1));
          a.parked = a.driver ? a.parked : false; b.parked = b.driver ? b.parked : false;
          if (-rv > 2) {
            a.health -= (-rv - 2) * 2.2 * ia; b.health -= (-rv - 2) * 2.2 * ib;
            events.push({ type: 'carhit', a, b, impact: -rv });
          }
        }
      }
    }
  }
}

// ------------------------------------------------------------------ AI
function steerTo(car, tx, tz) {
  const want = Math.atan2(tx - car.x, tz - car.z);
  return clamp(wrap(want - car.h) * 2.2, -1, 1);
}

/** what is in the way ahead: returns the speed this car should not exceed */
function lookAhead(car, G, reach) {
  const f0 = Math.sin(car.h), f1 = Math.cos(car.h);
  let limit = 99;
  const test = (ox, oz, ovf, half, isCar) => {
    const dx = ox - car.x, dz = oz - car.z;
    const ahead = dx * f0 + dz * f1, side = Math.abs(-dx * f1 + dz * f0);
    if (ahead > 1 && ahead < reach && side < half) {
      const gap = ahead - (isCar ? 6.0 : 3.6);
      limit = Math.min(limit, gap <= 0 ? 0 : Math.max(0, ovf) + Math.sqrt(2 * 4.5 * gap) * 0.7);
    }
  };
  for (const o of G.cars) {
    if (o === car || Math.abs(o.x - car.x) + Math.abs(o.z - car.z) > reach + 8) continue;
    if (o.parked && !o.driver && o.speed < 0.3) { test(o.x, o.z, 0, 1.25, true); continue; }
    const same = Math.cos(o.h - car.h);
    test(o.x, o.z, same > 0.5 ? o.fwd : 0, same > 0.5 ? 1.7 : 2.6, true);
  }
  for (const p of G.people) if (p.state !== 'gone' && !p.inCar) test(p.x, p.z, 0, 1.5, false);
  return limit;
}

/** civilian traffic: follow the lane to the next junction, obey the lights, pick a turn */
export function driveTraffic(car, dt, G) {
  const ai = car.ai, W = G.world;
  if (car.health <= 0) { car.thr = 0; return; }
  if (ai.panic > 0) {                                           // hit by the player: stop or bolt
    ai.panic -= dt;
    if (ai.mode === 'stop') { car.thr = car.fwd > 0.5 ? -1 : 0; car.steer = 0; return; }
  }
  const A = ai.from, B = ai.to;
  const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const rx = -uz, rz = ux;                                       // right-hand side of the direction of travel
  const t = (car.x - A.x) * ux + (car.z - A.z) * uz;
  const vertical = Math.abs(uz) > 0.5;
  const cross = vertical ? B.hwH : B.hwV;                        // half width of the road being crossed at B
  const remain = len - t;

  if (!ai.next) {                                                // choose where to go after B
    const opts = B.nb.filter((n) => n !== A);
    const straight = opts.find((n) => Math.abs((n.x - B.x) * ux + (n.z - B.z) * uz) > 1);
    ai.next = straight && Math.random() < 0.55 ? straight : opts[(Math.random() * opts.length) | 0];
    const nx = ai.next.x - B.x, nz = ai.next.z - B.z;
    const side = nx * rx + nz * rz;
    ai.turn = Math.abs(side) < 1 ? 0 : side > 0 ? 1 : -1;        // 1 = right, -1 = left
  }
  const switchAt = ai.turn === 1 ? cross + 2 : ai.turn === -1 ? 0.5 : -cross;
  if (remain < switchAt) {
    ai.from = B; ai.to = ai.next; ai.next = null;
    ai.lane = (ai.to.i === ai.from.i ? ai.to.hwV : ai.to.hwH) === 12 ? (Math.random() < 0.6 ? 4.8 : 8.0) : 2.9;
    return driveTraffic(car, dt, G);
  }
  const look = clamp(4 + car.speed * 0.7, 5, 14);
  const tt = Math.max(t, -12) + look;
  car.steer = steerTo(car, A.x + ux * tt + rx * ai.lane, A.z + uz * tt + rz * ai.lane);

  let want = ai.cruise * (ai.panic > 0 && ai.mode === 'flee' ? 1.9 : 1);
  const stopLine = remain - cross - 3.5;                          // distance to the stop line before B
  if (ai.turn !== 0 && stopLine < 18) want = Math.min(want, 5.5);
  if (!(ai.panic > 0 && ai.mode === 'flee')) {
    if (B.signal) {
      const s = W.signal[vertical ? 'NS' : 'EW'];
      if (stopLine > -1.5 && stopLine < 40 && (s === 'r' || (s === 'a' && stopLine > 9))) want = Math.min(want, stopLine < 1 ? 0 : Math.sqrt(2 * 3.2 * stopLine));
    } else if (stopLine > -1 && stopLine < 14) want = Math.min(want, 2.2 + stopLine * 0.45);     // stop sign: roll through slowly
  }
  let blocked = false;
  if (!(ai.panic > 0 && ai.mode === 'flee')) {
    const ahead = lookAhead(car, G, 9 + car.speed * 1.6);
    blocked = ahead < 0.4 && want > 0.4;
    want = Math.min(want, ahead);
  }
  const v = car.fwd;
  ai.stuck = v < 0.4 && blocked ? ai.stuck + dt : Math.max(0, ai.stuck - dt * 2);
  if (ai.stuck > 9) { want = 3; if (ai.stuck > 11) ai.stuck = 0; }                              // creep out of a deadlock
  car.thr = v < want - 0.5 ? clamp((want - v) * 0.5, 0.15, 0.9) : v > want + 0.6 ? clamp((want - v) * 0.6, -1, -0.15) : 0;
  if (want < 0.2 && v < 0.6) { car.thr = v > 0.1 ? -0.5 : 0; }
}

/** police pursuit: by road while the player is out of sight, straight at them when visible */
export function drivePolice(car, dt, G) {
  const ai = car.ai, W = G.world, T = G.target;
  if (car.health <= 0) { car.thr = 0; car.siren = false; return; }
  ai.think -= dt;
  const dx = T.x - car.x, dz = T.z - car.z, dist = Math.hypot(dx, dz);
  if (ai.think <= 0) {
    ai.think = 0.4;
    ai.sees = dist < 140 && W.clearLine(car.x, car.z, T.x, T.z);
    if (ai.sees) ai.node = null;
    else {                                                       // follow the road grid junction by junction
      const goal = W.nearestNode(T.x, T.z);
      if (!ai.node) ai.node = W.nearestNode(car.x, car.z);
      if (Math.hypot(ai.node.x - car.x, ai.node.z - car.z) < 14) ai.node = W.route(ai.node, goal);
      ai.atGoal = ai.node === goal && Math.hypot(goal.x - car.x, goal.z - car.z) < 14;
    }
  }
  if (ai.reverse > 0) {                                          // wedged: back out
    ai.reverse -= dt;
    car.thr = -0.8; car.steer = -ai.lastSteer; car.hand = false;
    return;
  }
  let tx = T.x + T.vx * clamp(dist / 30, 0, 0.8), tz = T.z + T.vz * clamp(dist / 30, 0, 0.8);
  if (!ai.sees && ai.node && !ai.atGoal) { tx = ai.node.x; tz = ai.node.z; }
  car.steer = steerTo(car, tx, tz);
  ai.lastSteer = car.steer;
  const off = Math.abs(wrap(Math.atan2(tx - car.x, tz - car.z) - car.h));
  let want = ai.sees ? 40 : 22;
  if (off > 0.5) want = Math.min(want, 9);
  if (ai.sees && dist < 9 && T.speed < 4) want = 0;               // box the player in
  else if (ai.sees && dist < 22) want = Math.min(want, Math.max(T.speed + 5, 8));
  const v = car.fwd;
  car.thr = v < want ? 1 : v > want + 2 ? -0.8 : 0;
  car.hand = off > 1.1 && v > 9;
  if (want > 2 && Math.abs(v) < 0.8) { ai.wedge += dt; if (ai.wedge > 1.3) { ai.wedge = 0; ai.reverse = 1.1; } } else ai.wedge = 0;
  car.siren = true;
}

export function newTrafficAI(from, to) {
  return { from, to, next: null, turn: 0, lane: (to.i === from.i ? to.hwV : to.hwH) === 12 ? 4.8 : 2.9, cruise: 9 + Math.random() * 4, stuck: 0, panic: 0, mode: null };
}
export function randomTrafficKind() { return TRAFFIC_KINDS[(Math.random() * TRAFFIC_KINDS.length) | 0]; }
export function updateLightBar(car, time) {
  if (!car.bar) return;
  const on = car.siren, a = Math.floor(time * 5) % 2 === 0;
  car.bar[0].material = on && a ? barRed : barOff;
  car.bar[1].material = on && !a ? barBlue : barOff;
}
