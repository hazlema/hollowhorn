import type { Rng } from '../core/rng';

/** World sizes in metres. A cell is one step of corridor. */
export const CELL = 5;
export const WALL_T = 0.7;
export const WALL_H = 5.6;
export const PILLAR = 1.0;

/** Directions: 0 north (-z), 1 east (+x), 2 south (+z), 3 west (-x). */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DZ = [-1, 0, 1, 0] as const;
export const DIRS: readonly Dir[] = [0, 1, 2, 3];
export const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;

export type HitKind = 'wall' | 'pillar' | 'floor' | 'ceiling';
export interface Hit {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  kind: HitKind;
  /** Wall id for walls, -1 for anything else. */
  wall: number;
}

export interface MazeOptions {
  /** 0..1, how strongly corridors prefer to keep going straight. */
  straightness?: number;
  /** 0..1, share of dead ends that get knocked through into loops. */
  braid?: number;
  /** Number of 2x2 open chambers. */
  chambers?: number;
}

export class Maze {
  readonly w: number;
  readonly h: number;
  /** 1 = wall present. Horizontal edges first, then vertical edges. */
  readonly walls: Uint8Array;
  private readonly hCount: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.hCount = w * (h + 1);
    this.walls = new Uint8Array(this.hCount + (w + 1) * h).fill(1);
  }

  static generate(w: number, h: number, rng: Rng, opt: MazeOptions = {}): Maze {
    const m = new Maze(w, h);
    const straight = opt.straightness ?? 0.35;
    const seen = new Uint8Array(w * h);
    const stack: { c: number; d: Dir | -1 }[] = [{ c: rng.int(w * h), d: -1 }];
    seen[stack[0].c] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1];
      const open = DIRS.filter((d) => {
        const n = m.neighbour(top.c, d);
        return n >= 0 && !seen[n];
      });
      if (!open.length) {
        stack.pop();
        continue;
      }
      const keep = top.d !== -1 && open.includes(top.d) && rng.chance(straight);
      const d = keep ? (top.d as Dir) : rng.pick(open);
      const n = m.neighbour(top.c, d);
      m.walls[m.wallId(top.c, d)] = 0;
      seen[n] = 1;
      stack.push({ c: n, d });
    }

    for (let i = 0; i < (opt.chambers ?? 0); i++) {
      const x = 1 + rng.int(Math.max(1, w - 3));
      const y = 1 + rng.int(Math.max(1, h - 3));
      const c = m.cell(x, y);
      m.walls[m.wallId(c, 1)] = 0;
      m.walls[m.wallId(c, 2)] = 0;
      m.walls[m.wallId(m.cell(x + 1, y), 2)] = 0;
      m.walls[m.wallId(m.cell(x, y + 1), 1)] = 0;
    }

    for (const c of rng.shuffle(m.deadEnds())) {
      if (m.exits(c).length !== 1 || !rng.chance(opt.braid ?? 0)) continue;
      const shut = DIRS.filter((d) => m.neighbour(c, d) >= 0 && !m.open(c, d));
      if (!shut.length) continue;
      const ahead = opposite(m.exits(c)[0]);
      const d = shut.includes(ahead) ? ahead : rng.pick(shut);
      m.walls[m.wallId(c, d)] = 0;
    }
    return m;
  }

  get size(): number {
    return this.w * this.h;
  }
  cell(x: number, y: number): number {
    return y * this.w + x;
  }
  cx(c: number): number {
    return c % this.w;
  }
  cy(c: number): number {
    return Math.floor(c / this.w);
  }
  /** Cell centre in world space. */
  centreX(c: number): number {
    return (this.cx(c) + 0.5) * CELL;
  }
  centreZ(c: number): number {
    return (this.cy(c) + 0.5) * CELL;
  }
  cellAt(x: number, z: number): number {
    const cx = Math.min(this.w - 1, Math.max(0, Math.floor(x / CELL)));
    const cy = Math.min(this.h - 1, Math.max(0, Math.floor(z / CELL)));
    return this.cell(cx, cy);
  }
  neighbour(c: number, d: Dir): number {
    const x = this.cx(c) + DX[d];
    const y = this.cy(c) + DZ[d];
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? -1 : this.cell(x, y);
  }
  wallId(c: number, d: Dir): number {
    const x = this.cx(c);
    const y = this.cy(c);
    if (d === 0) return y * this.w + x;
    if (d === 2) return (y + 1) * this.w + x;
    return this.hCount + y * (this.w + 1) + (d === 1 ? x + 1 : x);
  }
  /** Centre of a wall in world space. Horizontal walls run along x. */
  wallPos(id: number): { x: number; z: number; horizontal: boolean } {
    if (id < this.hCount) {
      return { x: ((id % this.w) + 0.5) * CELL, z: Math.floor(id / this.w) * CELL, horizontal: true };
    }
    const k = id - this.hCount;
    return { x: (k % (this.w + 1)) * CELL, z: (Math.floor(k / (this.w + 1)) + 0.5) * CELL, horizontal: false };
  }
  /** Is this wall part of the outer edge? The Minotaur can't break those. */
  isOuter(id: number): boolean {
    if (id < this.hCount) {
      const y = Math.floor(id / this.w);
      return y === 0 || y === this.h;
    }
    const x = (id - this.hCount) % (this.w + 1);
    return x === 0 || x === this.w;
  }
  open(c: number, d: Dir): boolean {
    return this.neighbour(c, d) >= 0 && !this.walls[this.wallId(c, d)];
  }
  exits(c: number): Dir[] {
    return DIRS.filter((d) => this.open(c, d));
  }
  deadEnds(): number[] {
    const out: number[] = [];
    for (let c = 0; c < this.size; c++) if (this.exits(c).length === 1) out.push(c);
    return out;
  }
  /** Does the grid corner (gx, gy) touch any wall? If so a pillar stands there. */
  hasPillar(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx > this.w || gy > this.h) return false;
    if (gx > 0 && this.walls[gy * this.w + gx - 1]) return true;
    if (gx < this.w && this.walls[gy * this.w + gx]) return true;
    if (gy > 0 && this.walls[this.hCount + (gy - 1) * (this.w + 1) + gx]) return true;
    if (gy < this.h && this.walls[this.hCount + gy * (this.w + 1) + gx]) return true;
    return false;
  }

  /** Steps from the given cells to every cell, -1 where unreachable. */
  distances(from: number | readonly number[], out: Int16Array = new Int16Array(this.size)): Int16Array {
    out.fill(-1);
    const queue = typeof from === 'number' ? [from] : [...from];
    for (const c of queue) out[c] = 0;
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      for (const d of DIRS) {
        if (!this.open(c, d)) continue;
        const n = this.neighbour(c, d);
        if (out[n] >= 0) continue;
        out[n] = out[c] + 1;
        queue.push(n);
      }
    }
    return out;
  }

  /** First step to take from `c` when walking downhill on a distance field, or -1. */
  downhill(c: number, dist: Int16Array): Dir | -1 {
    let best: Dir | -1 = -1;
    let bd = dist[c];
    if (bd < 0) bd = 32767;
    for (const d of DIRS) {
      if (!this.open(c, d)) continue;
      const v = dist[this.neighbour(c, d)];
      if (v >= 0 && v < bd) {
        bd = v;
        best = d;
      }
    }
    return best;
  }

  private slab(
    ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
    x0: number, x1: number, y1: number, z0: number, z1: number, max: number,
  ): { t: number; axis: 0 | 1 | 2 } | null {
    let near = -Infinity;
    let far = max;
    let axis: 0 | 1 | 2 = 0;
    const test = (o: number, d: number, a: number, b: number, k: 0 | 1 | 2): boolean => {
      if (Math.abs(d) < 1e-9) return o >= a && o <= b;
      let t0 = (a - o) / d;
      let t1 = (b - o) / d;
      if (t0 > t1) [t0, t1] = [t1, t0];
      if (t0 > near) {
        near = t0;
        axis = k;
      }
      if (t1 < far) far = t1;
      return near <= far;
    };
    if (!test(ox, dx, x0, x1, 0) || !test(oy, dy, 0, y1, 1) || !test(oz, dz, z0, z1, 2)) return null;
    return near > 0 && near < max ? { t: near, axis } : null;
  }

  /** First thing a ray meets. The direction must be normalised. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, ceiling = false): Hit | null {
    let best: Hit | null = null;
    const put = (t: number, axis: 0 | 1 | 2, kind: HitKind, wall: number): void => {
      best = {
        t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t,
        nx: axis === 0 ? -Math.sign(dx) : 0, ny: axis === 1 ? -Math.sign(dy) : 0, nz: axis === 2 ? -Math.sign(dz) : 0,
        kind, wall,
      };
    };
    let limit = max;
    if (dy < -1e-6 && oy / -dy < limit) {
      limit = oy / -dy;
      put(limit, 1, 'floor', -1);
    }
    if (ceiling && dy > 1e-6 && (WALL_H - oy) / dy < limit) {
      limit = (WALL_H - oy) / dy;
      put(limit, 1, 'ceiling', -1);
    }

    let gx = Math.floor(ox / CELL);
    let gz = Math.floor(oz / CELL);
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const stepX = Math.abs(dx) < 1e-9 ? Infinity : CELL / Math.abs(dx);
    const stepZ = Math.abs(dz) < 1e-9 ? Infinity : CELL / Math.abs(dz);
    let tx = stepX === Infinity ? Infinity : ((dx > 0 ? (gx + 1) * CELL : gx * CELL) - ox) / dx;
    let tz = stepZ === Infinity ? Infinity : ((dz > 0 ? (gz + 1) * CELL : gz * CELL) - oz) / dz;
    let entered = 0;
    const half = WALL_T / 2;
    const ph = PILLAR / 2;
    // Boxes reach a little into neighbouring cells, so keep going until we are past the best hit.
    for (let i = 0; i < 256 && entered - PILLAR <= limit; i++) {
      if (gx >= 0 && gz >= 0 && gx < this.w && gz < this.h) {
        const c = this.cell(gx, gz);
        for (const d of DIRS) {
          const id = this.wallId(c, d);
          if (!this.walls[id]) continue;
          const p = this.wallPos(id);
          const lx = p.horizontal ? CELL / 2 : half;
          const lz = p.horizontal ? half : CELL / 2;
          const s = this.slab(ox, oy, oz, dx, dy, dz, p.x - lx, p.x + lx, WALL_H, p.z - lz, p.z + lz, limit);
          if (s) {
            limit = s.t;
            put(s.t, s.axis, 'wall', id);
          }
        }
        for (let k = 0; k < 4; k++) {
          const px = gx + (k & 1);
          const pz = gz + (k >> 1);
          if (!this.hasPillar(px, pz)) continue;
          const s = this.slab(ox, oy, oz, dx, dy, dz, px * CELL - ph, px * CELL + ph, WALL_H, pz * CELL - ph, pz * CELL + ph, limit);
          if (s) {
            limit = s.t;
            put(s.t, s.axis, 'pillar', -1);
          }
        }
      }
      if (tx === Infinity && tz === Infinity) break;
      if (tx < tz) {
        gx += sx;
        entered = tx;
        tx += stepX;
      } else {
        gz += sz;
        entered = tz;
        tz += stepZ;
      }
    }
    return best;
  }

  /** Clear line between two points at the same height? */
  sees(ax: number, az: number, bx: number, bz: number, y = 1.2): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return true;
    const hit = this.raycast(ax, y, az, dx / len, 0, dz / len, len);
    return !hit;
  }

  /**
   * Fast line test against walls as if they had no thickness. No allocation, so light baking and
   * per-frame hearing checks can call it freely.
   */
  clear(ax: number, az: number, bx: number, bz: number): boolean {
    let gx = Math.floor(ax / CELL);
    let gz = Math.floor(az / CELL);
    const ex = Math.floor(bx / CELL);
    const ez = Math.floor(bz / CELL);
    const dx = bx - ax;
    const dz = bz - az;
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const stepX = dx === 0 ? Infinity : Math.abs(CELL / dx);
    const stepZ = dz === 0 ? Infinity : Math.abs(CELL / dz);
    let tx = dx === 0 ? Infinity : ((dx > 0 ? (gx + 1) * CELL : gx * CELL) - ax) / dx;
    let tz = dz === 0 ? Infinity : ((dz > 0 ? (gz + 1) * CELL : gz * CELL) - az) / dz;
    while (gx !== ex || gz !== ez) {
      if (gx < 0 || gz < 0 || gx >= this.w || gz >= this.h) return false;
      if (tx < tz) {
        if (tx > 1) return true;
        if (this.walls[this.hCount + gz * (this.w + 1) + (sx > 0 ? gx + 1 : gx)]) return false;
        gx += sx;
        tx += stepX;
      } else {
        if (tz > 1) return true;
        if (this.walls[(sz > 0 ? gz + 1 : gz) * this.w + gx]) return false;
        gz += sz;
        tz += stepZ;
      }
    }
    return true;
  }

  /**
   * Is there room for a body of this radius to walk straight there? A bare line can slip past the end
   * of a wall where the pillar would stop a body.
   */
  roomy(ax: number, az: number, bx: number, bz: number, r: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    if (d < 0.01) return true;
    const ox = (-(bz - az) / d) * (r + PILLAR / 2);
    const oz = ((bx - ax) / d) * (r + PILLAR / 2);
    return this.clear(ax, az, bx, bz) && this.clear(ax + ox, az + oz, bx + ox, bz + oz) && this.clear(ax - ox, az - oz, bx - ox, bz - oz);
  }

  /**
   * Where a body should head next to get to a target: straight there if it fits, else the middle of the
   * next cell. `dist` holds steps to the target's cell.
   */
  toward(ax: number, az: number, bx: number, bz: number, r: number, dist: Int16Array): { x: number; z: number; direct: boolean } {
    const c = this.cellAt(ax, az);
    if (c === this.cellAt(bx, bz) || this.roomy(ax, az, bx, bz, r)) return { x: bx, z: bz, direct: true };
    const d = this.downhill(c, dist);
    if (d === -1) return { x: ax, z: az, direct: false };
    const n = this.neighbour(c, d);
    return { x: this.centreX(n), z: this.centreZ(n), direct: false };
  }

  /** Push a circle out of every wall and pillar it overlaps. Returns the id of a wall it touched, or -1. */
  collide(p: { x: number; z: number }, r: number): number {
    let touched = -1;
    for (let pass = 0; pass < 2; pass++) {
      const gx = Math.floor(p.x / CELL);
      const gz = Math.floor(p.z / CELL);
      for (let y = gz - 1; y <= gz + 1; y++) {
        for (let x = gx - 1; x <= gx + 1; x++) {
          if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
          const c = this.cell(x, y);
          for (const d of DIRS) {
            const id = this.wallId(c, d);
            if (!this.walls[id]) continue;
            const w = this.wallPos(id);
            const lx = w.horizontal ? CELL / 2 : WALL_T / 2;
            const lz = w.horizontal ? WALL_T / 2 : CELL / 2;
            if (pushOut(p, r, w.x, w.z, lx, lz)) touched = id;
          }
        }
      }
      const cx = Math.round(p.x / CELL);
      const cz = Math.round(p.z / CELL);
      if (this.hasPillar(cx, cz)) pushOut(p, r, cx * CELL, cz * CELL, PILLAR / 2, PILLAR / 2);
    }
    return touched;
  }

  /** Move a circle in steps too short to jump a wall, however hard it is shoved. */
  slide(p: { x: number; z: number }, dx: number, dz: number, r: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.8)));
    for (let i = 0; i < n; i++) {
      p.x += dx / n;
      p.z += dz / n;
      this.collide(p, r);
    }
  }
}

function pushOut(p: { x: number; z: number }, r: number, bx: number, bz: number, hx: number, hz: number): boolean {
  const qx = Math.max(bx - hx, Math.min(p.x, bx + hx));
  const qz = Math.max(bz - hz, Math.min(p.z, bz + hz));
  const dx = p.x - qx;
  const dz = p.z - qz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    p.x = qx + (dx / d) * r;
    p.z = qz + (dz / d) * r;
    return true;
  }
  // Centre is inside the box: leave by the nearest face.
  const ex = hx - Math.abs(p.x - bx);
  const ez = hz - Math.abs(p.z - bz);
  if (ex < ez) p.x = bx + (p.x >= bx ? 1 : -1) * (hx + r);
  else p.z = bz + (p.z >= bz ? 1 : -1) * (hz + r);
  return true;
}
