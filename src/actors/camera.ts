import * as THREE from 'three';
import { type Hit, type Maze, WALL_H } from '../maze/maze';
import type { Monster } from './monster';

const PIVOT = new THREE.Vector3();
const HEAD = new THREE.Vector3();
const D = new THREE.Vector3();

export interface Aim {
  point: THREE.Vector3;
  hit: Hit | null;
  monster: Monster | null;
}

/** How far the camera likes to keep from a wall beside it. */
const GAP = 0.95;

/** Over-the-shoulder camera that never leaves the corridor. */
export class Follow {
  yaw = 0;
  pitch = -0.12;
  readonly dir = new THREE.Vector3(0, 0, 1);
  private dist = 3.9;
  private zoom = 0;
  private bob = 0;
  private side = 0.82;
  /** How close the camera is, so the player can fade out when it is right behind them. */
  get near(): number {
    return this.dist;
  }

  constructor(readonly cam: THREE.PerspectiveCamera) {}

  look(dx: number, dy: number, sens: number): void {
    const k = 0.0023 * sens * (1 - this.zoom * 0.45);
    this.yaw -= dx * k;
    this.pitch = Math.max(-0.95, Math.min(0.72, this.pitch - dy * k));
  }

  /** Cut to a new place instead of gliding there. */
  cut(at: THREE.Vector3, maze: Maze, yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    // A whole second in one step settles every easing. Twice, because the shoulder depends on the distance.
    for (let i = 0; i < 2; i++) this.update(1, at, maze, false, 0, 0, 0);
  }

  update(dt: number, at: THREE.Vector3, maze: Maze, aiming: boolean, speed: number, shake: number, time: number): void {
    this.zoom += ((aiming ? 1 : 0) - this.zoom) * Math.min(1, dt * 11);
    const z = this.zoom;
    this.dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);

    this.bob += dt * speed * 1.9;
    const by = Math.sin(this.bob * 2) * 0.018 * Math.min(1, speed / 5) * (1 - z);
    // When a wall pins the camera close, it rises to look over the hood.
    const pinned = 1 - Math.min(1, this.dist / (3.9 - z * 1.7));
    HEAD.set(at.x, at.y + 1.92 - z * 0.12 + pinned * 0.75 + by, at.z);

    // Look over the right shoulder. With a wall on that side, slide across to the other one, or the wall
    // would fill half the view. Measured beside the player and again beside the camera.
    const want = 0.82 - z * 0.12;
    let room = want + GAP;
    for (const back of [0, this.dist * Math.cos(this.pitch) * 0.7]) {
      const s = maze.raycast(HEAD.x - Math.sin(this.yaw) * back, HEAD.y, HEAD.z - Math.cos(this.yaw) * back, rx, 0, rz, room);
      if (s) room = Math.max(0, s.t);
    }
    const left = maze.raycast(HEAD.x, HEAD.y, HEAD.z, -rx, 0, -rz, 1.2);
    const side = Math.max(left ? Math.min(0, 0.35 - left.t) : -0.7, room - GAP);
    this.side += (side - this.side) * Math.min(1, dt * 8);
    PIVOT.set(HEAD.x + rx * this.side, HEAD.y, HEAD.z + rz * this.side);

    const full = 3.9 - z * 1.7;
    D.copy(this.dir).negate();
    const h = maze.raycast(PIVOT.x, PIVOT.y, PIVOT.z, D.x, D.y, D.z, full + 0.35, true);
    const clear = h ? Math.max(0.35, h.t - 0.32) : full;
    // Snap in when something is in the way, ease back out.
    this.dist = clear < this.dist ? clear : this.dist + (clear - this.dist) * Math.min(1, dt * 6);
    const c = this.cam.position.copy(PIVOT).addScaledVector(D, this.dist);
    maze.collide(c, 0.22);
    c.y = Math.max(0.25, Math.min(WALL_H - 0.3, c.y));

    this.cam.fov = 64 - z * 17;
    this.cam.updateProjectionMatrix();
    this.cam.rotation.set(0, 0, 0, 'YXZ');
    this.cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    if (shake > 0) {
      const k = shake * shake;
      this.cam.position.x += Math.sin(time * 61) * 0.09 * k;
      this.cam.position.y += Math.sin(time * 73 + 1) * 0.09 * k;
      this.cam.rotation.x += Math.sin(time * 67 + 2) * 0.022 * k;
      this.cam.rotation.z = Math.sin(time * 53) * 0.03 * k;
    }
  }

  /** What the crosshair rests on, ignoring anything between the camera and the player. */
  aim(maze: Maze, monsters: readonly Monster[], at: THREE.Vector3, max: number, roofed: boolean): Aim {
    const c = this.cam.position;
    const skip = Math.max(0, (at.x - c.x) * this.dir.x + (at.y + 1.5 - c.y) * this.dir.y + (at.z - c.z) * this.dir.z);
    const ox = c.x + this.dir.x * skip;
    const oy = c.y + this.dir.y * skip;
    const oz = c.z + this.dir.z * skip;
    const hit = maze.raycast(ox, oy, oz, this.dir.x, this.dir.y, this.dir.z, max, roofed);
    let t = hit ? hit.t : max;
    let monster: Monster | null = null;
    for (const m of monsters) {
      const h = m.hitBy(ox, oy, oz, this.dir.x, this.dir.y, this.dir.z, t);
      if (h) {
        t = h.t;
        monster = m;
      }
    }
    return { point: new THREE.Vector3(ox + this.dir.x * t, oy + this.dir.y * t, oz + this.dir.z * t), hit: monster ? null : hit, monster };
  }
}
