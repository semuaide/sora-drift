import * as THREE from "three";

// Time-of-day palettes: dawn apricot -> golden -> rose-lavender twilight -> starry indigo
export interface Palette {
  zenith: THREE.Color; mid: THREE.Color; horizon: THREE.Color; glow: THREE.Color;
  sun: THREE.Color; cloudLit: THREE.Color; cloudShadow: THREE.Color; sea: THREE.Color;
  fog: THREE.Color; sunEl: number; stars: number; light: THREE.Color; ambient: THREE.Color;
}
const c = (h: string) => new THREE.Color(h);
const KEYS: Palette[] = [
  { zenith: c("#6f86c9"), mid: c("#c9a3c4"), horizon: c("#ffc9a3"), glow: c("#ffd9b0"), sun: c("#fff1d6"), cloudLit: c("#ffe0c6"), cloudShadow: c("#a98ab4"), sea: c("#f3cfc6"), fog: c("#f6cdb6"), sunEl: 0.05, stars: 0.15, light: c("#ffd9bd"), ambient: c("#c9b3d6") },
  { zenith: c("#3f74bd"), mid: c("#9fb0dc"), horizon: c("#ffdca0"), glow: c("#ffd27a"), sun: c("#fff6dc"), cloudLit: c("#fff0d6"), cloudShadow: c("#a891c4"), sea: c("#f2d8be"), fog: c("#f8dcb8"), sunEl: 0.2, stars: 0, light: c("#fff0d2"), ambient: c("#cfd6ee") },
  { zenith: c("#5b6fb8"), mid: c("#c08fb4"), horizon: c("#ffb38a"), glow: c("#ff9a62"), sun: c("#ffe0b0"), cloudLit: c("#ffd6b4"), cloudShadow: c("#9d7fae"), sea: c("#f2c3ad"), fog: c("#f4b998"), sunEl: 0.1, stars: 0, light: c("#ffcfaa"), ambient: c("#c7a9cf") },
  { zenith: c("#2c2f6e"), mid: c("#7a5a9c"), horizon: c("#e58aa0"), glow: c("#f28a86"), sun: c("#ffc4a8"), cloudLit: c("#e7a8b8"), cloudShadow: c("#5f4f8c"), sea: c("#c99ab4"), fog: c("#d996ad"), sunEl: 0.03, stars: 0.45, light: c("#f3b0b4"), ambient: c("#8f86c4") },
  { zenith: c("#0c1238"), mid: c("#232a62"), horizon: c("#5a4f8e"), glow: c("#8a6aa8"), sun: c("#e8e4ff"), cloudLit: c("#8f8cc4"), cloudShadow: c("#2a2c5c"), sea: c("#5d5a96"), fog: c("#4a4780"), sunEl: -0.02, stars: 1, light: c("#a9aee6"), ambient: c("#5a5f9e") },
];

export function paletteAt(p: number, out: Palette): Palette {
  const t = Math.max(0, Math.min(0.9999, p)) * (KEYS.length - 1);
  const i = Math.floor(t), f = t - i;
  const a = KEYS[i], b = KEYS[i + 1];
  (Object.keys(a) as (keyof Palette)[]).forEach((k) => {
    const va = a[k], vb = b[k];
    if (va instanceof THREE.Color) (out[k] as THREE.Color).copy(va).lerp(vb as THREE.Color, f);
    else (out[k] as number) = (va as number) + ((vb as number) - (va as number)) * f;
  });
  return out;
}
export function newPalette(): Palette {
  const o = {} as Record<string, unknown>;
  (Object.keys(KEYS[0]) as (keyof Palette)[]).forEach((k) => { const v = KEYS[0][k]; o[k] = v instanceof THREE.Color ? v.clone() : v; });
  return o as unknown as Palette;
}

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // push to far plane
}`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uMid, uHorizon, uGlow, uSunCol, uSunDir;
uniform float uStars, uTime;
float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float t = clamp(h, 0.0, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, t));
  col = mix(col, uZenith, smoothstep(0.22, 0.85, t));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  // horizon glow around the sun azimuth
  vec2 dh = normalize(d.xz + 1e-5), sh = normalize(uSunDir.xz + 1e-5);
  float az = max(dot(dh, sh), 0.0);
  col = mix(col, uGlow, pow(az, 3.0) * (1.0 - smoothstep(0.0, 0.42, t)) * 0.75 * smoothstep(-0.25, 0.02, h));
  // below horizon: soft haze
  col = mix(col, uHorizon * 0.96, smoothstep(0.0, -0.25, h));
  // high wispy cirrus
  if (h > 0.02) {
    vec2 uv = d.xz / (h + 0.18);
    float n = noise(vec3(uv * 1.6 + vec2(uTime * 0.004, 0.0), 1.7)) * 0.6 + noise(vec3(uv * 3.7, 4.1)) * 0.4;
    float streak = smoothstep(0.52, 0.78, n) * smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.45, 0.9, h));
    col = mix(col, mix(uGlow, vec3(1.0), 0.35), streak * 0.38);
  }
  // stars
  if (uStars > 0.001 && h > -0.05) {
    vec3 sp = d * 140.0;
    vec3 cell = floor(sp);
    float r = hash(cell);
    vec3 fp = fract(sp) - 0.5;
    float star = step(0.985, r) * smoothstep(0.32, 0.0, length(fp));
    float tw = 0.7 + 0.3 * sin(uTime * 2.0 + r * 60.0);
    col += vec3(star * tw) * uStars * smoothstep(-0.02, 0.25, h) * (1.0 - sd * 0.5);
  }
  // sun disc + halo
  col += uSunCol * pow(sd, 900.0) * 3.0;
  col += uSunCol * pow(sd, 48.0) * 0.55;
  col += uGlow * pow(sd, 6.0) * 0.22;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  sunDir = new THREE.Vector3(0.25, 0.2, -1).normalize();
  constructor() {
    this.uniforms = {
      uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uSunDir: { value: this.sunDir },
      uStars: { value: 0 }, uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat);
    this.mesh.scale.setScalar(3000);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }
  apply(p: Palette, time: number, camPos: THREE.Vector3) {
    const u = this.uniforms;
    (u.uZenith.value as THREE.Color).copy(p.zenith); (u.uMid.value as THREE.Color).copy(p.mid);
    (u.uHorizon.value as THREE.Color).copy(p.horizon); (u.uGlow.value as THREE.Color).copy(p.glow);
    (u.uSunCol.value as THREE.Color).copy(p.sun);
    u.uStars.value = p.stars; u.uTime.value = time;
    this.sunDir.set(0.22, Math.max(-0.03, p.sunEl) + 0.02, -1).normalize();
    this.mesh.position.copy(camPos);
  }
}
