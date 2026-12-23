import * as THREE from 'three';
import { CELL, type Hit, type Maze, PILLAR } from '../maze/maze';
import { shared } from './light';

/** The colour the Minotaur can't stand. */
export const RED = 1;
export const PAINTS = [
  { name: 'teal', hex: 0x1fe0c4 },
  { name: 'crimson', hex: 0xff2f45 },
  { name: 'gold', hex: 0xffbe2e },
  { name: 'violet', hex: 0xa863ff },
  { name: 'white', hex: 0xf1ede2 },
] as const;

/** Stencils by number key. Column and row pick the atlas cell, turn is in quarter turns clockwise. */
export const STENCILS = [
  { name: 'Left', c: 3, r: 2, turn: 3 },
  { name: 'Ahead', c: 0, r: 0, turn: 0 },
  { name: 'Right', c: 3, r: 2, turn: 1 },
  { name: 'Cross', c: 1, r: 0, turn: 0 },
  { name: 'Skull', c: 2, r: 0, turn: 0 },
  { name: 'Ring', c: 0, r: 1, turn: 0 },
  { name: 'Eye', c: 1, r: 1, turn: 0 },
  { name: 'Riddle', c: 2, r: 1, turn: 0 },
] as const;

const BLOBS = [[3, 0], [3, 1], [0, 2], [1, 2]] as const;
const DRIP = [2, 2] as const;
const MAX = 9000;
const LIFT = 0.012;

export interface Mark {
  x: number;
  z: number;
  cell: number;
  color: number;
  stencil: number;
}

const VERT = /* glsl */ `
attribute vec4 aCell; // atlas column, row, alpha, birth time
attribute vec3 aColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vFog;
varying float vFresh;
uniform float uTime;
void main() {
  vUv = (vec2(aCell.x, 2.0 - aCell.y) + uv) / vec2(4.0, 3.0);
  vColor = aColor;
  float age = uTime - aCell.w;
  vec3 p = position;
  // Drips run down over their first couple of seconds.
  if (aCell.x > 1.5 && aCell.x < 2.5 && aCell.y > 1.5) p.y = 0.5 - (0.5 - p.y) * min(1.0, 0.08 + age * 0.55);
  vAlpha = aCell.z * min(1.0, age * 14.0 + 0.2);
  vFresh = exp(-age * 1.6);
  vec4 mv = viewMatrix * instanceMatrix * vec4(p, 1.0);
  vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uFogDensity;
uniform vec3 uFogColor;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vFog;
varying float vFresh;
void main() {
  float a = texture2D(uAtlas, vUv).r * vAlpha;
  if (a < 0.01) discard;
  // Alchemist's paint gives off its own light, brightest while wet.
  vec3 c = vColor * (0.78 + 0.9 * vFresh);
  float fog = 1.0 - exp(-pow(abs(uFogDensity * 0.72 * vFog), 2.0));
  gl_FragColor = vec4(mix(c, uFogColor, fog), a * 0.94);
}`;

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const M = new THREE.Matrix4();

/** Freehand spraying and stencils, on walls, pillars and floor. The oldest paint is recycled past the cap. */
export class Paint {
  readonly mesh: THREE.InstancedMesh;
  readonly marks: Mark[] = [];
  /** Colour name last used in each cell, for the narrator. */
  readonly byCell = new Map<number, string>();
  sprayed = 0;
  /** Told about every touch of paint, and how much of it: seconds of spraying, or one for a stencil. */
  onMark: ((hit: Hit, color: number, amount: number) => void) | null = null;
  private readonly cellAttr: THREE.InstancedBufferAttribute;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly wallOf = new Int32Array(MAX).fill(-1);
  private next = 0;
  private last: Hit | null = null;
  private linger = 0;
  private readonly col = new THREE.Color();

