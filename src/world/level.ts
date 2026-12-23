import * as THREE from 'three';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import type { Assets, PropName } from '../core/assets';
import { Rng } from '../core/rng';
import type { FloorSpec } from '../maze/floors';
import { CELL, type Dir, DX, DZ, type Maze, opposite, PILLAR, WALL_H, WALL_T } from '../maze/maze';
import { type FloorPlan, type PropKind, yawOf } from '../maze/populate';
import { GlowMap, type Lamp, litBy, shared, TorchMap } from './light';
import { color, type Theme, THEMES } from './themes';

const PROP_MODEL: Record<PropKind, { model: PropName; scale: number; radius: number; breaks: boolean }> = {
  barrel: { model: 'barrel_large', scale: 0.62, radius: 0.55, breaks: true },
  crate: { model: 'box_large', scale: 0.72, radius: 0.6, breaks: true },
  keg: { model: 'keg', scale: 0.6, radius: 0.6, breaks: true },
  crates: { model: 'crates_stacked', scale: 0.72, radius: 0.75, breaks: true },
  rubble: { model: 'rubble_half', scale: 0.42, radius: 0.5, breaks: false },
  candles: { model: 'candle_triple', scale: 1.1, radius: 0.25, breaks: false },
  sword: { model: 'sword_shield_broken', scale: 0.9, radius: 0.2, breaks: false },
};

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  radius: number;
  height: number;
  breaks: boolean;
  alive: boolean;
  mesh: THREE.InstancedMesh;
  index: number;
  cell: number;
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const place = (x: number, y: number, z: number, yaw: number, s: number | [number, number, number] = 1): THREE.Matrix4 =>
  M.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, yaw), typeof s === 'number' ? S.set(s, s, s) : S.set(...s)).clone();

/** An arch cut into a slab of wall. UVs follow the wall texture. */
function archGeometry(width: number, bottom: number, top: number, open: number, spring: number, crown: number, depth: number): THREE.BufferGeometry {
  const h = width / 2;
  const s = new THREE.Shape();
  s.moveTo(-h, bottom);
  s.lineTo(-open, bottom);
  s.lineTo(-open, spring);
  s.quadraticCurveTo(-open, crown, 0, crown + 0.25);
  s.quadraticCurveTo(open, crown, open, spring);
  s.lineTo(open, bottom);
  s.lineTo(h, bottom);
  s.lineTo(h, top);
  s.lineTo(-h, top);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getZ(i)) < 0.5;
    uv.setXY(i, (p.getX(i) + (side ? p.getZ(i) : 0)) / CELL + 0.5, p.getY(i) / WALL_H);
  }
  return g;
}

const FLAME_VERT = /* glsl */ `
varying vec2 vUv;
varying float vSeed;
varying float vDist;
varying float vNear;
void main() {
  vUv = uv;
  vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vSeed = fract(c.x * 0.37 + c.z * 0.73) * 40.0;
  vec3 toCam = cameraPosition - c;
  vDist = length(toCam);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
  float s = length(instanceMatrix[0].xyz);
  // The camera can brush past a torch. Die away before the flame fills the lens.
  vec3 heart = c + vec3(0.0, clamp(toCam.y, 0.0, 0.6 * s), 0.0);
  vNear = smoothstep(0.5 * s, 1.1 * s, distance(cameraPosition, heart));
  vec3 w = c + right * position.x * s + vec3(0.0, position.y * s, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FLAME_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uHot;
uniform vec3 uCool;
uniform float uFog;
varying vec2 vUv;
varying float vSeed;
varying float vDist;
varying float vNear;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  float t = uTime + vSeed;
  float n = noise(vec2(p.x * 2.2 + vSeed, p.y * 2.6 - t * 3.1)) * 0.65 + noise(vec2(p.x * 5.0, p.y * 6.0 - t * 5.2)) * 0.35;
  p.x += (n - 0.5) * 0.75 * p.y;
  float body = 1.0 - abs(p.x) / (0.62 * pow(max(0.0, 1.0 - p.y), 0.75) * smoothstep(-0.05, 0.22, p.y) + 0.001);
  float a = smoothstep(0.0, 0.55, body * (0.65 + n * 0.8));
  float core = smoothstep(0.35, 1.0, body * (1.15 - p.y));
  vec3 col = mix(uCool, uHot, core) * (1.1 + core * 1.7);
  // Soft glow around the flame.
  vec2 g = vec2(vUv.x * 2.0 - 1.0, (vUv.y - 0.32) * 2.0);
  float halo = exp(-dot(g, g) * 5.0) * 0.16;
  float fade = exp(-pow(abs(vDist * uFog * 0.8), 2.0));
  float edge = smoothstep(1.0, 0.75, abs(vUv.x * 2.0 - 1.0)) * smoothstep(0.0, 0.08, vUv.y);
  gl_FragColor = vec4((col * a + uCool * halo * edge) * fade * vNear, 1.0);
}`;

