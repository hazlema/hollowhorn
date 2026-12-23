import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import type { Assets } from '../core/assets';
import { bow, type BowId, cloak, type CloakId, food, type FoodId, type LootId } from '../maze/loot';
import type { FloorPlan, ItemKind } from '../maze/populate';
import { dye } from './dye';
import { bundle, relicCell, type RelicId } from '../maze/relics';
import { litBy, shared } from './light';
import type { Prop } from './level';

export const BOLTS_PER_BUNDLE = 3;

interface Item {
  kind: ItemKind;
  n: number;
  root: THREE.Group;
  spin: THREE.Object3D;
  halo: THREE.Mesh;
  x: number;
  z: number;
  age: number;
  /** Metres still to fall after popping out of something. */
  vy: number;
  y: number;
  vx: number;
  vz: number;
  told: boolean;
  /** Which relic, food, weapon or cloak. */
  id?: LootId;
}
interface Chest {
  x: number;
  z: number;
  cell: number;
  loot: ItemKind[];
  lid: THREE.Object3D;
  root: THREE.Object3D;
  open: number;
  opened: boolean;
  gold: boolean;
  yaw: number;
  halo: THREE.Mesh;
}

const HALO: Record<ItemKind | 'chest', number> = { bolts: 0xffb14a, medkit: 0xff5a5a, map: 0x7fc4ff, key: 0xffe08a, relic: 0xfff0cc, food: 0xffd9a0, bow: 0xffa04a, cloak: 0xd8c8ff, chest: 0xffc45e };

const haloGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(0.22, 0.34, 1, 16, 1, true).translate(0, 0.5, 0);

function haloMat(hex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3,
    uniforms: { uColor: { value: new THREE.Color(hex) }, uTime: shared.uTime },
    vertexShader: 'varying vec2 vUv; varying float vD; void main() { vUv = uv * 2.0 - 1.0; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec2 vUv; varying float vD;
      void main() {
        float r = length(vUv);
        float ring = smoothstep(0.09, 0.0, abs(r - 0.62 - 0.05 * sin(uTime * 2.4)));
        float a = pow(max(0.0, 1.0 - r), 1.6) * 0.75 + ring * 0.45;
        gl_FragColor = vec4(uColor * a * exp(-vD * 0.05), 1.0);
      }`,
  });
}
function beamMat(hex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(hex) }, uTime: shared.uTime },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vec3(vV.x, 0.0, vV.z)))), 2.5);
        float s = 0.75 + 0.25 * sin(vUv.x * 25.0 + uTime * 1.7) * sin(vUv.y * 9.0 - uTime * 2.0);
        gl_FragColor = vec4(uColor * f * s * pow(max(0.0, 1.0 - vUv.y), 1.4) * 0.5, 1.0);
      }`,
  });
}

/** Pickups, chests, and what falls out of barrels. */
export class Items {
  readonly group = new THREE.Group();
  ctx!: Ctx;
  items: Item[] = [];
  readonly chests: Chest[] = [];
  private readonly mats = new Map<string, THREE.ShaderMaterial>();
  private readonly parts: { leather: THREE.Material; red: THREE.Material; paper: THREE.Material; gold: THREE.Material };

