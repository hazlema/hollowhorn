import * as THREE from 'three';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import { litBy } from '../world/light';
import type { Red } from '../maze/scent';
import type { Ctx } from './context';
import { type Kind, Monster, turn } from './monster';
import { GIRTH } from './player';

const SPEC: Kind = {
  model: 'bull', hp: 900, walk: 1.9, run: 3.0, radius: 1.15, height: 3.7, headAt: 2.6, scale: 1.72, damage: 34, range: 3.3,
  attack: '2H_Melee_Attack_Chop', attackSpeed: 1.0, strike: 0.5, rest: 0.8, idleClip: 'Idle', walkClip: 'Walking_C', runClip: 'Running_B',
};

type Mode = 'stalk' | 'windup' | 'charge' | 'dazed' | 'swing' | 'roar' | 'dead';

function paintGeo(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

/** A tapering, curved horn. */
function horn(side: 1 | -1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.34, 0.78, 0.02), new THREE.Vector3(side * 0.66, 0.84, 0.04), new THREE.Vector3(side * 0.88, 1.06, 0.12), new THREE.Vector3(side * 0.84, 1.42, 0.24),
  ]);
  const rings = 9;
  const seg = 8;
  const pos: number[] = [];
  const idx: number[] = [];
  const f = curve.computeFrenetFrames(rings, false);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const p = curve.getPointAt(t);
    const r = 0.135 * (1 - t) ** 0.8 + 0.008;
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const v = f.normals[i].clone().multiplyScalar(Math.cos(a) * r).add(f.binormals[i].clone().multiplyScalar(Math.sin(a) * r)).add(p);
      pos.push(v.x, v.y, v.z);
      if (i < rings) {
        const n = (k + 1) % seg;
        idx.push(i * seg + k, i * seg + n, (i + 1) * seg + k, i * seg + n, (i + 1) * seg + n, (i + 1) * seg + k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** The KayKit barbarian lends its body. The bull's head is built here from simple shapes, to match its chunky style. */
function bullHead(): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    g.rotateX(rx);
    g.rotateY(ry);
    g.rotateZ(rz);
    g.translate(x, y, z);
    const t = paintGeo(g, hex);
    t.deleteAttribute('uv');
    t.deleteAttribute('normal');
    parts.push(t);
  };
  const hide = 0x4a2b1c;
  const dark = 0x2c1912;
  const muzzle = 0x6b4433;
  const taper = (g: THREE.BufferGeometry, k: number): THREE.BufferGeometry => {
    // Narrow a box towards its front.
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) p.setXY(i, p.getX(i) * k, p.getY(i) * k);
    return g;
  };
  add(new THREE.IcosahedronGeometry(0.5, 1), hide, 0, 0.52, -0.02);
  add(taper(new THREE.BoxGeometry(0.76, 0.66, 0.7), 0.66), hide, 0, 0.47, 0.36, 0.2);
  add(taper(new THREE.CylinderGeometry(0.23, 0.27, 0.42, 7).rotateX(Math.PI / 2), 0.9), muzzle, 0, 0.27, 0.72, 0.14);
  add(new THREE.BoxGeometry(0.42, 0.12, 0.42), dark, 0, 0.0, 0.6, 0.12);
  for (const s of [-1, 1]) {
    // Flared nostrils, low on the snout.
    add(new THREE.IcosahedronGeometry(0.048, 0), 0x120806, s * 0.11, 0.27, 0.925);
    add(new THREE.BoxGeometry(0.13, 0.04, 0.07), hide, s * 0.12, 0.33, 0.92, 0, 0, s * 0.35);
  }
  // Brow and mane.
  add(new THREE.BoxGeometry(0.8, 0.14, 0.3), dark, 0, 0.74, 0.42, 0.42);
  add(new THREE.IcosahedronGeometry(0.42, 0), dark, 0, 0.92, -0.12);
  add(new THREE.IcosahedronGeometry(0.5, 0), dark, 0, 0.42, -0.34);
  add(new THREE.IcosahedronGeometry(0.44, 0), dark, 0, 0.02, -0.3);
  for (const s of [-1, 1] as const) {
    add(new THREE.ConeGeometry(0.14, 0.46, 5), hide, s * 0.62, 0.56, -0.04, 0, 0, s * -1.75);
    add(new THREE.BoxGeometry(0.17, 0.05, 0.05), 0xd9c9a4, s * 0.16, 0.08, 0.86);
  }
  add(horn(1), 0xd8c8a2, 0, 0, 0);
  add(horn(-1), 0xd8c8a2, 0, 0, 0);
  const geo = BGU.mergeGeometries(parts)!;
  geo.computeVertexNormals();
  const head = new THREE.Group();
  const skin = new THREE.Mesh(geo, litBy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }), 'being'));
  skin.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.024, 8, 18), litBy(new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.8, roughness: 0.3, emissive: 0x1a1002 }), 'being'));
  ring.position.set(0, 0.14, 0.95);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.5, 0.25) });
  head.add(skin, ring);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.06, 0.08), eyeMat);
    eye.position.set(s * 0.245, 0.6, 0.6);
    eye.rotation.z = s * 0.35;
    head.add(eye);
  }
  head.scale.setScalar(1.12);
  head.position.set(0, -0.1, 0.05);
  return head;
}

