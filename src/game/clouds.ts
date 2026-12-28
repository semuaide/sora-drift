import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { fbm3, mulberry32 } from "./noise";
import type { Palette } from "./sky";

// Sculpted cumulus: clusters of noise-displaced, flat-bottomed lobes merged into one geometry.
export function cumulusGeometry(seed: number, lobes = 7, detail = 3, spread = 1) {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const n = lobes;
  for (let i = 0; i < n; i++) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const t = n === 1 ? 0.5 : i / (n - 1);
    const ang = rnd() * Math.PI * 2;
    const rad = i === 0 ? 0 : (0.45 + rnd() * 0.75) * spread;
    const cx = Math.cos(ang) * rad * 1.35, cz = Math.sin(ang) * rad * 0.8;
    const central = i === 0 ? 1 : 1 - Math.min(0.55, rad * 0.35);
    const r = (0.55 + rnd() * 0.45) * central * (i === 0 ? 1.25 : 1);
    const cy = (i === 0 ? 0.35 : rnd() * 0.45 - 0.05) + (1 - Math.abs(t - 0.5)) * 0.1;
    const off = rnd() * 50;
    for (let k = 0; k < pos.count; k++) {
      let x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      const d = fbm3(x * 1.3 + off, y * 1.3 + off, z * 1.3 + off, 3) - 0.5;
      const d2 = fbm3(x * 3.1 + off, y * 3.1, z * 3.1 - off, 2) - 0.5;
      const s = 1 + d * 0.42 + d2 * 0.14;
      x *= s; y *= s; z *= s;
      if (y < -0.25) y = -0.25 + (y + 0.25) * 0.25; // flat cumulus base
      pos.setXYZ(k, x * r * 1.15 + cx, y * r * 0.95 + cy, z * r + cz);
    }
    g.deleteAttribute("normal"); g.deleteAttribute("uv");
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const merged = mergeVertices(mergeGeos(parts), 1e-3);
  merged.computeVertexNormals();
  return merged;
}

function mergeGeos(list: THREE.BufferGeometry[]) {
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const arr = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) { const p = g.attributes.position as THREE.BufferAttribute; arr.set(p.array as Float32Array, o); o += p.array.length; }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  return out;
}

const CLOUD_VERT = /* glsl */`
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying float vFogDepth;
void main() {
  vec4 lp = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    lp = instanceMatrix * lp;
    n = mat3(instanceMatrix) * n;
  #endif
  vL = position;
  vec4 wp = modelMatrix * lp;
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const CLOUD_FRAG = /* glsl */`
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying float vFogDepth;
uniform vec3 uSunDir, uLit, uShadow, uGlow, uFog;
uniform float uFogNear, uFogFar, uAlpha, uTime, uSilver;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 L = normalize(uSunDir);
  float ndl = dot(N, L);
  float wrap = smoothstep(-0.7, 0.6, ndl); wrap = pow(wrap, 1.25);
  float h = smoothstep(-0.6, 1.1, vL.y);
  vec3 col = mix(uShadow, uLit, wrap);
  col = mix(col * 0.92, col, h);
  // warm light bleeding through thin edges (subsurface feel)
  float back = pow(max(dot(V, -L), 0.0), 3.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  col += uGlow * back * fres * 0.55;
  col += uGlow * pow(max(ndl, 0.0), 6.0) * 0.08;
  // silver lining
  col = mix(col, uLit * 1.06 + uGlow * 0.1, fres * uSilver * (0.35 + 0.65 * max(ndl, 0.0)));
  // underside tint from sky bounce
  col = mix(col, uShadow * 1.05, smoothstep(0.2, -0.8, N.y) * 0.35);
  float f = smoothstep(uFogNear, uFogFar, vFogDepth);
  col = mix(col, uFog, f);
  gl_FragColor = vec4(col, uAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function cloudMaterial(alpha = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 0.2, -1) },
      uLit: { value: new THREE.Color("#fff3df") },
      uShadow: { value: new THREE.Color("#b9a6c8") },
      uGlow: { value: new THREE.Color("#ffd27a") },
      uFog: { value: new THREE.Color("#f8dcb8") },
      uFogNear: { value: 260 }, uFogFar: { value: 1500 },
      uAlpha: { value: alpha }, uTime: { value: 0 }, uSilver: { value: 0.5 },
    },
    vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
    transparent: alpha < 1, depthWrite: alpha >= 1,
  });
}