  constructor(private readonly assets: Assets, plan: FloorPlan, private readonly tallBeams: boolean) {
    const mat = (color: number, more: THREE.MeshStandardMaterialParameters = {}): THREE.Material =>
      litBy(new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more }), 'thing');
    this.parts = {
      leather: mat(0x8a5a36), red: mat(0xd22a2a, { emissive: 0x7a0c0c }), paper: mat(0xe6d3a3, { emissive: 0x140f06 }),
      gold: mat(0xe0a63c, { metalness: 0.5, roughness: 0.4, emissive: 0x4a2c04 }),
    };
    // Unseen, so that the first relic to leave a chest doesn't make the game stop and think.
    const warm = this.picture('relic', 'boots');
    warm.visible = false;
    this.group.add(warm);
    for (const p of plan.items) this.put(p.kind, p.x, p.z, p.kind === 'bolts' ? BOLTS_PER_BUNDLE : 1);
    for (const c of plan.chests) {
      const src = assets.chests.get(c.gold ? 'chest_gold' : 'chest')!;
      const root = src.clone(true);
      root.scale.setScalar(0.85);
      root.position.set(c.x, 0, c.z);
      root.rotation.y = c.yaw;
      let lid: THREE.Object3D = root;
      root.traverse((o) => {
        if (o.name.endsWith('_lid')) lid = o;
        if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
      });
      const halo = new THREE.Mesh(haloGeo, this.halo('chest'));
      halo.scale.setScalar(c.gold ? 3.6 : 2.9);
      halo.position.set(c.x, 0.03, c.z);
      this.group.add(root, halo);
      this.chests.push({ x: c.x, z: c.z, cell: c.cell, loot: c.loot, lid, root, open: 0, opened: false, gold: c.gold, yaw: c.yaw, halo });
    }
  }

  private halo(k: ItemKind | 'chest', hex = HALO[k]): THREE.ShaderMaterial {
    const name = `${k}${hex}`;
    let m = this.mats.get(name);
    if (!m) this.mats.set(name, (m = haloMat(hex)));
    return m;
  }

  /** Relics and other finds float as their picture, which always faces you. */
  private picture(kind: ItemKind, id: LootId): THREE.Object3D {
    let map: THREE.Texture;
    if (kind === 'cloak') {
      const img = this.assets.tex2('goods').image as HTMLImageElement;
      const n = img.width / 3;
      map = new THREE.CanvasTexture(dye(img, n, n * 2, n, n, cloak(id).hex).all);
      map.colorSpace = THREE.SRGBColorSpace;
    } else {
      map = this.assets.tex2(kind === 'relic' ? 'relics' : 'goods').clone();
      const i = kind === 'food' ? food(id as FoodId).icon : bow(id).icon;
      const { c, r } = kind === 'relic' ? relicCell(id as RelicId) : { c: i % 3, r: Math.floor(i / 3) };
      map.repeat.set(1 / 3, 1 / 3);
      map.offset.set(c / 3, (2 - r) / 3);
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
    s.scale.setScalar(kind === 'food' ? 0.8 : 1.05);
    s.position.y = 0.25;
    s.renderOrder = 6;
    return s;
  }

  private model(kind: ItemKind, n: number, id?: LootId): THREE.Object3D {
    const g = new THREE.Group();
    if (id === 'crossbow') {
      // The one you came down with has no picture. It is the real thing.
      const src = this.assets.character('rogue').scene.getObjectByName('1H_Crossbow') as THREE.Mesh;
      const m = new THREE.Mesh(src.geometry, src.material);
      m.rotation.set(-0.5, 0, 0);
      return g.add(m);
    }
    if (id) return g.add(this.picture(kind, id));
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    if (kind === 'bolts') {
      for (let i = 0; i < Math.min(5, Math.max(1, n)); i++) {
        const b = this.assets.mesh('bolt');
        b.scale.setScalar(1.15);
        const a = (i / Math.max(1, n)) * Math.PI * 2;
        const r = n > 1 ? 0.075 : 0;
        b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
        // Points together at the bottom, feathers fanned out at the top.
        b.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
        g.add(b);
      }
      if (n > 1) {
        const band = add(new THREE.TorusGeometry(0.125, 0.028, 6, 14), this.parts.red, 0, -0.05, 0);
        band.rotation.x = Math.PI / 2;
      }
      g.rotation.z = 0.35;
    } else if (kind === 'medkit') {
      add(new THREE.BoxGeometry(0.52, 0.38, 0.24), this.parts.leather);
      add(new THREE.BoxGeometry(0.55, 0.13, 0.27), this.parts.leather, 0, 0.16, 0);
      add(new THREE.BoxGeometry(0.28, 0.27, 0.255), this.parts.paper, 0, -0.04, 0);
      add(new THREE.BoxGeometry(0.1, 0.07, 0.29), this.parts.gold, 0, 0.12, 0);
      for (const s of [-1, 1]) {
        add(new THREE.BoxGeometry(0.21, 0.07, 0.02), this.parts.red, 0, -0.04, s * 0.133);
        add(new THREE.BoxGeometry(0.07, 0.21, 0.02), this.parts.red, 0, -0.04, s * 0.133);
      }
      const strap = add(new THREE.TorusGeometry(0.17, 0.025, 6, 14, Math.PI), this.parts.gold, 0, 0.21, 0);
      strap.castShadow = false;
    } else if (kind === 'map') {
      const roll = add(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 12), this.parts.paper);
      roll.rotation.z = Math.PI / 2;
      const roll2 = add(new THREE.CylinderGeometry(0.06, 0.06, 0.62, 12), this.parts.paper, 0, -0.02, 0.1);
      roll2.rotation.z = Math.PI / 2;
      const tie = add(new THREE.TorusGeometry(0.1, 0.022, 6, 12), this.parts.red, 0, 0, 0.04);
      tie.rotation.y = Math.PI / 2;
      g.rotation.z = 0.3;
    } else {
      const k = this.assets.mesh('key');
      k.material = this.parts.gold;
      k.scale.setScalar(0.9);
      k.geometry.computeBoundingBox();
      const c = k.geometry.boundingBox!.getCenter(new THREE.Vector3());
      k.position.copy(c).multiplyScalar(-0.9);
      const tilt = new THREE.Group();
      tilt.rotation.x = Math.PI / 2;
      tilt.add(k);
      g.add(tilt);
    }
    return g;
  }

  put(kind: ItemKind, x: number, z: number, n: number, pop = false, id?: LootId): Item {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const spin = this.model(kind, n, id);
    const tint = kind === 'food' ? food(id as FoodId).hex : kind === 'cloak' ? cloak(id).hex : HALO[kind];
    const halo = new THREE.Mesh(haloGeo, this.halo(kind, tint));
    halo.scale.setScalar(kind === 'key' || kind === 'relic' || kind === 'bow' || kind === 'cloak' ? 2.6 : 1.7);
    halo.position.y = 0.03;
    root.add(spin, halo);
    if (kind === 'key') {
      let m = this.mats.get('beam');
      if (!m) this.mats.set('beam', (m = beamMat(HALO.key)));
      const beam = new THREE.Mesh(beamGeo, m);
      beam.scale.set(1, this.tallBeams ? 26 : 5, 1);
      root.add(beam);
    }
    this.group.add(root);
    const a = Math.random() * Math.PI * 2;
    const it: Item = {
      kind, n, root, spin, halo, x, z, age: pop ? 0 : 9, y: pop ? 0.6 : 0, vy: pop ? 4.2 : 0,
      vx: pop ? Math.cos(a) * 1.6 : 0, vz: pop ? Math.sin(a) * 1.6 : 0, told: false, id,
    };
    this.items.push(it);
    return it;
  }

  /** Cells holding something worth having. */
  cells(into: Set<number>): void {
    for (const i of this.items) into.add(this.ctx.maze.cellAt(i.x, i.z));
    for (const c of this.chests) if (!c.opened) into.add(c.cell);
  }

  /** A weapon at your feet. */
  nearBow(x: number, z: number): Item | null {
    return this.items.find((i) => i.kind === 'bow' && i.n > 0 && i.age > 0.55 && Math.hypot(i.x - x, i.z - z) < 1.7) ?? null;
  }
  /** Take it, and leave yours in its place. */
  swap(it: Item): void {
    const { player, sound, fx } = this.ctx;
    const old = player.bow.id;
    player.arm(it.id as BowId);
    this.remove(it);
    this.items = this.items.filter((i) => i !== it);
    this.put('bow', it.x, it.z, 1, false, old).age = 0;
    sound.play('pickup', { gain: 0.9, rate: 0.7 });
    fx.emit(it.x, 0.8, it.z, 20, { kind: 'glow', color: HALO.bow, size: [0.05, 0.14], life: [0.3, 0.8], speed: 2, gravity: -1.5, spread: 0.3, power: 1.6 });
    this.ctx.onBow(it.id as BowId);
  }
  private remove(it: Item): void {
    it.n = 0;
    it.root.removeFromParent();
    it.root.traverse((o) => this.free(o));
  }
  nearChest(x: number, z: number): Chest | null {
    let best: Chest | null = null;
    let d = 2.1;
    for (const c of this.chests) {
      if (c.opened) continue;
      const e = Math.hypot(c.x - x, c.z - z);
      if (e < d) {
        d = e;
        best = c;
      }
    }
    return best;
  }

  open(c: Chest): void {
    c.opened = true;
    c.halo.visible = false;
    const { sound, fx } = this.ctx;
    sound.play('chest', { gain: 0.9 });
    fx.emit(c.x, 0.8, c.z, 30, { kind: 'glow', color: 0xffc766, size: [0.05, 0.13], life: [0.6, 1.5], speed: 1.8, gravity: -0.6, spread: 0.4, power: 1.8 });
    fx.flash(c.x, 1.6, c.z, 0xffc060, 9, 0.9);
    c.loot.forEach((want, i) => {
      const id = want === 'relic' ? this.ctx.nextRelic() ?? undefined : undefined;
      const k = want === 'relic' && !id ? 'medkit' : want;
      const it = this.put(k, c.x, c.z, k === 'bolts' ? BOLTS_PER_BUNDLE + (c.gold ? 1 : 0) : 1, true, id);
      const a = c.yaw + (i - (c.loot.length - 1) / 2) * 0.75;
      it.vx = Math.sin(a) * 2.1;
      it.vz = Math.cos(a) * 2.1;
      it.vy = 4.6;
    });
  }

  smashProp(p: Prop): void {
    if (!p.alive || !p.breaks) return;
    const { level, fx, sound, player } = this.ctx;
    level.breakProp(p);
    fx.splinters(p.x, p.height * 0.5, p.z);
    sound.play('barrel', { at: this.ctx.voice(p.x, p.z), gain: 0.9 });
    this.ctx.noise(p.cell, 3);
    const r = Math.random();
    const need = player.bolts < 6 ? 0.65 : 0.32;
    if (r < need) this.put('bolts', p.x, p.z, player.bolts < 3 ? 3 : 2, true);
    else if (r < need + (player.hp < 45 && player.medkits === 0 ? 0.25 : 0.08)) this.put('medkit', p.x, p.z, 1, true);
  }

  update(dt: number): void {
    const { player, maze, sound, fx } = this.ctx;
    for (const c of this.chests) {
      if (c.opened && c.open < 1) {
        c.open = Math.min(1, c.open + dt * 2.2);
        const e = 1 - (1 - c.open) ** 3;
        c.lid.rotation.x = -1.9 * e;
      }
    }
    for (const it of this.items) {
      it.age += dt;
      if (it.vy !== 0 || it.y > 0) {
        it.vy -= 12 * dt;
        it.y = Math.max(0, it.y + it.vy * dt);
        it.x += it.vx * dt;
        it.z += it.vz * dt;
        const p = { x: it.x, z: it.z };
        maze.collide(p, 0.4);
        it.x = p.x;
        it.z = p.z;
        if (it.y === 0) it.vy = it.vx = it.vz = 0;
        it.root.position.set(it.x, 0, it.z);
      }
      it.spin.position.y = 0.62 + it.y + Math.sin(it.age * 2.1) * 0.06;
      it.spin.rotation.y += dt * 1.5;
      // A weapon waits to be chosen.
      if (it.age < 0.55 || !player.alive || it.kind === 'bow') continue;
      const d = Math.hypot(player.pos.x - it.x, player.pos.z - it.z);
      if (d > 1.25) {
        if (d > 3) it.told = false;
        continue;
      }
      if (!this.take(it)) continue;
      this.remove(it);
      const c = it.kind === 'food' ? food(it.id as FoodId).hex : it.kind === 'cloak' ? cloak(it.id).hex : HALO[it.kind];
      fx.emit(it.x, 0.8, it.z, 16, { kind: 'glow', color: c, size: [0.05, 0.14], life: [0.3, 0.8], speed: 2, gravity: -1.5, spread: 0.3, power: 1.6 });
      if (it.kind === 'key') {
        sound.play('key', { gain: 1.1 });
        fx.flash(it.x, 1.7, it.z, c, 22, 1.2);
      } else if (it.kind === 'relic' || it.kind === 'cloak') {
        sound.play('relic', { gain: 1 });
        fx.flash(it.x, 1.7, it.z, 0xffe2a8, 26, 1.6);
        fx.emit(it.x, 1, it.z, 50, { kind: 'glow', color: 0xffe2a8, size: [0.05, 0.14], life: [0.6, 1.8], speed: 2.4, gravity: -1.2, drag: 1, spread: 0.4, power: 1.8 });
      } else if (it.kind === 'food') sound.play('heal', { gain: 0.6, rate: 1.35 });
      else sound.play('pickup', { gain: 0.7, rate: it.kind === 'medkit' ? 0.9 : 1.1 });
    }
    this.items = this.items.filter((i) => i.n > 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => this.free(o));
    for (const m of [...this.mats.values(), ...Object.values(this.parts)]) m.dispose();
  }
  private free(m: THREE.Object3D): void {
    if (m instanceof THREE.Sprite) {
      m.material.map?.dispose();
      m.material.dispose();
    }
    if (m instanceof THREE.Mesh && m.geometry !== haloGeo && m.geometry !== beamGeo && !this.assets.shared.has(m.geometry)) m.geometry.dispose();
  }

  private take(it: Item): boolean {
    const { player, toast } = this.ctx;
    const full = (what: string): boolean => {
      if (!it.told) toast(what);
      it.told = true;
      return false;
    };
    switch (it.kind) {
      case 'bolts': {
        const n = bundle(player.relics, it.n);
        if (!player.addBolts(n)) return full('Your quiver is full');
        toast(n === 1 ? '+1 bolt' : `+${n} bolts`);
        return true;
      }
      case 'medkit':
        if (player.medkits >= player.maxMedkits) return full('You can carry no more medkits');
        player.medkits++;
        toast('+1 medkit');
        return true;
      case 'map':
        player.maps++;
        toast(`+1 map scroll (${this.ctx.key('KeyM')} to read)`);
        return true;
      case 'relic':
        player.own(it.id as RelicId);
        this.ctx.onRelic(it.id as RelicId);
        return true;
      case 'food': {
        const f = food(it.id as FoodId);
        player.eat(f.id);
        toast(`${f.name}: ${f.short}`);
        return true;
      }
      case 'cloak':
        this.ctx.onCloak(it.id as CloakId);
        return true;
      case 'bow':
        return false;
      case 'key':
        player.keys++;
        this.ctx.onKey();
        return true;
    }
  }
}
export type { Chest, Item };
