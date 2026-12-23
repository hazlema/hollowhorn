import * as THREE from 'three';
import { Assist } from './actors/assist';
import { Follow } from './actors/camera';
import { type Ctx, freshStats, type Stats } from './actors/context';
import { Minotaur } from './actors/minotaur';
import { KINDS, mighty, Monster } from './actors/monster';
import { type Carry, freshCarry, Player } from './actors/player';
import { LEVEL, Recentre } from './actors/recentre';
import type { Assets } from './core/assets';
import type { Voice, Sound } from './core/audio';
import type { Input } from './core/input';
import { Rng } from './core/rng';
import { type Difficulty, difficulty, temper } from './maze/difficulty';
import { count, type Deed, DEEDS, type DeedId, freshDeeds, WARMTH } from './maze/deeds';
import { FLOORS, type FloorSpec } from './maze/floors';
import { type BowId, bow, type CloakId, CLOAKS, ODDS, pickBow, pickFood, pickNew } from './maze/loot';
import { DIRS, Maze } from './maze/maze';
import { describeJunction, facingFromYaw } from './maze/narrator';
import { type FloorPlan, populate } from './maze/populate';
import { type RelicId, relicOrder } from './maze/relics';
import { outward, type RingPair, type RingSpot } from './maze/rings';
import { Scent } from './maze/scent';
import type { Post } from './render/post';
import type { Hud } from './ui/hud';
import type { MapInfo } from './ui/map';
import { Blobs } from './world/blobs';
import { Fires } from './world/fires';
import { Fx } from './world/fx';
import { Items } from './world/items';
import { Level } from './world/level';
import { shared } from './world/light';
import { Paint, PAINTS, RED, STENCILS } from './world/paint';
import { Prints } from './world/prints';
import { RING_COLORS, Rings } from './world/rings';
import { Secrets } from './world/secrets';
import { Shots } from './world/shots';
import { THEMES } from './world/themes';
import { Traps } from './world/traps';

export type Outcome = 'dead' | 'clear' | 'won';
const MAP_SECONDS = 9;
/** Said once outside each hidden room. */
const HINTS = [
  'A draught, from a wall that has no door.',
  'Dust trickles from the joints here, though nothing moves.',
  'The mortar on this wall is newer than the rest.',
];

