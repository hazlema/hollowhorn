import * as THREE from 'three';
import type { CharacterName, PropName } from '../core/assets';
import type { MonsterKind } from '../maze/floors';
import { BURN, stealth } from '../maze/relics';
import type { Whiff } from '../maze/scent';
import type { Ctx } from './context';
import { litBy } from '../world/light';
import { Rig } from './rig';

export interface Kind {
  model: CharacterName;
  hp: number;
  walk: number;
  run: number;
  radius: number;
  height: number;
  /** Lowest point that counts as a head shot. */
  headAt: number;
  scale: number;
  damage: number;
  range: number;
  attack: string;
  attackSpeed: number;
  /** Fraction of the attack at which it lands. */
  strike: number;
  rest: number;
  idleClip?: string;
  walkClip: string;
  runClip: string;
  right?: PropName;
  left?: PropName;
}

export const KINDS: Record<Exclude<MonsterKind, 'minotaur'>, Kind> = {
  minion: {
    model: 'skeleton_minion', hp: 40, walk: 1.1, run: 3.7, radius: 0.45, height: 1.85, headAt: 1.12, scale: 0.86, damage: 10, range: 1.75,
    attack: '1H_Melee_Attack_Chop', attackSpeed: 1.05, strike: 0.46, rest: 0.55, walkClip: 'Walking_D_Skeletons', runClip: 'Running_C', right: 'skeleton_blade',
  },
  rogue: {
    model: 'skeleton_rogue', hp: 55, walk: 1.7, run: 5.3, radius: 0.42, height: 1.85, headAt: 1.12, scale: 0.86, damage: 9, range: 1.8,
    attack: 'Dualwield_Melee_Attack_Slice', attackSpeed: 1.5, strike: 0.45, rest: 0.35, walkClip: 'Walking_D_Skeletons', runClip: 'Running_A', right: 'skeleton_blade', left: 'skeleton_blade',
  },
  warrior: {
    model: 'skeleton_warrior', hp: 130, walk: 1.0, run: 3.0, radius: 0.55, height: 2.1, headAt: 1.32, scale: 1.0, damage: 20, range: 2.1,
    attack: '1H_Melee_Attack_Slice_Diagonal', attackSpeed: 0.8, strike: 0.48, rest: 0.8, walkClip: 'Walking_D_Skeletons', runClip: 'Running_C', right: 'skeleton_axe', left: 'skeleton_shield_large_a',
  },
  mage: {
    model: 'skeleton_mage', hp: 50, walk: 1.0, run: 2.4, radius: 0.45, height: 1.95, headAt: 1.15, scale: 0.9, damage: 14, range: 15,
    attack: 'Spellcast_Shoot', attackSpeed: 0.75, strike: 0.5, rest: 1.7, walkClip: 'Walking_D_Skeletons', runClip: 'Walking_D_Skeletons', right: 'skeleton_staff',
  },
};

/** The same creature in more of a hurry. */
export const hasty = (k: Kind, pace: number): Kind => ({ ...k, run: k.run * pace, attackSpeed: k.attackSpeed * pace, rest: k.rest / pace });
/** The same creature, but bigger, tougher and harder on you. */
export const mighty = (k: Kind): Kind => ({ ...k, hp: k.hp * 2.4, scale: k.scale * 1.22, height: k.height * 1.2, headAt: k.headAt * 1.2, radius: k.radius * 1.1, damage: k.damage * 1.25, range: k.range * 1.1 });

let crown: { geo: THREE.BufferGeometry; mat: THREE.Material } | null = null;
/** A ring of eight points, shared by everyone who ever wears one. */
function crownParts(): { geo: THREE.BufferGeometry; mat: THREE.Material } {
  if (crown) return crown;
  const N = 16;
  const at: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const top = i % 2 ? 0.3 : 0.13;
    at.push(Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4, Math.sin(a) * 0.47, top, Math.cos(a) * 0.47);
    if (i < N) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = litBy(new THREE.MeshStandardMaterial({ color: 0xe0a63c, metalness: 0.5, roughness: 0.35, emissive: 0x6a4206, side: THREE.DoubleSide }), 'thing');
  return (crown = { geo, mat });
}