export function applyCloudPalette(m: THREE.ShaderMaterial, p: Palette, sunDir: THREE.Vector3, time: number) {
  const u = m.uniforms;
  (u.uLit.value as THREE.Color).copy(p.cloudLit);
  (u.uShadow.value as THREE.Color).copy(p.cloudShadow);
  (u.uGlow.value as THREE.Color).copy(p.glow);
  (u.uFog.value as THREE.Color).copy(p.fog);
  (u.uSunDir.value as THREE.Vector3).copy(sunDir);
  u.uTime.value = time;
}

// ---------------- Cloud sea surface ----------------
const SEA_VERT = /* glsl */`
varying vec3 vW; varying float vH; varying float vFogDepth; varying vec3 vN;
uniform float uTime;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.07 + 11.3; a *= 0.5; } return s; }
void main() {
  vec3 pos = position;
  vec4 wp0 = modelMatrix * vec4(pos, 1.0);
  vec2 q = wp0.xz * 0.012 + vec2(uTime * 0.004, 0.0);
  float hgt = fbm(q) * 9.0 + fbm(q * 3.1) * 2.5;
  vH = hgt;
  // approximate normal from height derivatives
  float e = 1.5;
  float hx = fbm(q + vec2(e * 0.012, 0.0)) * 9.0 - fbm(q - vec2(e * 0.012, 0.0)) * 9.0;
  float hz = fbm(q + vec2(0.0, e * 0.012)) * 9.0 - fbm(q - vec2(0.0, e * 0.012)) * 9.0;
  vN = normalize(vec3(-hx / (2.0 * e), 1.0, -hz / (2.0 * e)));
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vW = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const SEA_FRAG = /* glsl */`
precision highp float;
varying vec3 vW; varying float vH; varying float vFogDepth; varying vec3 vN;
uniform vec3 uSunDir, uLit, uShadow, uSea, uFog, uGlow;
uniform float uFogNear, uFogFar;
void main() {
  vec3 N = normalize(vN);
  float ndl = dot(N, normalize(uSunDir)) * 0.5 + 0.5;
  float top = smoothstep(2.0, 10.5, vH);
  vec3 col = mix(uShadow, uLit, 0.35 + top * 0.65);
  col = mix(uSea, col, 0.75);
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += uGlow * fres * 0.15;
  float f = smoothstep(uFogNear, uFogFar, vFogDepth);
  col = mix(col, uFog, f);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function cloudSea() {
  const g = new THREE.PlaneGeometry(6000, 6000, 180, 180);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 0.2, -1) },
      uLit: { value: new THREE.Color() }, uShadow: { value: new THREE.Color() }, uSea: { value: new THREE.Color() },
      uFog: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
      uFogNear: { value: 300 }, uFogFar: { value: 1700 },
    },
    vertexShader: SEA_VERT, fragmentShader: SEA_FRAG,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return { mesh, mat: m };
}
export function applySeaPalette(m: THREE.ShaderMaterial, p: Palette, sunDir: THREE.Vector3, time: number) {
  const u = m.uniforms;
  (u.uLit.value as THREE.Color).copy(p.cloudLit);
  (u.uShadow.value as THREE.Color).copy(p.cloudShadow);
  (u.uSea.value as THREE.Color).copy(p.sea);
  (u.uFog.value as THREE.Color).copy(p.fog);
  (u.uGlow.value as THREE.Color).copy(p.glow);
  (u.uSunDir.value as THREE.Vector3).copy(sunDir);
  u.uTime.value = time;
}
