import * as THREE from 'three';
import type { Ctx } from '../actors/context';
import type { Loop } from '../core/audio';
import type { FloorPlan } from '../maze/populate';
import { RingPair, type RingSpot } from '../maze/rings';
import { shared } from './light';

/** Colours no paint, torch or spell uses, so a lit circle always means the same thing. */
export const RING_COLORS = [
  { name: 'blue', hex: 0x1a86ff },
  { name: 'rose', hex: 0xff2f8e },
] as const;

/** Width of the drawn circle in metres. A corridor is 4.3 wide. */
const SIZE = 3.5;
const HUM_RANGE = 13;

/** Strokes for a dozen runes on a 2 by 4 grid, as pairs of points. */
const RUNES = [
  [0, 0, 0, 4, 0, 0, 2, 1, 0, 1.5, 2, 2.5], [0, 0, 0, 4, 0, 0, 2, 1.5, 2, 1.5, 2, 4], [0, 0, 0, 4, 0, 1, 2, 2, 2, 2, 0, 3], [1, 0, 1, 4, 1, 0, 0, 1.2, 1, 0, 2, 1.2],
  [0, 0, 0, 4, 0, 0, 2, 1, 2, 1, 0, 2, 0, 2, 2, 4], [0, 0, 2, 4, 2, 0, 0, 4], [0, 0, 0, 4, 2, 0, 2, 4, 0, 1.3, 2, 2.7], [1, 0, 1, 4, 0, 1.4, 2, 2.6],
  [1, 0, 0, 1.3, 0, 1.3, 1, 2.6, 1, 2.6, 2, 1.3, 2, 1.3, 1, 0, 1, 2.6, 0, 4, 1, 2.6, 2, 4], [0, 0, 0, 4, 2, 0, 2, 4, 0, 0, 2, 1.6, 2, 0, 0, 1.6], [2, 0, 0, 1.3, 0, 1.3, 2, 2.7, 2, 2.7, 0, 4],
  [1, 0, 1, 4, 1, 4, 0, 2.8, 1, 4, 2, 2.8],
];

/** Red: the rim with its runes. Green: the turning middle, a broken labyrinth around a pair of horns. */
function sigil(): THREE.CanvasTexture {
  const N = 1024;
  const layer = (draw: (g: CanvasRenderingContext2D) => void): Uint8ClampedArray => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.translate(N / 2, N / 2);
    g.scale(N / 2, N / 2);
    g.strokeStyle = '#fff';
    g.lineCap = g.lineJoin = 'round';
    draw(g);
    return g.getImageData(0, 0, N, N).data;
  };
  const arc = (g: CanvasRenderingContext2D, r: number, a: number, b: number, w: number): void => {
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, a, b);
    g.stroke();
  };
  const TAU = Math.PI * 2;
  const rim = layer((g) => {
    arc(g, 0.93, 0, TAU, 0.022);
    arc(g, 0.88, 0, TAU, 0.008);
    arc(g, 0.66, 0, TAU, 0.014);
    for (let i = 0; i < 20; i++) {
      const s = RUNES[(i * 5) % RUNES.length];
      g.save();
      g.rotate((i / 20) * TAU);
      g.translate(0, -0.77);
      g.scale(0.034, 0.034);
      g.translate(-1, -2);
      g.lineWidth = 0.5;
      g.beginPath();
      for (let k = 0; k < s.length; k += 4) {
        g.moveTo(s[k], s[k + 1]);
        g.lineTo(s[k + 2], s[k + 3]);
      }
      g.stroke();
      g.restore();
    }
  });
  const heart = layer((g) => {
    // Rings with gaps, and short walls joining them.
    const gaps: [number, number[]][] = [[0.57, [0.4, 2.5, 4.6]], [0.47, [1.5, 3.9]], [0.37, [0.2, 2.8, 5]]];
    for (const [r, at] of gaps) at.forEach((a, i) => arc(g, r, a + 0.13 / r, at[(i + 1) % at.length] + (i === at.length - 1 ? TAU : 0) - 0.13 / r, 0.018));
    g.lineWidth = 0.018;
    for (const [a, r0, r1] of [[1, 0.47, 0.57], [3.3, 0.47, 0.57], [5.5, 0.37, 0.47], [2.1, 0.37, 0.47], [4.4, 0.37, 0.47]]) {
      g.beginPath();
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      g.stroke();
    }
    // The old sign for a bull.
    arc(g, 0.12, 0, TAU, 0.03);
    g.beginPath();
    g.arc(0, -0.245, 0.125, 0.12 * Math.PI, 0.88 * Math.PI);
    g.stroke();
  });
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const out = g.createImageData(N, N);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = rim[i + 3];
    out.data[i + 1] = heart[i + 3];
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

