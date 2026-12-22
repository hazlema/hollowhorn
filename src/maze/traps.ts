/** Spike plates and swinging blades, without any drawing. */

/** Half the width of a spike plate. The corridor is 4.3 m wide, so a careful walker can edge past. */
export const PLATE = 1.4;
/** Seconds between the click and the spikes. Sprint, or roll, and you are off it in time. */
export const CLICK = 0.5;
const UP = 0.9;
const BACK = 1.5;

export type SpikePhase = 'ready' | 'click' | 'up' | 'back';

export class SpikePlate {
  phase: SpikePhase = 'ready';
  private t = 0;

  /** `weight` is whether anything stands on it. Returns the phase it just entered, if it changed. */
  update(dt: number, weight: boolean): SpikePhase | null {
    this.t += dt;
    if (this.phase === 'ready') return weight ? this.go('click') : null;
    if (this.phase === 'click') return this.t >= CLICK ? this.go('up') : null;
    if (this.phase === 'up') return this.t >= UP ? this.go('back') : null;
    return this.t >= BACK ? this.go('ready') : null;
  }
  private go(p: SpikePhase): SpikePhase {
    this.phase = p;
    this.t = 0;
    return p;
  }

  /** How far the spikes stand out, 0 to 1. */
  get height(): number {
    if (this.phase === 'up') return Math.min(1, this.t / 0.07);
    if (this.phase === 'back') return Math.max(0, 1 - this.t / 0.6) ** 2;
    return 0;
  }
  /** Do they wound right now? */
  get sharp(): boolean {
    return this.phase === 'up';
  }
}

export const onPlate = (px: number, pz: number, x: number, z: number, r: number): boolean => Math.abs(x - px) < PLATE + r && Math.abs(z - pz) < PLATE + r;

/** Seconds for a blade to swing there and back. */
export const SWING = 2.7;
/** From the beam to the middle of the blade, in metres. */
export const ARM = 4.15;
/** Half the width of the blade, and how thick the danger is along the corridor. */
export const EDGE = 0.62;
const THICK = 0.14;
const TILT = 0.355;

export const bladeAngle = (time: number, phase: number): number => TILT * Math.sin((time / SWING + phase) * Math.PI * 2);
/** Sideways place of the blade in the corridor, in metres from the middle. */
export const bladeAt = (time: number, phase: number): number => Math.sin(bladeAngle(time, phase)) * ARM;
/** Does it touch a body? Offsets are from the blade's own middle line: along the corridor and across it. */
export const bladeHits = (time: number, phase: number, along: number, across: number, r: number): boolean =>
  Math.abs(along) < THICK + r * 0.7 && Math.abs(across - bladeAt(time, phase)) < EDGE + r * 0.55;
