import * as THREE from "three";
import { fbm3, mulberry32 } from "./noise";

export const MAT = {
  rock: new THREE.MeshStandardMaterial({ color: "#8d7f86", roughness: 0.95, flatShading: true }),
  rockDark: new THREE.MeshStandardMaterial({ color: "#6b5f6c", roughness: 0.95, flatShading: true }),
  moss: new THREE.MeshStandardMaterial({ color: "#7f9a5a", roughness: 0.9, flatShading: true }),
  mossLight: new THREE.MeshStandardMaterial({ color: "#9db56a", roughness: 0.9, flatShading: true }),
  stone: new THREE.MeshStandardMaterial({ color: "#cfc2b0", roughness: 0.85, flatShading: true }),
  stoneWarm: new THREE.MeshStandardMaterial({ color: "#dcc9ab", roughness: 0.85, flatShading: true }),
  wood: new THREE.MeshStandardMaterial({ color: "#8a5a3c", roughness: 0.8, flatShading: true }),
  roof: new THREE.MeshStandardMaterial({ color: "#b5563f", roughness: 0.8, flatShading: true }),
  sail: new THREE.MeshStandardMaterial({ color: "#f6ead6", roughness: 0.9, side: THREE.DoubleSide }),
  leaf: new THREE.MeshStandardMaterial({ color: "#6f8f4e", roughness: 0.9, flatShading: true }),
  trunk: new THREE.MeshStandardMaterial({ color: "#6b4a36", roughness: 0.9, flatShading: true }),
  storm: new THREE.MeshStandardMaterial({ color: "#3d3a55", roughness: 0.9, flatShading: true }),
  gold: new THREE.MeshStandardMaterial({ color: "#ffd27a", emissive: "#ffb347", emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.3 }),
};

function displaceRock(g: THREE.BufferGeometry, amp: number, freq: number, seed: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    const d = (fbm3(x * freq + seed, y * freq + seed, z * freq - seed, 3) - 0.5) * amp;
    p.setXYZ(i, x + (x / l) * d * l, y + (y / l) * d * l, z + (z / l) * d * l);
  }
  g.computeVertexNormals();
  return g;
}

/** Floating mossy sky-isle: rocky underside tapering down, mossy top */
export function skyIsle(seed: number, size = 10) {
  const rnd = mulberry32(seed);
  const grp = new THREE.Group();
  const under = new THREE.ConeGeometry(size, size * (1.6 + rnd() * 0.8), 9, 5);
  under.rotateX(Math.PI); under.translate(0, -size * 0.9, 0);
  displaceRock(under, 0.28, 0.12 / (size / 10), seed);
  grp.add(new THREE.Mesh(under, rnd() > 0.5 ? MAT.rock : MAT.rockDark));
  const top = new THREE.CylinderGeometry(size * 1.02, size * 0.96, size * 0.22, 12, 1);
  displaceRock(top, 0.08, 0.2, seed + 3);
  top.translate(0, size * 0.05, 0);
  grp.add(new THREE.Mesh(top, MAT.moss));
  const cap = new THREE.SphereGeometry(size * 0.98, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.16, 1); cap.translate(0, size * 0.14, 0);
  grp.add(new THREE.Mesh(cap, MAT.mossLight));
  // hanging roots / small rocks under
  for (let i = 0; i < 3; i++) {
    const r = new THREE.DodecahedronGeometry(size * (0.08 + rnd() * 0.1), 0);
    r.translate((rnd() - 0.5) * size, -size * (1.6 + rnd() * 0.8), (rnd() - 0.5) * size);
    grp.add(new THREE.Mesh(r, MAT.rockDark));
  }
  return grp;
}

export function tree(seed: number, s = 1) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.2 * s, 1.6 * s, 6), MAT.trunk);
  trunk.position.y = 0.8 * s; g.add(trunk);
  const layers = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < layers; i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry((1.1 - i * 0.25) * s, 1), i % 2 ? MAT.mossLight : MAT.leaf);
    c.position.y = (1.7 + i * 0.7) * s; c.scale.y = 0.8;
    g.add(c);
  }
  return g;
}

