// San Ventura Mini - surface materials.
// The Metropolis meshes carry no UVs and no normals: every face is shaded flat and textured by world
// position (triplanar), the same idea as M_SV_Triplanar in the Unreal project. One shader draws every
// surface; a tiny palette texture holds colour / texture layer / roughness / metalness / glow per
// material slot, so a whole building is a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TEX_NAMES = ['Brick_Red', 'Limestone', 'Concrete', 'StoneTrim', 'Granite_Dark', 'Roof_Gravel', 'Asphalt',
  'Pavement', 'Plaster', 'Grass', 'Sand', 'Wood_Grain', 'Wood_Floor', 'Tile'];

const T = (tex, tileCm, tint, rough = 0.9) => ({ tex, tile: tileCm / 100, color: tint, rough, metal: 0, glow: 0 });
const F = (color, rough, metal = 0, glow = 0) => ({ tex: null, tile: 1, color, rough, metal, glow });

// slot name (without MAT_SV_ / _01) -> surface; values ported from metropolis/unreal/sv_materials.py
export const SURFACES = {
  Brick_Red: T('Brick_Red', 180, [1, 1, 1]),
  Limestone: T('Limestone', 240, [1, 1, 1]),
  Concrete: T('Concrete', 300, [1, 1, 1]),
  Brick_Tan: T('Brick_Red', 180, [1.75, 1.9, 1.7]),
  Brick_Dark: T('Brick_Red', 180, [0.5, 0.55, 0.62]),
  Brick_Ochre: T('Brick_Red', 180, [1.6, 1.45, 0.95]),
  Limestone_Warm: T('Limestone', 240, [1.05, 0.88, 0.68]),
  Limestone_Grey: T('Limestone', 240, [0.72, 0.76, 0.82]),
  Concrete_Light: T('Concrete', 300, [1.45, 1.43, 1.38]),
  Stone_Trim: T('StoneTrim', 240, [1.05, 1.04, 1.0]),
  Granite_Dark: T('Granite_Dark', 100, [1, 1, 1], 0.5),
  Roof_Gravel: T('Roof_Gravel', 200, [1, 1, 1]),
  Asphalt: T('Asphalt', 400, [1, 1, 1], 0.85),
  Asphalt_Worn: T('Asphalt', 400, [1.7, 1.7, 1.7], 0.9),
  Pavement: T('Pavement', 240, [0.72, 0.72, 0.72]),
  Kerb: T('Concrete', 300, [1.25, 1.24, 1.2]),
  Concrete_Ground: T('Concrete', 400, [0.95, 0.94, 0.92]),
  Stucco_White: T('Plaster', 240, [1.05, 1.03, 0.97]),
  Stucco_Pink: T('Plaster', 240, [1.05, 0.7, 0.64]),
  Stucco_Aqua: T('Plaster', 240, [0.56, 0.92, 0.9]),
  Stucco_Yellow: T('Plaster', 240, [1.1, 0.94, 0.54]),
  Plaster: T('Plaster', 240, [1, 1, 1]),
  Wood_Floor: T('Wood_Floor', 240, [1, 1, 1], 0.7),
  Tile: T('Tile', 240, [1, 1, 1], 0.5),
  Grass: T('Grass', 230, [0.075, 0.115, 0.045]),
  Grass_Park: T('Grass', 230, [0.06, 0.11, 0.04]),
  Grass_Dry: T('Grass', 260, [0.17, 0.14, 0.075]),
  Sand: T('Sand', 360, [1, 1, 1]),
  Wood_Oak: T('Wood_Grain', 100, [0.95, 0.62, 0.34], 0.6),
  Wood_Walnut: T('Wood_Grain', 100, [0.34, 0.19, 0.1], 0.6),
  Wood_Weathered: T('Wood_Floor', 300, [0.62, 0.52, 0.42], 0.9),
  Glass_Window: F([0.3, 0.37, 0.42], 0.08, 1.0),
  Glass_Blue: F([0.1, 0.2, 0.34], 0.07, 1.0),
  Glass_Green: F([0.1, 0.26, 0.22], 0.07, 1.0),
  Glass_Bronze: F([0.3, 0.2, 0.1], 0.08, 1.0),
  Glass_Black: F([0.03, 0.04, 0.05], 0.06, 1.0),
  Glass_Silver: F([0.48, 0.53, 0.58], 0.07, 1.0),
  Frame_Dark: F([0.035, 0.035, 0.035], 0.45, 0.3),
  CastIron_Cream: F([0.62, 0.58, 0.47], 0.55, 0.2),
  CastIron_Green: F([0.16, 0.25, 0.21], 0.55, 0.2),
  CastIron_Red: F([0.3, 0.09, 0.07], 0.55, 0.2),
  Blind: F([0.62, 0.59, 0.52], 0.9),
  Curtain: F([0.33, 0.22, 0.16], 0.95),
  Metal_Painted: F([0.3, 0.32, 0.33], 0.45, 0.7),
  Iron_Black: F([0.02, 0.02, 0.023], 0.5, 0.85),
  Awning_Green: F([0.035, 0.14, 0.075], 0.85),
  Awning_Red: F([0.2, 0.03, 0.028], 0.85),
  Signband: F([0.05, 0.05, 0.055], 0.55),
  Sign_Cream: F([0.62, 0.55, 0.38], 0.55),
  Sign_Blue: F([0.035, 0.07, 0.15], 0.45),
  Sign_Red: F([0.22, 0.035, 0.03], 0.45),
  Door_Bronze: F([0.14, 0.095, 0.05], 0.35, 0.85),
  Lamp_Glass: F([1.0, 0.85, 0.55], 0.3, 0, 0.6),
  Paint_White: F([0.62, 0.62, 0.6], 0.6),
  Paint_Yellow: F([0.62, 0.42, 0.03], 0.6),
  Leaf_Dark: F([0.03, 0.085, 0.025], 0.85),
  Leaf_Olive: F([0.085, 0.13, 0.035], 0.85),
  Leaf_Fresh: F([0.06, 0.15, 0.03], 0.85),
  Leaf_Green: F([0.06, 0.2, 0.05], 0.75),
  Leaf_Palm: F([0.055, 0.16, 0.04], 0.7),
  Bark: F([0.075, 0.055, 0.04], 0.95),
  Bark_Palm: F([0.2, 0.16, 0.11], 0.95),
  Signal_Red: F([0.25, 0.01, 0.01], 0.3, 0, 0),
  Signal_Amber: F([0.25, 0.12, 0.01], 0.3, 0, 0),
  Signal_Green: F([0.03, 0.22, 0.09], 0.3, 0, 0),
  Sign_Stop: F([0.45, 0.015, 0.015], 0.45),
  Sign_Green: F([0.015, 0.16, 0.07], 0.45),
  Sign_White: F([0.7, 0.7, 0.68], 0.45),
  Hydrant_Red: F([0.42, 0.03, 0.025], 0.5, 0.1),
  Mailbox_Blue: F([0.015, 0.05, 0.2], 0.45, 0.2),
  Steel_Galvanised: F([0.36, 0.38, 0.39], 0.5, 0.8),
  Steel_Brushed: F([0.55, 0.56, 0.57], 0.3, 1.0),
  Canvas_Blue: F([0.03, 0.16, 0.42], 0.9),
  Canvas_Red: F([0.5, 0.04, 0.03], 0.9),
  Canvas_White: F([0.72, 0.72, 0.68], 0.9),
  Canvas_Yellow: F([0.7, 0.52, 0.06], 0.9),
  Lacquer_White: F([0.8, 0.8, 0.78], 0.35),
  Terracotta: F([0.42, 0.18, 0.09], 0.8),
  Container_Red: F([0.42, 0.06, 0.04], 0.6, 0.3),
  Container_Blue: F([0.04, 0.14, 0.36], 0.6, 0.3),
  // extras made for this game
  Barrier_White: F([0.75, 0.75, 0.72], 0.7),
  Barrier_Red: F([0.55, 0.05, 0.04], 0.7),
  Fallback: F([0.4, 0.4, 0.4], 0.8),
};
// the two traffic-signal groups and four window groups get their own palette rows so they can change at run time
for (const g of ['NS', 'EW']) for (const c of ['Red', 'Amber', 'Green']) SURFACES[`Signal_${c}_${g}`] = { ...SURFACES['Signal_' + c] };
for (let i = 0; i < 4; i++) SURFACES['Glass_Window#' + i] = { ...SURFACES.Glass_Window };