const DISC_VERT = /* glsl */ `
varying vec2 vUv;
varying float vD;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const DISC_FRAG = /* glsl */ `
uniform sampler2D uSigil;
uniform vec3 uColor;
uniform float uTime, uLive, uCharge, uFog;
varying vec2 vUv;
varying float vD;
vec2 spin(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c) * p; }
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float rim = texture2D(uSigil, vUv * 0.5 + 0.5).r;
  float heart = texture2D(uSigil, spin(vUv, uTime * 0.16) * 0.5 + 0.5).g;
  // Charging sets the runes alight one after another, clockwise from the far side.
  float turn = fract(atan(vUv.x, vUv.y) / 6.2831853 + 1.0);
  float lit = smoothstep(0.0, 0.05, uCharge * 1.06 - turn) * step(0.001, uCharge);
  float breath = 0.82 + 0.18 * sin(uTime * 1.7);
  float line = rim * (mix(0.1, 0.8 * breath, uLive) + lit * 1.9) + heart * (mix(0.07, 0.6 * breath, uLive) + uCharge * uCharge * 2.0);
  float haze = pow(max(0.0, 1.0 - r), 1.3) * (0.2 * uLive * breath + 0.9 * uCharge * uCharge);
  // The heart of a line burns towards white.
  vec3 hot = mix(uColor, vec3(1.0), 0.08 + 0.14 * uCharge);
  vec3 glow = hot * line * 1.9 + uColor * haze;
  float fade = exp(-pow(abs(vD * uFog * 0.8), 2.0));
  // Cut into the stone, so it still shows when it is dark.
  float carve = max(rim, heart) * 0.62 + smoothstep(1.0, 0.9, r) * 0.3;
  gl_FragColor = vec4(glow * fade, carve * fade);
}`;

const VEIL_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying float vD;
void main() {
  vUv = uv;
  vN = normalMatrix * normal;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = -mv.xyz;
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const VEIL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime, uLive, uCharge, uFog;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying float vD;
float hash(float n) { return fract(sin(n * 91.7) * 43758.5453); }
void main() {
  // Streaks of light standing up from the rim, taller as it charges.
  float n = 64.0;
  float i = floor(vUv.x * n);
  float h = hash(i);
  float tall = mix(0.16, 0.42, h) * (0.8 + 0.2 * sin(uTime * (1.0 + h * 2.0) + h * 40.0)) + uCharge * 0.6;
  float up = 1.0 - vUv.y / tall;
  float streak = pow(max(0.0, up), 1.6) * smoothstep(0.5, 0.1, abs(fract(vUv.x * n) - 0.5));
  // Along the rim, antialiasing reads a little past the top, where this would be less than nothing.
  float sheet = pow(max(0.0, 1.0 - vUv.y), 5.0) * 0.5;
  float a = (streak * (0.35 + 0.65 * h) + sheet) * (0.42 * uLive + 0.5 * uCharge * uCharge);
  // Fade out right in front of your nose.
  a *= smoothstep(0.4, 1.6, vD) * exp(-pow(abs(vD * uFog * 0.8), 2.0));
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.04 + 0.08 * uCharge) * a, 1.0);
}`;

interface Look {
  pair: RingPair;
  live: { value: number };
  charge: { value: number };
}