type State = 'sleep' | 'wake' | 'roam' | 'chase' | 'attack' | 'stun' | 'dead';

export const turn = (from: number, to: number, step: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-step, Math.min(step, d));
};

export class Monster {
  readonly spec: Kind;
  readonly rig: Rig;
  readonly root = new THREE.Group();
  readonly pos: THREE.Vector3;
  hp: number;
  readonly maxHp: number;
  yaw: number;
  state: State;
  /** Seconds left on fire. */
  protected burning = 0;
  private readonly trod = new THREE.Vector2();
  private foot = 1;
  protected t = 0;
  protected struck = false;
  protected rest = 0;
  protected flash = 0;
  protected stepGap = 0;
  protected readonly push = new THREE.Vector2();
  private goal = -1;
  private lost = 0;
  private strafe = 0;
  gone = false;
  /** One with a name wears a crown, and takes some killing. */
  title: string | null = null;
  /** Bent over your paint, with its back to the world. */
  nosing = false;
  /** What finished it. */
  killer: 'you' | 'maze' = 'you';
  /** When it last looked at the paint in each cell. */
  private readonly sniffed = new Map<number, number>();
  private smell: Whiff | null = null;

  constructor(protected readonly ctx: Ctx, readonly kind: MonsterKind, kin: Kind, x: number, z: number, yaw: number, asleep: boolean) {
    const spec = (this.spec = hasty(kin, ctx.hard.pace));
    this.rig = new Rig(ctx.assets.character(spec.model), ctx.assets.shared);
    this.rig.root.scale.setScalar(spec.scale);
    this.root.add(this.rig.root);
    this.pos = this.root.position.set(x, 0, z);
    this.yaw = this.root.rotation.y = yaw;
    this.hp = this.maxHp = Math.round(spec.hp * ctx.hard.foeHp);
    this.trod.set(x, z);
    // Old bones: a little darker than the models come, so torchlight doesn't bleach them.
    if (kind !== 'minotaur') for (const m of this.rig.materials()) if (m.map) m.color.setHex(0xa39c8e);
    if (spec.right) this.arm('handslotr', spec.right);
    if (spec.left) this.arm('handslotl', spec.left);
    if (asleep) {
      this.state = 'sleep';
      this.rig.both('Skeletons_Inactive_Floor_Pose');
    } else {
      this.state = 'roam';
      this.rig.both(this.idle);
    }
    this.rig.update(Math.random());
  }

  /** Give it a name, and something to show for it. */
  enthrone(name: string): void {
    this.title = name;
    const { geo, mat } = crownParts();
    const c = new THREE.Mesh(geo, mat);
    c.position.y = 0.86;
    c.rotation.x = -0.08;
    this.rig.bone('head').add(c);
    for (const m of this.rig.materials()) if (m.map) m.color.setHex(0xd0a45c);
  }

  private arm(slot: string, prop: PropName): void {
    const m = this.ctx.assets.mesh(prop);
    m.receiveShadow = false;
    this.rig.bone(slot).add(m);
  }

  private get idle(): string {
    return this.spec.idleClip ?? 'Idle_B';
  }
  get cell(): number {
    return this.ctx.maze.cellAt(this.pos.x, this.pos.z);
  }
  get alive(): boolean {
    return this.state !== 'dead';
  }
  get hunting(): boolean {
    return this.state === 'chase' || this.state === 'attack' || this.state === 'stun';
  }

  protected set(s: State): void {
    this.state = s;
    this.nosing = false;
    this.t = 0;
    this.struck = false;
  }

