import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import { type Dir, DX, DZ, type Maze, WALL_H, WALL_T } from '../maze/maze';
import type { FloorPlan } from '../maze/populate';
import { shared } from './light';

/** Blows with the knife it takes to bring one down. */
const BLOWS = 2;
/** The colour of a doorway that something other than paint gave away. */
const DUSTY = 0xffc98a;

export interface Room {
  cell: number;
  wall: number;
  dir: Dir;
  x: number;
  z: number;
  /** Do you know it is there? */
  known: boolean;
  /** Has the narrator hinted at it? */
  hinted: boolean;
  open: boolean;
  blows: number;
  glow: { value: number };
  want: number;
  color: { value: THREE.Color };
  faces: THREE.Mesh[];
}

/** Red: hairline cracks in the mortar. Green: the shape of a doorway. Blue: light leaking around it. */
function crackTexture(): THREE.CanvasTexture {
  const [W, H] = [768, 1024];
  let s = 11;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  const layer = (draw: (g: CanvasRenderingContext2D) => void): Uint8ClampedArray => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.strokeStyle = '#fff';
    g.lineCap = g.lineJoin = 'round';
    draw(g);
    return g.getImageData(0, 0, W, H).data;
  };
  // An arch, walked in small uneven steps like a mason's joint.
  const arch: [number, number][] = [];
  const step = (x: number, y: number): void => void arch.push([x + (r() - 0.5) * 13, y + (r() - 0.5) * 9]);
  for (let y = H; y > 430; y -= 34) step(204, y);
  for (let a = Math.PI; a > 0; a -= 0.17) step(W / 2 + Math.cos(a) * 180, 430 - Math.sin(a) * 215);
  for (let y = 430; y <= H; y += 34) step(564, y);
  const trace = (g: CanvasRenderingContext2D, w: number): void => {
    g.lineWidth = w;
    g.beginPath();
    arch.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const cracks = layer((g) => {
    for (let i = 0; i < 26; i++) {
      let [x, y] = arch[Math.floor(r() * arch.length)];
      let a = r() * 6.28;
      g.lineWidth = 1.5 + r() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4 + r() * 7; k++) {
        a += (r() - 0.5) * 1.5;
        x += Math.cos(a) * (12 + r() * 20);
        y += Math.sin(a) * (12 + r() * 20);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    trace(g, 2.5);
  });
  const door = layer((g) => trace(g, 6));
  const leak = layer((g) => {
    g.filter = 'blur(16px)';
    trace(g, 22);
  });
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const out = g.createImageData(W, H);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = cracks[i + 3];
    out.data[i + 1] = door[i + 3];
    out.data[i + 2] = leak[i + 3];
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

const VERT = /* glsl */ `
varying vec2 vUv;
varying float vD;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uCracks;
uniform vec3 uColor;
uniform float uGlow, uTime, uFog;
varying vec2 vUv;
varying float vD;
void main() {
  vec3 k = texture2D(uCracks, vUv).rgb;
  float breath = 0.8 + 0.2 * sin(uTime * 2.3 + vUv.y * 5.0);
  // Paint finds every joint and runs along it.
  vec3 light = uColor * (k.g * 1.7 + k.r * 0.45 + k.b * 0.5) * uGlow * breath;
  float dark = k.r * 0.6 + k.g * 0.25;
  float fade = exp(-pow(abs(vD * uFog * 0.8), 2.0));
  gl_FragColor = vec4(light * fade, dark * fade);
}`;

/** Rooms behind false walls. The wall stands like any other until someone brings it down. */
export class Secrets {
  readonly group = new THREE.Group();
  readonly rooms: Room[];
  ctx!: Ctx;
  private readonly owned: { dispose(): void }[] = [];
  private dust = 0;

  constructor(plan: FloorPlan, private readonly maze: Maze, fog: number) {
    const tex = crackTexture();
    const [w, h] = [3.6, 4.8];
    const geo = new THREE.PlaneGeometry(w, h);
    this.owned.push(tex, geo);
    this.rooms = plan.secrets.map((s) => {
      const p = maze.wallPos(s.wall);
      const glow = { value: 0 };
      const color = { value: new THREE.Color(DUSTY) };
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, premultipliedAlpha: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        uniforms: { uCracks: { value: tex }, uColor: color, uGlow: glow, uTime: shared.uTime, uFog: { value: fog } },
      });
      this.owned.push(mat);
      const faces = [1, -1].map((side) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(p.x + DX[s.dir] * side * (WALL_T / 2 + 0.006), h / 2, p.z + DZ[s.dir] * side * (WALL_T / 2 + 0.006));
        m.rotation.y = Math.atan2(DX[s.dir] * side, DZ[s.dir] * side);
        m.renderOrder = 1;
        this.group.add(m);
        return m;
      });
      return { ...s, x: p.x, z: p.z, known: false, hinted: false, open: false, blows: 0, glow, want: 0, color, faces };
    });
  }

  /** The false wall with this id, if it still stands. */
  at(wall: number): Room | null {
    return this.rooms.find((r) => r.wall === wall && !r.open) ?? null;
  }
  /** The false wall you face within arm's reach, if you know about it. */
  facing(x: number, z: number, yaw: number): Room | null {
    return this.rooms.find((r) => !r.open && r.known && Math.hypot(r.x - x, r.z - z) < 2.6 && Math.cos(Math.atan2(r.x - x, r.z - z) - yaw) > 0.4) ?? null;
  }
  /** The unopened room you stand right outside of. */
  beside(cell: number): Room | null {
    return this.rooms.find((r) => !r.open && this.maze.neighbour(r.cell, r.dir) === cell) ?? null;
  }

  /** Something showed where the doorway is: paint, in its own colour, or a blow. */
  reveal(r: Room, hex = DUSTY): void {
    if (hex !== DUSTY || !r.known) r.color.value.setHex(hex);
    r.want = hex === DUSTY ? Math.max(r.want, 0.55) : 1;
    if (r.known) return;
    r.known = true;
    this.ctx.say(hex === DUSTY ? 'That wall rang hollow.' : 'The paint runs into the cracks, and draws a door.', 4);
  }

  /** A blow. True once the wall has had enough. */
  strike(r: Room): boolean {
    const { sound, fx } = this.ctx;
    this.reveal(r);
    const at = this.ctx.voice(r.x + DX[r.dir] * 0.6, r.z + DZ[r.dir] * 0.6);
    sound.play('hollow', { at, gain: 1.2 });
    fx.emit(r.x + DX[r.dir] * 0.5, 1.5, r.z + DZ[r.dir] * 0.5, 16, { kind: 'smoke', color: 0x9a8c78, size: [0.25, 0.7], life: [0.5, 1.3], speed: 0.8, gravity: 0.8, grow: 0.7, alpha: 0.4, spread: 1.1 });
    fx.emit(r.x + DX[r.dir] * 0.5, 1.4, r.z + DZ[r.dir] * 0.5, 12, { kind: 'chip', color: 0x7a6e60, size: [0.05, 0.14], life: [0.6, 1.3], speed: 2.4, gravity: 11, spread: 0.7 });
    return ++r.blows >= BLOWS;
  }

  /** Any wall of a hidden room fell. Returns the room if you had not found it before. */
  fell(wall: number): Room | null {
    const direct = this.at(wall);
    const room = direct ?? this.rooms.find((r) => !r.open && ([0, 1, 2, 3] as Dir[]).some((d) => this.maze.wallId(r.cell, d) === wall)) ?? null;
    if (!room) return null;
    room.open = true;
    if (direct) for (const f of direct.faces) f.visible = false;
    return room;
  }

  update(dt: number): void {
    const { player, fx, maze } = this.ctx;
    this.dust += dt;
    const puff = this.dust > 0.16;
    if (puff) this.dust = 0;
    for (const r of this.rooms) {
      r.glow.value += (r.want - r.glow.value) * Math.min(1, dt * 2.2);
      if (!puff || r.open) continue;
      // Grit trickles from the joints. Easy to miss, and always there.
      const [ox, oz] = [r.x + DX[r.dir] * 0.5, r.z + DZ[r.dir] * 0.5];
      if (Math.hypot(ox - player.pos.x, oz - player.pos.z) > 13 || !maze.clear(ox, oz, player.pos.x, player.pos.z)) continue;
      const u = (Math.random() - 0.5) * 1.9;
      fx.emit(ox + DZ[r.dir] * u, 0.4 + Math.random() * (WALL_H - 3), oz + DX[r.dir] * u, 1, { kind: 'smoke', color: 0xb8a88c, size: [0.05, 0.16], life: [0.7, 1.6], vel: [DX[r.dir] * 0.12, -0.5, DZ[r.dir] * 0.12], speed: 0.08, grow: 0.14, alpha: 0.5 });
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