export class Minotaur extends Monster {
  mode: Mode = 'stalk';
  aware = false;
  private m = 0;
  private cx = 0;
  private cz = 0;
  private cool = 2;
  private clip = '2H_Melee_Attack_Chop';
  private hoof = 0;
  private stuckFor = 0;
  private charged = 0;
  private enraged = false;
  private grumble = 6;
  private key: THREE.Object3D | null = null;
  /** The red it is about to run at, and how long until it falls for that again. */
  private red: Red | null = null;
  private wise = 0;
  /** Extra time on its knees after hitting a wall that held. */
  private reel = 0;
  /** Seconds before a trap can hold it again. */
  private pinned = 0;

  constructor(ctx: Ctx, x: number, z: number, yaw: number) {
    super(ctx, 'minotaur', SPEC, x, z, yaw, false);
    this.rig.bone('head').add(bullHead());
    for (const m of this.rig.materials()) if (m.map) m.color.setHex(0xa88672);
    // It wears the key you need.
    const k = ctx.assets.mesh('key');
    k.scale.setScalar(0.5);
    k.rotation.set(0, 0, -Math.PI / 2);
    k.position.set(0, 0.12, 0.42);
    this.rig.bone('chest').add(k);
    this.key = k;
    this.rig.both('Idle');
  }

  override get hunting(): boolean {
    return this.alive && this.aware;
  }
  get dazed(): boolean {
    return this.mode === 'dazed';
  }

  override wake(): void {
    this.notice();
  }

  private notice(): void {
    if (this.aware) return;
    this.aware = true;
    this.go('roar');
    this.ctx.say('It has your scent. They say it cannot bear the sight of red.', 6);
  }

  /** Is there red in front of it? */
  private tempted(): boolean {
    if (this.wise > 0) return false;
    const { scent, maze, stats, once } = this.ctx;
    this.red = scent.bait(maze, this.pos.x, this.pos.z, stats.time);
    if (this.red && this.distance() < 30) once('red', 'It sees the red, and forgets you. Get clear.', 4.5);
    return !!this.red;
  }

  private go(m: Mode): void {
    this.mode = m;
    this.m = 0;
    this.struck = false;
    const at = this.ctx.voice(this.pos.x, this.pos.z);
    if (m === 'roar') {
      this.rig.both('Cheer', { once: true, speed: 0.9 });
      this.ctx.sound.play('roar', { at, gain: 1.5, range: 80, rate: 0.95, gap: 1 });
      this.ctx.fx.kick(0.35);
    } else if (m === 'windup') {
      this.rig.both('2H_Melee_Idle', { speed: 1.8 });
      this.ctx.sound.play('roar', { at, gain: 1.1, range: 60, rate: 1.3, gap: 1 });
    } else if (m === 'charge') {
      this.rig.both(this.spec.runClip, { speed: 2.1, fade: 0.1 });
      this.charged = 0;
      this.stuckFor = 0;
    } else if (m === 'dazed') {
      this.rig.both('Hit_B', { once: true, speed: 0.7, fade: 0.05, restart: true });
    } else if (m === 'swing') {
      const near = this.distance() < 2.2;
      this.clip = this.enraged && Math.random() < 0.4 ? '2H_Melee_Attack_Spin' : near ? '2H_Melee_Attack_Slice' : '2H_Melee_Attack_Chop';
      this.rig.both(this.clip, { once: true, speed: this.swingSpeed(), fade: 0.12, restart: true });
    }
  }
  private swingSpeed(): number {
    return this.ctx.hard.pace * (this.enraged ? 1.25 : 1) * (this.clip === '2H_Melee_Attack_Spin' ? 1.35 : this.clip === '2H_Melee_Attack_Slice' ? 0.85 : 1.15);
  }