/** The rune circles of a floor: how they look and sound, and when they take you. */
export class Rings {
  readonly group = new THREE.Group();
  readonly pairs: RingPair[];
  /** Screen colour of the ring you last stood in, for the picture effects. */
  readonly tint = new THREE.Color(1, 1, 1);
  ctx!: Ctx;
  private readonly looks: Look[];
  private readonly owned: { dispose(): void }[] = [];
  private hum: Loop | null = null;
  private rise: Loop | null = null;
  private hp = 0;
  private spark = 0;

  constructor(plan: FloorPlan, fog: number) {
    this.pairs = plan.rings.map((r, i) => new RingPair(r.a, r.b, i));
    const disc = new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2);
    const veil = new THREE.CylinderGeometry(SIZE * 0.465, SIZE * 0.465, 2.6, 64, 1, true).translate(0, 1.3, 0);
    const tex = sigil();
    this.owned.push(disc, veil, tex);
    this.looks = this.pairs.map((pair) => {
      const live = { value: 1 };
      const charge = { value: 0 };
      const uniforms = { uSigil: { value: tex }, uColor: { value: new THREE.Color(RING_COLORS[pair.color].hex) }, uTime: shared.uTime, uLive: live, uCharge: charge, uFog: { value: fog } };
      const flat = new THREE.ShaderMaterial({
        vertexShader: DISC_VERT, fragmentShader: DISC_FRAG, uniforms, transparent: true, depthWrite: false, premultipliedAlpha: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      });
      const tall = new THREE.ShaderMaterial({ vertexShader: VEIL_VERT, fragmentShader: VEIL_FRAG, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.owned.push(flat, tall);
      for (const s of [pair.a, pair.b]) {
        const d = new THREE.Mesh(disc, flat);
        d.position.set(s.x, 0.008, s.z);
        const v = new THREE.Mesh(veil, tall);
        v.position.set(s.x, 0, s.z);
        v.renderOrder = 6;
        this.group.add(d, v);
      }
      return { pair, live, charge };
    });
    shared.uGlowA.value.setScalar(0);
    shared.uGlowB.value.setScalar(0);
  }

  /** Charge from 0 to 1 of the ring you stand in. */
  get charge(): number {
    return Math.max(0, ...this.pairs.map((p) => (p.inside === -1 ? 0 : p.charge)));
  }

  /** The nearest ring and how far off it is. */
  nearest(x: number, z: number): { spot: RingSpot; pair: RingPair; d: number } | null {
    let best: { spot: RingSpot; pair: RingPair; d: number } | null = null;
    for (const pair of this.pairs) for (const spot of [pair.a, pair.b]) {
      const d = Math.hypot(spot.x - x, spot.z - z);
      if (!best || d < best.d) best = { spot, pair, d };
    }
    return best;
  }

  /** Returns where you go, on the step you go there. */
  update(dt: number): { from: RingSpot; to: RingSpot; pair: RingPair } | null {
    const { player, fx, sound, maze, toast } = this.ctx;
    const { x, z } = player.pos;
    // A blow breaks the spell.
    const struck = player.hp < this.hp;
    this.hp = player.hp;
    let jump: { from: RingSpot; to: RingSpot; pair: RingPair } | null = null;
    let charging: RingPair | null = null;

    for (const { pair, live, charge } of this.looks) {
      const was = pair.charge;
      const wasCold = pair.cold > 0;
      const wasIn = pair.inside;
      const out = pair.update(dt, x, z, player.alive && !struck);
      if (out !== -1) jump = { from: out === 1 ? pair.a : pair.b, to: out === 1 ? pair.b : pair.a, pair };
      if (pair.inside !== -1 && pair.charge > was) charging = pair;
      if (pair.inside !== -1) this.tint.setHex(RING_COLORS[pair.color].hex, THREE.LinearSRGBColorSpace);
      if (wasCold && pair.cold === 0) {
        for (const s of [pair.a, pair.b]) if (Math.hypot(s.x - x, s.z - z) < 20) this.burst(s, pair, 16, 1.2);
        if (pair.inside !== -1 && !pair.armed) toast('It burns again. Step out and back in to use it.');
      }
      if (wasIn === -1 && pair.inside !== -1 && pair.cold > 0) toast('The circle is cold. Give it a moment.');
      live.value += ((pair.cold > 0 ? 0 : 1) - live.value) * Math.min(1, dt * (pair.cold > 0 ? 5 : 2));
      charge.value = pair.charge;
      const c = (pair.color === 0 ? shared.uGlowA : shared.uGlowB).value;
      const flicker = 0.9 + 0.1 * Math.sin(shared.uTime.value * 1.7);
      c.setHex(RING_COLORS[pair.color].hex).multiplyScalar(live.value * 2 * flicker + pair.charge * pair.charge * 4);
    }

    // Specks drift up from a lit circle, and stream inward as it charges.
    this.spark += dt;
    while (this.spark > 0.05) {
      this.spark -= 0.05;
      for (const { pair, live } of this.looks) for (const s of [pair.a, pair.b]) {
        if (Math.hypot(s.x - x, s.z - z) > 24 || Math.random() > live.value * (0.4 + pair.charge * 3)) continue;
        for (let i = 0; i < 1 + Math.round(pair.charge * 4); i++) {
          const a = Math.random() * Math.PI * 2;
          const r = 0.5 + Math.random() * 1.05;
          const pull = pair.charge * 1.9;
          fx.emit(s.x + Math.cos(a) * r, 0.05, s.z + Math.sin(a) * r, 1, {
            kind: 'glow', color: RING_COLORS[pair.color].hex, size: [0.04, 0.1], life: [0.7, 1.5], power: 2.4, speed: 0.1,
            vel: [-Math.cos(a) * r * pull - Math.sin(a) * pull * 0.7, 0.6 + pair.charge * 2.2, -Math.sin(a) * r * pull + Math.cos(a) * pull * 0.7],
          });
        }
      }
    }

    // One hum for whichever circle is closest, duller through walls.
    const n = this.nearest(x, z);
    const open = n ? maze.clear(n.spot.x, n.spot.z, x, z) : false;
    const loud = n && n.d < HUM_RANGE ? (1 - n.d / HUM_RANGE) ** 1.7 * (open ? 1 : 0.35) * (n.pair.cold > 0 ? 0.12 : 1) * (0.75 + n.pair.charge * 0.35) : 0;
    if (loud > 0.004) {
      this.hum ??= sound.hold('ring_hum', 0, 2);
      if (this.hum) sound.swell(this.hum, loud);
    } else if (this.hum) {
      this.hum.stop(0.6);
      this.hum = null;
    }
    if (charging && !this.rise) this.rise = sound.hold('ring_charge', 0.5);
    if (!charging && this.rise) {
      this.rise.stop(jump ? 0.05 : 0.25);
      this.rise = null;
    }
    return jump;
  }

  /** Light and noise at both ends of a jump. */
  flare(from: RingSpot, to: RingSpot, pair: RingPair): void {
    const { fx, sound } = this.ctx;
    const hex = RING_COLORS[pair.color].hex;
    this.burst(from, pair, 40, 3);
    this.burst(to, pair, 70, 4);
    fx.flash(to.x, 1.4, to.z, hex, 24, 0.9);
    fx.emit(to.x, 0.1, to.z, 14, { kind: 'smoke', color: 0x6d6a72, size: [0.4, 0.9], life: [0.4, 1], speed: 2.6, grow: 1, drag: 2, alpha: 0.3 });
    sound.play('ring_jump', { gain: 0.9, vary: 0.02 });
  }

  private burst(s: RingSpot, pair: RingPair, n: number, speed: number): void {
    this.ctx.fx.emit(s.x, 0.7, s.z, n, { kind: 'glow', color: RING_COLORS[pair.color].hex, size: [0.05, 0.16], life: [0.4, 1.3], speed, drag: 2.2, gravity: -0.8, spread: 0.9, power: 2.6 });
  }

  dispose(): void {
    this.hum?.stop(0.4);
    this.rise?.stop(0.1);
    this.hum = this.rise = null;
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
