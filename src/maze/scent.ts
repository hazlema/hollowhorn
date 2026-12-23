import { type Dir, DIRS, type Maze } from './maze';

/** Seconds that fresh paint smells of you. Old marks draw nothing, so a trail is safe to leave behind. */
export const FRESH = 75;
/** How many steps off the dead can smell it. */
export const NOSE = 8;
/** Seconds before a spot they have already looked at is worth another look, and then only if you painted it again. */
const DULL = 4;
/** Red the Minotaur will charge at. */
const RED = { lasts: 45, enough: 0.35, near: 2.5, far: 28, roomy: 0.4, square: 0.1 } as const;

export interface Whiff {
  cell: number;
  x: number;
  z: number;
  at: number;
  hex: number;
}
export interface Red {
  /** On the wall's face, with the direction it faces. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  wall: number;
  /** Seconds of spraying. A stencil counts as one. */
  amount: number;
  at: number;
}

/** What the maze makes of your fresh paint: the dead come to look at it, and the bull hates red. */
export class Scent {
  readonly spots = new Map<number, Whiff>();
  reds: Red[] = [];

  add(w: Whiff): void {
    this.spots.set(w.cell, w);
  }

  splash(r: Red): void {
    const same = this.reds.find((o) => o.wall === r.wall && o.nx === r.nx && o.nz === r.nz && Math.hypot(o.x - r.x, o.z - r.z) < 2.5);
    if (!same) this.reds.push({ ...r });
    else {
      // The middle of the splash follows the nozzle.
      const k = r.amount / (same.amount + r.amount);
      same.x += (r.x - same.x) * k;
      same.z += (r.z - same.z) * k;
      same.amount += r.amount;
      same.at = r.at;
    }
  }

  /** Paint goes with the wall it was on, and a splash that has been charged at is spent. */
  forgetWall(wall: number): void {
    this.reds = this.reds.filter((r) => r.wall !== wall);
  }
  spend(r: Red): void {
    this.reds = this.reds.filter((o) => o !== r);
  }

  /**
   * Which way to walk to look at fresh paint, or null if there is none worth it. Close beats far and fresh
   * beats stale, so a trail leads towards you. `seen` holds when each cell was last looked at.
   */
  follow(maze: Maze, from: number, now: number, seen: ReadonlyMap<number, number>, nose = NOSE): Dir | null {
    let best: Whiff | null = null;
    let score = Infinity;
    let field: Int16Array | null = null;
    for (const w of this.spots.values()) {
      if (now - w.at > FRESH || w.cell === from || w.at <= (seen.get(w.cell) ?? -99) + DULL) continue;
      field ??= maze.distances(from);
      const d = field[w.cell];
      if (d < 0 || d > nose) continue;
      const s = d + (now - w.at) / 9;
      if (s < score) [score, best] = [s, w];
    }
    if (!best) return null;
    const back = maze.distances(best.cell);
    return DIRS.find((d) => maze.open(from, d) && back[maze.neighbour(from, d)] === back[from] - 1) ?? null;
  }

  /** Fresh paint in this cell that is worth stopping for. */
  here(cell: number, now: number, seen: ReadonlyMap<number, number>): Whiff | null {
    const w = this.spots.get(cell);
    return w && now - w.at <= FRESH && w.at > (seen.get(cell) ?? -99) + DULL ? w : null;
  }

  /** The red a bull standing here would charge at: the latest it can run straight into. */
  bait(maze: Maze, x: number, z: number, now: number): Red | null {
    let best: Red | null = null;
    for (const r of this.reds) {
      if (r.amount < RED.enough || now - r.at > RED.lasts || (best && best.at > r.at)) continue;
      const tx = r.x + r.nx * 1.3;
      const tz = r.z + r.nz * 1.3;
      const d = Math.hypot(tx - x, tz - z);
      // It has to be on this side of the wall, and not looking along it.
      const square = ((x - tx) * r.nx + (z - tz) * r.nz) / (d || 1);
      if (d < RED.near || d > RED.far || square < RED.square || !maze.roomy(x, z, tx, tz, RED.roomy)) continue;
      best = r;
    }
    return best;
  }
}
