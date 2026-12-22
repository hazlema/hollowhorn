import * as THREE from 'three';
import { CELL, type Maze, WALL_T } from '../maze/maze';

export interface Lamp {
  x: number;
  z: number;
  power: number;
}

const RES = 12; // texels per cell
const REACH = 12; // metres

/**
 * Wall torches are baked into a top-down light map with real shadows, so a floor can hold any number
 * of them for the price of one texture read. RG = direction to the light, B = brightness, A = openness.
 */
export class TorchMap {
  readonly texture: THREE.DataTexture;
  private readonly data: Uint16Array;
  private readonly raw: Float32Array;
  private readonly tw: number;
  private readonly th: number;

  constructor(private readonly maze: Maze, private readonly lamps: Lamp[]) {
    this.tw = maze.w * RES;
    this.th = maze.h * RES;
    this.raw = new Float32Array(this.tw * this.th * 4);
    this.data = new Uint16Array(this.tw * this.th * 4);
    this.texture = new THREE.DataTexture(this.data, this.tw, this.th, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.bake();
  }

  /** Recompute everything, or only what lies within reach of a point (after a wall falls). */
  bake(near?: { x: number; z: number }): void {
    const { maze, tw, th, raw } = this;
    const step = CELL / RES;
    const R = REACH + 6;
    const x0 = near ? Math.max(0, Math.floor((near.x - R) / step)) : 0;
    const x1 = near ? Math.min(tw, Math.ceil((near.x + R) / step)) : tw;
    const z0 = near ? Math.max(0, Math.floor((near.z - R) / step)) : 0;
    const z1 = near ? Math.min(th, Math.ceil((near.z + R) / step)) : th;
    for (let z = z0; z < z1; z++) raw.fill(0, (z * tw + x0) * 4, (z * tw + x1) * 4);

    for (const l of this.lamps) {
      const ax = Math.max(x0, Math.floor((l.x - REACH) / step));
      const bx = Math.min(x1, Math.ceil((l.x + REACH) / step));
      const az = Math.max(z0, Math.floor((l.z - REACH) / step));
      const bz = Math.min(z1, Math.ceil((l.z + REACH) / step));
      for (let z = az; z < bz; z++) {
        for (let x = ax; x < bx; x++) {
          const px = (x + 0.5) * step;
          const pz = (z + 0.5) * step;
          const dx = l.x - px;
          const dz = l.z - pz;
          const d = Math.hypot(dx, dz);
          if (d > REACH) continue;
          let vis = 0;
          // Three nearby origins give the shadows a soft edge.
          const ox = d > 0.01 ? (-dz / d) * 0.32 : 0;
          const oz = d > 0.01 ? (dx / d) * 0.32 : 0;
          for (let k = -1; k <= 1; k++) if (maze.clear(px, pz, l.x + ox * k, l.z + oz * k)) vis++;
          if (!vis) continue;
          const f = 1 - d / REACH;
          const b = ((vis / 3) * l.power * f * f) / (0.35 + d * d * 0.09);
          const i = (z * tw + x) * 4;
          raw[i] += (dx / (d + 0.4)) * b;
          raw[i + 1] += (dz / (d + 0.4)) * b;
          raw[i + 2] += b;
        }
      }
    }

    // Openness: how far the nearest wall is. Darkens the seams where walls meet the floor.
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const px = (x + 0.5) * step;
        const pz = (z + 0.5) * step;
        const c = maze.cellAt(px, pz);
        const lx = px - maze.cx(c) * CELL;
        const lz = pz - maze.cy(c) * CELL;
        let open = 1;
        const near1 = (d: number): void => {
          open = Math.min(open, Math.max(0, d - WALL_T / 2) / 1.3);
        };
        if (maze.walls[maze.wallId(c, 0)]) near1(lz);
        if (maze.walls[maze.wallId(c, 2)]) near1(CELL - lz);
        if (maze.walls[maze.wallId(c, 3)]) near1(lx);
        if (maze.walls[maze.wallId(c, 1)]) near1(CELL - lx);
        raw[(z * tw + x) * 4 + 3] = open;
      }
    }
    for (let z = z0; z < z1; z++) {
      for (let i = (z * tw + x0) * 4; i < (z * tw + x1) * 4; i++) this.data[i] = THREE.DataUtils.toHalfFloat(raw[i]);
    }
    this.texture.needsUpdate = true;
  }

  /** Brightness at a point, for gameplay and for sprites. */
  at(x: number, z: number): number {
    const tx = Math.min(this.tw - 1, Math.max(0, Math.floor((x / CELL) * RES)));
    const tz = Math.min(this.th - 1, Math.max(0, Math.floor((z / CELL) * RES)));
    return this.raw[(tz * this.tw + tx) * 4 + 2];
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** A light on the floor that belongs to one of two colour groups. */
export interface Glow {
  x: number;
  z: number;
  group: number;
}
const GLOW_REACH = 8.5;

/**
 * Coloured light from the rune circles, baked like the torches so it stops at walls. Red holds the first
 * group's brightness and green the second's, so either can flare or die by changing one uniform.
 */
export class GlowMap {
  readonly texture: THREE.DataTexture;
  private readonly data: Uint16Array;
  private readonly tw: number;
  private readonly th: number;

  constructor(private readonly maze: Maze, private readonly glows: readonly Glow[]) {
    this.tw = maze.w * RES;
    this.th = maze.h * RES;
    this.data = new Uint16Array(this.tw * this.th * 2);
    this.texture = new THREE.DataTexture(this.data, this.tw, this.th, THREE.RGFormat, THREE.HalfFloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.bake();
  }

  bake(): void {
    const { maze, tw, th, data } = this;
    const step = CELL / RES;
    const raw = new Float32Array(data.length);
    for (const g of this.glows) {
      const bx = Math.min(tw, Math.ceil((g.x + GLOW_REACH) / step));
      const bz = Math.min(th, Math.ceil((g.z + GLOW_REACH) / step));
      for (let z = Math.max(0, Math.floor((g.z - GLOW_REACH) / step)); z < bz; z++) {
        for (let x = Math.max(0, Math.floor((g.x - GLOW_REACH) / step)); x < bx; x++) {
          const px = (x + 0.5) * step;
          const pz = (z + 0.5) * step;
          const d = Math.hypot(g.x - px, g.z - pz);
          if (d > GLOW_REACH) continue;
          // The circle is wide, so its shadows are soft.
          let vis = 0;
          const ox = d > 0.01 ? (-(g.z - pz) / d) * 0.6 : 0;
          const oz = d > 0.01 ? ((g.x - px) / d) * 0.6 : 0;
          for (let k = -2; k <= 2; k++) if (maze.clear(px, pz, g.x + ox * k, g.z + oz * k)) vis++;
          const f = 1 - d / GLOW_REACH;
          raw[(z * tw + x) * 2 + g.group] += ((vis / 5) * f * f) / (0.7 + d * d * 0.12);
        }
      }
    }
    for (let i = 0; i < raw.length; i++) data[i] = THREE.DataUtils.toHalfFloat(raw[i]);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Uniforms shared by every lit material in the maze. */
export const shared = {
  uTorchMap: { value: null as THREE.Texture | null },
  uMazeSize: { value: new THREE.Vector2(1, 1) },
  uTorchColor: { value: new THREE.Color(1, 0.55, 0.22) },
  uTime: { value: 0 },
  uRim: { value: new THREE.Color(0.1, 0.14, 0.25) },
  /** Where your torch is, and the light it bounces off everything close by. */
  uHero: { value: new THREE.Vector3() },
  uBounce: { value: new THREE.Color(0, 0, 0) },
  /** Light from the rune circles, and how strongly each pair burns right now. */
  uGlowMap: { value: null as THREE.Texture | null },
  uGlowA: { value: new THREE.Color(0, 0, 0) },
  uGlowB: { value: new THREE.Color(0, 0, 0) },
};

const VERT_HEAD = /* glsl */ `
varying vec3 vTW;
#ifdef MAZE_FIXTURE
  varying float vNear;
#endif
`;
const VERT_BODY = /* glsl */ `
{
  vec4 tw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    tw = instanceMatrix * tw;
  #endif
  vTW = (modelMatrix * tw).xyz;
  #ifdef MAZE_FIXTURE
    vec3 mid = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    mid.y += clamp(cameraPosition.y - mid.y, -0.3, 1.0);
    vNear = smoothstep(0.75, 1.35, distance(cameraPosition, mid));
  #endif
}
`;
const FRAG_HEAD = /* glsl */ `
varying vec3 vTW;
uniform sampler2D uTorchMap;
uniform vec2 uMazeSize;
uniform vec3 uTorchColor;
uniform vec3 uRim;
uniform vec3 uHero;
uniform vec3 uBounce;
uniform sampler2D uGlowMap;
uniform vec3 uGlowA;
uniform vec3 uGlowB;
uniform float uTime;
#ifdef MAZE_FIXTURE
  varying float vNear;
#endif
`;
const FRAG_BODY = /* glsl */ `
{
  #ifdef MAZE_FIXTURE
    // Dissolve before the camera ends up inside it.
    if (vNear <= 0.999 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
  #endif
  #ifdef MAZE_CLOSE
    // The same for something large that sweeps past: only the part in your face dissolves.
    if (smoothstep(0.7, 1.5, distance(cameraPosition, vTW)) <= 0.999 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
  #endif
  #ifdef MAZE_HERO
    // Whoever carries the torch stands right next to it, so take the glare off.
    reflectedLight.directDiffuse *= 0.5;
    reflectedLight.directSpecular *= 0.0;
  #else
    // Inside this distance the torch gets no brighter, or anything you fight would burn out to white.
    #ifdef MAZE_STONE
      const float NEAR = 1.1;
    #else
      const float NEAR = 2.3;
    #endif
    float glare = pow(max(0.0, min(1.0, distance(vTW, uHero) / NEAR)), 1.35);
    reflectedLight.directDiffuse *= glare;
    reflectedLight.directSpecular *= glare;
  #endif
  vec3 wn = transformDirectionByInverseViewMatrix(normal, viewMatrix);
  vec2 tp = vTW.xz + wn.xz * 0.45;
  vec4 tm = texture2D(uTorchMap, tp / uMazeSize);
  float flick = 0.88 + 0.08 * sin(uTime * 11.0 + tp.x * 1.3) * sin(uTime * 6.7 + tp.y * 1.9) + 0.06 * sin(uTime * 17.0 + tp.x * 0.7 - tp.y);
  vec2 td = tm.rg / max(tm.b, 0.001);
  vec3 tl = normalize(vec3(td.x, (2.7 - vTW.y) * 0.32 + 0.05, td.y) + 1e-4);
  float wrap = dot(wn, tl) * 0.5 + 0.5;
  float fall = exp(-pow(abs((vTW.y - 2.5) / 3.0), 2.0));
  reflectedLight.directDiffuse += diffuseColor.rgb * uTorchColor * tm.b * flick * wrap * wrap * fall;
  // Rune light comes up from the floor.
  vec2 gm = texture2D(uGlowMap, tp / uMazeSize).rg;
  vec3 rune = (gm.r * uGlowA + gm.g * uGlowB) * exp(-max(0.0, vTW.y) * 0.5);
  #ifndef MAZE_STONE
    rune *= 0.75 - 0.4 * wn.y;
  #endif
  reflectedLight.directDiffuse += (diffuseColor.rgb * 0.85 + 0.03) * rune;
  float hd = distance(vTW, uHero);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounce * exp(-hd * 0.24) * (0.75 + 0.25 * wn.y);
  #ifdef MAZE_STONE
    float seam = wn.y > 0.5 ? mix(0.42, 1.0, smoothstep(0.0, 0.8, tm.a)) : mix(0.5, 1.0, smoothstep(-0.1, 1.1, vTW.y));
    reflectedLight.directDiffuse *= seam;
    reflectedLight.indirectDiffuse *= seam;
  #endif
  #ifdef MAZE_RIM
    float rim = pow(max(0.0, 1.0 - saturate(dot(normal, geometryViewDir))), 3.0);
    totalEmissiveRadiance += rim * (uRim + uTorchColor * tm.b * 0.22) * (0.4 + 0.6 * saturate(wn.y + 0.5));
  #endif
}
`;

/** A fixture hangs on a wall at head height, where the camera can pass right through it. */
type Look = 'stone' | 'thing' | 'fixture' | 'close' | 'being' | 'hero';

/** Teach a standard material to receive the baked torchlight. */
export function litBy<T extends THREE.MeshStandardMaterial>(mat: T, look: Look): T {
  mat.defines = { ...mat.defines, ...(look === 'stone' ? { MAZE_STONE: '' } : {}), ...(look === 'fixture' ? { MAZE_FIXTURE: '' } : {}), ...(look === 'close' ? { MAZE_CLOSE: '' } : {}), ...(look === 'being' || look === 'hero' ? { MAZE_RIM: '' } : {}), ...(look === 'hero' ? { MAZE_HERO: '' } : {}) };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FRAG_BODY}`);
  };
  mat.customProgramCacheKey = () => `maze-${look}`;
  return mat;
}
