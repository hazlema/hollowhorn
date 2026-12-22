/** Looking level, a touch downhill. Every floor starts here and the camera lock returns here. */
export const LEVEL = -0.1;

/** Seconds the mouse must rest before the view starts to move. */
const REST = 1;
/** Pixels of recent travel that count as moving the mouse. A resting hand still trembles by one or two. */
const TREMOR = 4;
/** Offsets too small to see. */
const TINY = 0.012;

/** An eased turn through a fixed angle, handed out as small steps so other movement can add to it. */
class Glide {
  private by = 0;
  private t = 1;
  private time = 1;

  get going(): boolean {
    return this.t < 1;
  }
  start(by: number): void {
    this.by = by;
    this.t = 0;
    this.time = 0.5 + 0.2 * Math.abs(by);
  }
  stop(): void {
    this.t = 1;
  }
  step(dt: number): number {
    if (!this.going) return 0;
    const was = ease(this.t);
    this.t = Math.min(1, this.t + dt / this.time);
    return (ease(this.t) - was) * this.by;
  }
}

const ease = (t: number): number => t * t * (3 - 2 * t);

export interface Pose {
  /** Something needs the view held where it is: aiming, shooting, painting, a monster in the crosshair. */
  busy: boolean;
  walking: boolean;
  /** Which way the hero's body points. */
  facing: number;
}

/** Camera lock: when the mouse has been left alone for a second, bring the view back level and behind the hero. */
export class Recentre {
  on = true;
  private mx = 0;
  private my = 0;
  private rested = 0;
  private stood = 0;
  private readonly tilt = new Glide();
  private readonly swing = new Glide();

  reset(): void {
    this.mx = this.my = this.rested = this.stood = 0;
    this.tilt.stop();
    this.swing.stop();
  }

  update(dt: number, dx: number, dy: number, pose: Pose, view: { yaw: number; pitch: number }): void {
    const fade = Math.exp(-dt * 6);
    this.mx = this.mx * fade + dx;
    this.my = this.my * fade + dy;
    const travel = Math.hypot(this.mx, this.my);
    if (travel > TREMOR) {
      // Forget big flicks at once, so the wait starts when the mouse stops.
      this.mx *= (TREMOR * 1.05) / travel;
      this.my *= (TREMOR * 1.05) / travel;
    }
    if (!this.on || pose.busy || travel > TREMOR) {
      this.rested = this.stood = 0;
      this.tilt.stop();
      this.swing.stop();
      return;
    }
    this.rested += dt;
    // Walking steers by the camera and the body follows, so chasing the body mid-stride would turn you in circles.
    this.stood = pose.walking ? 0 : this.stood + dt;

    const drop = LEVEL - view.pitch;
    if (this.rested >= REST && !this.tilt.going && Math.abs(drop) > TINY) this.tilt.start(drop);
    const off = Math.atan2(Math.sin(pose.facing - view.yaw), Math.cos(pose.facing - view.yaw));
    if (Math.min(this.rested, this.stood) >= REST && !this.swing.going && Math.abs(off) > TINY) this.swing.start(off);
    view.pitch += this.tilt.step(dt);
    view.yaw += this.swing.step(dt);
  }
}
