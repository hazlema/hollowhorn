import * as THREE from 'three';

const MAX = 2600;

const VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
attribute float aKind;
varying vec4 vColor;
varying float vKind;
varying vec2 vSeed;
uniform float uScale;
uniform float uFogDensity;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 420.0);
  float fog = exp(-pow(abs(uFogDensity * 0.8 * mv.z), 2.0));
  float near = aKind > 1.5 ? smoothstep(0.5, 2.0, -mv.z) : smoothstep(0.25, 1.1, -mv.z);
  vColor = vec4(aColor.rgb, aColor.a * fog * near);
  vKind = aKind;
  // Each shard has a shape of its own, and turns only while it travels.
  float n = fract(float(gl_VertexID) * 0.6180340);
  vSeed = vec2(n, n * 6.28 + dot(position, vec3(2.1, 3.3, 1.7)) * (n - 0.5) * 4.0);
}`;
const FRAG = /* glsl */ `
varying vec4 vColor;
varying float vKind;
varying vec2 vSeed;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a;
  float shade = 1.0;
  if (vKind < 0.5) a = pow(max(0.0, 1.0 - r), 1.8);              // glow
  else if (vKind < 1.5) a = smoothstep(1.0, 0.0, r) * 0.55;       // smoke
  else {                                                          // chip: five rough cuts and a ridge
    float c = cos(vSeed.y);
    float s = sin(vSeed.y);
    p = mat2(c, -s, s, c) * p;
    float cut = 1.0;
    for (int i = 0; i < 5; i++) {
      float h = fract(sin(vSeed.x * 91.7 + float(i) * 37.3) * 437.5);
      float w = float(i) * 1.2566 + h * 0.9;
      cut = min(cut, 0.34 + 0.42 * fract(h * 7.3) - dot(p, vec2(cos(w), sin(w))));
    }
    a = smoothstep(0.0, 0.06, cut);
    shade = p.x + p.y * 0.4 > 0.06 ? 1.25 : 0.72;
  }
  if (a * vColor.a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb * shade, vColor.a * a);
}`;

export type Speck = 'glow' | 'smoke' | 'chip';
const KIND: Record<Speck, number> = { glow: 0, smoke: 1, chip: 2 };

export interface Burst {
  kind: Speck;
  color: number;
  size: [number, number];
  life: [number, number];
  speed?: number;
  /** Extra velocity for every speck. */
  vel?: [number, number, number];
  gravity?: number;
  drag?: number;
  grow?: number;
  alpha?: number;
  spread?: number;
  power?: number;
}

/** Two point clouds, one additive for light and one solid for dust and chips. */
class Cloud {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 4);
  private readonly size = new Float32Array(MAX);
  private readonly kind = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly max = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly grow = new Float32Array(MAX);
  private readonly grav = new Float32Array(MAX);
  private readonly drag = new Float32Array(MAX);
  private next = 0;
  private readonly c = new THREE.Color();

  constructor(additive: boolean, uniforms: Record<string, THREE.IUniform>) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 8 : 7;
    this.pos.fill(-999);
  }

  emit(x: number, y: number, z: number, n: number, b: Burst): void {
    this.c.setHex(b.color).multiplyScalar(b.power ?? 1);
    const r = b.spread ?? 0;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (i + 1) % MAX;
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const dx = s * Math.cos(a);
      const dz = s * Math.sin(a);
      const sp = (b.speed ?? 0) * (0.35 + Math.random() * 0.65);
      this.pos.set([x + dx * r * Math.random(), y + u * r * Math.random(), z + dz * r * Math.random()], i * 3);
      this.vel.set([dx * sp + (b.vel?.[0] ?? 0), u * sp + (b.vel?.[1] ?? 0), dz * sp + (b.vel?.[2] ?? 0)], i * 3);
      this.life[i] = this.max[i] = b.life[0] + Math.random() * (b.life[1] - b.life[0]);
      this.size[i] = b.size[0] + Math.random() * (b.size[1] - b.size[0]);
      this.kind[i] = KIND[b.kind];
      this.alpha[i] = b.alpha ?? 1;
      this.grow[i] = b.grow ?? 0;
      this.grav[i] = b.gravity ?? 0;
      this.drag[i] = b.drag ?? 0;
      this.col.set([this.c.r, this.c.g, this.c.b, 0], i * 4);
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.pos[j + 1] = -999;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k - this.grav[i] * dt;
      this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.kind[i] === 2 && this.pos[j + 1] < 0.03) {
        this.pos[j + 1] = 0.03;
        this.vel[j] *= 0.6;
        this.vel[j + 1] *= -0.35;
        this.vel[j + 2] *= 0.6;
      }
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.max[i];
      this.col[i * 4 + 3] = this.alpha[i] * Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 8 + 0.25);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aKind.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.pos.fill(-999);
    this.col.fill(0);
  }
}

interface Flash {
  light: THREE.PointLight;
  life: number;
  max: number;
  power: number;
}

export class Fx {
  readonly group = new THREE.Group();
  private readonly uniforms = { uScale: { value: 800 }, uFogDensity: { value: 0.03 } };
  private readonly bright = new Cloud(true, this.uniforms);
  private readonly dull = new Cloud(false, this.uniforms);
  private readonly flashes: Flash[] = [];
  shake = 0;

  constructor() {
    this.group.add(this.bright.points, this.dull.points);
    // A fixed pool: adding lights at run time would recompile every shader.
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 11, 1.7);
      this.group.add(light);
      this.flashes.push({ light, life: 0, max: 1, power: 0 });
    }
  }

  resize(height: number, fov: number): void {
    this.uniforms.uScale.value = height / (2 * Math.tan((fov * Math.PI) / 360));
  }
  setFog(d: number): void {
    this.uniforms.uFogDensity.value = d;
  }

  emit(x: number, y: number, z: number, n: number, b: Burst): void {
    (b.kind === 'glow' ? this.bright : this.dull).emit(x, y, z, n, b);
  }

  flash(x: number, y: number, z: number, color: number, power: number, life: number): void {
    const f = this.flashes.reduce((a, b) => (b.life < a.life ? b : a));
    f.light.position.set(x, y, z);
    f.light.color.setHex(color);
    f.life = f.max = life;
    f.power = power;
  }

  kick(amount: number): void {
    this.shake = Math.min(1.2, Math.max(this.shake, amount));
  }

  /** Ready-made effects. */
  sparks(x: number, y: number, z: number, color = 0xffc070): void {
    this.emit(x, y, z, 12, { kind: 'glow', color, size: [0.04, 0.09], life: [0.15, 0.45], speed: 4.5, gravity: 9, power: 3 });
    this.emit(x, y, z, 5, { kind: 'smoke', color: 0x8a8378, size: [0.15, 0.3], life: [0.4, 0.8], speed: 0.6, grow: 0.5, alpha: 0.4 });
  }
  bones(x: number, y: number, z: number, n = 14): void {
    this.emit(x, y, z, n, { kind: 'chip', color: 0xcfc4a6, size: [0.05, 0.13], life: [0.6, 1.4], speed: 3.6, gravity: 11, vel: [0, 1.5, 0] });
    this.emit(x, y, z, 5, { kind: 'smoke', color: 0x9c917c, size: [0.3, 0.6], life: [0.4, 0.9], speed: 0.7, grow: 0.8, alpha: 0.35 });
  }
  splinters(x: number, y: number, z: number): void {
    this.emit(x, y, z, 26, { kind: 'chip', color: 0x7a4d28, size: [0.06, 0.17], life: [0.7, 1.6], speed: 4.6, gravity: 12, vel: [0, 2, 0], spread: 0.3 });
    this.emit(x, y, z, 8, { kind: 'smoke', color: 0x6a5a48, size: [0.4, 0.8], life: [0.5, 1.1], speed: 1, grow: 1, alpha: 0.4 });
  }
  rubble(x: number, y: number, z: number, color: number): void {
    this.emit(x, y, z, 110, { kind: 'chip', color, size: [0.1, 0.42], life: [1, 2.6], speed: 8, gravity: 13, vel: [0, 2.5, 0], spread: 1.7 });
    this.emit(x, y, z, 34, { kind: 'smoke', color: 0x352b26, size: [1.2, 2.6], life: [1, 2.6], speed: 2.4, grow: 1.3, drag: 1.2, alpha: 0.36, spread: 1.6 });
  }

  update(dt: number): void {
    this.bright.update(dt);
    this.dull.update(dt);
    for (const f of this.flashes) {
      f.life = Math.max(0, f.life - dt);
      f.light.intensity = f.power * (f.life / f.max) ** 1.5;
    }
    this.shake = Math.max(0, this.shake - dt * 1.7);
  }

  clear(): void {
    this.bright.clear();
    this.dull.clear();
    for (const f of this.flashes) f.life = 0;
    this.shake = 0;
  }
}