const NAMES = Object.keys(SURFACES);
const INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const PAL_W = 128;
const palData = new Float32Array(PAL_W * 2 * 4);
let palTex = null;
let texArray = null;

function writePalette(i) {
  const s = SURFACES[NAMES[i]];
  palData.set([s.color[0], s.color[1], s.color[2], s.tex ? TEX_NAMES.indexOf(s.tex) : -1], i * 4);
  palData.set([s.tile, s.rough, s.metal, s.glow], (PAL_W + i) * 4);
}

export function cleanName(raw) {
  return String(raw || '').replace(/\.\d+$/, '').replace(/^MAT_SV_/, '').replace(/_\d\d$/, '');
}
export function matIndex(name) {
  return name in INDEX ? INDEX[name] : INDEX.Fallback;
}
/** change a slot at run time (signals, lamps, lit windows) */
export function setSurface(name, patch) {
  Object.assign(SURFACES[name], patch);
  writePalette(INDEX[name]);
  if (palTex) palTex.needsUpdate = true;
}

export async function initMaterials(renderer) {
  NAMES.forEach((_, i) => writePalette(i));
  palTex = new THREE.DataTexture(palData, PAL_W, 2, THREE.RGBAFormat, THREE.FloatType);
  palTex.minFilter = palTex.magFilter = THREE.NearestFilter;
  palTex.needsUpdate = true;

  const S = 512;
  const data = new Uint8Array(S * S * 4 * TEX_NAMES.length);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  await Promise.all(TEX_NAMES.map((n, i) => new Promise((res) => {
    const img = new Image();
    img.onload = () => { img._i = i; res(img); };
    img.onerror = () => res(null);
    img.src = `assets/tex/${n}.jpg`;
  }))).then((imgs) => {
    imgs.forEach((img, i) => {
      if (!img) { data.fill(128, i * S * S * 4, (i + 1) * S * S * 4); return; }
      cx.drawImage(img, 0, 0, S, S);
      data.set(cx.getImageData(0, 0, S, S).data, i * S * S * 4);
    });
  });
  texArray = new THREE.DataArrayTexture(data, S, S, TEX_NAMES.length);
  texArray.format = THREE.RGBAFormat;
  texArray.type = THREE.UnsignedByteType;
  texArray.colorSpace = THREE.SRGBColorSpace;
  texArray.wrapS = texArray.wrapT = THREE.RepeatWrapping;
  texArray.minFilter = THREE.LinearMipmapLinearFilter;
  texArray.magFilter = THREE.LinearFilter;
  texArray.generateMipmaps = true;
  texArray.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  texArray.needsUpdate = true;
}