  wake(): void {
    if (this.state === 'sleep') {
      this.set('wake');
      this.rig.both('Skeletons_Awaken_Floor', { once: true, speed: 1.5, fade: 0.05 });
      this.ctx.sound.play('bones', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.5, rate: 1.25 });
    } else if (this.state === 'roam') this.alert();
  }

  protected alert(): void {
    this.set('chase');
    this.lost = 0;
    this.ctx.sound.play('snarl', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.8, rate: this.kind === 'warrior' ? 0.8 : this.kind === 'rogue' ? 1.25 : 1, gap: 0.25 });
  }

  /** Steer to the player through the maze and return how far that point is. */
  protected walkTo(x: number, z: number, speed: number, dt: number, face = true): number {
    const dx = x - this.pos.x;
    const dz = z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const s = Math.min(d, speed * dt);
      this.pos.x += (dx / d) * s;
      this.pos.z += (dz / d) * s;
      if (face) this.yaw = turn(this.yaw, Math.atan2(dx, dz), dt * 9);
    }
    return d;
  }

  /** Where to walk next to reach the player: straight at them if there is room, else the next cell along. */
  protected waypoint(): { x: number; z: number; direct: boolean } {
    const { maze, player, nav } = this.ctx;
    return maze.toward(this.pos.x, this.pos.z, player.pos.x, player.pos.z, this.spec.radius, nav);
  }

  distance(): number {
    const p = this.ctx.player.pos;
    return Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
  }

  protected faces(yaw: number, x: number, z: number): number {
    const a = Math.atan2(x - this.pos.x, z - this.pos.z) - yaw;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  }

  update(dt: number): void {
    const { maze, player, nav } = this.ctx;
    this.t += dt;
    this.smoulder(dt);
    this.track(0.62);
    const dist = this.distance();
    const steps = nav[this.cell];
    const hush = stealth(player.relics);
    const near = dist < 34;
    this.root.visible = near;
    const sees = dist < 22 && player.alive && maze.clear(this.pos.x, this.pos.z, player.pos.x, player.pos.z);

    switch (this.state) {
      case 'sleep':
        if (player.alive && ((sees && dist < 6.5 * hush) || (steps >= 0 && steps <= 1 && dist < 4 * hush))) this.wake();
        break;
      case 'wake':
        if (this.t > this.rig.length('Skeletons_Awaken_Floor') / 1.5) this.alert();
        break;
      case 'roam':
        this.roam(dt);
        // Busy with paint, it only notices what it sees, or what all but treads on it.
        if (sees && dist < 17 && (this.faces(this.yaw, player.pos.x, player.pos.z) < 1.25 || dist < (this.nosing ? 1.2 : 6) * hush)) this.alert();
        else if (!this.nosing && player.alive && steps >= 0 && steps <= 1 && dist < 5) this.alert();
        break;
      case 'chase':
        this.chase(dt, sees, dist, steps);
        break;
      case 'attack':
        this.attack(dt, dist, sees);
        break;
      case 'stun':
        if (this.t > 0.45) this.set('chase');
        break;
      case 'dead':
        if (this.t > 7) this.pos.y -= dt * 0.25;
        if (this.t > 11) this.gone = true;
        break;
    }

    if (this.state !== 'dead' && this.state !== 'sleep') {
      this.pos.x += this.push.x * dt;
      this.pos.z += this.push.y * dt;
      this.push.multiplyScalar(Math.max(0, 1 - dt * 7));
      this.separate();
      maze.collide(this.pos, this.spec.radius);
    }
    this.root.rotation.y = this.yaw;
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5);
      for (const m of this.rig.materials()) if (m.map) m.emissive.setScalar(this.flash * 0.7);
    }
    if (near && this.title && this.alive && Math.random() < dt * 14) this.ctx.fx.emit(this.pos.x, 0.2 + Math.random() * this.spec.height, this.pos.z, 1, { kind: 'glow', color: 0xffc04a, size: [0.04, 0.09], life: [0.7, 1.5], vel: [0, 0.6, 0], speed: 0.2, spread: 0.6, power: 2 });
    if (near) this.rig.update(dt);
  }

  /** Fire goes on hurting after the bolt. */
  protected smoulder(dt: number): void {
    if (this.burning <= 0 || !this.alive) return;
    this.burning -= dt;
    this.hp -= BURN.rate * dt;
    const { fx } = this.ctx;
    const r = this.spec.radius;
    if (Math.random() < dt * 45) fx.emit(this.pos.x, this.spec.height * (0.25 + Math.random() * 0.5), this.pos.z, 1, { kind: 'glow', color: 0xff7a22, size: [0.18, 0.42], life: [0.25, 0.6], vel: [0, 1.7, 0], speed: 0.4, grow: -0.3, spread: r, power: 1.5 });
    if (Math.random() < dt * 6) fx.emit(this.pos.x, this.spec.height * 0.8, this.pos.z, 1, { kind: 'smoke', color: 0x2a2420, size: [0.3, 0.6], life: [0.7, 1.4], vel: [0, 1.3, 0], grow: 0.6, spread: r, alpha: 0.3 });
    if (this.hp <= 0) this.die();
  }
  ignite(): void {
    if (!this.alive) return;
    if (this.burning <= 0) {
      this.ctx.sound.play('ignite', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.8 });
      this.ctx.fx.flash(this.pos.x, 1.6, this.pos.z, 0xff8a3a, 12, 0.7);
    }
    this.burning = BURN.time;
  }

  /** Leave a footprint every so often. */
  protected track(stride: number): void {
    if (this.state === 'sleep' || !this.alive) return;
    const dx = this.pos.x - this.trod.x;
    const dz = this.pos.z - this.trod.y;
    if (dx * dx + dz * dz < stride * stride) return;
    this.trod.set(this.pos.x, this.pos.z);
    this.foot = -this.foot;
    this.ctx.prints.tread(this.pos.x, this.pos.z, Math.atan2(dx, dz), this.foot, this.kind === 'minotaur');
  }

  private separate(): void {
    for (const o of this.ctx.monsters) {
      if (o === this || !o.alive || o.state === 'sleep') continue;
      const dx = this.pos.x - o.pos.x;
      const dz = this.pos.z - o.pos.z;
      const r = this.spec.radius + o.spec.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const k = ((r - d) * 0.5) / d;
      this.pos.x += dx * k;
      this.pos.z += dz * k;
    }
  }

  protected roam(dt: number): void {
    const { maze, traps, scent, stats } = this.ctx;
    if (this.rest > 0) {
      this.rest -= dt;
      this.rig.both(this.idle);
      if (this.nosing) this.sniff(dt);
      return;
    }
    this.nosing = false;
    if (this.goal < 0) {
      this.smell = scent.here(this.cell, stats.time, this.sniffed);
      if (this.smell) {
        this.sniffed.set(this.cell, stats.time);
        this.nosing = true;
        this.rest = 4.5 + Math.random() * 3;
        return;
      }
      // Fresh paint draws them most of the time. With their nose on it, they no longer mind where they tread.
      const d = Math.random() < 0.85 ? scent.follow(maze, this.cell, stats.time, this.sniffed) : null;
      if (d !== null) this.goal = maze.neighbour(this.cell, d);
    }
    if (this.goal < 0) {
      // They have walked here for centuries, and know where not to tread.
      const ways = maze.exits(this.cell).filter((d) => !traps.cells.has(maze.neighbour(this.cell, d)));
      const ahead = ways.filter((d) => this.faces(this.yaw, maze.centreX(maze.neighbour(this.cell, d)), maze.centreZ(maze.neighbour(this.cell, d))) < 2);
      const pick = ahead.length ? ahead : ways;
      this.goal = pick.length ? maze.neighbour(this.cell, pick[Math.floor(Math.random() * pick.length)]) : -1;
    }
    if (this.goal < 0) {
      this.rest = 2;
      return;
    }
    this.rig.both(this.spec.walkClip, { speed: 1 });
    if (this.walkTo(maze.centreX(this.goal), maze.centreZ(this.goal), this.spec.walk, dt) < 0.3) {
      this.goal = -1;
      if (Math.random() < 0.3) this.rest = 1.5 + Math.random() * 3;
    }
  }

  /** Stand over the paint and look at it. */
  private sniff(dt: number): void {
    const { fx, player, maze } = this.ctx;
    const w = this.smell!;
    const d = Math.hypot(w.x - this.pos.x, w.z - this.pos.z);
    if (d > 1.1) {
      this.walkTo(w.x, w.z, this.spec.walk, dt);
      this.rig.both(this.spec.walkClip, { speed: 1 });
    } else this.yaw = turn(this.yaw, Math.atan2(w.x - this.pos.x, w.z - this.pos.z), dt * 5);
    if (Math.random() < dt * 9) fx.emit(this.pos.x, this.spec.height + 0.15, this.pos.z, 1, { kind: 'glow', color: w.hex, size: [0.05, 0.11], life: [0.6, 1.2], vel: [0, 0.5, 0], speed: 0.15, spread: 0.25, power: 2 });
    if (this.distance() < 17 && maze.clear(this.pos.x, this.pos.z, player.pos.x, player.pos.z)) this.ctx.once('nosing', 'Fresh paint smells of the living. It has come to look, and forgotten its back.', 5.5);
  }

  protected chase(dt: number, sees: boolean, dist: number, steps: number): void {
    const { player } = this.ctx;
    if (!player.alive) {
      this.goal = -1;
      this.set('roam');
      return;
    }
    this.rest = Math.max(0, this.rest - dt);
    this.lost = sees ? 0 : this.lost + dt;
    if ((this.lost > 7 && steps > 5) || steps < 0) {
      this.goal = -1;
      this.set('roam');
      return;
    }
    if (sees && dist < this.spec.range && this.rest <= 0) {
      this.set('attack');
      this.rig.both(this.spec.attack, { once: true, speed: this.spec.attackSpeed, fade: 0.1, restart: true });
      if (this.kind === 'mage') this.ctx.sound.play('cast', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.8 });
      return;
    }
    const blocking = this.kind === 'warrior' && sees && dist < 14;
    if (this.kind === 'mage' && sees && dist < 11) {
      // Keep a spell's length away, drifting from side to side.
      const px = (this.pos.x - player.pos.x) / dist;
      const pz = (this.pos.z - player.pos.z) / dist;
      this.strafe = Math.sin(this.t * 0.9) * 1.2;
      const back = dist < 6.5 ? 1.7 : 0;
      this.pos.x += (px * back - pz * this.strafe) * dt;
      this.pos.z += (pz * back + px * this.strafe) * dt;
      this.yaw = turn(this.yaw, Math.atan2(-px, -pz), dt * 8);
      this.rig.lower(back ? 'Walking_Backwards' : this.spec.walkClip);
      this.rig.upper('Idle_Combat');
      return;
    }
    if (sees && dist < this.spec.range * 0.8) {
      // Close enough, waiting for the next swing.
      this.yaw = turn(this.yaw, Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z), dt * 8);
      this.rig.lower('Idle_Combat');
      this.rig.upper(blocking ? 'Blocking' : 'Idle_Combat');
      return;
    }
    const w = this.waypoint();
    this.walkTo(w.x, w.z, this.spec.run, dt);
    this.rig.lower(this.spec.runClip, { speed: this.kind === 'warrior' ? 0.85 : 1.05 });
    this.rig.upper(blocking ? 'Blocking' : this.spec.runClip, { speed: 1.05 });
    this.stepGap -= dt;
    if (this.stepGap <= 0 && dist < 15) {
      this.stepGap = 0.36;
      this.ctx.sound.play('step', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.35, rate: 1.5, gap: 0.1 });
    }
  }

  protected attack(dt: number, dist: number, sees: boolean): void {
    const { player, sound } = this.ctx;
    const len = this.rig.length(this.spec.attack) / this.spec.attackSpeed;
    const p = this.t / len;
    if (p < this.spec.strike) {
      this.yaw = turn(this.yaw, Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z), dt * (this.kind === 'mage' ? 7 : 4));
      if (this.kind !== 'mage' && dist > this.spec.range * 0.7) this.walkTo(player.pos.x, player.pos.z, this.spec.run * 0.55, dt, false);
    } else if (!this.struck) {
      this.struck = true;
      if (this.kind === 'mage') {
        const y = 1.45;
        const aim = 1.0;
        const lead = Math.min(0.5, dist / 11);
        const tx = player.pos.x + player.vel.x * lead * 0.6;
        const tz = player.pos.z + player.vel.z * lead * 0.6;
        const d = Math.hypot(tx - this.pos.x, tz - this.pos.z) || 1;
        const sx = this.pos.x + ((tx - this.pos.x) / d) * 0.7;
        const sz = this.pos.z + ((tz - this.pos.z) / d) * 0.7;
        this.ctx.shots.fireball(sx, y, sz, (tx - sx) / d, (aim - y) / d, (tz - sz) / d, this.spec.damage);
      } else {
        sound.play('swing', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.8, rate: this.kind === 'warrior' ? 0.75 : 1 });
        if (sees && dist < this.spec.range + 0.35 && this.faces(this.yaw, player.pos.x, player.pos.z) < 0.95) player.hurt(this.spec.damage, this.pos.x, this.pos.z, 4);
      }
    }
    if (p >= 1) {
      this.rest = this.spec.rest * (0.8 + Math.random() * 0.5);
      this.set('chase');
    }
  }

  /** Is the shield between it and a blow from there? Not while it swings, sleeps or has its back turned. */
  guards(dx: number, dz: number): boolean {
    return this.kind === 'warrior' && this.state !== 'attack' && this.state !== 'sleep' && this.state !== 'wake' && Math.cos(Math.atan2(-dx, -dz) - this.yaw) > 0.35;
  }

  /** Take a blow. Direction points from the attacker into the body. A shield is no help against the maze itself. */
  hurt(amount: number, dx: number, dz: number, head: boolean, heavy: boolean, by: 'you' | 'maze' = 'you'): void {
    if (!this.alive) return;
    const { sound, fx } = this.ctx;
    const at = this.ctx.voice(this.pos.x, this.pos.z);
    const asleep = this.state === 'sleep' || this.state === 'wake';
    if (by === 'you' && this.nosing) amount *= 2;
    if (by === 'you' && !head && this.guards(dx, dz)) {
      // The shield eats most of it, unless you wait for the swing, aim high or get behind.
      amount *= 0.3;
      sound.play('hit_stone', { at, gain: 0.9, rate: 0.7 });
      fx.sparks(this.pos.x - dx * 0.5, 1.2, this.pos.z - dz * 0.5);
      this.rig.upper('Block_Hit', { once: true, speed: 1.6, restart: true, fade: 0.05 });
    }
    if (asleep) amount *= 2;
    this.hp -= amount;
    this.flash = 1;
    this.push.set(dx * (heavy ? 4.5 : 3), dz * (heavy ? 4.5 : 3));
    fx.bones(this.pos.x, head ? this.spec.height * 0.85 : 1.1, this.pos.z, head ? 12 : 7);
    if (by === 'you') this.ctx.onHit(head, this.hp <= 0);
    if (this.hp <= 0) {
      this.killer = by;
      this.die();
      return;
    }
    if (asleep) {
      this.set('wake');
      this.t = 0.6;
      return;
    }
    if (this.kind !== 'warrior' || head) {
      this.set('stun');
      this.rig.both(head ? 'Hit_B' : 'Hit_A', { once: true, speed: 1.5, fade: 0.05, restart: true });
      if (this.state === 'stun') this.rest = Math.max(this.rest, 0.2);
    } else if (this.state === 'roam') this.alert();
  }

  protected die(): void {
    this.set('dead');
    this.hp = 0;
    this.rig.both('Death_C_Skeletons', { once: true, speed: 1.5, fade: 0.06 });
    this.ctx.sound.play('bones', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 1 });
    this.ctx.fx.bones(this.pos.x, 0.9, this.pos.z, 20);
    this.ctx.onKill(this);
  }

  /** Test a ray against the body. Returns the distance, and whether it struck the head. */
  hitBy(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { t: number; head: boolean } | null {
    if (!this.alive) return null;
    const low = this.state === 'sleep' || (this.state === 'wake' && this.t < 0.7);
    const top = low ? 0.75 : this.spec.height;
    const r = low ? 0.8 : this.spec.radius * 1.05;
    // Upright cylinder.
    const fx = ox - this.pos.x;
    const fz = oz - this.pos.z;
    const a = dx * dx + dz * dz;
    if (a < 1e-8) return null;
    const b = fx * dx + fz * dz;
    const c = fx * fx + fz * fz - r * r;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const t = Math.max(0, (-b - Math.sqrt(disc)) / a);
    if (t > max || (-b + Math.sqrt(disc)) / a < 0) return null;
    // Aim is judged where the shot passes closest to the body's middle.
    const y = oy + dy * Math.max(0, -b / a);
    if (y < 0 || y > top + 0.1) return null;
    return { t, head: !low && y > this.spec.headAt };
  }

  dispose(): void {
    this.rig.dispose();
    this.root.removeFromParent();
  }
}
