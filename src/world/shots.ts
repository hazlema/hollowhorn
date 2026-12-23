import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import type { Monster } from '../actors/monster';

const SPEED = 46;
const FIRE_SPEED = 10.5;

/** How one bolt behaves. Left out, it is a plain one. */
export interface Load {
  damage?: number;
  pierces?: boolean;
  /** Can it be pulled out of a wall again? */
  keeps?: boolean;
  /** Shared by bolts that leave together, so that they count as one shot. */
  volley?: { landed: boolean; fired: boolean };
}
interface Bolt {
  load: Required<Load>;
  /** Everything it has gone through. */
  through: Set<Monster>;
  mesh: THREE.Mesh;
  p: THREE.Vector3;
  d: THREE.Vector3;
  life: number;
  stuck: boolean;
  /** Wall it is lodged in, or -1. */
  wall: number;
}
interface Fireball {
  mesh: THREE.Mesh;
  light: THREE.PointLight;
  p: THREE.Vector3;
  d: THREE.Vector3;
  damage: number;
  life: number;
  live: boolean;
}

/** Which way the bolt model points before it is turned: straight down, feathers up. */
const POINT = new THREE.Vector3(0, -1, 0);

/** Crossbow bolts and the mages' fire. */
export class Shots {
  readonly group = new THREE.Group();
  ctx!: Ctx;
  private bolts: Bolt[] = [];
  private readonly fires: Fireball[] = [];

