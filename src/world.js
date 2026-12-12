// San Ventura Mini - builds the city slice from assets/world.json and the converted Metropolis models.
// Map data is in metres with x east / y north; three.js uses x east, z = -y, y up.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { surfaceMaterial, glassMaterial, splitModel, merge, box, quad, tag, setSurface } from './materials.js';

const D2R = Math.PI / 180;
const CELL = 20;
const key = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

// how street props behave when a car meets them: r = radius, solid = stops people, knock = min car speed to flatten it
const PROP_RULES = {
  ENV_StreetLight_01: { r: 0.22, solid: true, knock: 11 },
  ENV_StreetLight_02: { r: 0.22, solid: true, knock: 9 },
  ENV_TrafficLight_01: { r: 0.26, solid: true, knock: 13 },
  ENV_Tree_01: { r: 0.3, solid: true }, ENV_Tree_02: { r: 0.3, solid: true }, ENV_Tree_03: { r: 0.3, solid: true },
  ENV_Tree_04: { r: 0.3, solid: true }, ENV_Tree_05: { r: 0.3, solid: true }, ENV_Palm_01: { r: 0.32, solid: true },
  ENV_BusShelter_01: { r: 1.5, solid: true },
  ENV_LifeguardTower_01: { r: 1.6, solid: true },
  PROP_SignStop_01: { r: 0.12, solid: true, knock: 3 },
  PROP_ParkingMeter_01: { r: 0.1, solid: false, knock: 2 },
  PROP_Bench_01: { r: 0.7, solid: true, knock: 4 },
  PROP_Bin_01: { r: 0.32, solid: true, knock: 2 },
  PROP_Hydrant_01: { r: 0.22, solid: true, knock: 5 },
  PROP_Mailbox_01: { r: 0.3, solid: true, knock: 4 },
  PROP_NewsBox_01: { r: 0.4, solid: true, knock: 3 },
  PROP_Umbrella_01: { r: 0.1, solid: false, knock: 1 },
  PROP_Umbrella_02: { r: 0.1, solid: false, knock: 1 },
  PROP_Lounger_01: { r: 0.6, solid: false, knock: 1 },
};

export class World {
  constructor(scene, data) {
    this.scene = scene;
    this.data = data;
    const w = data.window;
    this.win = { x0: w.x0, x1: w.x1, z0: -w.y1, z1: -w.y0 };
    this.pave = data.pave_top;
    this.grid = new Map();          // cell -> { boxes: [], circles: [] }
    this.walls = [];                // big invisible boxes, always tested
    this.blocks = [];               // raised pavement rectangles { x0, z0, x1, z1 }
    this.buildings = [];            // { x, z, x0, z0, x1, z1, h, kind, name, door: {x, z} }
    this.props = [];                // knockable / solid street props
    this.falling = [];              // props currently tipping over
    this.lamps = [];                // street-light positions for the night pools
    this.nodes = [];                // road graph for traffic
    this.signal = { NS: 'g', EW: 'r' };
    this.loader = new GLTFLoader();
    this.surf = surfaceMaterial();
    this.glass = glassMaterial();
    this._stamp = 0;
    this._m = new THREE.Matrix4();
  }

