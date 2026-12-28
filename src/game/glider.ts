import * as THREE from "three";

// Sora — stylized sky-traveler with a geometric paper/silk wing-cape and luminous ribbon trails.

function wingGeometry(side: 1 | -1) {
  // Wing panels in local XY (x = span, y = chord). Built as faceted triangles with slight dihedral.
  const root = new THREE.Vector2(0.25, 0);
  const lead = [new THREE.Vector2(1.4, 0.55), new THREE.Vector2(2.7, 0.95), new THREE.Vector2(4.0, 1.05), new THREE.Vector2(5.0, 0.75)];
  const trail = [new THREE.Vector2(1.5, -1.25), new THREE.Vector2(2.8, -1.35), new THREE.Vector2(4.0, -0.95), new THREE.Vector2(4.85, -0.15)];
  const verts: number[] = [];
  const cols: number[] = [];
  const inner = new THREE.Color("#ffe2b0"), outer = new THREE.Color("#f0a45a"), accent = new THREE.Color("#e07a48");
  const push = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, col: THREE.Color, lift: number) => {
    for (const p of [a, b, c]) {
      const span = Math.abs(p.x) / 5;
      verts.push(side * p.x, Math.pow(span, 1.6) * 0.55 + lift * (1 - span) , -p.y);
      cols.push(col.r, col.g, col.b);
    }
  };
  // root fan
  for (let i = 0; i < lead.length; i++) {
    const l0 = i === 0 ? root : lead[i - 1];
    const t0 = i === 0 ? root : trail[i - 1];
    const c1 = inner.clone().lerp(outer, i / lead.length);
    const c2 = inner.clone().lerp(accent, 0.25 + i * 0.15);
    push(l0, lead[i], trail[i], c1, 0.1);
    push(l0, trail[i], t0, c2, 0.1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

export class Ribbon {
  mesh: THREE.Mesh;
  pts: THREE.Vector3[] = [];
  max: number;
  width: number;
  geo: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
  constructor(color: THREE.Color, max = 46, width = 0.22) {
    this.max = max; this.width = width;
    this.geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 2 * 3);
    const uv = new Float32Array(max * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < max; i++) {
      uv.set([i / (max - 1), 0, i / (max - 1), 1], i * 4);
      if (i < max - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color.clone() }, uGold: { value: 0 }, uOpacity: { value: 1.0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);} `,
      fragmentShader: `precision highp float; varying vec2 vUv; uniform vec3 uColor; uniform float uGold; uniform float uOpacity;
        void main(){
          float t = vUv.x;
          vec3 gold = vec3(1.0, 0.82, 0.42);
          vec3 c = mix(uColor, gold, uGold);
          c = mix(c, vec3(1.0, 0.93, 0.8), (1.0 - t) * 0.3);
          float a = pow(1.0 - t, 1.1) * uOpacity;
          float edge = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
          gl_FragColor = vec4(c * (1.0 + uGold * 0.6), a * (0.75 + 0.25 * edge));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }
  reset(p: THREE.Vector3) { this.pts = []; for (let i = 0; i < this.max; i++) this.pts.push(p.clone()); }
  push(p: THREE.Vector3) { this.pts.unshift(p.clone()); if (this.pts.length > this.max) this.pts.pop(); }
  update(camPos: THREE.Vector3, flare: number) {
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const n = this.pts.length;
    // drop history after a discontinuity (teleport / reset) so ribbons never streak across the sky
    for (let i = 1; i < this.pts.length; i++) {
      if (this.pts[i].distanceToSquared(this.pts[i - 1]) > 12) { const keep = this.pts[i - 1].clone(); for (let k = i; k < this.pts.length; k++) this.pts[k].copy(keep); break; }
    }
    for (let i = 0; i < this.max; i++) {
      const p = this.pts[Math.min(i, n - 1)];
      const q = this.pts[Math.min(i + 1, n - 1)];
      const dir = new THREE.Vector3().subVectors(p, q);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      const view = new THREE.Vector3().subVectors(camPos, p);
      const side = new THREE.Vector3().crossVectors(dir, view).normalize();
      const t = i / (this.max - 1);
      const w = this.width * (1 + flare * 1.6) * (1 - t * 0.75) * 0.5 + 0.01;
      pos.setXYZ(i * 2, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      pos.setXYZ(i * 2 + 1, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
    }
    pos.needsUpdate = true;
  }
}

export class Glider {
  root = new THREE.Group();
  body = new THREE.Group();
  wingL: THREE.Mesh; wingR: THREE.Mesh;
  wingPivotL = new THREE.Group(); wingPivotR = new THREE.Group();
  scarf!: THREE.Mesh;
  tipL = new THREE.Object3D(); tipR = new THREE.Object3D();
  ribbons: Ribbon[];
  shield: THREE.Mesh;
  glow: THREE.PointLight;
  flap = 0;
  constructor(scene: THREE.Scene) {
    const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05, emissive: new THREE.Color("#ffb877"), emissiveIntensity: 0.22, flatShading: true });
    this.wingL = new THREE.Mesh(wingGeometry(-1), wingMat);
    this.wingR = new THREE.Mesh(wingGeometry(1), wingMat);
    this.wingPivotL.add(this.wingL); this.wingPivotR.add(this.wingR);
    this.body.add(this.wingPivotL, this.wingPivotR);
    this.tipL.position.set(-4.95, 0.5, -0.75); this.tipR.position.set(4.95, 0.5, -0.75);
    this.wingPivotL.add(this.tipL); this.wingPivotR.add(this.tipR);

    // traveler lying prone in flight: torso, head, arms forward, legs back
    const suit = new THREE.MeshStandardMaterial({ color: "#f4e6d2", roughness: 0.7 });
    const accent = new THREE.MeshStandardMaterial({ color: "#c8624a", roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: "#e8b892", roughness: 0.7 });
    const hair = new THREE.MeshStandardMaterial({ color: "#3b2a3a", roughness: 0.8 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.9, 4, 10), suit);
    torso.rotation.x = Math.PI / 2; torso.position.set(0, -0.05, 0.1);
    this.body.add(torso);
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.22, 12), accent);
    sash.rotation.x = Math.PI / 2; sash.position.set(0, -0.05, 0.25);
    this.body.add(sash);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), skin);
    head.position.set(0, 0.08, -0.78); this.body.add(head);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
    hood.rotation.x = -Math.PI / 2 + 0.3; hood.position.set(0, 0.1, -0.74); this.body.add(hood);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.6, 3, 8), suit);
      arm.rotation.x = Math.PI / 2 - 0.15; arm.position.set(sx * 0.3, 0.0, -0.75); this.body.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.8, 3, 8), accent);
      leg.rotation.x = Math.PI / 2 + 0.1; leg.position.set(sx * 0.17, -0.08, 0.95); this.body.add(leg);
    }
    // flowing scarf
    const scarfGeo = new THREE.PlaneGeometry(0.26, 2.2, 1, 10);
    scarfGeo.translate(0, -1.1, 0); scarfGeo.rotateX(-Math.PI / 2);
    this.scarf = new THREE.Mesh(scarfGeo, new THREE.MeshStandardMaterial({ color: "#e2705a", side: THREE.DoubleSide, roughness: 0.8 }));
    this.scarf.position.set(0, 0.05, -0.55);
    this.body.add(this.scarf);

    // wing spars (thin gold leading edge)
    this.root.add(this.body);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(5.6, 24, 16), new THREE.MeshBasicMaterial({ color: "#fff1d0", transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.root.add(this.shield);
    this.glow = new THREE.PointLight("#ffd9a0", 0, 30, 2);
    this.root.add(this.glow);
    scene.add(this.root);
    this.ribbons = [new Ribbon(new THREE.Color("#ff7f3a"), 20, 0.8), new Ribbon(new THREE.Color("#ff9448"), 20, 0.8)];
    for (const r of this.ribbons) scene.add(r.mesh);
  }

  tips(out: [THREE.Vector3, THREE.Vector3]) {
    this.tipL.getWorldPosition(out[0]); this.tipR.getWorldPosition(out[1]);
  }

  animate(dt: number, time: number, flapAmt: number) {
    this.flap += dt * (3.2 + flapAmt * 2);
    const f = Math.sin(this.flap) * (0.06 + flapAmt * 0.08);
    this.wingPivotL.rotation.z = -f;
    this.wingPivotR.rotation.z = f;
    // scarf wave
    const p = this.scarf.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); // along length after rotation? plane local y -> -z
      const along = -p.getZ(i);
      p.setY(i, Math.sin(along * 2.2 - time * 9) * 0.12 * Math.min(1, along / 1.2) + 0.0);
      void y;
    }
    p.needsUpdate = true;
  }
}
