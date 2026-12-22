import { type Dir, DX, DZ, type Maze, opposite } from './maze';

/** How close to the middle you must stand, in metres. */
export const RING_R = 1.35;
/** Seconds you must stand there. Running across takes about half of it. */
export const CHARGE = 1.15;
/** Seconds both rings stay dark after a jump. */
export const COLD = 7;

export interface RingSpot {
  x: number;
  z: number;
  cell: number;
}

/** Two linked rune circles. Stand in one and you come out of the other. */
export class RingPair {
  /** 0 to 1 while someone stands in either ring. */
  charge = 0;
  /** Seconds until the pair lights up again. */
  cold = 0;
  /** Which ring you are standing in, or -1. */
  inside: -1 | 0 | 1 = -1;
  /** False until you step off the ring you just came out of. */
  armed = true;

  constructor(readonly a: RingSpot, readonly b: RingSpot, readonly color: number) {}

  /** Returns the ring to come out of, or -1. `able` is false for anyone dead or just struck. */
  update(dt: number, x: number, z: number, able: boolean): -1 | 0 | 1 {
    this.cold = Math.max(0, this.cold - dt);
    const within = (s: RingSpot): boolean => Math.hypot(s.x - x, s.z - z) < RING_R;
    this.inside = within(this.a) ? 0 : within(this.b) ? 1 : -1;
    if (this.inside === -1) {
      this.armed = true;
      this.charge = Math.max(0, this.charge - dt * 2.5);
      return -1;
    }
    if (!able) this.charge = 0;
    if (!able || !this.armed || this.cold > 0) return -1;
    this.charge = Math.min(1, this.charge + dt / CHARGE);
    if (this.charge < 1) return -1;
    this.charge = 0;
    this.cold = COLD;
    this.armed = false;
    return this.inside === 0 ? 1 : 0;
  }
}

/**
 * Which way to face on arrival: along a straight run where there is one, since the camera needs room behind
 * you, and as near as possible to where you were looking.
 */
export function outward(m: Maze, cell: number, yaw: number): number {
  const turnTo = (d: Dir): number => Math.cos(Math.atan2(DX[d], DZ[d]) - yaw);
  const exits = m.exits(cell);
  const through = exits.filter((d) => m.open(cell, opposite(d)));
  const ways = through.length ? through : exits;
  if (!ways.length) return yaw;
  const d = ways.reduce((a, b) => (turnTo(b) > turnTo(a) ? b : a));
  return Math.atan2(DX[d], DZ[d]);
}
