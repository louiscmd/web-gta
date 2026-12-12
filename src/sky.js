// San Ventura Mini - sky, sun, fog and the day / night cycle.
import * as THREE from 'three';

const mix = (a, b, t) => a + (b - a) * t;
const sat = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hours = 14.5;
    this.night = 0;
    this.u = {
      top: { value: new THREE.Color() }, hor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, stars: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; uniform float stars; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 c = mix(hor, top, pow(h, 0.45));
          c = mix(c, hor * 0.55, smoothstep(0.0, -0.25, d.y));
          float s = max(dot(d, sunDir), 0.0);
          c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.12);
          vec3 g = floor(d * 190.0);
          c += vec3(step(0.9975, hash(g))) * stars * h * 1.6;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
    this.dome.scale.setScalar(4200);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const R = 115;
    Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 700 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target);
    scene.fog = new THREE.Fog(0xffffff, 220, 1500);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(this.dome.geometry, mat);
    this.envDome.scale.setScalar(50);
    this.envScene.add(this.envDome);
    this._envAt = -99;
    this.apply();
  }

  apply() {
    const t = this.hours;
    const th = ((t - 6) / 12) * Math.PI;                         // 0 sunrise (east) .. pi sunset (west)
    const elev = Math.sin(th);
    const day = smooth(-0.12, 0.22, elev);
    const dusk = sat(1 - Math.abs(elev - 0.05) / 0.32);
    this.night = 1 - smooth(-0.14, 0.12, elev);
    const dir = new THREE.Vector3(Math.cos(th), 0, 0).add(new THREE.Vector3(0, 0.82, 0.5).multiplyScalar(Math.sin(th))).normalize();
    const moon = new THREE.Vector3(-0.45, 0.75, -0.35).normalize();
    const lightDir = elev > -0.06 ? dir.clone().setY(Math.max(dir.y, 0.09)).normalize() : moon;

    const top = lerp3(lerp3([0.02, 0.032, 0.085], [0.16, 0.36, 0.78], day), [0.2, 0.22, 0.45], dusk * 0.6);
    const hor = lerp3(lerp3([0.07, 0.09, 0.17], [0.6, 0.74, 0.9], day), [1.0, 0.5, 0.26], dusk * 0.8);
    const sunCol = lerp3([1.0, 0.96, 0.88], [1.0, 0.5, 0.2], dusk);
    this.u.top.value.setRGB(...top);
    this.u.hor.value.setRGB(...hor);
    this.u.sunDir.value.copy(elev > -0.06 ? dir : moon);
    this.u.sunCol.value.setRGB(...(elev > -0.06 ? sunCol.map((c) => c * (0.25 + day)) : [0.5, 0.56, 0.7]));
    this.u.stars.value = this.night;

    this.sun.color.setRGB(...(elev > -0.06 ? sunCol : [0.55, 0.65, 1.0]));
    this.sun.intensity = elev > -0.06 ? 0.25 + 3.1 * day : 0.75;
    this.lightDir = lightDir;
    this.hemi.color.setRGB(...lerp3([0.34, 0.42, 0.72], [0.75, 0.85, 1.0], day));
    this.hemi.groundColor.setRGB(...lerp3([0.16, 0.15, 0.17], [0.42, 0.38, 0.33], day));
    this.hemi.intensity = mix(1.0, 1.15, day);
    this.renderer.toneMappingExposure = mix(1.35, 0.92, day);
    this.scene.fog.color.setRGB(...lerp3(hor, top, 0.12));
    this.scene.environmentIntensity = mix(0.45, 0.85, day);

    if (Math.abs(t - this._envAt) > 0.25) {                      // refresh the reflections now and then
      this._envAt = t;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0, 1, 100);
      this.scene.environment = this.env.texture;
      if (old) old.dispose();
    }
  }

  /** dt in seconds; one game hour lasts `secPerHour` real seconds */
  update(dt, focus, secPerHour = 60) {
    this.hours = (this.hours + dt / secPerHour) % 24;
    this.apply();
    this.dome.position.copy(focus);
    // keep the shadow box around the player, snapped so the shadow edges do not swim
    const snap = 230 / 4096 * 4;
    const fx = Math.round(focus.x / snap) * snap, fz = Math.round(focus.z / snap) * snap;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx, 0, fz).addScaledVector(this.lightDir, 320);
  }
}
