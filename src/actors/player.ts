import * as THREE from 'three';
import type { Input } from '../core/input';
import { BREAD, BROTH, type Bow, bow, type BowId, type CloakId, FIGS, FOODS, food, type FoodId, HAUNCH } from '../maze/loot';
import type { Hit } from '../maze/maze';
import { backstab, COIN_HP, knifeBlow, maxBolts, maxHp, type RelicId, reloadTime, stepNoise } from '../maze/relics';
import { wear } from '../world/dye';
import { litBy, shared } from '../world/light';
import { PAINTS, STENCILS } from '../world/paint';
import type { Follow } from './camera';
import type { Ctx } from './context';
import { turn } from './monster';
import { Rig } from './rig';

const RUN = 4.7;
const SPRINT = 6.9;
const AIM_WALK = 2.3;
const SPRAY_REACH = 4.6;
const SCALE = 0.8;
/** How far you keep from walls. */
export const GIRTH = 0.42;
/** Takes the shine off the colours the model comes in. */
const HERO = 0xa7ab98;

export interface Carry {
  hp: number;
  bolts: number;
  medkits: number;
  maps: number;
  relics: RelicId[];
  bow: BowId;
  /** Health you have earned on top of the usual. */
  vigor: number;
}
export const freshCarry = (d: { bolts: number; medkits: number } = { bolts: 8, medkits: 1 }): Carry => ({ hp: 100, bolts: d.bolts, medkits: d.medkits, maps: 0, relics: [], bow: 'crossbow', vigor: 0 });

type Hold = 'bow' | 'flask' | 'knife';

// Character space: +x is its left, +z is forward.
const ARM = new THREE.Vector3(0.75, -0.35, 0.55);
const FOREARM = new THREE.Vector3(0.25, 0.75, 0.6);
const TORCH = new THREE.Vector3(0.16, 1, 0.22);

const A = new THREE.Vector3();
const B = new THREE.Vector3();

export class Player {
  readonly root = new THREE.Group();
  readonly pos = this.root.position;
  readonly vel = new THREE.Vector3();
  readonly rig: Rig;
  readonly torchLight: THREE.PointLight;
  ctx!: Ctx;
  yaw = 0;
  hp: number;
  bolts: number;
  medkits: number;
  maps: number;
  readonly relics: Set<RelicId>;
  bow: Bow = bow('crossbow');
  vigor: number;
  /** Seconds left of whatever you have eaten. */
  readonly fed = new Map<FoodId, number>();
  /** Hood, body and cape are separate, but painted from one picture. */
  private readonly cloth: { mat: THREE.MeshStandardMaterial; plain: THREE.Texture }[] = [];
  /** The ferryman's coin still shines on this floor. */
  coin: boolean;
  keys = 0;
  stamina = 100;
  readonly maxMedkits = 3;
  alive = true;
  /** Selected paint. */
  color = 0;
  /** 1 right after being hit, fading to 0. */
  pain = 0;
  painFrom = 0;
  aiming = false;
  /** Pushing in some direction, whether or not a wall is in the way. */
  walking = false;
  /** Hands are full and the view should stay put. */
  get busy(): boolean {
    return !this.alive || this.aiming || this.spraying || this.stanceFor > 0 || this.knife > 0 || this.roll > 0;
  }
  spraying = false;
  /** 0 to 1 while a bolt is being loaded, 1 when ready. */
  loaded = 1;
  /** True while the crosshair rests on stone close enough to paint. */
  canPaint = false;
  private hold: Hold = 'bow';
  private readonly held: Record<Hold, THREE.Object3D>;
  private readonly orb: THREE.MeshStandardMaterial;
  private readonly tip = new THREE.Object3D();
  private readonly nozzle = new THREE.Object3D();
  private stance = 0;
  private lift = 1;
  private stanceFor = 0;
  private roll = 0;
  private readonly rollDir = new THREE.Vector2();
  private safe = 0;
  private act = 0;
  private knife = 0;
  private knifeHit = false;
  private heal = 0;
  private reload = 0;
  private tired = 0;
  private stride = 0;
  private stampWait = 0;
  private readonly knock = new THREE.Vector2();
  private hiss: ReturnType<Ctx['sound']['hold']> = null;
  private lastHint = 0;