/** Ancient stone arch standing on its own small isle or spanning */
export function stoneArch(radius = 9, thick = 1.3) {
  const g = new THREE.Group();
  g.userData.arch = radius;
  const tor = new THREE.TorusGeometry(radius, thick, 7, 22, Math.PI);
  const m = new THREE.Mesh(tor, MAT.stoneWarm);
  g.add(m);
  for (const sx of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(thick * 1.05, thick * 1.3, radius * 0.9, 8), MAT.stone);
    col.position.set(sx * radius, -radius * 0.45, 0);
    g.add(col);
    const base = new THREE.Mesh(new THREE.BoxGeometry(thick * 3.2, thick * 0.9, thick * 3.2), MAT.stoneWarm);
    base.position.set(sx * radius, -radius * 0.9, 0);
    g.add(base);
  }
  // keystone
  const key = new THREE.Mesh(new THREE.BoxGeometry(thick * 1.8, thick * 2.2, thick * 2.4), MAT.stone);
  key.position.set(0, radius + thick * 0.2, 0);
  g.add(key);
  return g;
}

export function windmill(s = 1) {
  const g = new THREE.Group();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * s, 1.5 * s, 5 * s, 8), MAT.stone);
  tower.position.y = 2.5 * s; g.add(tower);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4 * s, 1.8 * s, 8), MAT.roof);
  roof.position.y = 5.8 * s; g.add(roof);
  const hub = new THREE.Group();
  hub.position.set(0, 4.6 * s, 1.25 * s);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 4.2 * s, 0.1 * s), MAT.wood);
    spar.position.y = 2.1 * s; arm.add(spar);
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.9 * s, 3.2 * s), MAT.sail);
    sail.position.set(0.5 * s, 2.3 * s, 0.02); arm.add(sail);
    hub.add(arm);
  }
  g.add(hub);
  g.userData.hub = hub;
  return g;
}

export function shrine(s = 1) {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.26 * s, 3.2 * s, 7), MAT.roof);
    p.position.set(sx * 1.3 * s, 1.6 * s, 0); g.add(p);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.8 * s, 0.3 * s, 0.6 * s), MAT.roof);
  top.position.y = 3.3 * s; g.add(top);
  const top2 = new THREE.Mesh(new THREE.BoxGeometry(3.0 * s, 0.24 * s, 0.5 * s), MAT.roof);
  top2.position.y = 2.7 * s; g.add(top2);
  return g;
}

/** Mist waterfall: translucent ribbon falling from an island edge, fading downward */
export function mistFall(width = 3, height = 26) {
  const g = new THREE.PlaneGeometry(width, height, 1, 12);
  g.translate(0, -height / 2, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color("#fff6ec") } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);} `,
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453);} 
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);} 
      void main(){
        float n = noise(vec2(vUv.x * 6.0, vUv.y * 3.0 + uTime * 0.9)) * 0.6 + noise(vec2(vUv.x * 14.0, vUv.y * 6.0 + uTime * 1.6)) * 0.4;
        float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
        float fade = smoothstep(0.0, 0.55, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        float a = edge * fade * (0.35 + 0.65 * n) * 0.75;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.userData.mat = m;
  return mesh;
}

/** Storm-rock pillar: dark jagged column */
export function stormPillar(seed: number, h = 40, r = 4) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(r * (0.6 + rnd() * 0.3), r * (0.9 + rnd() * 0.4), h, 7, 6);
  displaceRock(geo, 0.3, 0.15, seed);
  const m = new THREE.Mesh(geo, MAT.storm);
  g.add(m);
  const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.9, 0), MAT.storm);
  cap.position.y = h / 2; g.add(cap);
  return g;
}

// ---------------- Paper birds ----------------
export function paperBirdGeometry() {
  const g = new THREE.BufferGeometry();
  // two wings as triangles, slight fold
  const v = new Float32Array([
    0, 0, 0.35, 0, 0.05, -0.3, -1, 0.25, -0.15,
    0, 0, 0.35, 1, 0.25, -0.15, 0, 0.05, -0.3,
  ]);
  g.setAttribute("position", new THREE.BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