const GATE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpen;
uniform vec3 uColor;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p * vec2(0.8, 1.0));
  float n = noise(p * 2.0 + vec2(uTime * 0.2, -uTime * 0.5)) * 0.6 + noise(p * 5.0 - vec2(0.0, uTime * 0.9)) * 0.4;
  float glow = smoothstep(1.25, 0.0, r) * (0.55 + n * 0.9);
  vec3 c = uColor * glow * (0.18 + 1.25 * uOpen);
  gl_FragColor = vec4(c, 1.0);
}`;
const PLAIN_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Everything on a floor that doesn't move by itself. */
export class Level {
  readonly group = new THREE.Group();
  readonly theme: Theme;
  readonly torchMap: TorchMap;
  private readonly glowMap: GlowMap;
  readonly props: Prop[] = [];
  readonly gate = { x: 0, z: 0, nx: 0, nz: 0, open: 0, opening: false };
  readonly moon: THREE.DirectionalLight | null = null;
  readonly gateLight: THREE.PointLight;
  private readonly wallRef = new Map<number, { mesh: THREE.InstancedMesh; index: number }>();
  private readonly pillarRef = new Map<string, { meshes: THREE.InstancedMesh; index: number }>();
  private readonly lamps: Lamp[];
  private torchMesh!: THREE.InstancedMesh;
  private flameMesh!: THREE.InstancedMesh;
  private readonly hangings = new Map<number, THREE.Object3D>();
  private readonly bars: THREE.Object3D;
  private readonly gateMat: THREE.ShaderMaterial;
  private readonly flameMat: THREE.ShaderMaterial;
  private readonly owned: { dispose(): void }[] = [];

  constructor(private readonly assets: Assets, readonly maze: Maze, readonly plan: FloorPlan, readonly spec: FloorSpec, seed: number) {
    const theme = (this.theme = THEMES[spec.id]);
    const rng = new Rng(seed ^ 0x51ed);

    // Lamps: every torch, two at the gate, and candles.
    const lamps: Lamp[] = (this.lamps = []);
    lamps.push(...plan.torches.map((t) => ({ x: t.x - DX[t.dir] * 0.6, z: t.z - DZ[t.dir] * 0.6, power: 1 })));
    const gw = maze.wallPos(plan.gateWall);
    const gd = plan.gateDir;
    this.gate.x = gw.x - DX[gd] * (WALL_T / 2);
    this.gate.z = gw.z - DZ[gd] * (WALL_T / 2);
    this.gate.nx = -DX[gd];
    this.gate.nz = -DZ[gd];
    const tx = gw.horizontal ? 1 : 0;
    const tz = gw.horizontal ? 0 : 1;
    const gateTorches = [-1.75, 1.75].map((o) => ({ x: this.gate.x + tx * o, z: this.gate.z + tz * o }));
    for (const g of gateTorches) lamps.push({ x: g.x + this.gate.nx * 0.6, z: g.z + this.gate.nz * 0.6, power: 0.75 });
    for (const p of plan.props) if (p.kind === 'candles') lamps.push({ x: p.x, z: p.z, power: 0.35 });
    this.torchMap = new TorchMap(maze, lamps);
    this.owned.push(this.torchMap);
    shared.uTorchMap.value = this.torchMap.texture;
    this.glowMap = new GlowMap(maze, plan.rings.flatMap((r, group) => [r.a, r.b].map((s) => ({ x: s.x, z: s.z, group }))));
    this.owned.push(this.glowMap);
    shared.uGlowMap.value = this.glowMap.texture;
    shared.uMazeSize.value.set(maze.w * CELL, maze.h * CELL);
    shared.uTorchColor.value.set(theme.torch).multiplyScalar(theme.torchPower);
    shared.uRim.value.set(theme.rim);

    const f = spec.id;
    const stone = (name: string, tint: number, rough: number, normal = 1.1): THREE.MeshStandardMaterial => {
      const m = litBy(new THREE.MeshStandardMaterial({
        map: assets.tex2(name), normalMap: assets.tex2(`${name}_n`), roughness: rough, metalness: 0, color: tint,
      }), 'stone');
      m.normalScale.set(normal, normal);
      if (f === 3) {
        // Ember cracks glow by themselves: reuse the picture, gated to its hottest parts by the tint.
        m.emissive.set(0xff5a18);
        m.emissiveMap = assets.tex2(name);
        m.emissiveIntensity = 0.11;
      }
      this.owned.push(m);
      return m;
    };
    const wallMat = { a: stone(`wall${f}a`, theme.wallTint, 0.9), b: stone(`wall${f}b`, theme.wallTint, 0.9), c: stone(`wall${f}c`, theme.wallTint, 0.9) };

    // Walls, split by picture.
    const box = new THREE.BoxGeometry(CELL, WALL_H, WALL_T);
    this.owned.push(box);
    const sorted: Record<'a' | 'b' | 'c', number[]> = { a: [], b: [], c: [] };
    const busy = new Set([...plan.torches.map((t) => t.wall), ...plan.tapestries.map((t) => t.wall)]);
    for (let id = 0; id < maze.walls.length; id++) {
      if (!maze.walls[id] || id === plan.gateWall) continue;
      const r = rng.next();
      sorted[!busy.has(id) && r < 0.12 ? 'c' : r < 0.55 ? 'a' : 'b'].push(id);
    }
    const tint = new THREE.Color();
    for (const k of ['a', 'b', 'c'] as const) {
      const mesh = new THREE.InstancedMesh(box, wallMat[k], Math.max(1, sorted[k].length));
      mesh.count = sorted[k].length;
      sorted[k].forEach((id, i) => {
        const p = maze.wallPos(id);
        mesh.setMatrixAt(i, place(p.x, WALL_H / 2, p.z, (p.horizontal ? 0 : Math.PI / 2) + (rng.chance(0.5) ? Math.PI : 0)));
        const v = rng.range(0.86, 1.06);
        mesh.setColorAt(i, tint.setRGB(v, v, v * rng.range(0.97, 1.02)));
        this.wallRef.set(id, { mesh, index: i });
      });
      this.addStatic(mesh);
    }

    // Pillars hide every corner and give the walls some rhythm.
    const shaft = new THREE.BoxGeometry(PILLAR, WALL_H, PILLAR);
    const cap = new THREE.BoxGeometry(PILLAR + 0.26, 0.42, PILLAR + 0.26);
    const foot = new THREE.BoxGeometry(PILLAR + 0.2, 0.32, PILLAR + 0.2);
    const squash = (g: THREE.BufferGeometry, w: number, v0: number, v1: number): void => {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.06 + uv.getX(i) * w, v0 + uv.getY(i) * (v1 - v0));
    };
    squash(shaft, 0.2, 0, 1);
    squash(cap, 0.25, 0.4, 0.475);
    squash(foot, 0.25, 0.12, 0.18);
    shaft.translate(0, WALL_H / 2, 0);
    cap.translate(0, WALL_H - 0.12, 0);
    foot.translate(0, 0.16, 0);
    const pillarGeo = BGU.mergeGeometries([shaft, cap, foot])!;
    this.owned.push(pillarGeo);
    const spots: [number, number][] = [];
    for (let y = 0; y <= maze.h; y++) for (let x = 0; x <= maze.w; x++) if (maze.hasPillar(x, y)) spots.push([x, y]);
    const pillars = new THREE.InstancedMesh(pillarGeo, wallMat.b, spots.length);
    spots.forEach(([x, y], i) => {
      pillars.setMatrixAt(i, place(x * CELL, 0, y * CELL, (rng.int(4) * Math.PI) / 2));
      const v = rng.range(0.78, 0.96);
      pillars.setColorAt(i, tint.setRGB(v, v, v));
      this.pillarRef.set(`${x},${y}`, { meshes: pillars, index: i });
    });
    this.addStatic(pillars);

    // Arches over open passages: every one underground, a scattering elsewhere.
    const archGeo = archGeometry(CELL - PILLAR + 0.1, 3.3, WALL_H, 1.95, 3.35, 4.7, 0.5);
    this.owned.push(archGeo);
    const arches: THREE.Matrix4[] = [];
    for (let c = 0; c < maze.size; c++) {
      for (const d of [1, 2] as Dir[]) {
        if (!maze.open(c, d)) continue;
        const p = maze.wallPos(maze.wallId(c, d));
        const cx = p.x / CELL;
        const cz = p.z / CELL;
        const [a, b] = p.horizontal ? [[cx - 0.5, cz], [cx + 0.5, cz]] : [[cx, cz - 0.5], [cx, cz + 0.5]];
        if (!maze.hasPillar(a[0], a[1]) || !maze.hasPillar(b[0], b[1])) continue;
        if (rng.chance(spec.roofed ? 0.75 : 0.16)) arches.push(place(p.x, 0, p.z, p.horizontal ? 0 : Math.PI / 2));
      }
    }
    if (arches.length) {
      const mesh = new THREE.InstancedMesh(archGeo, wallMat.b, arches.length);
      arches.forEach((m, i) => mesh.setMatrixAt(i, m));
      this.addStatic(mesh);
    }

    // Floor and roof.
    const plane = (name: string, tintHex: number, rough: number, tile: number): THREE.Mesh => {
      const g = new THREE.PlaneGeometry(maze.w * CELL, maze.h * CELL);
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * maze.w * CELL) / tile, (uv.getY(i) * maze.h * CELL) / tile);
      this.owned.push(g);
      const m = new THREE.Mesh(g, stone(name, tintHex, rough));
      m.position.set((maze.w * CELL) / 2, 0, (maze.h * CELL) / 2);
      m.receiveShadow = true;
      return m;
    };
    const floor = plane(`floor${f}`, theme.floorTint, theme.roughFloor, 6.3);
    floor.rotation.x = -Math.PI / 2;
    this.group.add(floor);
    if (spec.roofed) {
      const roof = plane('wall2b', 0x8d806c, 1, 5.7);
      roof.rotation.x = Math.PI / 2;
      roof.position.y = WALL_H;
      this.group.add(roof);
    }

    this.addTorches(gateTorches);
    this.flameMat = new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.uTime, uHot: { value: color(theme.flame[0]) }, uCool: { value: color(theme.flame[1]) }, uFog: { value: theme.fogDensity } },
    });
    this.owned.push(this.flameMat);
    this.addFlames(gateTorches);
    this.addTapestries();
    this.addProps();

    // The gate: a wall with an arch, bars that lift, and light beyond.
    const gate = new THREE.Group();
    const wallArch = new THREE.Mesh(archGeometry(CELL, 0, WALL_H, 1.25, 2.3, 3.5, WALL_T), wallMat.b);
    wallArch.castShadow = wallArch.receiveShadow = true;
    this.owned.push(wallArch.geometry);
    gate.add(wallArch);
    this.gateMat = new THREE.ShaderMaterial({
      vertexShader: PLAIN_VERT, fragmentShader: GATE_FRAG,
      uniforms: { uTime: shared.uTime, uOpen: { value: 0 }, uColor: { value: color(theme.gate) } },
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.9), this.gateMat);
    glow.position.set(0, 1.95, -0.3);
    gate.add(glow);
    this.owned.push(glow.geometry, this.gateMat);
    const iron = litBy(new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.5, metalness: 0.7 }), 'thing');
    this.owned.push(iron);
    this.bars = new THREE.Group();
    const vbar = new THREE.CylinderGeometry(0.055, 0.055, 3.9, 8);
    const hbar = new THREE.BoxGeometry(2.6, 0.09, 0.05);
    const spike = new THREE.ConeGeometry(0.09, 0.22, 6);
    spike.rotateX(Math.PI);
    this.owned.push(vbar, hbar, spike);
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(vbar, iron);
      b.position.set(-1.08 + i * 0.36, 2.05, 0);
      const s = new THREE.Mesh(spike, iron);
      s.position.set(-1.08 + i * 0.36, 0.1, 0);
      this.bars.add(b, s);
    }
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(hbar, iron);
      b.position.set(0, 0.6 + i * 0.72, 0);
      this.bars.add(b);
    }
    this.bars.position.z = 0.05;
    gate.add(this.bars);
    gate.position.set(gw.x, 0, gw.z);
    gate.rotation.y = yawOf(opposite(gd));
    this.group.add(gate);
    this.gateLight = new THREE.PointLight(theme.gate, 0, 14, 1.6);
    this.gateLight.position.set(this.gate.x + this.gate.nx * 0.9, 1.9, this.gate.z + this.gate.nz * 0.9);
    this.group.add(this.gateLight);

    // Sky light.
    this.group.add(new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemi));
    if (theme.moon) {
      const moon = new THREE.DirectionalLight(theme.moon.color, theme.moon.power);
      moon.castShadow = true;
      moon.shadow.mapSize.set(2048, 2048);
      const c = moon.shadow.camera;
      c.left = c.bottom = -30;
      c.right = c.top = 30;
      c.near = 1;
      c.far = 90;
      moon.shadow.bias = -0.0006;
      moon.shadow.normalBias = 0.04;
      moon.shadow.radius = 2.5;
      this.moon = moon;
      this.group.add(moon, moon.target);
    }
    if (theme.sky) {
      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(190, 40, 24),
        new THREE.MeshBasicMaterial({ map: assets.tex2('sky'), side: THREE.BackSide, fog: false, depthWrite: false, color: color(theme.sky.tint).multiplyScalar(theme.sky.power) }),
      );
      const uv = sky.geometry.getAttribute('uv');
      // The picture covers the upper sky only, twice around.
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, Math.min(1, Math.max(0, (uv.getY(i) - 0.5) * 2)));
      sky.renderOrder = -10;
      sky.name = 'sky';
      this.group.add(sky);
      this.owned.push(sky.geometry, sky.material);
    }
  }

  private addStatic(m: THREE.InstancedMesh): void {
    m.castShadow = m.receiveShadow = true;
    m.computeBoundingSphere();
    this.group.add(m);
    this.owned.push(m);
  }

  private addTorches(gateTorches: { x: number; z: number }[]): void {
    const p = this.assets.prop('torch_mounted');
    const all = [
      ...this.plan.torches.map((t) => ({ x: t.x, z: t.z, yaw: t.yaw })),
      ...gateTorches.map((g) => ({ x: g.x, z: g.z, yaw: Math.atan2(this.gate.nx, this.gate.nz) })),
    ];
    const iron = litBy(p.material.clone(), 'fixture');
    this.owned.push(iron);
    const mesh = new THREE.InstancedMesh(p.geometry, iron, all.length);
    all.forEach((t, i) => mesh.setMatrixAt(i, place(t.x, 2.35, t.z, t.yaw, 0.95)));
    mesh.computeBoundingSphere();
    this.torchMesh = mesh;
    this.group.add(mesh);
    this.owned.push(mesh);
  }

  private addFlames(gateTorches: { x: number; z: number }[]): void {
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
    this.owned.push(g);
    const spots: [number, number, number, number][] = [];
    for (const t of this.plan.torches) spots.push([t.x - DX[t.dir] * 0.4, 2.68, t.z - DZ[t.dir] * 0.4, 1.25]);
    for (const t of gateTorches) spots.push([t.x + this.gate.nx * 0.4, 2.68, t.z + this.gate.nz * 0.4, 1.25]);
    for (const p of this.plan.props) if (p.kind === 'candles') spots.push([p.x, 0.86, p.z, 0.42]);
    const mesh = new THREE.InstancedMesh(g, this.flameMat, spots.length);
    spots.forEach(([x, y, z, s], i) => mesh.setMatrixAt(i, place(x, y, z, 0, s)));
    mesh.computeBoundingSphere();
    mesh.renderOrder = 5;
    this.flameMesh = mesh;
    this.group.add(mesh);
    this.owned.push(mesh);
  }

  private addTapestries(): void {
    const tex = this.assets.tex2('tapestries');
    const mat = litBy(new THREE.MeshStandardMaterial({ map: tex, roughness: 1, side: THREE.DoubleSide }), 'thing');
    const wood = litBy(new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.8 }), 'thing');
    const rod = new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8);
    rod.rotateZ(Math.PI / 2);
    this.owned.push(mat, wood, rod);
    for (const t of this.plan.tapestries) {
      const g = new THREE.PlaneGeometry(2.35, 2.55, 14, 10);
      const p = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        const drop = 1 - v;
        p.setZ(i, 0.09 + Math.sin(u * 13 + t.art) * 0.035 * drop + drop * 0.05);
        // A ragged hem.
        if (v === 0) p.setY(i, p.getY(i) + Math.sin(u * 31 + t.art * 2) * 0.05);
        uv.setXY(i, ((t.art % 3) + u) / 3, 1 - (Math.floor(t.art / 3) + 1 - v) / 2);
      }
      g.computeVertexNormals();
      this.owned.push(g);
      const cloth = new THREE.Mesh(g, mat);
      const bar = new THREE.Mesh(rod, wood);
      bar.position.set(0, 1.28, 0.1);
      const h = new THREE.Group();
      h.add(cloth, bar);
      h.position.set(t.x, 2.75, t.z);
      h.rotation.y = t.yaw;
      h.traverse((o) => (o.receiveShadow = true));
      this.group.add(h);
      this.hangings.set(t.wall, h);
    }
  }

  private addProps(): void {
    const by = new Map<PropKind, FloorPlan['props']>();
    for (const p of this.plan.props) by.set(p.kind, [...(by.get(p.kind) ?? []), p]);
    for (const [kind, list] of by) {
      const d = PROP_MODEL[kind];
      const proto = this.assets.prop(d.model);
      const mesh = new THREE.InstancedMesh(proto.geometry, proto.material, list.length);
      const b = proto.geometry.boundingBox!;
      list.forEach((p, i) => {
        mesh.setMatrixAt(i, place(p.x, kind === 'sword' ? 0.72 : 0, p.z, p.yaw, d.scale));
        this.props.push({ kind, x: p.x, z: p.z, radius: d.radius, height: b.max.y * d.scale, breaks: d.breaks, alive: true, mesh, index: i, cell: p.cell });
      });
      this.addStatic(mesh);
    }
  }

  /** Remove a wall for good. Returns false if it can't fall. */
  smashWall(id: number): boolean {
    const ref = this.wallRef.get(id);
    if (!ref || !this.maze.walls[id] || this.maze.isOuter(id)) return false;
    this.maze.walls[id] = 0;
    ref.mesh.setMatrixAt(ref.index, M.makeScale(0, 0, 0));
    ref.mesh.instanceMatrix.needsUpdate = true;
    const p = this.maze.wallPos(id);
    for (const [ox, oz] of p.horizontal ? [[-0.5, 0], [0.5, 0]] : [[0, -0.5], [0, 0.5]]) {
      const gx = p.x / CELL + ox;
      const gz = p.z / CELL + oz;
      const pr = this.pillarRef.get(`${gx},${gz}`);
      if (pr && !this.maze.hasPillar(gx, gz)) {
        pr.meshes.setMatrixAt(pr.index, M.makeScale(0, 0, 0));
        pr.meshes.instanceMatrix.needsUpdate = true;
      }
    }
    // Whatever hung on the wall goes with it.
    this.plan.torches.forEach((t, i) => {
      if (t.wall !== id) return;
      this.lamps[i].power = 0;
      for (const m of [this.torchMesh, this.flameMesh]) {
        m.setMatrixAt(i, M.makeScale(0, 0, 0));
        m.instanceMatrix.needsUpdate = true;
      }
    });
    this.hangings.get(id)?.removeFromParent();
    this.torchMap.bake(p);
    this.glowMap.bake();
    return true;
  }

  /** A new light, baked in like the torches. */
  addLamp(x: number, z: number, power: number): void {
    this.lamps.push({ x, z, power });
    this.torchMap.bake({ x, z });
  }

  breakProp(p: Prop): void {
    p.alive = false;
    p.mesh.setMatrixAt(p.index, M.makeScale(0, 0, 0));
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, focus: THREE.Vector3): void {
    if (this.moon && this.theme.moon) {
      // Follow the player in whole steps, so the shadow edges don't shimmer.
      const sx = Math.round(focus.x / 2) * 2;
      const sz = Math.round(focus.z / 2) * 2;
      this.moon.target.position.set(sx, 0, sz);
      V.set(...this.theme.moon.dir).normalize().multiplyScalar(45);
      this.moon.position.set(sx + V.x, V.y, sz + V.z);
    }
    const sky = this.group.getObjectByName('sky');
    if (sky) {
      sky.position.set(focus.x, -8, focus.z);
      sky.rotation.y += dt * 0.004;
    }
    if (this.gate.opening && this.gate.open < 1) {
      this.gate.open = Math.min(1, this.gate.open + dt / 2.6);
      // The top of the grille is inside the wall, so shorten it as it rises rather than let it poke out above.
      const up = this.gate.open * this.gate.open;
      this.bars.position.y = up * 3.55;
      this.bars.scale.y = 1 - up * 0.62;
      this.gateMat.uniforms.uOpen.value = this.gate.open;
    }
    this.gateLight.intensity = this.gate.open * (13 + Math.sin(shared.uTime.value * 2.2) * 2.5);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.moon?.dispose();
  }
}