  // ------------------------------------------------------------------ spatial grid
  _cell(ix, iz) {
    const k = key(ix, iz);
    let c = this.grid.get(k);
    if (!c) { c = { boxes: [], circles: [] }; this.grid.set(k, c); }
    return c;
  }
  addBox(b) {
    for (let ix = Math.floor(b.x0 / CELL); ix <= Math.floor(b.x1 / CELL); ix++)
      for (let iz = Math.floor(b.z0 / CELL); iz <= Math.floor(b.z1 / CELL); iz++) this._cell(ix, iz).boxes.push(b);
  }
  addCircle(c) {
    this._cell(Math.floor(c.x / CELL), Math.floor(c.z / CELL)).circles.push(c);
  }
  /** calls fnBox(box) / fnCircle(circle) for everything near (x, z) */
  near(x, z, r, fnBox, fnCircle) {
    const stamp = ++this._stamp;
    for (const b of this.walls) fnBox(b);
    for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
      for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
        const c = this.grid.get(key(ix, iz));
        if (!c) continue;
        for (const b of c.boxes) if (b._s !== stamp) { b._s = stamp; fnBox(b); }
        if (fnCircle) for (const p of c.circles) if (p.alive) fnCircle(p);
      }
    }
  }
  /** true when the straight line a -> b is clear of buildings */
  clearLine(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(d / 4));
    for (let i = 1; i < n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      const c = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (c) for (const b of c.boxes) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return false;
    }
    return true;
  }
  insideBuilding(x, z, pad = 0) {
    const c = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (c) for (const b of c.boxes) if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return true;
    return false;
  }
  groundY(x, z) {
    if (z > 0) {                                           // out over the water: pier deck and pavilion
      if ((Math.abs(x) <= 8.2 && z <= 180) || (Math.abs(x) <= 30.2 && z >= 164.8 && z <= 205.2)) return 0.35;
      return 0;
    }
    for (const b of this.blocks) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return this.pave;
    return 0;
  }
  /** push a circle out of walls, buildings and (optionally) solid props; returns the last contact normal or null */
  collide(p, r, withProps, hit) {
    let contact = null;
    this.near(p.x, p.z, r + 1, (b) => {
      const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
      let dx = p.x - cx, dz = p.z - cz;
      let d2 = dx * dx + dz * dz;
      if (d2 >= r * r) return;
      let nx, nz, depth;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx = dx / d; nz = dz / d; depth = r - d;
      } else {                                             // centre is inside the box: leave by the nearest face
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z;
        const m = Math.min(l, rr, t, bt);
        nx = m === l ? -1 : m === rr ? 1 : 0;
        nz = m === t ? -1 : m === bt ? 1 : 0;
        depth = m + r;
      }
      p.x += nx * depth; p.z += nz * depth;
      contact = { nx, nz, depth };
      if (hit) hit(nx, nz, null);
    }, withProps ? (c) => {
      const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) return;
      const d = Math.sqrt(d2) || 0.001;
      if (hit && hit(dx / d, dz / d, c) === false) return;      // the caller knocked it over
      if (!c.solid) return;
      p.x += (dx / d) * (rr - d); p.z += (dz / d) * (rr - d);
      contact = { nx: dx / d, nz: dz / d, depth: rr - d };
    } : null);
    return contact;
  }

  // ------------------------------------------------------------------ loading
  async load(onProgress) {
    const d = this.data;
    this._ground();
    this._paint();
    this._farBoxes();
    this._barriers();
    this._graph();

    const jobs = [];
    const propKinds = [...new Set(d.props.map((p) => p[0]))];
    const total = d.buildings.length + propKinds.length + d.special.length + 1;
    let done = 0;
    const tick = () => onProgress(++done / total);

    d.buildings.forEach((b, i) => jobs.push(() => this._building(b, i).then(tick)));
    propKinds.forEach((k) => jobs.push(() => this._propKind(k).then(tick)));
    d.special.forEach((s) => jobs.push(() => this._special(s).then(tick)));
    jobs.push(() => this._doors().then(tick));
    let next = 0;
    const worker = async () => { while (next < jobs.length) await jobs[next++](); };
    await Promise.all([worker(), worker(), worker(), worker()]);
    this._lampPools();
  }

  async _glb(name) {
    const g = await this.loader.loadAsync(`assets/models/${name}.glb`);
    return g.scene;
  }

  _ground() {
    const d = this.data, parts = [];
    const X0 = this.win.x0 - 420, X1 = this.win.x1 + 420, ZN = this.win.z0 - 420;
    parts.push(quad(X0 - 400, ZN - 300, X1 + 400, -112, -0.04, 'Concrete_Ground'));
    for (const r of d.roads) parts.push(quad(r.x0, -r.y1, r.x1, -r.y0, 0, 'Asphalt'));
    for (const b of d.blocks) {
      parts.push(box(b.x0, -0.5, -b.y1, b.x1, this.pave, -b.y0, 'Kerb'));
      parts.push(quad(b.x0 + 0.3, -b.y1 + 0.3, b.x1 - 0.3, -b.y0 - 0.3, this.pave + 0.006, 'Pavement'));
      this.blocks.push({ x0: b.x0, z0: -b.y1, x1: b.x1, z1: -b.y0 });
    }
    // seafront strip between the promenade and Ocean Avenue: one long pavement slab under the hotels
    parts.push(box(X0 - 400, -0.5, -178, X1 + 400, this.pave, -112, 'Kerb'));
    parts.push(quad(X0 - 400, -177.7, X1 + 400, -112.3, this.pave + 0.006, 'Pavement'));
    this.blocks.push({ x0: X0 - 400, z0: -178, x1: X1 + 400, z1: -112 });
    for (const z of d.zones) {
      if (z.kind === 'park') {
        parts.push(box(z.x0, -0.5, -z.y1, z.x1, this.pave, -z.y0, 'Kerb'));
        parts.push(quad(z.x0 + 0.3, -z.y1 + 0.3, z.x1 - 0.3, -z.y0 - 0.3, this.pave + 0.006, 'Grass_Park'));
      }
    }
    parts.push(quad(X0 - 400, -112, X1 + 400, -90, 0.0, 'Concrete_Light'));          // promenade
    // beach: flat, then sloping under the water
    const sand = new THREE.BufferGeometry();
    const a = X0 - 400, b = X1 + 400;
    sand.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      a, 0, -90, a, 0, 0, b, 0, 0, b, 0, -90,
      a, 0, 0, a, -2.2, 34, b, -2.2, 34, b, 0, 0]), 3));
    sand.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    parts.push(tag(sand, 'Sand'));
    const mesh = new THREE.Mesh(merge(parts), this.surf);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);

    // sea
    const seaMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.16, 0.22), roughness: 0.12, metalness: 0.55 });
    this.seaUniform = { value: 0 };
    seaMat.onBeforeCompile = (sh) => {
      sh.uniforms.svTime = this.seaUniform;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeaW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeaW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float svTime;\nvarying vec3 vSeaW;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 sp = vSeaW.xz;
float w1 = sin(sp.x * 0.35 + svTime * 1.3) + sin(sp.y * 0.47 - svTime * 1.1) + sin((sp.x + sp.y) * 0.9 + svTime * 2.0) * 0.5;
float w2 = cos(sp.x * 0.52 - svTime * 0.9) + cos(sp.y * 0.31 + svTime * 1.4) + cos((sp.x - sp.y) * 1.1 - svTime * 1.7) * 0.5;
normal = normalize(normal + (viewMatrix * vec4(w1 * 0.045, 0.0, w2 * 0.045, 0.0)).xyz);`);
    };
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 2400).rotateX(-Math.PI / 2), seaMat);
    sea.position.set(-180, -0.5, 1195);
    this.scene.add(sea);

    // invisible limits: the window edges and the water
    const W = this.win, BIG = 600;
    this.walls.push({ x0: W.x0 - BIG, z0: W.z0 - BIG, x1: W.x0, z1: 1 });           // west
    this.walls.push({ x0: W.x1, z0: W.z0 - BIG, x1: W.x1 + BIG, z1: 1 });           // east
    this.walls.push({ x0: W.x0 - BIG, z0: W.z0 - BIG, x1: W.x1 + BIG, z1: W.z0 });  // north
    this.walls.push({ x0: -BIG - 400, z0: 1, x1: -8, z1: 165 });                     // sea west of the pier
    this.walls.push({ x0: 8, z0: 1, x1: BIG, z1: 165 });                             // sea east of the pier
    this.walls.push({ x0: -BIG - 400, z0: 165, x1: -30, z1: 300 });
    this.walls.push({ x0: 30, z0: 165, x1: BIG, z1: 300 });
    this.walls.push({ x0: -60, z0: 205, x1: 60, z1: 300 });
  }

  _paint() {
    const parts = [];
    for (const p of this.data.paint) parts.push(quad(p[1], -p[4], p[3], -p[2], 0.012, p[0] === 'y' ? 'Paint_Yellow' : 'Paint_White'));
    const mesh = new THREE.Mesh(merge(parts), surfaceMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
  }

  _farBoxes() {
    const far = this.data.far;
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (sh) => {                              // paint a simple window grid on the plain far boxes
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFarW;\nvarying vec3 vFarN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\nvFarN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFarW;\nvarying vec3 vFarN;')
        .replace('#include <color_fragment>', `#include <color_fragment>
if (abs(vFarN.y) < 0.5 && vFarW.y > 4.5) {
  float u = abs(vFarN.x) > 0.5 ? vFarW.z : vFarW.x;
  float fx = fract(u / 3.4), fy = fract(vFarW.y / 3.3);
  if (fx > 0.22 && fx < 0.78 && fy > 0.3 && fy < 0.8) diffuseColor.rgb *= vec3(0.34, 0.42, 0.5);
}`);
    };
    const im = new THREE.InstancedMesh(g, m, far.length);
    const c = new THREE.Color();
    far.forEach((f, i) => {
      this._m.makeScale(f[2], f[4], f[3]).setPosition(f[0], this.pave, -f[1]);
      im.setMatrixAt(i, this._m);
      im.setColorAt(i, c.setRGB(f[5], f[6], f[7]));
    });
    im.frustumCulled = false;
    this.scene.add(im);
  }

  _barriers() {
    const W = this.data.window, parts = [];
    const line = (x0, z0, x1, z1) => {                          // a row of red / white road barriers
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.4));
      const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 0.92) / n;
        const ax = x0 + (x1 - x0) * t0, az = z0 + (z1 - z0) * t0, bx = x0 + (x1 - x0) * t1, bz = z0 + (z1 - z0) * t1;
        const nm = i % 2 ? 'Barrier_Red' : 'Barrier_White';
        if (horiz) parts.push(box(Math.min(ax, bx), 0, az - 0.3, Math.max(ax, bx), 0.9, az + 0.3, nm));
        else parts.push(box(ax - 0.3, 0, Math.min(az, bz), ax + 0.3, 0.9, Math.max(az, bz), nm));
      }
    };
    for (const r of this.data.roads) {
      const horizontal = r.x1 - r.x0 > r.y1 - r.y0;
      if (horizontal) {
        if (r.x0 < W.x0 && r.x1 > W.x0) line(W.x0 - 0.6, -r.y1, W.x0 - 0.6, -r.y0);
        if (r.x0 < W.x1 && r.x1 > W.x1) line(W.x1 + 0.6, -r.y1, W.x1 + 0.6, -r.y0);
      } else if (r.y0 < W.y1 && r.y1 > W.y1) line(r.x0, -W.y1 - 0.6, r.x1, -W.y1 - 0.6);
    }
    for (const x of [W.x0 - 0.6, W.x1 + 0.6]) {
      line(x, -112, x, -90);                                    // promenade
      for (let z = -88; z < 3; z += 3) {                        // beach fence
        parts.push(box(x - 0.09, -0.3, z - 0.09, x + 0.09, 1.25, z + 0.09, 'Wood_Walnut'));
        parts.push(box(x - 0.04, 0.55, z, x + 0.04, 0.67, z + 3, 'Wood_Oak'));
        parts.push(box(x - 0.04, 1.0, z, x + 0.04, 1.12, z + 3, 'Wood_Oak'));
      }
    }
    const mesh = new THREE.Mesh(merge(parts), this.surf);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
  }

  _graph() {
    // the traffic grid: four north-south roads x four east-west roads inside the window
    const xs = [[-365.6, 8], [-242.4, 12], [-119.2, 8], [0, 8]];
    const ys = [[214, 12], [313.6, 8], [409.1, 8], [508.7, 12]];
    xs.forEach(([x, hwV], i) => ys.forEach(([y, hwH], j) => {
      this.nodes.push({ id: i * 4 + j, i, j, x, z: -y, hwV, hwH, signal: hwV === 12 || hwH === 12, nb: [] });
    }));
    for (const n of this.nodes) {
      for (const m of this.nodes) if ((m.i === n.i && Math.abs(m.j - n.j) === 1) || (m.j === n.j && Math.abs(m.i - n.i) === 1)) n.nb.push(m);
    }
  }
  nearestNode(x, z) {
    let best = null, bd = 1e9;
    for (const n of this.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  /** next node on the shortest way from a to b */
  route(a, b) {
    if (a === b) return b;
    const prev = new Map([[b, null]]), q = [b];
    while (q.length) {
      const n = q.shift();
      if (n === a) break;
      for (const m of n.nb) if (!prev.has(m)) { prev.set(m, n); q.push(m); }
    }
    return prev.get(a) || b;
  }

  async _building(b, i) {
    const root = await this._glb(b.name);
    const { opaque, glass } = splitModel(root, (n) => (n === 'Glass_Window' ? 'Glass_Window#' + (i % 4) : n));
    const yaw = b.yaw * D2R;
    const place = (geom, mat, shadow) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(b.x, this.pave, -b.y);
      m.rotation.y = yaw;
      m.castShadow = shadow; m.receiveShadow = shadow;
      m.updateMatrix(); m.matrixAutoUpdate = false;
      this.scene.add(m);
    };
    if (opaque) place(opaque, this.surf, true);
    if (glass) place(glass, this.glass, false);
    const pad = 0.15;
    const bx = { x0: b.x - b.w / 2 + pad, x1: b.x + b.w / 2 - pad, z0: -b.y - b.d / 2 + pad, z1: -b.y + b.d / 2 - pad };
    this.addBox(bx);
    // the pavement in front of the entrance (the building front is local -Y)
    const dx = (b.doors[0][0] + b.doors[1][0]) / 2, dy = b.doors[0][1] - 2.6;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    this.buildings.push({ ...bx, name: b.name, x: b.x, z: -b.y, h: b.h, kind: b.kind, inner: b.inner,
      door: { x: b.x + dx * ca - dy * sa, z: -(b.y + dx * sa + dy * ca) } });
  }

  async _doors() {
    const root = await this._glb('PROP_Door_Entrance_01');
    const { opaque } = splitModel(root);
    const all = [];
    for (const b of this.data.buildings) for (const d of b.doors) all.push([b, d]);
    const im = new THREE.InstancedMesh(opaque, this.surf, all.length);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    all.forEach(([b, d], i) => {
      const yaw = b.yaw * D2R, ca = Math.cos(yaw), sa = Math.sin(yaw);
      p.set(b.x + d[0] * ca - d[1] * sa, this.pave + d[2], -(b.y + d[0] * sa + d[1] * ca));
      q.setFromAxisAngle(up, yaw + d[3] * D2R);
      im.setMatrixAt(i, this._m.compose(p, q, s));
    });
    im.frustumCulled = false;
    this.scene.add(im);
  }

  async _special(s) {
    const root = await this._glb(s.name);
    const { opaque, glass } = splitModel(root);
    for (const [g, mat] of [[opaque, this.surf], [glass, this.glass]]) {
      if (!g) continue;
      const m = new THREE.Mesh(g, mat);
      m.position.set(s.x, 0, -s.y);
      m.castShadow = m.receiveShadow = mat === this.surf;
      m.updateMatrix(); m.matrixAutoUpdate = false;
      this.scene.add(m);
    }
  }

  async _propKind(kind) {
    const list = this.data.props.filter((p) => p[0] === kind);
    const rule = PROP_RULES[kind] || { r: 0.3, solid: false };
    const root = await this._glb(kind);
    const groups = kind === 'ENV_TrafficLight_01'
      ? [['NS', list.filter((p) => Math.abs(p[3]) === 90)], ['EW', list.filter((p) => Math.abs(p[3]) !== 90)]]
      : [[null, list]];
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
    for (const [grp, items] of groups) {
      if (!items.length) continue;
      const { opaque, glass } = splitModel(root, grp ? (n) => (/^Signal_(Red|Amber|Green)$/.test(n) ? `${n}_${grp}` : n) : null);
      const im = new THREE.InstancedMesh(opaque, this.surf, items.length);
      const ig = glass ? new THREE.InstancedMesh(glass, this.glass, items.length) : null;
      im.castShadow = true; im.receiveShadow = true;
      im.frustumCulled = false;
      if (ig) ig.frustumCulled = false;
      items.forEach((p, i) => {
        const y = p[4] === 1 ? this.pave : 0;
        pos.set(p[1], y, -p[2]);
        q.setFromAxisAngle(up, p[3] * D2R);
        this._m.compose(pos, q, s);
        im.setMatrixAt(i, this._m);
        if (ig) ig.setMatrixAt(i, this._m);
        const inPlay = p[1] > this.win.x0 - 2 && p[1] < this.win.x1 + 2;
        let c = null;
        if (inPlay && (rule.solid || rule.knock)) {
          c = { x: p[1], z: -p[2], y, r: rule.r, yaw: p[3] * D2R, solid: !!rule.solid, knock: rule.knock || 0, kind, alive: true, im, ig, index: i };
          this.props.push(c);
          this.addCircle(c);
        }
        if (kind === 'ENV_StreetLight_01') {                    // lamp head hangs 3 m out over the road (local -Y)
          const a = p[3] * D2R;
          this.lamps.push({ x: p[1] + 3.0 * Math.sin(a), z: -p[2] + 3.0 * Math.cos(a), prop: c });
        } else if (kind === 'ENV_StreetLight_02') this.lamps.push({ x: p[1], z: -p[2], prop: c });
      });
      this.scene.add(im);
      if (ig) this.scene.add(ig);
    }
  }

  _lampPools() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const cx = cv.getContext('2d');
    const gr = cx.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.35, 'rgba(255,190,110,0.45)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
    cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.poolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.poolMat, this.lamps.length);
    this.lamps.forEach((l, i) => {
      l.index = i;
      this._m.makeScale(17, 1, 17).setPosition(l.x, this.pave + 0.05, l.z);
      im.setMatrixAt(i, this._m);
    });
    im.frustumCulled = false;
    im.renderOrder = 2;
    im.visible = false;
    this.pools = im;
    this.scene.add(im);
  }

  // ------------------------------------------------------------------ run time
  /** a car flattened this prop: tip it over away from the hit */
  knock(c, dx, dz) {
    if (!c.alive) return;
    c.alive = false;
    const d = Math.hypot(dx, dz) || 1;
    this.falling.push({ c, t: 0, ax: dz / d, az: -dx / d });        // tip axis is perpendicular to the push
    for (const l of this.lamps) if (l.prop === c && this.pools) {   // its light goes out
      this._m.makeScale(0, 0, 0); this.pools.setMatrixAt(l.index, this._m); this.pools.instanceMatrix.needsUpdate = true;
    }
  }

  update(dt, time, night) {
    this.seaUniform.value = time;
    // props tipping over
    if (this.falling.length) {
      const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      for (const f of this.falling) {
        f.t = Math.min(1, f.t + dt * 2.6);
        const e = 1 - (1 - f.t) * (1 - f.t);
        q.setFromAxisAngle(up, f.c.yaw);
        q2.setFromAxisAngle(ax.set(f.ax, 0, f.az), -e * 1.5);
        q2.multiply(q);
        p.set(f.c.x, f.c.y + 0.05 * e, f.c.z);
        this._m.compose(p, q2, s);
        f.c.im.setMatrixAt(f.c.index, this._m); f.c.im.instanceMatrix.needsUpdate = true;
        if (f.c.ig) { f.c.ig.setMatrixAt(f.c.index, this._m); f.c.ig.instanceMatrix.needsUpdate = true; }
      }
      this.falling = this.falling.filter((f) => f.t < 1);
    }
    // traffic signals: 30 s cycle shared by the whole grid
    const ph = time % 30;
    const st = (g0) => { const t = (ph - g0 + 30) % 30; return t < 12 ? 'g' : t < 14.5 ? 'a' : 'r'; };
    const ns = st(0), ew = st(15);
    if (ns !== this.signal.NS || ew !== this.signal.EW || !this._sigInit) {
      this._sigInit = true;
      this.signal.NS = ns; this.signal.EW = ew;
      for (const [g, s] of [['NS', ns], ['EW', ew]]) {
        setSurface(`Signal_Red_${g}`, s === 'r' ? { color: [1, 0.04, 0.02], glow: 4 } : { color: [0.12, 0.01, 0.01], glow: 0 });
        setSurface(`Signal_Amber_${g}`, s === 'a' ? { color: [1, 0.5, 0.02], glow: 4 } : { color: [0.12, 0.06, 0.01], glow: 0 });
        setSurface(`Signal_Green_${g}`, s === 'g' ? { color: [0.05, 1, 0.35], glow: 4 } : { color: [0.01, 0.1, 0.04], glow: 0 });
      }
    }
    // night: lamps, light pools, lit windows
    if (this._night === undefined || Math.abs(night - this._night) > 0.02) {
      this._night = night;
      setSurface('Lamp_Glass', { glow: 0.5 + night * 5 });
      const lit = [[1.0, 0.72, 0.4, 0.42], [0.3, 0.37, 0.42, 0], [0.7, 0.82, 1.0, 0.2], [0.3, 0.37, 0.42, 0]];
      lit.forEach((l, i) => setSurface('Glass_Window#' + i, {
        color: [0.3 + (l[0] - 0.3) * night, 0.37 + (l[1] - 0.37) * night, 0.42 + (l[2] - 0.42) * night], glow: l[3] * night,
        metal: 1 - 0.7 * night * (l[3] > 0 ? 1 : 0) }));
      if (this.pools) { this.pools.visible = night > 0.03; this.poolMat.opacity = night * 0.8; }
    }
  }
}