export class Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(64, 1, 0.08, 420);
  readonly follow = new Follow(this.camera);
  readonly fx = new Fx();
  private readonly blobs = new Blobs();
  ctx: Ctx | null = null;
  floor = 0;
  seed = 0;
  /** What you carried in, so a death puts you back at the stairs with it. */
  entry: Carry = freshCarry();
  /** Whole run, for the last screen. */
  total: Stats = freshStats();
  sens = 1;
  running = false;
  readonly recentre = new Recentre();
  readonly assist = new Assist();
  hard: Difficulty = difficulty('fair');
  /** Is the crosshair on a monster? */
  private foe = false;
  onEnd: ((o: Outcome) => void) | null = null;
  onMap: ((info: MapInfo | null) => void) | null = null;
  onCameraLock: ((on: boolean) => void) | null = null;
  onRelic: ((id: RelicId) => void) | null = null;
  onBow: ((id: BowId) => void) | null = null;
  onCloak: ((id: CloakId) => void) | null = null;
  /** Cloaks you own, on any run, and the one you have on. */
  readonly cloaks = new Set<CloakId>(['moss']);
  worn: CloakId = 'moss';
  deeds: Deed[] = [];
  /** Lines that are only ever said once a session. */
  private readonly said = new Set<string>();

  plan!: FloorPlan;
  private visited = new Set<number>();
  /** Where you walked. A null marks a jump between rune circles. */
  private route: ([number, number] | null)[] = [];
  private rings: Rings | null = null;
  /** 1 as a rune circle takes you, fading to 0. */
  private warp = 0;
  /** Have you been through a circle yet this session? */
  private leapt = false;
  private ringSeen = false;
  /** Traps that have been explained this session. */
  private readonly warned = new Set<'spikes' | 'blade'>();
  /** Relics still to be found, next one first. */
  private relics: RelicId[] = [];
  /** How long you have stood still, and how far the thread has run. */
  private stood = 0;
  private thread = 0;
  private goalField: Int16Array = new Int16Array(0);
  private lastCell = -1;
  private quiet = 0;
  private told = new Map<number, number>();
  private readonly near = new Set<number>();
  private readonly loot = new Set<number>();
  private ending = 0;
  private outcome: Outcome | null = null;
  private mapFor = 0;
  private danger = 0;
  private taught = 0;
  private mote = 0;
  private gateSeen = false;
  private later: { at: number; run: () => void }[] = [];

  constructor(private readonly assets: Assets, private readonly input: Input, private readonly sound: Sound, private readonly renderer: THREE.WebGLRenderer, private readonly post: Post, private readonly hud: Hud) {
    this.scene.add(this.fx.group, this.blobs.mesh, this.camera);
  }

  spec: FloorSpec = FLOORS[0];
  get keysNeeded(): number {
    return Math.max(1, this.spec.keys);
  }

  resize(): void {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.fx.resize(this.post.height, 64);
  }

  /** Build a floor and put the player on the stairs. */
  async enter(floor: number, carry: Carry, seed: number): Promise<void> {
    this.leave();
    this.floor = floor;
    this.seed = seed;
    this.entry = { ...carry, relics: [...carry.relics] };
    const spec = (this.spec = temper(FLOORS[floor], this.hard));
    this.relics = relicOrder(seed, carry.relics);
    const theme = THEMES[spec.id];
    const rng = new Rng(seed);
    const maze = Maze.generate(spec.w, spec.h, rng, spec.maze);
    const plan = (this.plan = populate(maze, spec, rng));
    const level = new Level(this.assets, maze, plan, spec, seed);
    const paint = new Paint(maze, this.assets.tex2('paint'), theme.fog, theme.fogDensity);
    const player = new Player(this.assets, carry, { color: spec.id === 3 ? 0xffa060 : 0xffb070, power: spec.id === 1 ? 24 : 30 });
    const shots = new Shots(() => this.assets.mesh('bolt'));
    const items = new Items(this.assets, plan, spec.id === 1);
    const rings = (this.rings = new Rings(plan, theme.fogDensity));
    const traps = new Traps(plan);
    const secrets = new Secrets(plan, maze, theme.fogDensity);
    const prints = new Prints(theme.fogDensity);
    const fires = new Fires(plan);
    const scent = new Scent();
    this.deeds = freshDeeds(plan.deeds, plan.champion?.name ?? '');
    paint.onMark = (hit, color, amount) => {
      const { hex } = PAINTS[color];
      const room = hit.wall >= 0 ? secrets.at(hit.wall) : null;
      if (room) secrets.reveal(room, hex);
      const [x, z] = [hit.x + hit.nx * 0.5, hit.z + hit.nz * 0.5];
      const at = this.ctx!.stats.time;
      scent.add({ cell: maze.cellAt(x, z), x, z, at, hex });
      if (color === RED && Math.abs(hit.nx) + Math.abs(hit.nz) > 0.5) scent.splash({ x: hit.x, z: hit.z, nx: hit.nx, nz: hit.nz, wall: hit.wall, amount, at });
    };

    const ctx: Ctx = (this.ctx = {
      assets: this.assets, sound: this.sound, fx: this.fx, spec, hard: this.hard, maze, level, paint, player, monsters: [], shots, items, traps, secrets, prints, fires, scent,
      nav: new Int16Array(maze.size).fill(-1), stats: freshStats(),
      voice: (x, z): Voice => ({ x, z, muffled: maze.clear(x, z, player.pos.x, player.pos.z) ? 0 : 1 }),
      noise: (cell, reach) => this.noise(cell, reach),
      say: (t, s) => this.say(t, s),
      once: (key, text, s) => {
        if (this.said.has(key)) return;
        this.said.add(key);
        this.say(text, s);
        this.quiet = s ?? 5;
      },
      toast: (t) => this.hud.toast(t),
      smash: (w) => this.smash(w),
      after: (s, run) => this.later.push({ at: ctx.stats.time + s, run }),
      onKill: (m) => this.onKill(m),
      onKey: () => this.onKey(),
      nextRelic: () => this.relics.shift() ?? null,
      onRelic: (id) => this.onRelic?.(id),
      onBow: (id) => this.onBow?.(id),
      onCloak: (id) => {
        this.cloaks.add(id);
        this.dress(id);
        this.onCloak?.(id);
      },
      onFire: () => this.progress('fires', player.pos.x, player.pos.z),
      key: (code) => this.input.label(code),
      onHit: (head, dead) => {
        this.hud.hit(head, dead);
        if (head && dead) this.progress('heads', player.pos.x, player.pos.z);
      },
    });
    player.ctx = shots.ctx = items.ctx = rings.ctx = traps.ctx = secrets.ctx = fires.ctx = ctx;
    player.dress(this.worn);
    player.pos.set(maze.centreX(plan.start) + Math.sin(plan.startYaw) * 1.4, 0, maze.centreZ(plan.start) + Math.cos(plan.startYaw) * 1.4);
    player.yaw = this.follow.yaw = plan.startYaw;
    this.follow.pitch = LEVEL;
    this.recentre.reset();
    this.assist.reset();
    this.stood = 0;
    plan.monsters.forEach((p, i) => {
      const lord = plan.champion?.index === i ? plan.champion.name : null;
      if (p.kind === 'minotaur') {
        ctx.monsters.push(new Minotaur(ctx, p.x, p.z, p.yaw));
        return;
      }
      const m = new Monster(ctx, p.kind, lord ? mighty(KINDS[p.kind]) : KINDS[p.kind], p.x, p.z, p.yaw, p.asleep && !lord);
      if (lord) m.enthrone(lord);
      ctx.monsters.push(m);
    });
    this.scene.add(level.group, paint.mesh, player.root, player.torchLight, shots.group, items.group, rings.group, traps.group, secrets.group, fires.group, prints.mesh, ...ctx.monsters.map((m) => m.root));
    this.scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);
    this.scene.background = new THREE.Color(theme.fog);
    this.renderer.toneMappingExposure = theme.exposure;
    this.fx.setFog(theme.fogDensity);
    this.visited = new Set();
    this.later = [];
    this.route = [];
    this.told.clear();
    this.lastCell = -1;
    this.quiet = 1.5;
    this.ending = 0;
    this.outcome = null;
    this.mapFor = 0;
    this.gateSeen = false;
    this.ringSeen = false;
    this.warp = 0;
    this.danger = 0;
    this.taught = floor === 0 ? 0 : 99;
    this.hud.reset();
    this.hud.goal(spec.goal);
    this.hud.deeds(this.deeds);
    this.follow.update(1, player.pos, maze, false, 0, 0, 0);
    this.resize();
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  /** Tear down the current floor. */
  leave(): void {
    const c = this.ctx;
    if (!c) return;
    for (const m of c.monsters) m.dispose();
    c.player.dispose();
    c.paint.dispose();
    c.level.dispose();
    c.shots.dispose();
    c.items.dispose();
    c.traps.dispose();
    c.secrets.dispose();
    c.prints.dispose();
    c.fires.dispose();
    this.rings?.dispose();
    this.rings = null;
    this.fx.clear();
    this.ctx = null;
    this.onMap?.(null);
  }

  mapInfo(withMe: boolean): MapInfo {
    const { maze, paint, level, items, player, secrets, fires } = this.ctx!;
    return {
      maze, marks: paint.marks, visited: this.visited, route: withMe ? [] : this.route, exit: this.plan.exit, start: this.plan.start,
      gate: level.gate, keys: items.items.filter((i) => i.kind === 'key'), chests: items.chests.filter((c) => !c.opened),
      spikes: this.plan.spikes, blades: this.plan.blades, fires: fires.list,
      hollow: new Map(secrets.rooms.filter((r) => r.known && !r.open).map((r) => [r.wall, r.color.value.getHex()])),
      rings: this.plan.rings.map((r, i) => ({ ...r, color: RING_COLORS[i].hex })),
      me: withMe ? { x: player.pos.x, z: player.pos.z, yaw: this.follow.yaw } : undefined, title: this.spec.name,
    };
  }

  private say(text: string, seconds?: number): void {
    this.hud.say(text, seconds ?? 3.2 + text.length / 24);
  }

  private noise(cell: number, reach: number): void {
    const { monsters, maze } = this.ctx!;
    let field: Int16Array | null = null;
    for (const m of monsters) {
      // One with its nose in the paint doesn't hear you walk up.
      if (!m.alive || m.hunting || (m.nosing && reach <= 1)) continue;
      if (Math.abs(maze.cx(m.cell) - maze.cx(cell)) + Math.abs(maze.cy(m.cell) - maze.cy(cell)) > reach) continue;
      field ??= maze.distances(cell);
      const d = field[m.cell];
      if (d >= 0 && d <= reach && (d <= 1 || Math.random() < 0.35)) m.wake();
    }
  }

  private smash(wall: number): void {
    const { level, paint, shots, scent, maze, player, nav, items, secrets, stats, sound, fx } = this.ctx!;
    if (!level.smashWall(wall)) return;
    const at = maze.wallPos(wall);
    const direct = secrets.at(wall) !== null;
    if (secrets.fell(wall)) {
      stats.secrets++;
      sound.play('secret', { gain: 0.9 });
      this.say(direct ? 'The wall was only pretending. Somebody hid something here.' : 'Something had been walled up in there.', 5);
      if (direct) {
        sound.play('smash', { at: this.ctx!.voice(at.x, at.z), gain: 0.9, rate: 1.15 });
        fx.rubble(at.x, 1.5, at.z, 0x6a5c4c);
        fx.kick(0.5);
        this.noise(player.cell, 3);
      }
      this.quiet = 5;
    } else if (player.bolts < 14) {
      // Others hid their quivers in these walls. Baiting a charge is how you restock.
      items.put('bolts', at.x, at.z, 3, true);
    }
    paint.forgetWall(wall);
    scent.forgetWall(wall);
    shots.forgetWall(wall);
    maze.distances(player.cell, nav);
    this.aimGoal();
  }

  private onKill(m: Monster): void {
    const { stats, items, player, after } = this.ctx!;
    stats.kills++;
    if (m.kind === 'minotaur') {
      after(1.6, () => {
        items.put('key', m.pos.x, m.pos.z, 1, true);
        this.aimGoal();
      });
      this.say('It falls slowly, like a wall. The key is yours.', 5);
      return;
    }
    if (m.killer === 'maze') this.progress('traps', player.pos.x, player.pos.z);
    const { x, z } = m.pos;
    if (m.title) {
      items.put('bow', x, z, 1, true, pickBow(player.bow.id, Math.random()));
      this.dropCloak(x, z);
      this.progress('champion', x, z);
      return;
    }
    if (m.kind !== 'minion' && Math.random() < ODDS.bow) items.put('bow', x, z, 1, true, pickBow(player.bow.id, Math.random()));
    if (Math.random() < ODDS.cloak) this.dropCloak(x, z);
    // Mercy: the emptier your quiver, the more often they turn out to be carrying some.
    const odds = (player.bolts <= 2 ? 0.8 : player.bolts < 7 ? 0.5 : 0.22) * this.hard.mercy;
    if (Math.random() < odds) items.put('bolts', m.pos.x, m.pos.z, m.kind === 'warrior' ? 3 : 2, true);
    else if (player.medkits === 0 && player.hp < 40 && Math.random() < 0.4 * this.hard.mercy) items.put('medkit', m.pos.x, m.pos.z, 1, true);
    else if (Math.random() < ODDS.food) items.put('food', x, z, 1, true, pickFood(player.hp / player.maxHp, Math.random()));
  }

  dress(id: CloakId): void {
    this.worn = id;
    this.ctx?.player.dress(id);
  }
  /** A colour you don't have yet, if there is one left. */
  private dropCloak(x: number, z: number): void {
    const { items } = this.ctx!;
    const lying = items.items.filter((i) => i.kind === 'cloak').map((i) => i.id);
    const c = pickNew(CLOAKS, (k) => this.cloaks.has(k.id) || lying.includes(k.id), Math.random());
    if (c) items.put('cloak', x, z, 1, true, c.id);
  }

  /** One step closer to a deed, if this floor asked for it. */
  private progress(id: DeedId, x: number, z: number): void {
    const { stats, items, player, sound, fx, after } = this.ctx!;
    const d = this.deeds.find((o) => o.id === id && !o.done);
    if (!d) return;
    const done = count(this.deeds, id);
    this.hud.deeds(this.deeds);
    if (!done) {
      this.hud.toast(`${d.text}: ${d.have} of ${d.need}`);
      return;
    }
    stats.deeds++;
    this.say(DEEDS[id].done.replace('{name}', this.plan.champion?.name ?? ''), 6);
    this.quiet = 6;
    sound.play('secret', { gain: 0.9 });
    if (id === 'fires') {
      player.vigor += WARMTH;
      player.hp = player.maxHp;
      fx.emit(player.pos.x, 0.9, player.pos.z, 60, { kind: 'glow', color: 0xffa040, size: [0.06, 0.16], life: [0.6, 1.6], speed: 2, gravity: -1.6, drag: 1, spread: 0.6, power: 1.8 });
      this.hud.toast(`+${WARMTH} health for good`);
    } else if (id !== 'champion') {
      after(0.8, () => {
        const relic = this.relics.shift();
        items.put(relic ? 'relic' : 'medkit', x, z, 1, true, relic);
      });
    }
  }

  private onKey(): void {
    const { player, level, sound, after } = this.ctx!;
    if (player.keys >= this.keysNeeded) {
      level.gate.opening = true;
      after(0.5, () => sound.play('gate', { gain: 1.1 }));
      this.fx.kick(0.4);
      this.say('Iron grinds somewhere in the dark. The gate is open. Follow the draught.', 6);
      this.hud.goal('The gate is open. Get out');
    } else {
      this.say(`One key. The gate has ${this.keysNeeded} locks.`, 4);
      this.hud.goal(`Find ${this.keysNeeded - player.keys} more brass key, then the gate`);
    }
    this.aimGoal();
  }

  /** Steps to whatever the player should be looking for. */
  private aimGoal(): void {
    const { maze, items, monsters, level } = this.ctx!;
    const keys = items.items.filter((i) => i.kind === 'key' && i.n > 0).map((i) => maze.cellAt(i.x, i.z));
    const bull = monsters.find((m) => m.kind === 'minotaur' && m.alive);
    const at = level.gate.opening ? [this.plan.exit] : keys.length ? keys : bull ? [bull.cell] : [this.plan.exit];
    this.goalField = maze.distances(at, this.goalField.length === maze.size ? this.goalField : undefined);
  }

  /** Advance the world by a fixed or real time step. */
  step(dt: number): void {
    const c = this.ctx;
    if (!c) return;
    const { player, maze, level, stats, monsters } = c;
    stats.time += dt;
    shared.uTime.value += dt;
    if (this.later.some((l) => l.at <= stats.time)) {
      const due = this.later.filter((l) => l.at <= stats.time);
      this.later = this.later.filter((l) => l.at > stats.time);
      for (const l of due) l.run();
    }
    this.input.drift(dt);
    const thumbs = this.input.device === 'pad';
    if (player.alive) this.follow.look(this.input.dx, this.input.dy, this.sens * (thumbs ? this.assist.drag(this.foe) : 1));
    if (this.input.pressed('KeyC')) {
      this.recentre.on = !this.recentre.on;
      this.hud.toast(this.recentre.on ? 'Camera lock on' : 'Camera lock off');
      this.onCameraLock?.(this.recentre.on);
    }
    for (let i = 0; i < STENCILS.length; i++) if (this.input.pressed(`Digit${i + 1}`)) this.hud.stamped(i);
    if (this.input.pressed('KeyM')) this.readMap();

    player.update(dt, this.input, this.follow);
    this.assist.update(dt, thumbs && player.aiming, c, this.follow);
    this.recentre.update(dt, this.input.dx, this.input.dy, { busy: player.busy || this.foe, walking: player.walking, facing: player.yaw }, this.follow);
    this.warp = Math.max(0, this.warp - dt * 1.5);
    const jump = this.rings!.update(dt);
    if (jump) this.leap(jump.from, jump.to, jump.pair);
    const cell = player.cell;
    if (cell !== this.lastCell) this.arrive(cell);
    const last = this.route[this.route.length - 1];
    if (!last || Math.hypot(last[0] - player.pos.x, last[1] - player.pos.z) > 1.6) this.route.push([player.pos.x, player.pos.z]);

    let hunters = 0;
    this.blobs.begin();
    this.blobs.add(player.pos.x, player.pos.z, 0.62);
    for (const m of monsters) {
      m.update(dt);
      if (m.hunting) hunters++;
      if (m.root.visible && m.pos.y > -0.1) this.blobs.add(m.pos.x, m.pos.z, m.spec.radius * 1.5);
    }
    this.blobs.end();
    for (let i = monsters.length - 1; i >= 0; i--) {
      if (!monsters[i].gone) continue;
      monsters[i].dispose();
      monsters.splice(i, 1);
    }
    c.traps.update(dt);
    c.shots.update(dt);
    c.items.update(dt);
    c.secrets.update(dt);
    c.fires.update(dt);
    c.prints.mesh.visible = player.relics.has('lantern');
    this.pull(dt, hunters > 0);
    level.update(dt, player.pos);
    this.motes(dt);
    this.follow.update(dt, player.pos, maze, player.aiming, Math.hypot(player.vel.x, player.vel.z), this.fx.shake, stats.time);
    this.fx.update(dt);
    this.sound.listener(player.pos.x, player.pos.z, this.follow.yaw);

    // The music rises when something is after you.
    const was = this.danger;
    this.danger += ((hunters ? 1 : 0) - this.danger) * Math.min(1, dt * (hunters ? 2 : 0.35));
    if (Math.abs(was - this.danger) > 0.0005) this.sound.mood(0.55 + 0.6 * this.danger, 0.4);

    this.quiet = Math.max(0, this.quiet - dt);
    this.teachRing();
    this.warn();
    this.teach();
    this.prompts();
    if (this.mapFor > 0) {
      this.mapFor -= dt;
      this.onMap?.(this.mapFor > 0 ? this.mapInfo(true) : null);
    }
    const bull = monsters.find((m): m is Minotaur => m instanceof Minotaur);
    this.foe = this.follow.aim(maze, monsters, player.pos, 22, this.spec.roofed).monster !== null;
    const wind = level.gate.opening ? Math.atan2(level.gate.x - player.pos.x, level.gate.z - player.pos.z) : null;
    const lord = bull?.aware && bull.alive ? bull : monsters.find((m) => m.title && m.alive && m.hunting);
    this.hud.update(dt, player, this.follow.yaw, this.foe, this.keysNeeded, lord ? { name: lord.title ?? 'The Minotaur', hp: lord.hp, max: lord.maxHp } : null, wind);

    if (!this.outcome) {
      if (!player.alive) {
        this.outcome = 'dead';
        this.ending = 2.4;
      } else if (level.gate.open > 0.7 && Math.hypot(player.pos.x - level.gate.x, player.pos.z - level.gate.z) < 1.5) {
        this.outcome = this.floor === FLOORS.length - 1 ? 'won' : 'clear';
        this.ending = 0.05;
        for (const k of Object.keys(stats) as (keyof Stats)[]) this.total[k] += stats[k];
      }
    } else if (this.ending > 0 && (this.ending -= dt) <= 0) this.onEnd?.(this.outcome);
  }

  /** A rune circle takes you to its twin. */
  private leap(from: RingSpot, to: RingSpot, pair: RingPair): void {
    const { player, maze, monsters, after } = this.ctx!;
    const yaw = outward(maze, to.cell, this.follow.yaw);
    player.appear(to.x, to.z, yaw);
    this.follow.cut(player.pos, maze, yaw, LEVEL);
    this.recentre.reset();
    this.route.push(null);
    this.warp = 1;
    this.fx.kick(0.45);
    this.rings!.flare(from, to, pair);
    // Two things can't stand in one place, and you are the one with the spell.
    for (const m of [...monsters]) {
      const dx = m.pos.x - to.x;
      const dz = m.pos.z - to.z;
      const d = Math.hypot(dx, dz);
      if (m.alive && d < 1.5) m.hurt(80, d > 0.01 ? dx / d : Math.sin(yaw), d > 0.01 ? dz / d : Math.cos(yaw), false, true);
    }
    // Next step, once the maze knows where you are. It is not a quiet way to travel.
    after(0, () => this.noise(to.cell, 4));
    if (!this.leapt) this.say('The dark folds over, and opens somewhere else. Mark this place. The way back needs a moment to rekindle.', 7);
    this.leapt = true;
    this.quiet = 5;
  }

  private readMap(): void {
    const { player, sound } = this.ctx!;
    if (this.mapFor > 0) {
      this.mapFor = 0;
      this.onMap?.(null);
      return;
    }
    if (player.maps <= 0) {
      this.hud.toast('You have no map scrolls');
      return;
    }
    player.maps--;
    this.mapFor = MAP_SECONDS;
    sound.play('pickup', { gain: 0.6, rate: 0.7 });
    this.hud.toast('The scroll starts to crumble');
  }

  /** The player stepped into another cell. */
  private arrive(cell: number): void {
    const { maze, player, nav, monsters, items, paint, stats, secrets } = this.ctx!;
    const fresh = !this.visited.has(cell);
    this.lastCell = cell;
    maze.distances(cell, nav);
    this.aimGoal();
    const facing = facingFromYaw(this.follow.yaw);
    const fight = monsters.some((m) => m.hunting && nav[m.cell] >= 0 && nav[m.cell] < 5);
    const again = stats.time - (this.told.get(cell) ?? -99) < 45;
    const hidden = secrets.beside(cell);
    if (hidden && !hidden.known && !hidden.hinted && !fight && this.quiet < 1.5) {
      hidden.hinted = true;
      this.say(this.floor === 0 ? 'Cold air slips between these stones, where no air should be. Paint finds every crack.' : HINTS[Math.floor(Math.random() * HINTS.length)], 6);
      this.told.set(cell, stats.time);
      this.quiet = 6;
    } else if (this.visited.size && !fight && !again && this.quiet <= 0) {
      this.near.clear();
      this.loot.clear();
      let bull = -1;
      for (const m of monsters) {
        if (!m.alive) continue;
        if (m.kind === 'minotaur') bull = m.cell;
        else this.near.add(m.cell);
      }
      items.cells(this.loot);
      const text = describeJunction(maze, cell, facing, { monsters: this.near, loot: this.loot, rings: this.ringCells(), visited: this.visited, paint: paint.byCell, goal: this.goalField, minotaur: bull }, Math.random);
      if (text) {
        this.say(text);
        this.told.set(cell, stats.time);
        this.quiet = fresh ? 4.5 : 8;
      }
    }
    this.visited.add(cell);
    if (cell === this.plan.exit && !this.gateSeen && !this.ctx!.level.gate.opening) {
      this.gateSeen = true;
      this.say(player.keys ? 'The gate. One lock still holds.' : 'The gate, barred. Mark this place. You will want to find it again.', 6);
      this.quiet = 6;
    }
  }

  /** Rune circles that are lit, for the narrator. */
  private ringCells(): Set<number> {
    return new Set(this.rings!.pairs.filter((p) => p.cold === 0).flatMap((p) => [p.a.cell, p.b.cell]));
  }

  /** Until you have used one, the first circle you see on a floor gets explained. */
  private teachRing(): void {
    if (this.leapt || this.ringSeen || this.hud.speaking) return;
    const { player, maze } = this.ctx!;
    const n = this.rings!.nearest(player.pos.x, player.pos.z);
    if (!n || n.d > 11 || !maze.clear(player.pos.x, player.pos.z, n.spot.x, n.spot.z)) return;
    // Only while it is on the screen.
    const eye = this.camera.position;
    if (Math.cos(Math.atan2(n.spot.x - eye.x, n.spot.z - eye.z) - this.follow.yaw) < 0.74) return;
    this.ringSeen = true;
    this.say('A circle of runes, still burning. Somewhere in the maze it has a twin. Stand inside and keep still.', 6.5);
    this.quiet = 6.5;
  }

  /** The first spike plate and the first blade you see each get a word of warning. */
  private warn(): void {
    if (this.warned.size === 2 || this.hud.speaking) return;
    const { player, maze, traps } = this.ctx!;
    const n = traps.nearest(player.pos.x, player.pos.z);
    if (!n || this.warned.has(n.kind) || n.d > 9 || !maze.clear(player.pos.x, player.pos.z, n.x, n.z)) return;
    if (Math.cos(Math.atan2(n.x - player.pos.x, n.z - player.pos.z) - this.follow.yaw) < 0.8) return;
    this.warned.add(n.kind);
    this.say(n.kind === 'spikes' ? 'Holes in the floor, in tidy rows. Sprint across, roll, or keep to the wall. They click before they bite.' : 'A blade as wide as a door, keeping time. Count its swing, then go.', 6);
    this.quiet = 6;
  }

  /** Theseus's thread: stand still, and gold runs along the way to go. */
  private pull(dt: number, hunted: boolean): void {
    const { player, maze } = this.ctx!;
    const still = player.relics.has('thread') && player.alive && !hunted && !player.busy && Math.hypot(player.vel.x, player.vel.z) < 0.3;
    if (!still) {
      this.stood = this.thread = 0;
      return;
    }
    if ((this.stood += dt) < 1.1) return;
    const way: [number, number][] = [[player.pos.x, player.pos.z]];
    let cell = player.cell;
    for (let i = 0; i < 7 && this.goalField[cell] > 0; i++) {
      const d = DIRS.find((k) => maze.open(cell, k) && this.goalField[maze.neighbour(cell, k)] === this.goalField[cell] - 1);
      if (d === undefined) break;
      cell = maze.neighbour(cell, d);
      way.push([maze.centreX(cell), maze.centreZ(cell)]);
    }
    if (way.length < 2) return;
    const from = this.thread;
    this.thread += dt * 11;
    let at = 0;
    for (let i = 1; i < way.length; i++) {
      const [[ax, az], [bx, bz]] = [way[i - 1], way[i]];
      const len = Math.hypot(bx - ax, bz - az);
      for (let s = Math.max(from, at); s < Math.min(this.thread, at + len); s += 0.09) {
        const t = (s - at) / len;
        const y = 0.5 + Math.sin(s * 1.7) * 0.14;
        this.fx.emit(ax + (bx - ax) * t, y, az + (bz - az) * t, 1, { kind: 'glow', color: 0xffc648, size: [0.05, 0.1], life: [0.9, 1.5], speed: 0.05, power: 2.4 });
      }
      at += len;
    }
    // Run it again once it has faded.
    if (this.thread > at + 9) this.thread = 0;
  }

  /** First-floor lessons, each given once, when it is useful. */
  private teach(): void {
    const { stats, player, paint, monsters, nav, key } = this.ctx!;
    const pad = this.input.device === 'pad';
    if (this.taught >= 5 || this.hud.speaking || !player.alive) return;
    const next = (text: string, s = 6): void => {
      this.say(text, s);
      this.taught++;
      this.quiet = s;
    };
    if (this.taught === 0 && stats.time > 0.8) next(`Moss, moonlight, and walls too high to climb. ${pad ? 'Walk with the left stick, and press it in to run.' : 'Walk with W A S D, or hold the right mouse button. Shift to run.'}`);
    else if (this.taught === 1 && this.visited.size >= 2) next(`Mark your way before you lose it. ${pad ? `Press ${key('Digit1')} to paint an arrow` : 'Press 1, 2 or 3 to paint an arrow'}, or face a wall and hold ${pad ? key('KeyE') : 'E or the mouse wheel'} to spray.`, 7);
    else if (this.taught === 2 && paint.marks.length > 0) next(`That will glow in the dark. ${pad ? 'The d-pad changes the colour and the shape.' : 'Roll the wheel to change colour, and press it to spray.'}`, 4.5);
    else if (this.taught >= 1 && this.taught < 4 && monsters.some((m) => m.alive && nav[m.cell] >= 0 && nav[m.cell] <= 2 && m.root.visible)) {
      this.taught = 4;
      this.say(`Bones, and not all of them are resting. ${key('Mouse0')} to shoot, hold ${key('KeyR')} to aim. ${key('Space')} to dodge.`, 6);
      this.quiet = 6;
      this.taught = 5;
    }
  }

  private prompts(): void {
    const { items, player, level, secrets, fires, key } = this.ctx!;
    const kbd = (code: string): string => `<kbd>${key(code)}</kbd>`;
    const chest = player.alive ? items.nearChest(player.pos.x, player.pos.z) : null;
    let text = chest ? `${kbd('KeyF')} Open the chest` : '';
    const find = !text && player.alive ? items.nearBow(player.pos.x, player.pos.z) : null;
    if (find) text = `${kbd('KeyF')} Take the ${bow(find.id).name}<small>${bow(find.id).does}</small>`;
    if (!text && player.alive && fires.near(player.pos.x, player.pos.z)) text = `${kbd('KeyF')} Light the old fire`;
    if (!text && player.alive && secrets.facing(player.pos.x, player.pos.z, this.follow.yaw)) text = `${kbd('KeyF')} Break through`;
    if (!text && player.alive && player.hp <= 40 && player.medkits > 0) text = `${kbd('KeyH')} Use a medkit`;
    if (!text && !level.gate.opening && Math.hypot(player.pos.x - level.gate.x, player.pos.z - level.gate.z) < 2.4) {
      text = this.spec.keys ? `The gate needs ${this.keysNeeded - player.keys} more brass key${this.keysNeeded - player.keys > 1 ? 's' : ''}` : 'The Minotaur wears the key';
    }
    this.hud.prompt(text);
  }

  /** Fireflies, dust or embers, depending on how deep you are. */
  private motes(dt: number): void {
    const t = THEMES[this.spec.id].motes;
    this.mote += dt * t.rate;
    const p = this.ctx!.player.pos;
    while (this.mote > 1) {
      this.mote--;
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * 13;
      this.fx.emit(p.x + Math.cos(a) * r, 0.3 + Math.random() * 3.6, p.z + Math.sin(a) * r, 1, {
        kind: 'glow', color: t.color, size: [0.04, 0.09], life: [2.5, 5], speed: 0.35, vel: [0, t.rise, 0], power: this.spec.id === 2 ? 0.5 : 2,
      });
    }
  }

  render(dt: number): void {
    const u = this.post.grade.uniforms;
    const p = this.ctx?.player;
    u.uTime.value = shared.uTime.value % 100;
    u.uPain.value = p?.pain ?? 0;
    u.uLow.value = p && p.alive ? Math.max(0, 1 - p.hp / 35) : 0;
    u.uWarp.value = this.warp;
    u.uDraw.value = this.rings?.charge ?? 0;
    if (this.rings) (u.uRune.value as THREE.Color).copy(this.rings.tint);
    const grey = p && !p.alive ? 0.85 : 0;
    u.uGrey.value += (grey - u.uGrey.value) * Math.min(1, dt * 1.5);
    this.post.render(this.scene, this.camera);
  }
}
