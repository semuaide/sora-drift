import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Sky, paletteAt, newPalette } from "./sky";
import { cumulusGeometry, cloudMaterial, applyCloudPalette, cloudSea, applySeaPalette } from "./clouds";
import { AdaptiveState, liveMul } from "./adaptive";
import { skyIsle, tree, stoneArch, windmill, shrine, mistFall, stormPillar, paperBirdGeometry, MAT } from "./props";
import { Glider } from "./glider";
import { mulberry32, clamp, damp, lerpN } from "./noise";
import { audio } from "./audio";

export type Mode = "senja" | "badai" | "santai";
export interface ModeCfg { id: Mode; name: string; desc: string; target: number; speed: number; storm: number; scenic: number }
export const MODES: ModeCfg[] = [
  { id: "senja", name: "Penerbangan Senja", desc: "Lintasan indah menuju Kuil Langit · ±60 detik", target: 2300, speed: 38, storm: 0.6, scenic: 1 },
  { id: "badai", name: "Arus Badai", desc: "Lebih cepat, lebih banyak pilar badai, rantai tinggi", target: 3000, speed: 48, storm: 1.4, scenic: 0.5 },
  { id: "santai", name: "Langit Santai", desc: "Terbang panjang tanpa buru-buru", target: 4200, speed: 32, storm: 0.25, scenic: 1.2 },
];

export interface HudState { dist: number; target: number; chain: number; mult: string; shield: number; energy: number; boost: number; blessings: string[] }
export interface GameEvents {
  hud(h: HudState): void;
  toast(title: string, sub: string): void;
  banner(text: string, sub?: string): void;
  end(win: boolean, stats: { dist: number; rings: number; bestChain: number; orbs: number; mode: Mode; shield: number; hits: number }): void;
}

interface Ring { mesh: THREE.Group; pos: THREE.Vector3; r: number; passed: boolean; idx: number; gold: THREE.Mesh; halo: THREE.Mesh }
interface Orb { mesh: THREE.Mesh; pos: THREE.Vector3; taken: boolean; phase: number }
interface Thermal { group: THREE.Group; pos: THREE.Vector3; r: number; used: number; mat: THREE.ShaderMaterial }
interface Obstacle { obj: THREE.Object3D; pos: THREE.Vector3; r: number; kind: "pillar" | "storm"; hit: boolean; top: number; bottom: number }
interface Chunk { group: THREE.Group; z0: number; len: number; rings: Ring[]; orbs: Orb[]; thermals: Thermal[]; obstacles: Obstacle[]; anim: ((t: number, dt: number) => void)[] }