  private stomp(dt: number, gap: number, power: number): void {
    this.hoof -= dt;
    if (this.hoof > 0) return;
    this.hoof = gap;
    const d = this.distance();
    this.ctx.sound.play('hoof', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: power, range: 44, gap: 0.08, vary: 0.1 });
    if (d < 16) this.ctx.fx.kick(0.2 * power * (1 - d / 16));
    if (d < 25) this.ctx.fx.emit(this.pos.x, 0.1, this.pos.z, 4, { kind: 'smoke', color: 0x5a4a40, size: [0.4, 0.8], life: [0.4, 0.9], speed: 1.1, grow: 1, alpha: 0.35, spread: 0.6 });
  }

  override update(dt: number): void {
    const { maze, player, nav, fx, sound } = this.ctx;
    this.m += dt;
    this.t += dt;
    this.smoulder(dt);
    this.track(1.15);
    const dist = this.distance();
    const near = dist < 40;
    this.root.visible = near;
    if (this.mode === 'dead') {
      if (near) this.rig.update(dt);
      return;
    }
    const sees = player.alive && maze.clear(this.pos.x, this.pos.z, player.pos.x, player.pos.z);
    const mark = this.red ?? player.pos;
    const toPlayer = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    const toMark = Math.atan2(mark.x - this.pos.x, mark.z - this.pos.z);
    this.wise = Math.max(0, this.wise - dt);
    this.pinned = Math.max(0, this.pinned - dt);
    this.cool = Math.max(0, this.cool - dt);

    if (!this.aware && player.alive && ((sees && dist < 24) || (nav[this.cell] >= 0 && nav[this.cell] < 6))) this.notice();

    switch (this.mode) {
      case 'roar':
        this.yaw = turn(this.yaw, toPlayer, dt * 3);
        if (this.m > 1.7) this.go('stalk');
        break;

      case 'stalk': {
        if (this.tempted()) {
          this.go('windup');
          break;
        }
        if (!this.aware || !player.alive) {
          this.roam(dt);
          this.stomp(dt, 0.85, 0.5);
          break;
        }
        if (sees && dist < this.spec.range && this.cool < 1.2) {
          this.go('swing');
          break;
        }
        if (sees && dist > 5 && dist < 30 && this.cool <= 0 && this.straight()) {
          this.go('windup');
          break;
        }
        const w = this.waypoint();
        const speed = this.spec.run * (this.enraged ? 1.35 : 1);
        if (!(sees && dist < 2.2)) this.walkTo(w.x, w.z, speed, dt);
        else this.yaw = turn(this.yaw, toPlayer, dt * 4);
        this.rig.both(this.spec.walkClip, { speed: this.enraged ? 2.1 : 1.6 });
        this.stomp(dt, this.enraged ? 0.42 : 0.56, 0.75);
        this.grumble -= dt;
        if (this.grumble < 0) {
          this.grumble = 9 + Math.random() * 8;
          sound.play('roar', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 0.55, rate: 0.7, range: 70 });
        }
        break;
      }

      case 'windup':
        // Pawing the ground: your cue to pick a wall and get out of the way.
        // Even now a splash of red will turn it, but it has to paw the ground afresh.
        if (!this.red && this.tempted()) this.m = Math.min(this.m, 0.35);
        this.yaw = turn(this.yaw, toMark, dt * 5);
        this.stomp(dt, 0.22, 0.6);
        if (this.m > (this.enraged ? 0.75 : 1.05) * this.ctx.hard.warning) {
          this.cx = Math.sin(this.yaw);
          this.cz = Math.cos(this.yaw);
          this.go('charge');
        }
        break;

      case 'charge': {
        const v = this.enraged ? 14.5 : 12.5;
        // It steers a little, but not enough to follow a good dodge.
        if (this.red) this.yaw = turn(this.yaw, toMark, dt * 4);
        else if (dist > 4 && this.charged < 14 && this.faces(this.yaw, player.pos.x, player.pos.z) < 0.6) this.yaw = turn(this.yaw, toPlayer, dt * 0.55);
        this.cx = Math.sin(this.yaw);
        this.cz = Math.cos(this.yaw);
        const bx = this.pos.x;
        const bz = this.pos.z;
        this.pos.x += this.cx * v * dt;
        this.pos.z += this.cz * v * dt;
        maze.collide(this.pos, this.spec.radius);
        const moved = (this.pos.x - bx) * this.cx + (this.pos.z - bz) * this.cz;
        this.charged += moved;
        this.stomp(dt, 0.17, 1);
        fx.emit(this.pos.x - this.cx, 0.3, this.pos.z - this.cz, 1, { kind: 'smoke', color: 0x5a4438, size: [0.6, 1.2], life: [0.5, 1], speed: 0.8, grow: 1.3, alpha: 0.4 });
        if (!this.struck && dist < 2.0 && this.faces(this.yaw, player.pos.x, player.pos.z) < 1.3) {
          this.struck = true;
          player.hurt(38, this.pos.x, this.pos.z, 13);
        }
        this.stuckFor = moved < v * dt * 0.45 ? this.stuckFor + dt : 0;
        if (this.red && Math.hypot(mark.x - this.pos.x, mark.z - this.pos.z) < this.spec.radius + 0.75) {
          // Straight into it.
          this.cx = -this.red.nx;
          this.cz = -this.red.nz;
          this.crash();
        } else if (this.stuckFor > 0.045) this.crash();
        else if (this.charged > 45) {
          this.cool = 2.5;
          this.red = null;
          this.go('stalk');
        }
        break;
      }

      case 'dazed':
        if (Math.random() < dt * 12) fx.emit(this.pos.x, 3.5, this.pos.z, 1, { kind: 'glow', color: 0xffd860, size: [0.12, 0.22], life: [0.4, 0.8], speed: 1, spread: 0.7, power: 2 });
        if (this.m > (this.enraged ? 2.4 : 3.2) + this.reel) {
          this.reel = 0;
          this.cool = 2.2;
          this.go('stalk');
        }
        break;

      case 'swing': {
        const len = this.rig.length(this.clip) / this.swingSpeed();
        const p = this.m / len;
        const spin = this.clip === '2H_Melee_Attack_Spin';
        const at = spin ? 0.42 : 0.44;
        if (p < at) this.yaw = turn(this.yaw, toPlayer, dt * 2.6);
        else if (!this.struck) {
          this.struck = true;
          sound.play('swing', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 1.2, rate: 0.6 });
          const arc = spin ? 4 : this.clip === '2H_Melee_Attack_Slice' ? 1.25 : 0.62;
          const reach = this.clip === '2H_Melee_Attack_Chop' ? 4.1 : 3.5;
          if (dist < reach && sees && this.faces(this.yaw, player.pos.x, player.pos.z) < arc) player.hurt(this.spec.damage, this.pos.x, this.pos.z, 9);
          if (this.clip === '2H_Melee_Attack_Chop') {
            const hx = this.pos.x + Math.sin(this.yaw) * 2.6;
            const hz = this.pos.z + Math.cos(this.yaw) * 2.6;
            fx.rubble(hx, 0.1, hz, 0x4a3a34);
            fx.kick(0.5);
            sound.play('smash', { at: this.ctx.voice(hx, hz), gain: 0.5, rate: 1.5 });
          }
        }
        if (p >= 1) {
          this.cool = (this.enraged ? 0.7 : 1.3) / this.ctx.hard.pace;
          this.go('stalk');
        }
        break;
      }
    }

    if (this.mode !== 'charge') {
      this.pos.x += this.push.x * dt;
      this.pos.z += this.push.y * dt;
      this.push.multiplyScalar(Math.max(0, 1 - dt * 7));
      maze.collide(this.pos, this.spec.radius);
      // It is solid: it shoves you aside.
      const r = this.spec.radius + 0.35;
      if (dist < r && dist > 0.01 && player.alive) {
        const k = (r - dist) / dist;
        maze.slide(player.pos, (player.pos.x - this.pos.x) * k, (player.pos.z - this.pos.z) * k, GIRTH);
      }
    }
    this.root.rotation.y = this.yaw;
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5);
      for (const mat of this.rig.materials()) if (mat.map) mat.emissive.setScalar(this.flash * 0.45);
    }
    if (near) this.rig.update(dt);
  }

  /** Is there a clean run at the player, wide enough for its shoulders? */
  private straight(): boolean {
    const { maze, player } = this.ctx;
    return maze.roomy(this.pos.x, this.pos.z, player.pos.x, player.pos.z, 0.4);
  }

  private crash(): void {
    const { maze, fx, sound } = this.ctx;
    const hit = maze.raycast(this.pos.x, 1.6, this.pos.z, this.cx, 0, this.cz, 4);
    fx.kick(1);
    const x = this.pos.x + this.cx * 1.4;
    const z = this.pos.z + this.cz * 1.4;
    sound.play('smash', { at: this.ctx.voice(x, z), gain: 1.4, range: 60 });
    fx.rubble(x, 1.7, z, 0x5a3430);
    // Inner walls give way, and the maze is never quite the same again.
    if (hit?.kind === 'wall' && !maze.isOuter(hit.wall)) this.ctx.smash(hit.wall);
    if (this.red) {
      this.ctx.scent.spend(this.red);
      this.red = null;
      // It takes a while to be fooled again.
      this.wise = 9 * this.ctx.hard.wits;
      this.reel = 1.5;
    }
    if (this.distance() < 30) this.ctx.once('dazed', 'It reels. While it does, every wound goes twice as deep.', 5);
    this.push.set(-this.cx * 5, -this.cz * 5);
    this.go('dazed');
  }

  override hurt(amount: number, dx: number, dz: number, head: boolean, _heavy = true, by: 'you' | 'maze' = 'you'): void {
    if (!this.alive) return;
    const { fx, sound } = this.ctx;
    this.notice();
    if (this.dazed) amount *= 2;
    this.hp -= amount;
    this.flash = 1;
    fx.emit(this.pos.x - dx * 0.8, head ? 3 : 2, this.pos.z - dz * 0.8, 12, { kind: 'chip', color: 0x6a1410, size: [0.05, 0.12], life: [0.4, 0.9], speed: 3, gravity: 11 });
    sound.play('hit_bone', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 1, rate: 0.7 });
    if (by === 'you') this.ctx.onHit(head || this.dazed, this.hp <= 0);
    if (this.hp <= 0) {
      this.die();
      return;
    }
    if (!this.enraged && this.hp < this.maxHp * 0.5) {
      this.enraged = true;
      this.red = null;
      this.cool = 0.5;
      this.go('roar');
      this.ctx.say('It is bleeding, and it is angry.', 4);
    } else if (by === 'maze' && !this.dazed && this.pinned <= 0) {
      // Spikes and blades stop even this one for a moment.
      this.pinned = 7 * this.ctx.hard.wits;
      this.red = null;
      this.reel = -1.2;
      this.go('dazed');
      if (this.distance() < 30) this.ctx.once('pinned', 'The maze has it by the hoof. Strike while it is stuck.', 4.5);
    }
  }

  protected override die(): void {
    this.set('dead');
    this.mode = 'dead';
    this.hp = 0;
    this.rig.both('Death_A', { once: true, speed: 0.55 });
    const { fx, sound } = this.ctx;
    sound.play('roar', { at: this.ctx.voice(this.pos.x, this.pos.z), gain: 1.4, rate: 0.6, range: 80 });
    this.ctx.after(0.95, () => {
      fx.kick(1);
      fx.rubble(this.pos.x, 0.3, this.pos.z, 0x4a3a34);
      sound.play('smash', { gain: 0.8, rate: 0.7 });
    });
    this.key?.removeFromParent();
    this.ctx.onKill(this);
  }
}