/** the one material every static surface uses */
export function surfaceMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({ flatShading: true, envMapIntensity: 1.0, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.svTex = { value: texArray };
    sh.uniforms.svPal = { value: palTex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aMat;
uniform sampler2D svPal;
varying vec3 vSvWorld;
varying vec4 vSvA;
varying vec4 vSvB;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 svW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
svW = instanceMatrix * svW;
#endif
vSvWorld = (modelMatrix * svW).xyz;
int svI = int(aMat + 0.5);
vSvA = texelFetch(svPal, ivec2(svI, 0), 0);
vSvB = texelFetch(svPal, ivec2(svI, 1), 0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray svTex;
varying vec3 vSvWorld;
varying vec4 vSvA;
varying vec4 vSvB;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= vSvA.rgb;
if (vSvA.a > -0.5) {
  vec3 svN = normalize(cross(dFdx(vSvWorld), dFdy(vSvWorld)));
  vec3 svWt = pow(abs(svN), vec3(8.0));
  svWt /= (svWt.x + svWt.y + svWt.z);
  float svS = 1.0 / vSvB.x;
  float svL = floor(vSvA.a + 0.5);
  vec3 svC = texture(svTex, vec3(vSvWorld.zy * svS, svL)).rgb * svWt.x
           + texture(svTex, vec3(vSvWorld.xz * svS, svL)).rgb * svWt.y
           + texture(svTex, vec3(vSvWorld.xy * svS, svL)).rgb * svWt.z;
  diffuseColor.rgb *= svC;
  // street grime: walls darken towards the pavement
  diffuseColor.rgb *= mix(1.0, mix(0.74, 1.0, smoothstep(0.1, 3.2, vSvWorld.y)), step(abs(svN.y), 0.5));
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSvB.y;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSvB.z;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vSvA.rgb * vSvB.w;');
  };
  return m;
}

export function glassMaterial() {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(0.32, 0.42, 0.46), roughness: 0.05, metalness: 0.9,
    transparent: true, opacity: 0.62, depthWrite: false, flatShading: true });
}

/** give a geometry the aMat attribute for one surface slot */
export function tag(geom, name) {
  const n = geom.attributes.position.count;
  const a = new Uint8Array(n).fill(matIndex(name));
  geom.setAttribute('aMat', new THREE.BufferAttribute(a, 1, false));
  for (const k of Object.keys(geom.attributes)) if (k !== 'position' && k !== 'aMat') geom.deleteAttribute(k);
  return geom;
}

export function merge(geoms) {
  if (!geoms.length) return null;
  const allIndexed = geoms.every((g) => g.index);
  const list = allIndexed ? geoms : geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(list, false);
  geoms.forEach((g) => g.dispose());
  return out;
}

/** axis-aligned box as a tagged geometry (three.js coordinates) */
export function box(x0, y0, z0, x1, y1, z1, name) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return tag(g, name);
}
/** flat quad facing up */
export function quad(x0, z0, x1, z1, y, name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return tag(g, name);
}

/**
 * Split a loaded GLB scene into one opaque geometry and one clear-glass geometry.
 * remap(name) may rename a slot (window groups, signal groups).
 */
export function splitModel(root, remap) {
  const opaque = [];
  const glass = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    let name = cleanName(o.material && o.material.name);
    if (remap) name = remap(name) || name;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    (name === 'Glass_Clear' ? glass : opaque).push(tag(g, name));
  });
  return { opaque: merge(opaque), glass: merge(glass) };
}
