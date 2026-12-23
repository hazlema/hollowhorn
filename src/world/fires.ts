import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import type { FloorPlan } from '../maze/populate';
import { litBy } from './light';

export interface Fire {
  x: number;
  z: number;
  cell: number;
  /** What you bump into is round, and centred nearer the wall, so you slide past and can't get wedged behind. */
  bump: { x: number; z: number; r: number };
  lit: boolean;
}
const RIM = 1.02;

/** Cold braziers that somebody ought to light. */
export class Fires {
  readonly group = new THREE.Group();
  readonly list: Fire[];
  ctx!: Ctx;
  private readonly owned: { dispose(): void }[] = [];
  private due = 0;

  constructor(plan: FloorPlan) {
    this.list = plan.fires.map((f) => ({ x: f.x, z: f.z, cell: f.cell, bump: { x: f.x - Math.sin(f.yaw) * 0.4, z: f.z - Math.cos(f.yaw) * 0.4, r: 0.75 }, lit: false }));
    if (!this.list.length) return;
    const own = <T extends { dispose(): void }>(o: T): T => {
      this.owned.push(o);
      return o;
    };
    const iron = own(litBy(new THREE.MeshStandardMaterial({ color: 0x4d4a48, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide }), 'thing'));
    const coal = own(litBy(new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 1, flatShading: true }), 'thing'));
    const bowl = own(new THREE.LatheGeometry([[0.08, 0.62], [0.3, 0.66], [0.47, 0.8], [0.55, RIM], [0.6, RIM], [0.6, RIM - 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 14));
    const leg = own(new THREE.CylinderGeometry(0.035, 0.05, 0.86, 6).translate(0, 0.4, 0));
    const lump = own(new THREE.IcosahedronGeometry(0.17, 0));
    for (const f of plan.fires) {
      const g = new THREE.Group();
      g.position.set(f.x, 0, f.z);
      g.rotation.y = f.yaw;
      g.add(new THREE.Mesh(bowl, iron));
      for (let i = 0; i < 3; i++) {
        const l = new THREE.Mesh(leg, iron);
        const a = (i / 3) * Math.PI * 2;
        l.position.set(Math.sin(a) * 0.34, 0, Math.cos(a) * 0.34);
        l.rotation.set(-Math.cos(a) * 0.28, 0, Math.sin(a) * 0.28);
        g.add(l);
      }
      for (let i = 0; i < 7; i++) {
        const c = new THREE.Mesh(lump, coal);
        const a = i * 2.4;
        const r = i ? 0.27 : 0;
        c.position.set(Math.sin(a) * r, 0.92 + (i ? 0 : 0.08), Math.cos(a) * r);
        c.rotation.set(i * 1.3, i * 2.1, 0);
        g.add(c);
      }
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
      });
      this.group.add(g);
    }
  }

  /** A cold one within reach. */
  near(x: number, z: number): Fire | null {
    return this.list.find((f) => !f.lit && Math.hypot(f.x - x, f.z - z) < 2) ?? null;
  }

  light(f: Fire): void {
    if (f.lit) return;
    f.lit = true;
    const { fx, sound, level } = this.ctx;
    level.addLamp(f.x, f.z, 1.15);
    sound.play('ignite', { gain: 1, rate: 0.8 });
    fx.flash(f.x, 1.8, f.z, 0xffa040, 26, 1.2);
    fx.emit(f.x, RIM, f.z, 40, { kind: 'glow', color: 0xffa040, size: [0.08, 0.24], life: [0.4, 1.3], speed: 2.6, vel: [0, 2, 0], drag: 1.5, power: 2 });
    this.ctx.onFire();
  }

  update(dt: number): void {
    const { player, fx } = this.ctx;
    this.due += dt;
    const beat = this.due > 0.035;
    if (beat) this.due = 0;
    for (const f of this.list) {
      if (!beat || Math.hypot(f.x - player.pos.x, f.z - player.pos.z) > 30) continue;
      const [a, r] = [Math.random() * 6.28, Math.random() * 0.36];
      const [x, z] = [f.x + Math.cos(a) * r, f.z + Math.sin(a) * r];
      if (f.lit) {
        fx.emit(x, RIM - 0.02, z, 1, { kind: 'glow', color: 0xff8a34, size: [0.35, 0.65], life: [0.3, 0.75], vel: [0, 1.7, 0], speed: 0.25, grow: -0.6, power: 1.1 });
        if (Math.random() < 0.12) fx.emit(x, RIM + 0.3, z, 1, { kind: 'glow', color: 0xffb050, size: [0.03, 0.06], life: [0.8, 1.8], vel: [0, 1.8, 0], speed: 0.8, power: 3 });
        // A cold one gives off a little pale light, so you notice it.
      } else if (Math.random() < 0.3) fx.emit(x, RIM, z, 1, { kind: 'glow', color: 0x9fc4ff, size: [0.05, 0.11], life: [0.8, 1.7], vel: [0, 0.45, 0], speed: 0.1, power: 1.6 });
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