  constructor(private readonly maze: Maze, atlas: THREE.Texture, fogColor: number, fogDensity: number) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.cellAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    geo.setAttribute('aCell', this.cellAttr);
    geo.setAttribute('aColor', this.colorAttr);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uAtlas: { value: atlas }, uTime: shared.uTime, uFogColor: { value: new THREE.Color(fogColor) }, uFogDensity: { value: fogDensity } },
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Lift the nozzle, so the next spray doesn't join up with this one. */
  lift(): void {
    this.last = null;
    this.linger = 0;
  }

  /** Spray at a spot. Call every frame while the trigger is held. */
  spray(hit: Hit, color: number, dt: number, distance: number): void {
    const size = 0.34 + distance * 0.075;
    const gap = size * 0.2;
    const p = this.last;
    const joined = p && p.nx === hit.nx && p.ny === hit.ny && p.nz === hit.nz && Math.hypot(p.x - hit.x, p.y - hit.y, p.z - hit.z) < 1.6;
    if (joined) {
      const d = Math.hypot(p.x - hit.x, p.y - hit.y, p.z - hit.z);
      const n = Math.floor(d / gap);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        this.blob({ ...hit, x: p.x + (hit.x - p.x) * t, y: p.y + (hit.y - p.y) * t, z: p.z + (hit.z - p.z) * t }, color, size, 0.8);
      }
      if (n > 0) {
        this.last = { ...hit };
        this.linger = Math.max(0, this.linger - d * 2);
      } else {
        // Holding still builds the paint up until it runs.
        this.linger += dt;
        if (Math.random() < dt * 14) this.blob(hit, color, size * 1.05, 0.5);
        if (hit.ny === 0 && this.linger > 0.22 && Math.random() < dt * 9) this.drip(hit, color, size);
      }
    } else {
      this.blob(hit, color, size, 0.85);
      this.last = { ...hit };
    }
    if (hit.ny === 0 && Math.random() < dt * 1.5) this.drip(hit, color, size);
    this.note(hit, color, -1, dt);
    this.sprayed += dt;
  }

  /** Stamp a stencil. On the floor it turns to face the way you look. */
  stamp(hit: Hit, color: number, stencil: number, yaw: number): void {
    const s = STENCILS[stencil];
    const size = hit.kind === 'pillar' ? 0.95 : 1.55;
    const at = { ...hit };
    if (hit.kind === 'pillar') {
      // Centre it on the pillar's face.
      const px = Math.round((hit.x - hit.nx * (PILLAR / 2)) / CELL) * CELL;
      const pz = Math.round((hit.z - hit.nz * (PILLAR / 2)) / CELL) * CELL;
      if (hit.nx !== 0) at.z = pz;
      else if (hit.nz !== 0) at.x = px;
    }
    const turn = hit.ny > 0 ? s.turn - ((yaw + Math.PI) * 2) / Math.PI : s.turn;
    // Drawn long on the floor, like road markings, so it still reads from a low angle.
    const long = hit.ny > 0 ? 1.85 : 1;
    this.put(at, size * (s.turn % 2 ? long : 1), size * (s.turn % 2 ? 1 : long), s.c, s.r, 1, color, turn, 0);
    if (s.turn && hit.ny === 0) for (let i = 0; i < 3; i++) this.drip({ ...at, y: at.y - size * 0.05 }, color, size * 0.5);
    this.note(hit, color, stencil, 1);
  }

  private note(hit: Hit, color: number, stencil: number, amount: number): void {
    this.onMark?.(hit, color, amount);
    const x = hit.x + hit.nx * 0.5;
    const z = hit.z + hit.nz * 0.5;
    const cell = this.maze.cellAt(x, z);
    this.byCell.set(cell, PAINTS[color].name);
    const m = this.marks[this.marks.length - 1];
    if (stencil < 0 && m && m.stencil < 0 && m.color === color && Math.hypot(m.x - x, m.z - z) < 0.7) return;
    this.marks.push({ x, z, cell, color, stencil });
  }

  private blob(hit: Hit, color: number, size: number, alpha: number): void {
    // On a pillar the overspray must not hang in mid-air.
    if (hit.kind === 'pillar') {
      const u = hit.nx !== 0 ? hit.z : hit.x;
      const off = Math.abs(u - Math.round(u / CELL) * CELL);
      size = Math.min(size, Math.max(0.12, (PILLAR / 2 - off) * 2 + 0.16));
    }
    const [c, r] = BLOBS[Math.floor(Math.random() * BLOBS.length)];
    this.put(hit, size, size, c, r, alpha * (0.75 + Math.random() * 0.25), color, Math.random() * 4, Math.random() * 0.004);
  }

  private drip(hit: Hit, color: number, size: number): void {
    const side = (Math.random() - 0.5) * size * 0.55;
    const len = Math.min(hit.y - 0.02, 0.18 + Math.random() * 0.65);
    if (len < 0.1) return;
    const at = { ...hit, x: hit.x - hit.nz * side, z: hit.z + hit.nx * side, y: hit.y - len / 2 - size * 0.1 };
    this.put(at, 0.045 + Math.random() * 0.03, len, DRIP[0], DRIP[1], 0.95, color, 0, 0.002);
  }

  private put(h: Hit, w: number, t: number, c: number, r: number, alpha: number, color: number, quarter: number, lift: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    Z.set(h.nx, h.ny, h.nz);
    if (h.ny !== 0) Y.set(0, 0, -1);
    else Y.set(0, 1, 0);
    Y.applyAxisAngle(Z, (-quarter * Math.PI) / 2);
    X.crossVectors(Y, Z);
    const l = LIFT + lift;
    M.makeBasis(X.multiplyScalar(w), Y.multiplyScalar(t), Z);
    M.setPosition(h.x + h.nx * l, h.y + h.ny * l, h.z + h.nz * l);
    this.mesh.setMatrixAt(i, M);
    this.cellAttr.setXYZW(i, c, r, alpha, shared.uTime.value);
    this.col.setHex(PAINTS[color].hex);
    this.colorAttr.setXYZ(i, this.col.r, this.col.g, this.col.b);
    this.wallOf[i] = h.wall;
    this.mesh.instanceMatrix.needsUpdate = this.cellAttr.needsUpdate = this.colorAttr.needsUpdate = true;
  }

  /** Paint vanishes with the wall it was on. */
  forgetWall(id: number): void {
    M.makeScale(0, 0, 0);
    for (let i = 0; i < this.mesh.count; i++) if (this.wallOf[i] === id) this.mesh.setMatrixAt(i, M);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