const SEA_Y = -70;
const CHUNK = 170;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  sky = new Sky();
  pal = newPalette();
  sun = new THREE.DirectionalLight("#fff0d2", 2.2);
  hemi = new THREE.HemisphereLight("#cfd6ee", "#d8a98f", 1.1);
  glider: Glider;
  sea: ReturnType<typeof cloudSea>;
  cloudMat = cloudMaterial();
  cloudGeos: THREE.BufferGeometry[] = [];
  chunks: Chunk[] = [];
  nextChunkZ = 0;
  chunkIndex = 0;
  decor: THREE.Group[] = [];
  birds: { mesh: THREE.Mesh; base: THREE.Vector3; ph: number; r: number; sp: number }[] = [];
  mistMats: THREE.ShaderMaterial[] = [];
  hubs: THREE.Object3D[] = [];
  particles!: THREE.Points;
  pData!: { pos: Float32Array; vel: Float32Array; life: Float32Array; max: Float32Array; col: Float32Array; size: Float32Array };
  pCursor = 0;

  state: "title" | "play" | "paused" | "ending" | "ended" = "title";
  adapt: AdaptiveState | null = null;
  flow = 0;
  hits = 0;
  liveUpShown = false;
  liveDownShown = false;
  helped = false;
  get ch() { return this.adapt ? liveMul(this.adapt, this.flow) : 1; }

  mode: ModeCfg = MODES[0];
  time = 0;
  // flight
  pos = new THREE.Vector3(0, 30, 0);
  vel = new THREE.Vector3(0, 0, -38);
  yaw = 0; pitch = 0; roll = 0;
  speed = 38;
  steerX = 0; steerY = 0; // input -1..1
  diving = false;
  diveCharge = 0;
  boostT = 0;
  shield = 3; energy = 1;
  chain = 0; bestChain = 0; ringsPassed = 0; orbsGot = 0;
  orbChain = 0;
  invuln = 0;
  blessings = { wide: 0, magnet: 0, shield: 0, thermal: 0 };
  blessingNames: Record<string, string> = { wide: "Sayap Lebar", magnet: "Magnet Cahaya", shield: "Perisai Awan", thermal: "Dorongan Termal" };
  wideWings = 0;
  fov = 62;
  camPos = new THREE.Vector3();
  camLook = new THREE.Vector3();
  shake = 0;
  endT = 0;
  won = false;
  sanctuary!: THREE.Group;
  sanctuaryZ = -1e9;
  titleAngle = 0;
  events: GameEvents;
  ribbonPts: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  autopilot = false;
  ringGeoCache: THREE.TorusGeometry;
  distance = 0;
  lastBlessingChain = 0;
  flash = 0;
  hudTimer = 0;
  skipRender = false;

  constructor(canvas: HTMLCanvasElement, events: GameEvents) {
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 6000);
    this.scene.add(this.sky.mesh);
    this.scene.add(this.sun, this.hemi);
    this.sun.position.set(40, 60, -200);

    this.sea = cloudSea();
    this.sea.mesh.position.y = SEA_Y - 6;
    this.scene.add(this.sea.mesh);
    this.buildSeaPuffs();

    for (let i = 0; i < 5; i++) this.cloudGeos.push(cumulusGeometry(11 + i * 7, 5 + (i % 3) * 2, 2, 1 + (i % 2) * 0.3));

    this.glider = new Glider(this.scene);
    this.glider.body.scale.setScalar(1.18);
    this.ringGeoCache = new THREE.TorusGeometry(1, 0.11, 12, 56);

    this.buildParticles();
    this.buildDecor();

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 1.25);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    this.resetWorld();
    this.toTitle();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // portrait: widen vertical fov a bit so lateral space is readable
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- particles
  buildParticles() {
    const N = 700;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: window.innerHeight } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA;
        uniform float uScale;
        void main(){ vC = color; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `precision highp float; varying vec3 vC; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); float a = smoothstep(0.5, 0.0, r); a *= a;
          gl_FragColor = vec4(vC, a * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    });
    this.particles = new THREE.Points(g, m);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
    this.pData = { pos, vel: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), col, size };
    for (let i = 0; i < N; i++) pos[i * 3 + 1] = -9999;
  }

  emit(p: THREE.Vector3, n: number, color: THREE.Color, spread: number, speed: number, life: number, size: number, dir?: THREE.Vector3) {
    const d = this.pData;
    const N = d.life.length;
    const alpha = this.particles.geometry.attributes.aAlpha as THREE.BufferAttribute;
    for (let k = 0; k < n; k++) {
      const i = this.pCursor; this.pCursor = (this.pCursor + 1) % N;
      d.pos[i * 3] = p.x + (Math.random() - 0.5) * spread;
      d.pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * spread;
      d.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * spread;
      d.vel[i * 3] = (Math.random() - 0.5) * speed + (dir?.x || 0);
      d.vel[i * 3 + 1] = (Math.random() - 0.5) * speed + (dir?.y || 0);
      d.vel[i * 3 + 2] = (Math.random() - 0.5) * speed + (dir?.z || 0);
      d.life[i] = d.max[i] = life * (0.6 + Math.random() * 0.6);
      d.col[i * 3] = color.r; d.col[i * 3 + 1] = color.g; d.col[i * 3 + 2] = color.b;
      d.size[i] = size * (0.6 + Math.random() * 0.8);
      alpha.setX(i, 1);
    }
  }

  updateParticles(dt: number) {
    const d = this.pData;
    const alpha = this.particles.geometry.attributes.aAlpha as THREE.BufferAttribute;
    for (let i = 0; i < d.life.length; i++) {
      if (d.life[i] <= 0) continue;
      d.life[i] -= dt;
      d.pos[i * 3] += d.vel[i * 3] * dt; d.pos[i * 3 + 1] += d.vel[i * 3 + 1] * dt; d.pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
      d.vel[i * 3 + 1] += dt * 0.6;
      alpha.setX(i, Math.max(0, d.life[i] / d.max[i]));
      if (d.life[i] <= 0) d.pos[i * 3 + 1] = -9999;
    }
    (this.particles.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.particles.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.particles.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    alpha.needsUpdate = true;
  }

  // ---------------------------------------------------------------- decor (isles, clouds, birds)
  seaPuffs!: THREE.InstancedMesh;
  puffBase: { x: number; y: number; z: number; s: number; r: number }[] = [];
  buildSeaPuffs() {
    const rnd = mulberry32(4242);
    const geo = cumulusGeometry(31, 6, 2, 1.2);
    const N = 460;
    this.seaPuffs = new THREE.InstancedMesh(geo, this.cloudMat, N);
    this.seaPuffs.frustumCulled = false;
    for (let i = 0; i < N; i++) {
      const x = (rnd() - 0.5) * 1000;
      const z = 300 - rnd() * 2400;
      const sc = 18 + rnd() * 28;
      this.puffBase.push({ x, y: SEA_Y - 8 + rnd() * 18, z, s: sc, r: rnd() * 6.28 });
    }
    this.scene.add(this.seaPuffs);
  }
  updateSeaPuffs() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const span = 2400;
    const camZ = this.camera.position.z;
    const minZ = camZ - 2100;
    this.puffBase.forEach((p, i) => {
      const zz = minZ + ((((p.z - minZ) % span) + span) % span);
      q.setFromAxisAngle(up, p.r);
      m.compose(new THREE.Vector3(p.x, p.y, zz), q, new THREE.Vector3(p.s * 1.35, p.s * 0.62, p.s));
      this.seaPuffs.setMatrixAt(i, m);
    });
    this.seaPuffs.instanceMatrix.needsUpdate = true;
  }

  cloudMesh(seed: number, scale: number) {
    const g = this.cloudGeos[Math.abs(seed) % this.cloudGeos.length];
    const m = new THREE.Mesh(g, this.cloudMat);
    m.scale.set(scale * 1.25, scale * 0.8, scale);
    m.rotation.y = seed;
    return m;
  }

  buildDecor() {
    // paper birds
    const birdGeo = paperBirdGeometry();
    const birdMat = new THREE.MeshStandardMaterial({ color: "#fff6e6", emissive: "#ffd9a0", emissiveIntensity: 0.55, side: THREE.DoubleSide, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const mesh = new THREE.Mesh(birdGeo, birdMat);
      mesh.scale.setScalar(0.9 + Math.random() * 0.6);
      this.scene.add(mesh);
      this.birds.push({ mesh, base: new THREE.Vector3(), ph: Math.random() * 6.28, r: 10 + Math.random() * 26, sp: 0.25 + Math.random() * 0.3 });
    }
  }

  makeDecor(zCenter: number, seed: number, title = false) {
    const rnd = mulberry32(seed);
    const grp = new THREE.Group();
    const anim: ((t: number) => void)[] = [];
    // cloud banks beneath and around
    const cloudCount = 16;
    for (let i = 0; i < cloudCount; i++) {
      const side = rnd() > 0.5 ? 1 : -1;
      const x = side * (18 + rnd() * 150) * (rnd() > 0.25 ? 1 : 0.4);
      const below = rnd() > 0.3;
      const y = below ? SEA_Y + 4 + rnd() * 40 : 10 + rnd() * 70;
      const z = zCenter + (rnd() - 0.5) * 420;
      const s = below ? 14 + rnd() * 26 : 8 + rnd() * 16;
      const c = this.cloudMesh(Math.floor(rnd() * 100), s);
      c.position.set(x, y, z);
      if (!below && Math.abs(x) < 40) c.position.x += side * 50;
      grp.add(c);
    }
    // far cloud towers on horizon sides
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const c = this.cloudMesh(Math.floor(rnd() * 100), 40 + rnd() * 40);
      c.position.set(side * (220 + rnd() * 260), SEA_Y + 30 + rnd() * 40, zCenter + (rnd() - 0.5) * 500);
      c.scale.y *= 1.6;
      grp.add(c);
    }
    // sky isles
    const isles = title ? 4 : 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < isles; i++) {
      const side = title ? (i % 2 ? 1 : -1) : rnd() > 0.5 ? 1 : -1;
      const size = 7 + rnd() * 9;
      const isle = skyIsle(Math.floor(rnd() * 1000), size);
      const x = side * (title ? 34 + rnd() * 50 : 48 + rnd() * 80);
      const y = title ? 8 + rnd() * 36 : 5 + rnd() * 50;
      const z = zCenter - (title ? 40 + i * 55 : rnd() * 380);
      isle.position.set(x, y, z);
      grp.add(isle);
      const kind = rnd();
      if (kind < 0.42 || title) {
        const arch = stoneArch(size * 0.62, size * 0.09);
        arch.position.y = size * 0.2 + size * 0.62 * 0.9;
        arch.rotation.y = (rnd() - 0.5) * 1.2 + (title ? side * 0.5 : 0);
        isle.add(arch);
      } else if (kind < 0.7) {
        const wm = windmill(size * 0.22);
        wm.position.set(size * 0.1, size * 0.2, 0);
        isle.add(wm);
        this.hubs.push(wm.userData.hub as THREE.Object3D);
      } else {
        const sh = shrine(size * 0.2);
        sh.position.y = size * 0.2; isle.add(sh);
      }
      const nt = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < nt; k++) {
        const t = tree(Math.floor(rnd() * 1000), size * 0.16);
        t.position.set((rnd() - 0.5) * size * 1.2, size * 0.2, (rnd() - 0.5) * size * 1.1);
        isle.add(t);
      }
      if (rnd() < 0.6 || title) {
        const mf = mistFall(size * 0.28, size * (1.3 + rnd() * 0.6));
        mf.position.set((rnd() - 0.5) * size * 0.8, -size * 0.4, size * 0.55);
        isle.add(mf);
        this.mistMats.push(mf.userData.mat as THREE.ShaderMaterial);
      }
      // cloud skirt under isle
      const skirt = this.cloudMesh(Math.floor(rnd() * 100), size * 1.3);
      skirt.position.set(x, y - size * 2.2, z);
      grp.add(skirt);
    }
    grp.userData.anim = anim;
    grp.userData.z = zCenter;
    this.scene.add(grp);
    this.decor.push(grp);
    return grp;
  }

  // ---------------------------------------------------------------- chunks
  resetWorld() {
    for (const c of this.chunks) this.scene.remove(c.group);
    for (const d of this.decor) this.scene.remove(d);
    this.chunks = []; this.decor = []; this.mistMats = []; this.hubs = [];
    this.nextChunkZ = 60;
    this.chunkIndex = 0;
  }

  ring(pos: THREE.Vector3, r: number, idx: number): Ring {
    const g = new THREE.Group();
    const gold = new THREE.Mesh(this.ringGeoCache, new THREE.MeshBasicMaterial({ color: "#ffb53a" }));
    gold.scale.setScalar(r);
    g.add(gold);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.2, 8, 48), new THREE.MeshBasicMaterial({ color: "#ffcf7a", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(r);
    g.add(halo);
    // inner veil
    const veil = new THREE.Mesh(new THREE.CircleGeometry(0.96, 40), new THREE.MeshBasicMaterial({ color: "#ffe6b0", transparent: true, opacity: 0.09, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    veil.scale.setScalar(r);
    g.add(veil);
    g.position.copy(pos);
    return { mesh: g, pos: pos.clone(), r, passed: false, idx, gold, halo };
  }

  orb(pos: THREE.Vector3): Orb {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 12), new THREE.MeshBasicMaterial({ color: "#fff0c8" }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), new THREE.MeshBasicMaterial({ color: "#ffd28a", transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.add(halo);
    m.position.copy(pos);
    return { mesh: m, pos: pos.clone(), taken: false, phase: Math.random() * 6.28 };
  }

  thermal(pos: THREE.Vector3, r: number): Thermal {
    const grp = new THREE.Group();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color("#ffd79a") } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `precision highp float; varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform vec3 uColor;
        void main(){
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
          float bands = 0.5 + 0.5 * sin((vUv.y * 9.0 - uTime * 1.4) * 6.2831);
          float fade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          float a = (0.03 + rim * 0.2) * (0.55 + 0.45 * bands) * fade;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const h = 90;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.25, h, 24, 1, true), mat);
    grp.add(cyl);
    // rising motes
    const motes = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.25 + Math.random() * 0.3, 6, 5), new THREE.MeshBasicMaterial({ color: "#ffe7b8", transparent: true, opacity: 0.8 }));
      s.position.set((Math.random() - 0.5) * r * 1.4, Math.random() * h - h / 2, (Math.random() - 0.5) * r * 1.4);
      motes.add(s);
    }
    grp.add(motes);
    grp.userData.motes = motes; grp.userData.h = h;
    grp.position.copy(pos);
    return { group: grp, pos: pos.clone(), r, used: 0, mat };
  }

  spawnChunk(z0: number, index: number) {
    const rnd = mulberry32(1000 + index * 31 + (this.mode.id === "badai" ? 5 : 0));
    const group = new THREE.Group();
    this.scene.add(group);
    const chunk: Chunk = { group, z0, len: CHUNK, rings: [], orbs: [], thermals: [], obstacles: [], anim: [] };
    const storm = this.state === "title" ? 0 : this.mode.storm * (0.7 + 0.3 * this.ch);
    // path center drifts gently
    const cx = Math.sin(index * 0.7) * 14;
    const cy = 30 + Math.sin(index * 0.45 + 1) * 10;

    if (index === 0 || this.state === "title") {
      // opening: gentle line of orbs
      if (this.state === "title") { this.chunks.push(chunk); return; }
      for (let i = 0; i < 5; i++) { const o = this.orb(new THREE.Vector3(0, 30, z0 - 40 - i * 18)); chunk.orbs.push(o); group.add(o.mesh); }
    } else {
      // ring arc: swooping curve in 3D
      const nR = 4 + Math.floor(rnd() * 3);
      const arcW = 16 + rnd() * 18;
      const dir = rnd() > 0.5 ? 1 : -1;
      const dip = 8 + rnd() * 10;
      const zStart = z0 - 20;
      const spacing = 24;
      const throughArch = rnd() < 0.45;
      for (let i = 0; i < nR; i++) {
        const t = nR === 1 ? 0.5 : i / (nR - 1);
        const x = cx + dir * Math.sin((t - 0.5) * Math.PI) * arcW * 0.9 + dir * (t - 0.5) * arcW * 0.6;
        const y = cy - Math.sin(t * Math.PI) * dip + (t - 0.5) * 4;
        const z = zStart - i * spacing;
        const r = this.ring(new THREE.Vector3(x, y, z), 6.2, index * 10 + i);
        chunk.rings.push(r); group.add(r.mesh);
        if (throughArch && i === Math.floor(nR / 2)) {
          const arch = stoneArch(r.r * 1.75, r.r * 0.2);
          arch.position.set(x, y - r.r * 1.75 * 0.0, z);
          // arch legs go down; center of torus at y
          group.add(arch);
          const isle = skyIsle(index * 7 + 3, 6);
          isle.position.set(x - r.r * 1.75, y - r.r * 1.75 * 0.95, z);
          isle.scale.setScalar(0.8);
          group.add(isle);
          const isle2 = skyIsle(index * 7 + 4, 6);
          isle2.position.set(x + r.r * 1.75, y - r.r * 1.75 * 0.95, z);
          isle2.scale.setScalar(0.8);
          group.add(isle2);
        }
        // orbs between rings
        if (i < nR - 1) {
          const t2 = (i + 0.5) / (nR - 1);
          const ox = cx + dir * Math.sin((t2 - 0.5) * Math.PI) * arcW * 0.9 + dir * (t2 - 0.5) * arcW * 0.6;
          const oy = cy - Math.sin(t2 * Math.PI) * dip + (t2 - 0.5) * 4;
          const o = this.orb(new THREE.Vector3(ox, oy, z - spacing / 2));
          chunk.orbs.push(o); group.add(o.mesh);
        }
      }
      // thermal column near the bottom of the dip (helps pull up)
      if (rnd() < 0.55 + this.mode.scenic * 0.2) {
        const last = chunk.rings[chunk.rings.length - 1];
        const th = this.thermal(new THREE.Vector3(last.pos.x + (rnd() - 0.5) * 10, last.pos.y - 30, last.pos.z - 30), 9);
        chunk.thermals.push(th); group.add(th.group);
      }
      // obstacles: storm pillars / thunder clouds offset from path
      const nObs = Math.floor(rnd() * 2 * storm + (storm > 1 ? 1 : 0));
      for (let i = 0; i < nObs; i++) {
        const side = rnd() > 0.5 ? 1 : -1;
        const x = cx + side * (16 + rnd() * 22);
        const z = z0 - 30 - rnd() * (CHUNK - 60);
        if (rnd() < 0.55) {
          const h = 70 + rnd() * 40;
          const p = stormPillar(index * 13 + i, h, 4 + rnd() * 2);
          const y = cy - 20 + rnd() * 10;
          p.position.set(x, y, z);
          group.add(p);
          chunk.obstacles.push({ obj: p, pos: new THREE.Vector3(x, y, z), r: 6.5, kind: "pillar", hit: false, top: y + h / 2, bottom: y - h / 2 });
        } else {
          const s = 9 + rnd() * 5;
          const c = new THREE.Mesh(this.cloudGeos[i % this.cloudGeos.length], new THREE.MeshStandardMaterial({ color: "#4a4668", roughness: 1, emissive: "#2a2440", emissiveIntensity: 0.4 }));
          c.scale.set(s * 1.3, s * 0.8, s);
          const y = cy + (rnd() - 0.5) * 16;
          c.position.set(x, y, z);
          group.add(c);
          // lightning flicker
          const flash = new THREE.PointLight("#cfd8ff", 0, 60, 2);
          flash.position.set(x, y, z); group.add(flash);
          const ph = rnd() * 10;
          chunk.anim.push((t) => { const f = Math.sin(t * 7 + ph) * Math.sin(t * 3.1 + ph * 2); flash.intensity = f > 0.85 ? 60 : 0; });
          chunk.obstacles.push({ obj: c, pos: new THREE.Vector3(x, y, z), r: s * 1.05, kind: "storm", hit: false, top: y + s, bottom: y - s });
        }
      }
    }
    this.chunks.push(chunk);
  }

  ensureChunks(aheadZ: number) {
    while (this.nextChunkZ > aheadZ) {
      if (this.nextChunkZ < this.sanctuaryZ + 40 && this.state !== "title") break;
      this.spawnChunk(this.nextChunkZ, this.chunkIndex);
      this.nextChunkZ -= CHUNK;
      this.chunkIndex++;
    }
    // decor
    const decorSpan = 420;
    let lastZ = this.decor.length ? Math.min(...this.decor.map((d) => d.userData.z as number)) : 200;
    while (lastZ - decorSpan > aheadZ - 900) {
      lastZ -= decorSpan;
      this.makeDecor(lastZ, 77 + Math.floor(-lastZ), false);
    }
    // cull behind
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      if (c.z0 - c.len > this.pos.z + 260) { this.scene.remove(c.group); this.chunks.splice(i, 1); }
    }
    for (let i = this.decor.length - 1; i >= 0; i--) {
      const d = this.decor[i];
      if ((d.userData.z as number) > this.pos.z + 700) { this.scene.remove(d); this.decor.splice(i, 1); }
    }
  }

  buildSanctuary(z: number) {
    const g = new THREE.Group();
    const isle = skyIsle(5, 26);
    isle.position.y = -4;
    g.add(isle);
    // grand temple
    const base = new THREE.Mesh(new THREE.CylinderGeometry(12, 14, 2.5, 12), MAT.stone);
    base.position.y = 1.5; g.add(base);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 12, 8), MAT.stoneWarm);
      col.position.set(Math.cos(a) * 9.5, 8.5, Math.sin(a) * 9.5); g.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(14, 7, 12), MAT.roof);
    roof.position.y = 18; g.add(roof);
    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(9, 6, 12), MAT.roof);
    roof2.position.y = 24; g.add(roof2);
    const spire = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), new THREE.MeshBasicMaterial({ color: "#ffe6a8" }));
    spire.position.y = 28; g.add(spire);
    const light = new THREE.PointLight("#ffd28a", 200, 200, 1.6);
    light.position.y = 20; g.add(light);
    // great gate ring in front
    const gate = this.ring(new THREE.Vector3(0, 0, 60), 13, -1);
    gate.gold.scale.setScalar(13);
    g.add(gate.mesh);
    for (let i = 0; i < 6; i++) {
      const t = tree(i * 3 + 1, 4);
      const a = (i / 6) * Math.PI * 2 + 0.3;
      t.position.set(Math.cos(a) * 19, 0, Math.sin(a) * 19); g.add(t);
    }
    const mf = mistFall(6, 60);
    mf.position.set(8, -6, 20); g.add(mf);
    this.mistMats.push(mf.userData.mat as THREE.ShaderMaterial);
    g.position.set(0, 26, z);
    this.scene.add(g);
    this.sanctuary = g;
    this.sanctuaryGate = gate;
  }
  sanctuaryGate: Ring | null = null;

  // ---------------------------------------------------------------- flow
  toTitle() {
    this.state = "title";
    this.resetWorld();
    if (this.sanctuary) this.scene.remove(this.sanctuary);
    this.sanctuaryZ = -1e9;
    this.pos.set(0, 30, 0);
    this.mode = MODES[0];
    this.ensureChunks(-1400);
    this.makeDecor(-60, 5, true);
    this.makeDecor(-420, 9, true);
    this.glider.root.visible = true;
    this.glider.root.position.set(0, 30, -40);
    for (const r of this.glider.ribbons) r.reset(this.glider.root.position);
    this.chain = 0;
  }

  start(mode: Mode) {
    this.mode = MODES.find((m) => m.id === mode) || MODES[0];
    this.state = "play";
    this.resetWorld();
    if (this.sanctuary) this.scene.remove(this.sanctuary);
    this.pos.set(0, 30, 0);
    this.vel.set(0, 0, -this.mode.speed);
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.speed = this.mode.speed;
    this.shield = this.adapt && this.adapt.skill < 0.2 ? 4 : 3; this.energy = 1;
    this.flow = 0; this.hits = 0; this.liveUpShown = false; this.liveDownShown = false; this.helped = false; this.chain = 0; this.bestChain = 0; this.ringsPassed = 0; this.orbsGot = 0; this.orbChain = 0;
    this.boostT = 0; this.diveCharge = 0; this.invuln = 0; this.diving = false;
    this.blessings = { wide: 0, magnet: 0, shield: 0, thermal: 0 };
    this.lastBlessingChain = 0;
    this.distance = 0;
    this.steerX = 0; this.steerY = 0;
    this.sanctuaryZ = -this.mode.target;
    this.buildSanctuary(this.sanctuaryZ - 90);
    this.ensureChunks(this.pos.z - 1200);
    this.makeDecor(-100, 21, false);
    for (const r of this.glider.ribbons) r.reset(this.pos);
    this.camPos.set(0, 34, 14);
    this.won = false;
    this.pushHud();
  }

  pause() { if (this.state === "play") this.state = "paused"; }
  resume() { if (this.state === "paused") this.state = "play"; }

  multLabel() {
    if (this.chain >= 12) return "ARUS EMAS!";
    if (this.chain >= 2) return "RANTAI x" + this.chain;
    return "";
  }

  pushHud() {
    const active: string[] = [];
    (Object.keys(this.blessings) as (keyof typeof this.blessings)[]).forEach((k) => { if (this.blessings[k] > 0) active.push(this.blessingNames[k]); });
    this.events.hud({ dist: Math.min(this.distance, this.mode.target), target: this.mode.target, chain: this.chain, mult: this.multLabel(), shield: this.shield, energy: this.energy, boost: this.boostT, blessings: active });
  }

  grantBlessing() {
    const keys = (Object.keys(this.blessings) as (keyof typeof this.blessings)[]);
    const k = keys[Math.floor(Math.random() * keys.length)];
    this.blessings[k] = k === "shield" ? 1 : 14;
    if (k === "shield") this.shield = Math.min(4, this.shield + 1);
    const desc: Record<string, string> = { wide: "Cincin lebih mudah ditembus", magnet: "Bola Cahaya tertarik padamu", shield: "Melindungi dari satu tabrakan", thermal: "Daya angkat dan kecepatan ekstra" };
    this.events.toast(this.blessingNames[k], desc[k]);
    audio.blessing();
  }

  onRing(r: Ring) {
    r.passed = true;
    this.chain++;
    this.ringsPassed++;
    this.bestChain = Math.max(this.bestChain, this.chain);
    const boosted = this.diveCharge > 0.35 || this.pitch > 0.12 && this.diveCharge > 0.15;
    if (boosted) {
      this.boostT = Math.max(this.boostT, 2.2);
      this.events.banner("SORA BOOST", this.multLabel() || undefined);
    } else if (this.chain === 8) this.events.banner("RANTAI x8");
    else if (this.chain === 12) this.events.banner("ARUS EMAS!");
    this.diveCharge *= 0.3;
    audio.ring(this.chain, !!boosted);
    this.energy = Math.min(1, this.energy + 0.12);
    const gold = new THREE.Color("#ffd27a");
    this.emit(r.pos, boosted ? 60 : 34, gold, r.r * 1.6, 10, 1.1, 0.9);
    // ring flourish
    r.mesh.userData.flourish = 1;
    if (this.chain > 0 && this.chain % 4 === 0 && this.chain !== this.lastBlessingChain) { this.lastBlessingChain = this.chain; this.grantBlessing(); }
    this.pushHud();
  }

  onMiss() {
    if (this.chain >= 3) this.events.toast("Rantai terputus", "Lewati Cincin Angin berikutnya untuk memulai lagi");
    this.chain = 0;
    this.pushHud();
  }

  hitObstacle(o: Obstacle) {
    o.hit = true;
    if (this.invuln > 0) return;
    this.invuln = 1.6;
    if (this.blessings.shield > 0) { this.blessings.shield = 0; this.events.toast("Perisai Awan pecah", "Kamu terlindungi dari tabrakan"); audio.whoosh(0.8, 0.6); return; }
    this.shield--;
    this.hits++;
    this.chain = 0;
    this.shake = 0.8;
    audio.hit();
    this.emit(this.pos, 30, new THREE.Color("#8f86b8"), 3, 12, 0.9, 1.2);
    this.pushHud();
    if (this.shield <= 0) this.finish(false);
  }

  finish(win: boolean) {
    if (this.state !== "play") return;
    this.state = "ending";
    this.won = win;
    this.endT = 0;
    if (win) { audio.win(); this.events.banner("KUIL LANGIT TERCAPAI", "Pustaka Langit terbuka"); }
    else { this.events.banner("MENDARAT DI AWAN", "Perjalanan selesai lebih awal"); }
  }

  private updateFlow(dt: number) {
    if (!this.adapt || this.state !== "play") return;
    const sh = this.shield / 3;
    let target = (sh - 0.66) * 1.8 + Math.min(this.chain, 10) / 10 * 0.6 - Math.min(this.hits, 3) * 0.15;
    target = Math.max(-1, Math.min(1, target));
    this.flow += (target - this.flow) * Math.min(1, dt * 0.4);
    if (this.flow > 0.6 && !this.liveUpShown && this.distance > 400) {
      this.liveUpShown = true;
      this.events.toast("Tingkat Adaptif Naik", "Terbangmu mulus — angin sedikit lebih kencang!");
    } else if (this.shield === 1 && !this.helped) {
      this.helped = true;
      this.liveDownShown = true;
      this.events.toast("Santai saja!", "Satu perisai lagi — terbang tenang melewati celah.");
    }
  }

  // ---------------------------------------------------------------- update
  update(dt: number) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const t = this.time;
    if (this.state === "title") { this.updateTitle(dt); }
    else if (this.state === "play" || this.state === "ending") { this.updateFlight(dt); }
    else if (this.state === "paused") { /* frozen */ }

    // palette by progress
    let prog = 0.25;
    if (this.state === "title") prog = 0.3 + Math.sin(t * 0.03) * 0.08;
    else prog = clamp(this.distance / Math.max(1, this.mode.target), 0, 1) * 0.92 + 0.04;
    paletteAt(prog, this.pal);
    this.sky.apply(this.pal, t, this.camera.position);
    applyCloudPalette(this.cloudMat, this.pal, this.sky.sunDir, t);
    applySeaPalette(this.sea.mat, this.pal, this.sky.sunDir, t);
    this.sun.color.copy(this.pal.light);
    this.hemi.color.copy(this.pal.ambient);
    this.hemi.groundColor.copy(this.pal.sea);
    this.sun.position.copy(this.camera.position).addScaledVector(this.sky.sunDir, 300);
    this.sea.mesh.position.x = this.camera.position.x;
    this.sea.mesh.position.z = this.camera.position.z;
    this.updateSeaPuffs();

    for (const m of this.mistMats) m.uniforms.uTime.value = t;
    for (const h of this.hubs) h.rotation.z += dt * 0.6;
    for (const c of this.chunks) {
      for (const a of c.anim) a(t, dt);
      for (const r of c.rings) {
        r.gold.rotation.z += dt * 0.4;
        const fl = (r.mesh.userData.flourish as number) || 0;
        if (fl > 0) { r.mesh.userData.flourish = Math.max(0, fl - dt * 1.5); r.mesh.scale.setScalar(1 + (1 - fl) * 0.0 + fl * 0.35); (r.halo.material as THREE.MeshBasicMaterial).opacity = 0.22 + fl * 0.6; }
        // passed rings fade out before the camera flies through them, so they never become giant foreground arcs
        r.mesh.visible = !(r.pos.z > this.camera.position.z - 18);
        (r.halo.material as THREE.MeshBasicMaterial).opacity = damp((r.halo.material as THREE.MeshBasicMaterial).opacity, 0.22, 4, dt) + Math.sin(t * 2 + r.idx) * 0.03;
      }
      for (const o of c.orbs) { o.mesh.position.y = o.pos.y + Math.sin(t * 2 + o.phase) * 0.5; o.mesh.rotation.y += dt; }
      for (const th of c.thermals) {
        th.mat.uniforms.uTime.value = t;
        const motes = th.group.userData.motes as THREE.Group; const h = th.group.userData.h as number;
        for (const m of motes.children) { m.position.y += dt * 14; if (m.position.y > h / 2) m.position.y = -h / 2; }
      }
    }
    this.updateBirds(dt);
    this.updateParticles(dt);

    // ribbons
    this.glider.tips(this.ribbonPts);
    this.glider.ribbons[0].push(this.ribbonPts[0]);
    this.glider.ribbons[1].push(this.ribbonPts[1]);
    const flare = clamp(this.boostT / 1.5, 0, 1);
    for (const r of this.glider.ribbons) { r.mesh.visible = this.state !== "title"; r.update(this.camera.position, flare); r.mat.uniforms.uGold.value = damp(r.mat.uniforms.uGold.value as number, flare, 5, dt); }
    this.glider.animate(dt, t, clamp((this.speed - 30) / 30, 0, 1));

    if (!this.skipRender) this.composer.render();
  }

  updateBirds(dt: number) {
    const center = this.state === "title" ? new THREE.Vector3(0, 30, -120) : this.pos;
    this.birds.forEach((b, i) => {
      b.ph += dt * b.sp;
      // keep flock ahead-ish
      const anchor = b.base;
      if (anchor.lengthSq() === 0 || anchor.distanceTo(center) > 260) {
        anchor.set(center.x + (Math.random() - 0.5) * 160, center.y + (Math.random() - 0.2) * 50, center.z - 80 - Math.random() * 160);
      }
      const a = b.ph + i;
      const px = anchor.x + Math.cos(a) * b.r, pz = anchor.z + Math.sin(a) * b.r * 0.6, py = anchor.y + Math.sin(a * 1.7) * 3;
      const prev = b.mesh.position.clone();
      b.mesh.position.set(px, py, pz);
      const d = new THREE.Vector3().subVectors(b.mesh.position, prev);
      if (d.lengthSq() > 1e-6) b.mesh.lookAt(b.mesh.position.clone().add(d));
      const flap = Math.sin(this.time * 9 + i) * 0.5;
      b.mesh.rotation.z += flap * 0.3;
      anchor.z -= dt * 6;
    });
  }

  updateTitle(dt: number) {
    this.titleAngle += dt * 0.06;
    const a = this.titleAngle;
    // camera slowly orbits a scenic point
    const cx = Math.sin(a) * 10;
    this.camera.position.set(cx + 6, 40 + Math.sin(a * 0.7) * 2, 30 + Math.cos(a) * 6);
    this.camera.lookAt(Math.sin(a * 0.5) * 6, -4, -160);
    this.camera.fov = damp(this.camera.fov, this.camera.aspect < 1 ? 68 : 55, 2, dt);
    this.camera.updateProjectionMatrix();
    // glider cruises ahead of camera, gentle sway
    const g = this.glider.root;
    const gp = new THREE.Vector3(this.camera.position.x - 1.2 + Math.sin(this.time * 0.35) * 2.5, this.camera.position.y - 5.2 + Math.sin(this.time * 0.5) * 0.8, this.camera.position.z - 21 - Math.sin(this.time * 0.2) * 1.5);
    if (g.position.distanceTo(gp) > 60) { g.position.copy(gp); for (const r of this.glider.ribbons) r.reset(gp); }
    g.position.lerp(gp, 1 - Math.exp(-3 * dt));
    g.rotation.set(Math.sin(this.time * 0.5) * 0.05, Math.PI + Math.cos(this.time * 0.35) * 0.12, Math.cos(this.time * 0.35) * 0.35);
    // face away from camera: model forward is -Z, rotation y = PI makes it face -Z? We'll set orientation explicitly
    this.orientGlider(0.0 + Math.cos(this.time * 0.35) * 0.1, Math.sin(this.time * 0.5) * 0.06, -Math.cos(this.time * 0.35) * 0.4);
    this.ensureChunks(this.camera.position.z - 1500);
    audio.setFlight(0.35, false, false);
  }

  orientGlider(yaw: number, pitch: number, roll: number) {
    const e = new THREE.Euler(pitch, yaw, roll, "YXZ");
    this.glider.root.quaternion.setFromEuler(e);
  }

  updateFlight(dt: number) {
    const ending = this.state === "ending";
    let sx = this.steerX, sy = this.steerY;
    if (this.autopilot && !ending) {
      const tgt = this.nextTarget();
      if (tgt) {
        const dz = Math.max(4, this.pos.z - tgt.z);
        sx = clamp(((tgt.x - this.pos.x) / dz) * 3.2, -1, 1);
        sy = clamp(((tgt.y - this.pos.y) / dz) * 3.2, -1, 1);
      }
    }
    if (ending) { sx = 0; sy = this.won ? 0.1 : -0.05; }

    // timers
    this.boostT = Math.max(0, this.boostT - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    (Object.keys(this.blessings) as (keyof typeof this.blessings)[]).forEach((k) => { if (k !== "shield" && this.blessings[k] > 0) this.blessings[k] = Math.max(0, this.blessings[k] - dt); });

    // steering targets with inertia
    const targetYaw = sx * 0.55;
    this.yaw = damp(this.yaw, targetYaw, 3.2, dt);
    let targetPitch = sy * 0.5;
    const diving = this.diving && !ending;
    if (diving) targetPitch = Math.min(targetPitch, -0.42) - 0.1;
    this.pitch = damp(this.pitch, targetPitch, diving ? 3.5 : 2.6, dt);

    // speed model
    let targetSpeed = this.mode.speed * (0.88 + 0.12 * this.ch);
    this.updateFlow(dt);
    if (diving) { this.diveCharge = Math.min(1, this.diveCharge + dt * 0.9); }
    else this.diveCharge = Math.max(0, this.diveCharge - dt * 0.25);
    targetSpeed += -this.pitch * 26; // diving down gains speed, climbing loses
    targetSpeed += this.diveCharge * 6;
    if (this.boostT > 0) targetSpeed += 20;
    if (this.blessings.thermal > 0) targetSpeed += 4;
    if (ending && this.won) targetSpeed = this.mode.speed * 0.8;
    this.speed = damp(this.speed, targetSpeed, 1.6, dt);

    // thermal lift
    let lift = 0;
    for (const c of this.chunks) for (const th of c.thermals) {
      const dx = this.pos.x - th.pos.x, dz = this.pos.z - th.pos.z;
      if (dx * dx + dz * dz < th.r * th.r) {
        lift += 16 + (this.blessings.thermal > 0 ? 6 : 0);
        if (th.used <= 0) { audio.thermal(); this.emit(this.pos, 24, new THREE.Color("#ffe2a8"), 4, 6, 1.2, 0.8, new THREE.Vector3(0, 8, 0)); this.events.toast("Arus Termal", "Udara hangat mengangkatmu"); }
        th.used = 0.6;
        this.emit(this.pos, 1, new THREE.Color("#ffe2a8"), 3, 3, 0.8, 0.6, new THREE.Vector3(0, 6, 0));
      }
      th.used -= dt;
    }

    // integrate
    const cp = Math.cos(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    this.vel.copy(dir).multiplyScalar(this.speed);
    this.vel.y += lift;
    // soft altitude bounds
    if (this.pos.y < SEA_Y + 38) this.vel.y += (SEA_Y + 38 - this.pos.y) * 1.2;
    if (this.pos.y > 120) this.vel.y -= (this.pos.y - 120) * 0.8;
    const prev = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    this.distance = -this.pos.z;

    // orientation: bank into turn
    const targetRoll = clamp((targetYaw - this.yaw) * 2.2 - sx * 0.75, -1.1, 1.1);
    this.roll = damp(this.roll, targetRoll, 4, dt);
    this.glider.root.position.copy(this.pos);
    this.orientGlider(this.yaw, this.pitch, this.roll);
    this.glider.root.visible = !(this.invuln > 0 && Math.floor(this.time * 12) % 2 === 0);
    const sh = this.glider.shield.material as THREE.MeshBasicMaterial;
    sh.opacity = damp(sh.opacity, this.blessings.shield > 0 ? 0.16 : 0, 4, dt);

    if (!ending) this.collide(prev);
    this.ensureChunks(this.pos.z - 1200);

    // sanctuary
    if (!ending && this.pos.z <= this.sanctuaryZ + 10) this.finish(true);
    if (ending) {
      this.endT += dt;
      if (this.endT > 3.2 && this.state === "ending") {
        this.state = "ended";
        this.events.end(this.won, { dist: Math.round(this.distance), rings: this.ringsPassed, bestChain: this.bestChain, orbs: this.orbsGot, mode: this.mode.id, shield: this.shield, hits: this.hits });
      }
    }

    // camera
    const back = (this.camera.aspect < 1 ? 25 : 15) + (this.boostT > 0 ? 1.2 : 0);
    const camTarget = new THREE.Vector3(this.pos.x - Math.sin(this.yaw) * back * 0.6, this.pos.y + 9.5 - this.pitch * 3, this.pos.z + back);
    if (ending && this.won) { camTarget.set(this.pos.x + 10, this.pos.y + 6, this.pos.z + 20); }
    this.camPos.lerp(camTarget, 1 - Math.exp(-4.5 * dt));
    const look = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 30, this.pos.y + this.pitch * 22 - 5.5, this.pos.z - 30);
    this.camLook.lerp(look, 1 - Math.exp(-6 * dt));
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2); this.camera.position.x += (Math.random() - 0.5) * this.shake; this.camera.position.y += (Math.random() - 0.5) * this.shake; }
    this.camera.lookAt(this.camLook);
    this.camera.rotateZ(this.roll * 0.35);
    const portrait = this.camera.aspect < 1;
    const targetFov = (portrait ? 70 : 58) + (this.boostT > 0 ? 7 : 0) + clamp((this.speed - this.mode.speed) / 20, 0, 1) * 4;
    this.camera.fov = damp(this.camera.fov, targetFov, 3, dt);
    this.camera.updateProjectionMatrix();

    // speed lines / boost sparkles
    if (this.boostT > 0 && Math.random() < 0.8) this.emit(this.pos, 2, new THREE.Color("#ffd27a"), 6, 4, 0.7, 0.7, new THREE.Vector3(0, 0, 10));

    audio.setFlight(clamp(this.speed / 60, 0, 1.3), diving, true);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.1; this.pushHud(); }
  }

  nextTarget(): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null; let bz = -Infinity;
    for (const c of this.chunks) {
      for (const r of c.rings) if (!r.passed && r.pos.z < this.pos.z - 2 && r.pos.z > bz) { bz = r.pos.z; best = r.pos; }
    }
    if (!best) for (const c of this.chunks) for (const o of c.orbs) if (!o.taken && o.pos.z < this.pos.z - 2 && o.pos.z > bz) { bz = o.pos.z; best = o.pos; }
    return best;
  }

  collide(prev: THREE.Vector3) {
    const wide = this.blessings.wide > 0 ? 1.45 : 1;
    for (const c of this.chunks) {
      for (const r of c.rings) {
        if (r.passed) continue;
        if (prev.z > r.pos.z && this.pos.z <= r.pos.z) {
          const f = (prev.z - r.pos.z) / Math.max(1e-4, prev.z - this.pos.z);
          const x = lerpN(prev.x, this.pos.x, f), y = lerpN(prev.y, this.pos.y, f);
          const d = Math.hypot(x - r.pos.x, y - r.pos.y);
          if (d < r.r * wide + 0.8) this.onRing(r);
          else if (d < r.r * 3.2) { r.passed = true; this.onMiss(); }
          else r.passed = true;
        }
      }
      for (const o of c.orbs) {
        if (o.taken) continue;
        const magnet = this.blessings.magnet > 0 ? 16 : 0;
        const d = o.mesh.position.distanceTo(this.pos);
        if (magnet && d < magnet) o.mesh.position.lerp(this.pos, 0.08);
        if (d < 3.2 + magnet * 0.1) {
          o.taken = true; o.mesh.visible = false;
          this.orbsGot++; this.orbChain++;
          this.energy = Math.min(1, this.energy + 0.06);
          audio.orb(this.orbsGot);
          this.emit(o.pos, 12, new THREE.Color("#fff0c8"), 1.5, 5, 0.8, 0.7);
        }
      }
      for (const ob of c.obstacles) {
        if (ob.hit) continue;
        const dx = this.pos.x - ob.pos.x, dz = this.pos.z - ob.pos.z;
        if (dx * dx + dz * dz < ob.r * ob.r && this.pos.y < ob.top + 1 && this.pos.y > ob.bottom - 1) this.hitObstacle(ob);
      }
    }
  }
}
