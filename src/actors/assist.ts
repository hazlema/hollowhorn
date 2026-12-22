import type { Follow } from './camera';
import type { Ctx } from './context';
import type { Monster } from './monster';

/** Seconds the view takes to settle on a foe. */
const PULL = 0.24;
/** How far off you may be, in radians. */
const CONE = 0.19;
const RANGE = 17;

/**
 * A thumb is a blunter tool than a wrist. With a controller the view turns more slowly across a foe, and raising
 * the crossbow finds the one you nearly had. It never follows them: hitting a moving target is up to you.
 */
export class Assist {
  private left = 0;
  private mark: Monster | null = null;
  private aimed = false;

  drag(foe: boolean): number {
    return foe ? 0.5 : 1;
  }
  reset(): void {
    this.left = 0;
    this.mark = null;
    this.aimed = false;
  }

  /** Where the camera would have to point. */
  private to(m: Monster, view: Follow): { yaw: number; pitch: number } {
    const c = view.cam.position;
    const [dx, dy, dz] = [m.pos.x - c.x, m.pos.y + m.spec.height * 0.72 - c.y, m.pos.z - c.z];
    return { yaw: turnBy(view.yaw, Math.atan2(dx, dz)), pitch: Math.atan2(dy, Math.hypot(dx, dz)) - view.pitch };
  }

  update(dt: number, aiming: boolean, ctx: Ctx, view: Follow): void {
    const began = aiming && !this.aimed;
    this.aimed = aiming;
    if (began) {
      let best = 1;
      this.mark = null;
      for (const m of ctx.monsters) {
        if (!m.alive || m.distance() > RANGE || !ctx.maze.clear(ctx.player.pos.x, ctx.player.pos.z, m.pos.x, m.pos.z)) continue;
        const o = this.to(m, view);
        // Up and down counts for less: everything stands on the same floor.
        const off = Math.hypot(o.yaw / CONE, o.pitch / (CONE * 2.2));
        if (off < best) [best, this.mark] = [off, m];
      }
      this.left = this.mark ? PULL : 0;
    }
    if (!aiming || !this.mark?.alive || this.left <= 0) return;
    const k = Math.min(1, (dt / this.left) * 1.6);
    this.left -= dt;
    const o = this.to(this.mark, view);
    view.yaw += o.yaw * k;
    view.pitch += o.pitch * k;
  }
}

const turnBy = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));