  constructor(ctxAssets: Ctx['assets'], carry: Carry, torch: { color: number; power: number }) {
    this.relics = new Set(carry.relics);
    this.coin = this.relics.has('coin');
    this.vigor = carry.vigor;
    this.hp = Math.min(carry.hp, this.maxHp);
    this.bolts = carry.bolts;
    this.medkits = carry.medkits;
    this.maps = carry.maps;
    this.rig = new Rig(ctxAssets.character('rogue'), ctxAssets.shared);
    this.rig.root.scale.setScalar(SCALE);
    this.root.add(this.rig.root);

    for (const m of this.rig.materials()) if (m.map) litBy(m, 'hero').color.set(HERO);
    for (const mat of this.rig.materials()) if (mat.map) this.cloth.push({ mat, plain: mat.map });

    // The torch you carry must not throw your own giant shadow, but the moon may.
    const none = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.rig.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.customDistanceMaterial = none;
    });

    const bow = this.rig.bone('1H_Crossbow');
    const blade = this.rig.bone('Knife');
    const flask = new THREE.Group();
    this.orb = litBy(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, emissive: 0xffffff, emissiveIntensity: 0.7 }), 'thing');
    const brass = litBy(new THREE.MeshStandardMaterial({ color: 0xc9923c, roughness: 0.35, metalness: 0.6 }), 'thing');
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.customDistanceMaterial = none;
      flask.add(mesh);
      return mesh;
    };
    part(new THREE.SphereGeometry(0.2, 14, 10), this.orb, 0, 0.02, 0);
    part(new THREE.TorusGeometry(0.205, 0.028, 6, 16), brass, 0, 0.02, 0).rotation.x = Math.PI / 2;
    part(new THREE.CylinderGeometry(0.075, 0.1, 0.16, 10), brass, 0, 0.24, 0);
    part(new THREE.CylinderGeometry(0.035, 0.06, 0.24, 8), brass, 0.12, 0.3, 0).rotation.z = -Math.PI / 2;
    this.nozzle.position.set(0.28, 0.3, 0);
    flask.add(this.nozzle);
    this.rig.bone('handslotr').add(flask);
    this.held = { bow, flask, knife: blade };
    this.take('bow');
    this.arm(carry.bow);
    this.setColor(0);

    const brand = ctxAssets.mesh('torch');
    brand.customDistanceMaterial = none;
    // It sits inside its own light, so it can't be lit like everything else.
    brand.material = new THREE.MeshBasicMaterial({ map: (brand.material as THREE.MeshStandardMaterial).map, color: 0xb98a5e });
    this.rig.bone('handslotl').add(brand);
    brand.geometry.computeBoundingBox();
    this.tip.position.set(0, brand.geometry.boundingBox!.max.y, 0);
    brand.add(this.tip);

    this.torchLight = new THREE.PointLight(torch.color, torch.power, 19, 1.35);
    this.torchLight.castShadow = true;
    this.torchLight.shadow.mapSize.set(1024, 1024);
    this.torchLight.shadow.camera.near = 0.15;
    this.torchLight.shadow.bias = -0.004;
    this.torchLight.shadow.normalBias = 0.05;
    this.torchLight.shadow.radius = 3;
    this.power = torch.power;
    this.rig.both('Idle');
  }
  private readonly power: number;

  get maxHp(): number {
    return maxHp(this.relics) + this.vigor;
  }
  get maxBolts(): number {
    return maxBolts(this.relics);
  }
  /** Seconds to load. */
  get loading(): number {
    return reloadTime(this.relics) * this.bow.load * (this.fed.has('haunch') ? HAUNCH : 1);
  }
  arm(id: BowId): void {
    this.bow = bow(id);
    this.held.bow.scale.setScalar(this.bow.size);
    this.held.bow.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).color.setHex(HERO).multiply(new THREE.Color(this.bow.tint));
    });
    this.reload = 0;
  }
  dress(id: CloakId): void {
    for (const c of this.cloth) wear(c.mat, c.plain, id);
  }
  /** It works at once. Seconds helpings start the clock again. */
  eat(id: FoodId): void {
    this.fed.set(id, food(id).seconds);
    if (id === 'figs') this.stamina = 100;
  }
  own(id: RelicId): void {
    this.relics.add(id);
    if (id === 'heart') this.hp += 25;
    if (id === 'coin') this.coin = true;
  }

  get cell(): number {
    return this.ctx.maze.cellAt(this.pos.x, this.pos.z);
  }
  get dodging(): boolean {
    return this.roll > 0.08;
  }
  carry(): Carry {
    return { hp: this.hp, bolts: this.bolts, medkits: this.medkits, maps: this.maps, relics: [...this.relics], bow: this.bow.id, vigor: this.vigor };
  }
  addBolts(n: number): boolean {
    if (this.bolts >= this.maxBolts) return false;
    this.bolts = Math.min(this.maxBolts, this.bolts + n);
    return true;
  }
  setColor(i: number): void {
    this.color = (i + PAINTS.length) % PAINTS.length;
    this.orb.color.setHex(PAINTS[this.color].hex);
    this.orb.emissive.setHex(PAINTS[this.color].hex);
  }

  private take(h: Hold): void {
    this.hold = h;
    for (const k of ['bow', 'flask', 'knife'] as const) this.held[k].visible = k === h;
  }
  /** Play something on the arms only, and leave them alone until it ends. */
  private gesture(clip: string, speed: number, seconds: number): void {
    this.rig.upper(clip, { once: true, speed, fade: 0.08, restart: true });
    this.act = seconds;
  }

  /** Returns whether the blow landed. */
  hurt(amount: number, fromX: number, fromZ: number, knock: number): boolean {
    if (!this.alive || this.safe > 0 || this.dodging) return false;
    amount *= this.ctx.hard.hurt * (this.fed.has('broth') ? BROTH : 1);
    this.hp = Math.max(0, this.hp - amount);
    this.safe = 0.55;
    this.pain = Math.min(1, 0.55 + amount / 60);
    this.painFrom = Math.atan2(fromX - this.pos.x, fromZ - this.pos.z);
    this.heal = 0;
    const dx = this.pos.x - fromX;
    const dz = this.pos.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    this.knock.set((dx / d) * knock, (dz / d) * knock);
    const { sound, fx, stats } = this.ctx;
    stats.hurt += amount;
    sound.play('hurt', { gain: 0.9, vary: 0.1 });
    fx.kick(0.3 + amount / 60);
    fx.emit(this.pos.x, 1.2, this.pos.z, 10, { kind: 'chip', color: 0x8a1212, size: [0.04, 0.1], life: [0.4, 0.8], speed: 3, gravity: 10 });
    if (this.hp <= 0 && this.coin) {
      this.coin = false;
      this.hp = COIN_HP;
      this.safe = 1.8;
      sound.play('relic', { gain: 0.8, rate: 0.7 });
      fx.flash(this.pos.x, 1.6, this.pos.z, 0xbfd4ff, 30, 1.3);
      fx.emit(this.pos.x, 1, this.pos.z, 60, { kind: 'glow', color: 0xbfd4ff, size: [0.05, 0.16], life: [0.5, 1.4], speed: 4, drag: 2, spread: 0.4, power: 2 });
      this.ctx.say('The ferryman looks at your coin, and turns the boat around.', 5);
    }
    if (this.hp <= 0) {
      this.alive = false;
      this.aiming = this.spraying = false;
      this.hush();
      this.rig.both('Death_A', { once: true, speed: 0.75, fade: 0.08 });
    } else if (this.knife <= 0) this.gesture('Hit_A', 1.7, 0.3);
    return true;
  }

  /** Be somewhere else at once, with a moment's grace on arrival. */
  appear(x: number, z: number, yaw: number): void {
    // The torch trails the hand, so take it along or its light would sweep across the maze.
    this.torchLight.position.x += x - this.pos.x;
    this.torchLight.position.z += z - this.pos.z;
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.knock.set(0, 0);
    this.yaw = yaw;
    this.safe = 0.9;
  }

  private digest(dt: number): void {
    if (this.fed.has('bread')) this.hp = Math.min(this.maxHp, this.hp + BREAD * dt);
    for (const f of FOODS) {
      const left = this.fed.get(f.id);
      if (left === undefined) continue;
      if (left <= dt) this.fed.delete(f.id);
      else this.fed.set(f.id, left - dt);
      if (Math.random() < dt * 5) this.ctx.fx.emit(this.pos.x, 0.3 + Math.random() * 0.9, this.pos.z, 1, { kind: 'glow', color: f.hex, size: [0.04, 0.08], life: [0.5, 1], vel: [0, 0.8, 0], spread: 0.55, power: 1.3 });
    }
  }

  private hush(): void {
    this.hiss?.stop(0.12);
    this.hiss = null;
  }

  update(dt: number, input: Input, cam: Follow): void {
    const { maze, level, sound, fx } = this.ctx;
    this.pain = Math.max(0, this.pain - dt * 1.4);
    this.safe = Math.max(0, this.safe - dt);
    this.act = Math.max(0, this.act - dt);
    this.stampWait = Math.max(0, this.stampWait - dt);
    if (this.alive) this.digest(dt);
    if (this.alive) this.control(dt, input, cam);
    else this.vel.multiplyScalar(Math.max(0, 1 - dt * 8));

    maze.slide(this.pos, (this.vel.x + this.knock.x) * dt, (this.vel.z + this.knock.y) * dt, GIRTH);
    this.knock.multiplyScalar(Math.max(0, 1 - dt * 7));
    for (const p of level.props) if (p.alive && p.kind !== 'sword') this.around(p.x, p.z, p.radius * 0.85);
    for (const c of this.ctx.items.chests) this.around(c.x, c.z, 0.7);
    for (const { bump } of this.ctx.fires.list) this.around(bump.x, bump.z, bump.r);
    for (const m of this.ctx.monsters) if (m.alive && m.kind !== 'minotaur' && !this.dodging) this.around(m.pos.x, m.pos.z, m.spec.radius * 0.6);
    maze.collide(this.pos, GIRTH);

    this.root.rotation.y = this.yaw;
    this.rig.update(dt);
    if (this.stance > 0.01) {
      // Lean the upper body with the aim.
      this.rig.bone('spine').rotateX(-cam.pitch * 0.55 * this.stance);
      this.rig.bone('head').rotateX(-cam.pitch * 0.25 * this.stance);
    }

    // The left arm holds the torch up, whatever the rest of the body is doing.
    const raise = this.alive && this.roll <= 0 && this.heal <= 0 ? 1 : 0;
    this.lift += (raise - this.lift) * Math.min(1, dt * 9);
    if (this.lift > 0.01) {
      this.rig.point('upperarml', ARM, this.lift * 0.85);
      this.rig.point('lowerarml', FOREARM, this.lift * 0.9);
      this.rig.point('handslotl', TORCH, this.lift);
    }

    // Torch flame and light.
    this.root.updateWorldMatrix(true, true);
    this.tip.getWorldPosition(A);
    const lit = this.alive ? 1 : 0.55;
    if (Math.random() < dt * 60) {
      fx.emit(A.x, A.y, A.z, 1, { kind: 'glow', color: 0xff8a34, size: [0.16, 0.34], life: [0.16, 0.42], vel: [this.vel.x * 0.35, 1.3, this.vel.z * 0.35], speed: 0.22, grow: -0.35, spread: 0.05, power: 1.5 });
      if (Math.random() < 0.12) fx.emit(A.x, A.y, A.z, 1, { kind: 'glow', color: 0xffb050, size: [0.03, 0.05], life: [0.5, 1.1], vel: [0, 1.6, 0], speed: 0.7, power: 3 });
    }
    const t = this.ctx.stats.time;
    const flick = 1 + 0.07 * Math.sin(t * 13) * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 23.7);
    B.set(this.pos.x + (A.x - this.pos.x) * 0.45, Math.max(0.5, A.y + 0.35), this.pos.z + (A.z - this.pos.z) * 0.45);
    this.torchLight.position.lerp(B, Math.min(1, dt * 14));
    const lantern = this.relics.has('lantern');
    this.torchLight.intensity = this.power * flick * lit * (lantern ? 1.35 : 1);
    this.torchLight.distance = lantern ? 25 : 19;
    shared.uHero.value.copy(this.torchLight.position);
    shared.uBounce.value.copy(this.torchLight.color).multiplyScalar(0.025 * this.torchLight.intensity);

    if (this.spraying && !this.hiss) this.hiss = sound.hold('spray', 0.55);
    if (!this.spraying && this.hiss) this.hush();
    this.rig.root.visible = cam.near > 0.75;
  }

  private around(x: number, z: number, r: number): void {
    const dx = this.pos.x - x;
    const dz = this.pos.z - z;
    const min = r + 0.38;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || d2 < 1e-8) return;
    const d = Math.sqrt(d2);
    this.pos.x = x + (dx / d) * min;
    this.pos.z = z + (dz / d) * min;
  }

  private control(dt: number, input: Input, cam: Follow): void {
    const { maze, items, sound, stats, spec, fx, paint } = this.ctx;
    const fwd = Number(input.held('KeyW', 'ArrowUp', 'Mouse2')) - Number(input.held('KeyS', 'ArrowDown')) + input.walkY;
    const side = Number(input.held('KeyD', 'ArrowRight')) - Number(input.held('KeyA', 'ArrowLeft')) + input.walkX;
    const sin = Math.sin(cam.yaw);
    const cos = Math.cos(cam.yaw);
    // Screen right is (-cos, sin).
    let mx = sin * fwd - cos * side;
    let mz = cos * fwd + sin * side;
    // A stick may be pushed only part of the way.
    const ml = Math.min(1, Math.hypot(mx, mz));
    this.walking = ml > 0;
    if (ml > 0) {
      const l = Math.hypot(mx, mz);
      mx /= l;
      mz /= l;
    }

    const busy = this.roll > 0 || this.knife > 0 || this.heal > 0;
    this.aiming = input.held('KeyR') && !busy;
    const aim = cam.aim(maze, this.ctx.monsters, this.pos, 60, spec.roofed);
    const reach = aim.hit ? Math.hypot(aim.hit.x - this.pos.x, aim.hit.y - 1.3, aim.hit.z - this.pos.z) : 99;
    this.canPaint = !!aim.hit && aim.hit.kind !== 'ceiling' && reach < SPRAY_REACH;

    // Paint.
    this.spraying = false;
    // A quick click can be over before the frame is.
    const nozzle = input.held('KeyE', 'Mouse1') || input.pressed('KeyE', 'Mouse1');
    if (input.wheel) this.setColor(this.color + input.wheel);
    if (nozzle && !busy) {
      this.stanceFor = Math.max(this.stanceFor, 0.35);
      if (this.hold !== 'flask') this.take('flask');
      if (aim.hit && this.canPaint) {
        this.spraying = true;
        paint.spray(aim.hit, this.color, dt, reach);
        stats.painted += dt;
        this.nozzle.getWorldPosition(A);
        for (let i = 0; i < 2; i++) {
          const d = A.distanceTo(aim.point) || 1;
          const v = 9;
          fx.emit(A.x, A.y, A.z, 1, {
            kind: 'smoke', color: PAINTS[this.color].hex, size: [0.05, 0.09], life: [(d / v) * 0.7, d / v], grow: 0.9, alpha: 0.5, speed: 0.35,
            vel: [((aim.point.x - A.x) / d) * v, ((aim.point.y - A.y) / d) * v, ((aim.point.z - A.z) / d) * v],
          });
        }
      } else paint.lift();
    } else paint.lift();
    for (let i = 0; i < STENCILS.length; i++) {
      if (!input.pressed(`Digit${i + 1}`, `Numpad${i + 1}`) || busy || this.stampWait > 0) continue;
      const spot = this.canPaint ? aim.hit : this.floorAhead(cam.yaw);
      if (spot) {
        this.take('flask');
        this.stanceFor = 0.6;
        this.stampWait = 0.22;
        paint.stamp(spot, this.color, i, cam.yaw);
        stats.painted += 0.5;
        sound.play('spray', { gain: 0.7, rate: 1.3 });
        fx.emit(spot.x, spot.y + 0.05, spot.z, 8, { kind: 'smoke', color: PAINTS[this.color].hex, size: [0.2, 0.5], life: [0.2, 0.5], speed: 0.8, grow: 0.8, alpha: 0.35 });
      } else this.hint('Too far to paint. Step up to a wall.');
    }

    // Shoot.
    if (this.reload > 0) {
      this.reload -= dt;
      this.loaded = Math.max(0, 1 - Math.max(0, this.reload) / this.loading);
    } else this.loaded = 1;
    const trigger = input.pressed('Mouse0') || (input.held('Mouse0') && this.bolts > 0);
    if (trigger && !busy && !nozzle) {
      this.stanceFor = 1.1;
      if (this.bolts > 0 && this.hold !== 'bow') this.take('bow');
      if (this.bolts <= 0) {
        this.hint('No bolts left. You draw your knife.');
        this.stab();
      } else if (this.reload <= 0) this.shoot(aim.point, cam);
    }

    // Knife, chests.
    if (input.pressed('KeyF', 'KeyQ') && !busy) {
      const chest = input.pressed('KeyF') ? items.nearChest(this.pos.x, this.pos.z) : null;
      if (chest) {
        items.open(chest);
        this.gesture('Interact', 1.5, 0.6);
      } else {
        const find = input.pressed('KeyF') ? items.nearBow(this.pos.x, this.pos.z) : null;
        const fire = input.pressed('KeyF') ? this.ctx.fires.near(this.pos.x, this.pos.z) : null;
        if (find) items.swap(find);
        else if (fire) this.ctx.fires.light(fire);
        else this.stab();
        if (find || fire) this.gesture('Interact', 1.5, 0.6);
      }
    }
    if (this.knife > 0) {
      this.knife -= dt;
      if (!this.knifeHit && this.knife < 0.3) {
        this.knifeHit = true;
        this.slash();
      }
    }

    // Medkit.
    if (input.pressed('KeyH') && !busy) {
      if (this.medkits <= 0) this.hint('You have no medkits.');
      else if (this.hp >= this.maxHp) this.hint('You are not hurt.');
      else {
        this.heal = 1.05;
        this.gesture('Use_Item', 1.5, 1.05);
        sound.play('heal', { gain: 0.8 });
      }
    }
    if (this.heal > 0) {
      this.heal -= dt;
      if (Math.random() < dt * 20) fx.emit(this.pos.x, 1, this.pos.z, 1, { kind: 'glow', color: 0x7dff9a, size: [0.06, 0.14], life: [0.5, 1], vel: [0, 1.4, 0], spread: 0.6, power: 1.4 });
      if (this.heal <= 0) {
        this.medkits--;
        this.hp = Math.min(this.maxHp, this.hp + this.ctx.hard.heal);
      }
    }

    // Dodge.
    if (input.pressed('Space') && this.roll <= 0 && this.knife <= 0) {
      if (this.stamina >= 22) {
        this.stamina -= 22;
        this.tired = 0.6;
        this.roll = 0.42;
        this.heal = 0;
        const [rx, rz] = ml > 0 ? [mx, mz] : [-sin, -cos];
        this.rollDir.set(rx, rz);
        const rel = Math.atan2(rx, rz) - (this.stance > 0.5 ? cam.yaw : ml > 0 ? Math.atan2(rx, rz) : cam.yaw);
        const c = Math.cos(rel);
        const s = Math.sin(rel);
        const clip = c > 0.7 ? 'Dodge_Forward' : c < -0.7 ? 'Dodge_Backward' : s > 0 ? 'Dodge_Left' : 'Dodge_Right';
        this.rig.both(clip, { once: true, fade: 0.05, restart: true, speed: 0.95 });
        this.act = 0.4;
        sound.play('swing', { gain: 0.45, rate: 1.4 });
        fx.emit(this.pos.x, 0.1, this.pos.z, 6, { kind: 'smoke', color: 0x6a6258, size: [0.3, 0.6], life: [0.3, 0.7], speed: 1, grow: 0.8, alpha: 0.3 });
      } else this.hint('Out of breath.');
    }

    // Walk.
    const wantSprint = input.held('ShiftLeft', 'ShiftRight') && ml > 0 && fwd >= 0 && !this.aiming && !this.spraying && !busy;
    const sprint = wantSprint && this.stamina > 0 && this.tired <= 0;
    if (sprint) {
      if (!this.fed.has('figs')) this.stamina = Math.max(0, this.stamina - dt * 17);
      if (this.stamina === 0) this.tired = 1.4;
    } else {
      this.tired = Math.max(0, this.tired - dt);
      if (this.tired <= 0) this.stamina = Math.min(100, this.stamina + dt * (ml > 0 ? 16 : 26));
    }
    this.stanceFor = Math.max(0, this.stanceFor - dt);
    const stance = this.aiming || this.spraying || this.stanceFor > 0 || nozzle;
    this.stance += ((stance ? 1 : 0) - this.stance) * Math.min(1, dt * 12);
    if (!stance && this.hold === 'flask' && this.act <= 0) this.take('bow');
    if (this.knife <= 0 && this.hold === 'knife' && this.act <= 0) this.take('bow');

    if (this.roll > 0) {
      this.roll -= dt;
      const v = 9.6 * Math.min(1, this.roll / 0.2 + 0.35);
      this.vel.set(this.rollDir.x * v, 0, this.rollDir.y * v);
      if (this.stance < 0.5 && ml > 0) this.yaw = turn(this.yaw, Math.atan2(this.rollDir.x, this.rollDir.y), dt * 20);
    } else {
      // Backing away is slower than running, so distance has to be earned.
      const retreat = stance && fwd < 0 ? 0.76 : 1;
      const top = retreat * (this.fed.has('figs') ? FIGS : 1) * (this.heal > 0 ? 1.6 : this.knife > 0 ? 2.2 : this.aiming ? AIM_WALK : this.spraying ? 2.9 : sprint ? SPRINT : stance ? RUN * 0.78 : RUN);
      const k = Math.min(1, dt * 13);
      this.vel.x += (mx * top * Math.min(1, ml) - this.vel.x) * k;
      this.vel.z += (mz * top * Math.min(1, ml) - this.vel.z) * k;
    }
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (this.roll <= 0) {
      if (stance || this.knife > 0) this.yaw = turn(this.yaw, cam.yaw, dt * 15);
      else if (ml > 0) this.yaw = turn(this.yaw, Math.atan2(mx, mz), dt * 11);
    }

    // Animate.
    if (this.roll <= 0) {
      let clip = 'Idle';
      let speed = 1;
      if (v > 0.35) {
        const rel = Math.atan2(this.vel.x, this.vel.z) - this.yaw;
        const c = Math.cos(rel);
        const s = Math.sin(rel);
        if (c < -0.5) [clip, speed] = ['Walking_Backwards', v / 1.9];
        else if (Math.abs(s) > 0.75 && stance) [clip, speed] = [s > 0 ? 'Running_Strafe_Left' : 'Running_Strafe_Right', v / 4.2];
        else if (v < 2.7) [clip, speed] = ['Walking_A', v / 1.7];
        else [clip, speed] = ['Running_A', v / 4.6];
      }
      this.rig.lower(clip, { speed: Math.max(0.5, Math.min(1.8, speed)) });
      if (this.act <= 0) {
        if (stance) this.rig.upper('1H_Ranged_Aiming', { fade: 0.12 });
        else this.rig.upper(clip, { speed: Math.max(0.5, Math.min(1.8, speed)) });
      }
    }

    stats.walked += v * dt;
    this.stride += v * dt;
    if (this.stride > (sprint ? 2.35 : 1.75) && this.roll <= 0) {
      this.stride = 0;
      sound.play('step', { gain: sprint ? 0.42 : 0.26, vary: 0.12, gap: 0.12 });
      const heard = stepNoise(this.relics, sprint);
      if (heard) this.ctx.noise(this.cell, heard);
    }
  }

  /** Looking down an open passage, stencils go on the floor in front of you. */
  private floorAhead(yaw: number): Hit | null {
    for (const t of [3.4, 2.1]) {
      // A little to the right, where the crosshair points and the hood isn't in the way.
      const x = this.pos.x + Math.sin(yaw) * t - Math.cos(yaw) * 0.55;
      const z = this.pos.z + Math.cos(yaw) * t + Math.sin(yaw) * 0.55;
      if (this.ctx.maze.clear(this.pos.x, this.pos.z, x, z)) return { t, x, y: 0, z, nx: 0, ny: 1, nz: 0, kind: 'floor', wall: -1 };
    }
    return null;
  }

  private hint(text: string): void {
    if (this.ctx.stats.time - this.lastHint < 1.5) return;
    this.lastHint = this.ctx.stats.time;
    this.ctx.toast(text);
  }

  private shoot(target: THREE.Vector3, cam: Follow): void {
    const { shots, sound, fx } = this.ctx;
    const free = Math.random() < this.bow.thrift;
    if (!free) this.bolts--;
    this.reload = this.loading;
    this.loaded = 0;
    this.yaw = turn(this.yaw, cam.yaw, 1.2);
    // From the shoulder rather than the animated hand, so shots land where the crosshair says.
    const rx = -Math.cos(cam.yaw);
    const rz = Math.sin(cam.yaw);
    A.set(this.pos.x + rx * 0.3 + cam.dir.x * 0.45, this.pos.y + 1.38, this.pos.z + rz * 0.3 + cam.dir.z * 0.45);
    const { fan, spread, damage, pierces } = this.bow;
    const volley = { landed: false, fired: false };
    for (let i = 0; i < fan; i++) {
      const a = (i - (fan - 1) / 2) * spread;
      B.copy(target).sub(A);
      B.set(B.x * Math.cos(a) + B.z * Math.sin(a), B.y, B.z * Math.cos(a) - B.x * Math.sin(a)).add(A);
      // Only a bolt you paid for can be pulled out of the wall again.
      shots.fire(A, B, { damage, pierces, volley, keeps: !free && i === (fan - 1) / 2 });
    }
    this.gesture('1H_Ranged_Shoot', 1.5, 0.3);
    sound.play('crossbow', { gain: 0.9, rate: this.bow.pitch });
    fx.kick(0.16);
    fx.emit(A.x, A.y, A.z, 5, { kind: 'smoke', color: 0xb0a48c, size: [0.08, 0.2], life: [0.15, 0.4], speed: 1.2, grow: 0.8, alpha: 0.35 });
    this.ctx.after(0.3, () => {
      if (this.alive && this.roll <= 0 && this.knife <= 0 && this.heal <= 0 && this.hold === 'bow') this.gesture('1H_Ranged_Reload', (1.9 * 0.95) / this.loading, 0.55 * (this.loading / 0.95));
    });
    this.ctx.noise(this.cell, 4);
  }

  private stab(): void {
    if (this.knife > 0) return;
    this.take('knife');
    this.knife = 0.46;
    this.knifeHit = false;
    this.stanceFor = 0.5;
    this.gesture('1H_Melee_Attack_Slice_Diagonal', 2, 0.46);
    this.ctx.sound.play('swing', { gain: 0.7, rate: 1.25 });
  }

  private slash(): void {
    const { monsters, level, items, sound, maze, secrets, fx } = this.ctx;
    const blow = knifeBlow(this.relics);
    const sx = Math.sin(this.yaw);
    const sz = Math.cos(this.yaw);
    let hit = false;
    let backs = false;
    for (const m of monsters) {
      if (!m.alive) continue;
      const dx = m.pos.x - this.pos.x;
      const dz = m.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 1.75 + m.spec.radius || (dx * sx + dz * sz) / d < 0.35 || !maze.clear(this.pos.x, this.pos.z, m.pos.x, m.pos.z)) continue;
      const deep = backstab(m.kind, m.yaw, dx / d, dz / d);
      const blocked = m.guards(dx / d, dz / d);
      m.hurt(blow.damage * deep, dx / d, dz / d, false, false);
      hit = true;
      if (deep > 1) {
        backs = true;
        fx.bones(m.pos.x, 1.3, m.pos.z, 12);
        sound.play('hit_bone', { gain: 1, rate: 0.65 });
        if (m.alive) this.ctx.once('back', 'Right between the shoulders. A knife in the back goes three times as deep.', 4.5);
      } else if (blocked && m.alive) this.ctx.once('shield', `Its shield turns the knife. Roll past it as it swings (${this.ctx.key('Space')}), and go for the back.`, 5);
      if (blow.heals && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + blow.heals);
        fx.emit(m.pos.x, 1.2, m.pos.z, 9, { kind: 'glow', color: 0xff3040, size: [0.06, 0.14], life: [0.35, 0.6], vel: [-dx * 1.8, 0.2, -dz * 1.8], speed: 0.6, power: 1.8 });
      }
    }
    for (const p of level.props) {
      if (!p.alive || !p.breaks) continue;
      const dx = p.x - this.pos.x;
      const dz = p.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d < 1.6 + p.radius && (dx * sx + dz * sz) / d > 0.3) {
        items.smashProp(p);
        hit = true;
      }
    }
    if (hit) {
      if (!backs) sound.play('hit_bone', { gain: 0.8 });
      return;
    }
    // Nothing alive in the way: perhaps the wall gives.
    const wall = maze.raycast(this.pos.x, 1.3, this.pos.z, sx, 0, sz, 2.4);
    const room = wall?.kind === 'wall' ? secrets.at(wall.wall) : null;
    if (room && secrets.strike(room)) this.ctx.smash(room.wall);
  }

  dispose(): void {
    this.hush();
    this.rig.dispose();
    this.root.removeFromParent();
    this.torchLight.dispose();
    this.torchLight.removeFromParent();
  }
}