  constructor(private readonly makeBolt: () => THREE.Mesh) {
    const core = new THREE.IcosahedronGeometry(0.17, 2);
    // Two real lights, reserved up front. Further fireballs share them.
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(core, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 4.2, 2.2) }));
      const light = new THREE.PointLight(0x5cffa0, 0, 9, 1.6);
      mesh.visible = false;
      this.group.add(mesh, light);
      this.fires.push({ mesh, light, p: mesh.position, d: new THREE.Vector3(), damage: 0, life: 0, live: false });
    }
  }

  fire(from: THREE.Vector3, to: THREE.Vector3, load: Load = {}): void {
    const d = to.clone().sub(from);
    if (d.lengthSq() < 0.01) return;
    d.normalize();
    const mesh = this.makeBolt();
    mesh.castShadow = false;
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(POINT, d);
    this.group.add(mesh);
    const full = { damage: 40, pierces: false, keeps: true, volley: { landed: false, fired: false }, ...load };
    this.bolts.push({ load: full, through: new Set(), mesh, p: mesh.position, d, life: 2.5, stuck: false, wall: -1 });
    if (!full.volley.fired) this.ctx.stats.fired++;
    full.volley.fired = true;
  }

  fireball(x: number, y: number, z: number, dx: number, dy: number, dz: number, damage: number): void {
    const f = this.fires.find((o) => !o.live) ?? this.fires[0];
    f.p.set(x, y, z);
    f.d.set(dx, dy, dz).normalize();
    f.damage = damage;
    f.life = 4;
    f.live = f.mesh.visible = true;
  }

  update(dt: number): void {
    const { maze, monsters, fx, sound, player, level, items, secrets } = this.ctx;
    const ember = player.relics.has('ember');
    for (const b of this.bolts) {
      if (b.stuck) {
        b.life -= dt;
        const dx = b.p.x - player.pos.x;
        const dz = b.p.z - player.pos.z;
        if (dx * dx + dz * dz < 1.7 * 1.7 && b.p.y < 2.8 && player.alive && player.addBolts(1)) {
          sound.play('pickup', { gain: 0.45, rate: 1.4 });
          b.life = 0;
        }
        continue;
      }
      const step = SPEED * dt;
      b.life -= dt;
      const hit = maze.raycast(b.p.x, b.p.y, b.p.z, b.d.x, b.d.y, b.d.z, step + 0.2, this.ctx.spec.roofed);
      let near = hit ? hit.t : step;
      let target: { m: (typeof monsters)[number]; head: boolean } | null = null;
      for (const m of monsters) {
        if (b.through.has(m)) continue;
        const h = m.hitBy(b.p.x, b.p.y, b.p.z, b.d.x, b.d.y, b.d.z, near);
        if (h) {
          near = h.t;
          target = { m, head: h.head };
        }
      }
      let prop: (typeof level.props)[number] | null = null;
      for (const p of level.props) {
        if (!p.alive || !p.breaks) continue;
        // Closest approach to the prop's axis.
        const t = (p.x - b.p.x) * b.d.x + (p.z - b.p.z) * b.d.z;
        if (t < 0 || t > near) continue;
        const cx = b.p.x + b.d.x * t - p.x;
        const cz = b.p.z + b.d.z * t - p.z;
        if (cx * cx + cz * cz < p.radius * p.radius && b.p.y + b.d.y * t < p.height + 0.1) {
          near = t;
          prop = p;
          target = null;
        }
      }
      if (prop) {
        items.smashProp(prop);
        b.life = 0;
        continue;
      }
      if (target) {
        const l = Math.hypot(b.d.x, b.d.z) || 1;
        target.m.hurt(b.load.damage * (target.head ? 2 : 1) * 0.7 ** b.through.size, b.d.x / l, b.d.z / l, target.head, true);
        if (ember) target.m.ignite();
        sound.play('hit_bone', { at: this.ctx.voice(target.m.pos.x, target.m.pos.z), gain: 1, rate: target.head ? 1.25 : 1 });
        if (!b.load.volley.landed) this.ctx.stats.landed++;
        b.load.volley.landed = true;
        if (b.load.pierces) {
          b.through.add(target.m);
          b.p.addScaledVector(b.d, near);
        } else b.life = 0;
        continue;
      }
      if (hit && hit.t <= step) {
        b.p.set(hit.x - b.d.x * 0.18, hit.y - b.d.y * 0.18, hit.z - b.d.z * 0.18);
        const room = hit.wall >= 0 ? secrets.at(hit.wall) : null;
        if (room) {
          secrets.reveal(room);
          sound.play('hollow', { at: this.ctx.voice(hit.x + hit.nx * 0.3, hit.z + hit.nz * 0.3), gain: 0.8, rate: 1.2 });
        }
        fx.sparks(hit.x + hit.nx * 0.05, hit.y + hit.ny * 0.05, hit.z + hit.nz * 0.05);
        sound.play('hit_stone', { at: this.ctx.voice(hit.x + hit.nx * 0.3, hit.z + hit.nz * 0.3), gain: 0.8 });
        this.ctx.noise(maze.cellAt(hit.x + hit.nx * 0.3, hit.z + hit.nz * 0.3), 2);
        // Half of them snap. The rest can be pulled out again.
        if (b.load.keeps && hit.kind !== 'ceiling' && hit.y < 2.8 && Math.random() < 0.55) {
          b.stuck = true;
          b.wall = hit.wall;
          b.life = 240;
        } else {
          b.life = 0;
          fx.emit(hit.x, hit.y, hit.z, 5, { kind: 'chip', color: 0x8a6a40, size: [0.04, 0.09], life: [0.5, 1], speed: 2.5, gravity: 10 });
        }
        continue;
      }
      b.p.addScaledVector(b.d, step);
      if (ember) fx.emit(b.p.x, b.p.y, b.p.z, 3, { kind: 'glow', color: 0xff7a22, size: [0.1, 0.26], life: [0.15, 0.4], speed: 0.6, vel: [0, 0.6, 0], grow: -0.3, power: 1.8 });
      else if (Math.random() < 0.8) fx.emit(b.p.x, b.p.y, b.p.z, 1, { kind: 'glow', color: 0xffc27a, size: [0.05, 0.1], life: [0.1, 0.22], power: 1.2 });
    }
    this.bolts = this.bolts.filter((b) => {
      if (b.life > 0) return true;
      b.mesh.removeFromParent();
      return false;
    });

    for (const f of this.fires) {
      if (!f.live) {
        f.light.intensity = Math.max(0, f.light.intensity - dt * 120);
        continue;
      }
      f.life -= dt;
      const step = FIRE_SPEED * dt;
      const hit = maze.raycast(f.p.x, f.p.y, f.p.z, f.d.x, f.d.y, f.d.z, step + 0.15);
      f.p.addScaledVector(f.d, step);
      f.light.position.copy(f.p);
      f.light.intensity = 22 + Math.random() * 8;
      fx.emit(f.p.x, f.p.y, f.p.z, 2, { kind: 'glow', color: 0x4dffa0, size: [0.25, 0.5], life: [0.2, 0.5], speed: 0.5, grow: -0.5, power: 1.4, spread: 0.12 });
      const dx = f.p.x - player.pos.x;
      const dz = f.p.z - player.pos.z;
      const touch = player.alive && !player.dodging && dx * dx + dz * dz < 0.6 * 0.6 && f.p.y < 1.95;
      if (touch) player.hurt(f.damage, f.p.x - f.d.x, f.p.z - f.d.z, 5);
      if (touch || hit || f.life <= 0) {
        f.live = f.mesh.visible = false;
        fx.emit(f.p.x, f.p.y, f.p.z, 34, { kind: 'glow', color: 0x52ffa6, size: [0.12, 0.36], life: [0.25, 0.7], speed: 5, drag: 3, power: 1.8 });
        f.light.intensity = 60;
        sound.play('burst', { at: this.ctx.voice(f.p.x - f.d.x * 0.3, f.p.z - f.d.z * 0.3), gain: 0.9 });
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.fires[0].mesh.geometry.dispose();
    for (const f of this.fires) (f.mesh.material as THREE.Material).dispose();
  }

  /** Bolts lodged in a wall drop when it falls. */
  forgetWall(id: number): void {
    for (const b of this.bolts) if (b.stuck && b.wall === id) b.p.y = 0.06;
  }
}
