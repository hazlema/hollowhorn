import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import type { Monster } from '../actors/monster';
import { DX, DZ, WALL_H } from '../maze/maze';
import type { FloorPlan } from '../maze/populate';
import { ARM, bladeAngle, bladeAt, bladeHits, onPlate, PLATE, SpikePlate } from '../maze/traps';
import { litBy } from './light';

/** Wounds. Bones are brittle, so they come off worse. */
const SPIKES = { you: 24, them: 65 };
const BLADE = { you: 30, them: 75 };
const ROWS = 5;
const TALL = 1.05;
const PIVOT = WALL_H - 0.26;

interface Plate {
  x: number;
  z: number;
  plate: SpikePlate;
  slab: THREE.Mesh;
  first: number;
  drawn: number;
  /** Who has been struck since the spikes last came up. */
  hurt: Set<unknown>;
}
interface Swinger {
  x: number;
  z: number;
  /** Along the corridor, and across it. */
  ax: number;
  az: number;
  phase: number;
  arm: THREE.Object3D;
  side: number;
  spared: Map<unknown, number>;
}

/** An iron-bound slab with rows of holes. Worn, but anyone who looks down can tell what it is. */
function slabTexture(): THREE.CanvasTexture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#57514c';
  g.fillRect(0, 0, N, N);
  // Grain and scratches, the same every time.
  let s = 7;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(20,16,12,${r() * 0.16})` : `rgba(190,180,165,${r() * 0.12})`;
    g.fillRect(r() * N, r() * N, 2 + r() * 22, 1 + r() * 3);
  }
  g.strokeStyle = '#2b2522';
  g.lineWidth = 34;
  g.strokeRect(9, 9, N - 18, N - 18);
  g.strokeStyle = '#6d635c';
  g.lineWidth = 3;
  g.strokeRect(28, 28, N - 56, N - 56);
  for (const x of [18, N / 2, N - 18]) for (const y of [18, N / 2, N - 18]) {
    g.fillStyle = '#857a70';
    g.beginPath();
    g.arc(x, y, 8, 0, 7);
    g.fill();
  }
  for (let i = 0; i < ROWS; i++) for (let k = 0; k < ROWS; k++) {
    const [x, y] = [((i + 0.5) / ROWS) * (N - 90) + 45, ((k + 0.5) / ROWS) * (N - 90) + 45];
    g.fillStyle = '#4a2018';
    g.globalAlpha = 0.35 + r() * 0.3;
    g.beginPath();
    g.ellipse(x + r() * 8 - 4, y + r() * 8 - 4, 26 + r() * 8, 22 + r() * 10, r() * 3, 0, 7);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = '#060403';
    g.beginPath();
    g.arc(x, y, 16, 0, 7);
    g.fill();
    g.strokeStyle = '#8c8075';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(x, y, 17, 0.3, 2.6);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Old steel: hammered, scratched along the swing, and not entirely clean. */
function steelTexture(): THREE.CanvasTexture {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  let s = 23;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#7b8085';
  g.fillRect(0, 0, N, N);
  for (let i = 0; i < 150; i++) {
    const [x, y, q] = [r() * N, r() * N, 5 + r() * 17];
    const b = g.createRadialGradient(x, y, 0, x, y, q);
    const dark = r() < 0.6;
    b.addColorStop(0, dark ? 'rgba(38, 36, 36, 0.36)' : 'rgba(176, 182, 188, 0.28)');
    b.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = b;
    g.fillRect(x - q, y - q, q * 2, q * 2);
  }
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = r() < 0.5 ? 'rgba(20, 20, 22, 0.4)' : 'rgba(208, 214, 220, 0.3)';
    g.lineWidth = 0.6 + r();
    const [x, y, l] = [r() * N, r() * N, 10 + r() * 50];
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y + (r() - 0.5) * 9);
    g.stroke();
  }
  for (let i = 0; i < 34; i++) {
    g.fillStyle = `rgba(74, 16, 10, ${0.2 + r() * 0.35})`;
    g.beginPath();
    g.ellipse(r() * N, N * (0.68 + r() * 0.28), 3 + r() * 12, 3 + r() * 17, 0, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // Shapes are mapped by their own metres.
  t.repeat.set(0.75, 0.9);
  t.offset.set(0.5, 0.5);
  return t;
}

/** A broad crescent, sharp edge down. */
function crescent(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.12, 0.42);
  s.quadraticCurveTo(-0.2, 0.12, -0.62, 0.2);
  s.quadraticCurveTo(-0.56, -0.34, 0, -0.42);
  s.quadraticCurveTo(0.56, -0.34, 0.62, 0.2);
  s.quadraticCurveTo(0.2, 0.12, 0.12, 0.42);
  s.closePath();
  return s;
}

const M = new THREE.Matrix4();

/** Everything on a floor that hurts whoever isn't looking. */
export class Traps {
  readonly group = new THREE.Group();
  /** Cells the dead know to keep out of, unless they are chasing you. */
  readonly cells: ReadonlySet<number>;
  ctx!: Ctx;
  private readonly plates: Plate[];
  private readonly blades: Swinger[];
  private readonly spikes: THREE.InstancedMesh;
  private readonly owned: { dispose(): void }[] = [];
  private taught = false;

  constructor(plan: FloorPlan) {
    this.cells = new Set([...plan.spikes, ...plan.blades].map((t) => t.cell));
    const own = <T extends { dispose(): void }>(o: T): T => {
      this.owned.push(o);
      return o;
    };
    const iron = own(litBy(new THREE.MeshStandardMaterial({ color: 0x5d6166, roughness: 0.42, metalness: 0.45 }), 'thing'));
    const slab = own(litBy(new THREE.MeshStandardMaterial({ map: own(slabTexture()), roughness: 0.8 }), 'stone'));

    // Spike plates.
    const slabGeo = own(new THREE.BoxGeometry(PLATE * 2, 0.08, PLATE * 2));
    const cone = own(new THREE.ConeGeometry(0.055, TALL, 6).translate(0, TALL / 2, 0));
    this.spikes = own(new THREE.InstancedMesh(cone, iron, Math.max(1, plan.spikes.length * ROWS * ROWS)));
    this.spikes.count = plan.spikes.length * ROWS * ROWS;
    this.spikes.castShadow = true;
    this.spikes.frustumCulled = false;
    this.plates = plan.spikes.map((p, i) => {
      const mesh = new THREE.Mesh(slabGeo, slab);
      mesh.position.set(p.x, -0.012, p.z);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      const o: Plate = { x: p.x, z: p.z, plate: new SpikePlate(), slab: mesh, first: i * ROWS * ROWS, drawn: -1, hurt: new Set() };
      this.raise(o);
      return o;
    });
    this.group.add(this.spikes);

    // Blades.
    const steel = own(litBy(new THREE.MeshStandardMaterial({ map: own(steelTexture()), color: 0x9a9da1, roughness: 0.34, metalness: 0.45 }), 'close'));
    const bright = own(litBy(new THREE.MeshStandardMaterial({ color: 0xc4ccd4, roughness: 0.2, metalness: 0.3, emissive: 0x2a3138 }), 'close'));
    const wood = own(litBy(new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.85 }), 'thing'));
    const beam = own(new THREE.BoxGeometry(4.9, 0.32, 0.36));
    const hub = own(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 12).rotateX(Math.PI / 2));
    const rod = own(new THREE.CylinderGeometry(0.045, 0.06, ARM - 0.3, 8).translate(0, -(ARM - 0.3) / 2, 0));
    const shape = crescent();
    const head = own(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 1, curveSegments: 12 }).translate(0, -ARM, -0.025));
    // The honed edge: a thin rind along the lower curve that catches what light there is.
    const rind = new THREE.Shape();
    rind.moveTo(-0.645, 0.2);
    rind.quadraticCurveTo(-0.58, -0.37, 0, -0.45);
    rind.quadraticCurveTo(0.58, -0.37, 0.645, 0.2);
    rind.quadraticCurveTo(0.52, -0.27, 0, -0.345);
    rind.quadraticCurveTo(-0.52, -0.27, -0.645, 0.2);
    const edge = own(new THREE.ExtrudeGeometry(rind, { depth: 0.062, bevelEnabled: false, curveSegments: 12 }).translate(0, -ARM, -0.031 - 0.02));
    const edge2 = own(edge.clone().translate(0, 0, 0.04));
    this.blades = plan.blades.map((b) => {
      const root = new THREE.Group();
      root.position.set(b.x, PIVOT, b.z);
      // Turned so that its own x runs across the corridor.
      root.rotation.y = Math.atan2(DX[b.dir], DZ[b.dir]);
      const arm = new THREE.Group();
      arm.add(new THREE.Mesh(rod, steel), new THREE.Mesh(head, steel), new THREE.Mesh(edge, bright), new THREE.Mesh(edge2, bright));
      root.add(new THREE.Mesh(beam, wood), new THREE.Mesh(hub, steel), arm);
      root.traverse((o) => (o.castShadow = o.receiveShadow = true));
      this.group.add(root);
      return { x: b.x, z: b.z, ax: DX[b.dir], az: DZ[b.dir], phase: b.phase, arm, side: 0, spared: new Map() };
    });
  }

  /** The trap you are about to walk into, for the first-time warning. */
  nearest(x: number, z: number): { kind: 'spikes' | 'blade'; x: number; z: number; d: number } | null {
    let best: { kind: 'spikes' | 'blade'; x: number; z: number; d: number } | null = null;
    for (const [kind, list] of [['spikes', this.plates], ['blade', this.blades]] as const) for (const t of list) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (!best || d < best.d) best = { kind, x: t.x, z: t.z, d };
    }
    return best;
  }

  private raise(p: Plate): void {
    const h = p.plate.height;
    if (h === p.drawn) return;
    p.drawn = h;
    for (let i = 0; i < ROWS * ROWS; i++) {
      const u = (((i % ROWS) + 0.5) / ROWS - 0.5) * PLATE * 2 * 0.824;
      const v = ((Math.floor(i / ROWS) + 0.5) / ROWS - 0.5) * PLATE * 2 * 0.824;
      // At rest the tips wait just below the holes.
      this.spikes.setMatrixAt(p.first + i, M.makeTranslation(p.x + u, -TALL - 0.02 + h * (TALL + 0.02), p.z + v));
    }
    this.spikes.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    const { player, monsters, sound, fx, stats } = this.ctx;
    for (const p of this.plates) {
      const on: Monster[] = [];
      let you = false;
      if (Math.abs(player.pos.x - p.x) + Math.abs(player.pos.z - p.z) < 40) {
        you = player.alive && onPlate(p.x, p.z, player.pos.x, player.pos.z, 0);
        for (const m of monsters) if (m.alive && onPlate(p.x, p.z, m.pos.x, m.pos.z, 0.1)) on.push(m);
      }
      const now = p.plate.update(dt, you || on.length > 0);
      const at = this.ctx.voice(p.x, p.z);
      if (now === 'click') {
        p.slab.position.y = -0.03;
        sound.play('trap_click', { at, gain: 1.3 });
        // You feel it give under your boot.
        if (you) fx.kick(0.14);
      } else if (now === 'up') {
        p.hurt.clear();
        sound.play('trap_spikes', { at, gain: 1 });
        fx.emit(p.x, 0.1, p.z, 12, { kind: 'smoke', color: 0x5a5048, size: [0.3, 0.6], life: [0.3, 0.8], speed: 1.4, grow: 0.8, alpha: 0.3, spread: 1.3 });
        this.ctx.noise(this.ctx.maze.cellAt(p.x, p.z), 3);
      } else if (now === 'ready') p.slab.position.y = -0.012;
      if (p.plate.sharp) {
        // Rolling clears them. Rolling to a stop on top of them does not.
        if (you && !p.hurt.has(player) && player.hurt(SPIKES.you, p.x, p.z, 1.5)) p.hurt.add(player);
        for (const m of on) {
          if (p.hurt.has(m)) continue;
          p.hurt.add(m);
          m.hurt(SPIKES.them, 0, 0, false, false, 'maze');
          this.lesson(m);
          sound.play('hit_bone', { at, gain: 0.9 });
        }
      }
      this.raise(p);
    }

    for (const b of this.blades) {
      const t = stats.time;
      const angle = bladeAngle(t, b.phase);
      b.arm.rotation.z = angle;
      const far = Math.hypot(player.pos.x - b.x, player.pos.z - b.z);
      // The whoosh takes a moment to swell, so it starts just before the blade comes through the middle.
      const lead = bladeAngle(t + 0.22, b.phase) > 0 ? 1 : -1;
      if (lead !== b.side) {
        if (b.side && far < 18) sound.play('trap_blade', { at: this.ctx.voice(b.x, b.z), gain: 0.5, range: 16, gap: 0.2 });
        b.side = lead;
      }
      const speed = Math.sign(bladeAt(t + 0.02, b.phase) - bladeAt(t, b.phase));
      // Across the corridor is a quarter turn from along it.
      const [cx, cz] = [b.az, -b.ax];
      const hits = (x: number, z: number, r: number): boolean => bladeHits(t, b.phase, (x - b.x) * b.ax + (z - b.z) * b.az, (x - b.x) * cx + (z - b.z) * cz, r);
      const again = (who: unknown): boolean => t > (b.spared.get(who) ?? -1);
      if (player.alive && again(player) && hits(player.pos.x, player.pos.z, 0.42) && player.hurt(BLADE.you, player.pos.x - cx * speed - b.ax * 0.3, player.pos.z - cz * speed - b.az * 0.3, 7)) {
        b.spared.set(player, t + 0.9);
        sound.play('hit_bone', { at: this.ctx.voice(b.x, b.z), gain: 0.7, rate: 0.7 });
      }
      for (const m of monsters) {
        if (!m.alive || !again(m) || !hits(m.pos.x, m.pos.z, m.spec.radius)) continue;
        b.spared.set(m, t + 0.9);
        m.hurt(BLADE.them, cx * speed, cz * speed, false, true, 'maze');
        this.lesson(m);
        sound.play('hit_bone', { at: this.ctx.voice(m.pos.x, m.pos.z), gain: 1, rate: 0.8 });
      }
    }
  }

  /** The first time you see a trap do your work for you. */
  private lesson(m: Monster): void {
    if (this.taught || m.kind === 'minotaur' || m.distance() > 14) return;
    this.taught = true;
    this.ctx.say('It never looked down. They don’t, once they have seen you.', 5);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
