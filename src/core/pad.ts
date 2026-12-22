/** Buttons in the order browsers list them. Named as on an Xbox controller, but it is the place that counts, not the letter. */
const ORDER = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'] as const;
export type PadButton = (typeof ORDER)[number];
export type Way = 'up' | 'down' | 'left' | 'right';
export type Brand = 'xbox' | 'playstation' | 'nintendo';

/** What the browser hands out. */
export interface PadSource {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

/** Which key each button stands in for. */
export const PAD_CODES: Partial<Record<PadButton, string>> = {
  a: 'Space', b: 'KeyH', x: 'KeyF', y: 'KeyM', rb: 'KeyE', lt: 'Mouse1', rt: 'Mouse0', r3: 'KeyC', back: 'KeyP',
};

const NAMES: Record<Brand, Record<PadButton, string>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', back: 'View', start: 'Menu', l3: 'L3', r3: 'R3', up: '▲', down: '▼', left: '◄', right: '►' },
  playstation: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', back: 'Create', start: 'Options', l3: 'L3', r3: 'R3', up: '▲', down: '▼', left: '◄', right: '►' },
  nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', back: '−', start: '+', l3: 'L3', r3: 'R3', up: '▲', down: '▼', left: '◄', right: '►' },
};
export const buttonName = (b: PadButton, brand: Brand): string => NAMES[brand][b];

export function brandOf(id: string): Brand {
  if (/054c|playstation|dualsense|dualshock/i.test(id)) return 'playstation';
  if (/057e|nintendo|joy-?con|switch/i.test(id)) return 'nintendo';
  return 'xbox';
}

const DEAD = 0.17;
const FULL = 0.95;
/** A stick with the slack taken out of the middle and the rim, still pointing the same way. */
export function stick(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y);
  if (!(l > DEAD)) return [0, 0];
  const k = Math.min(1, (l - DEAD) / (FULL - DEAD)) / l;
  return [x * k, y * k];
}

/** Seconds before a held direction repeats in a menu, and between repeats after that. */
const WAIT = 0.42;
const AGAIN = 0.09;

/** One controller, read once a frame. */
export class Pad {
  readonly down = new Set<PadButton>();
  /** Buttons that went down since the last read. */
  readonly hit = new Set<PadButton>();
  /** Sticks after the dead zone. Up and right are positive for walking; the look stick is as the browser gives it. */
  walkX = 0;
  walkY = 0;
  lookX = 0;
  lookY = 0;
  /** A step through a menu, from the d-pad or the left stick. */
  step: Way | null = null;
  /** Is anything being touched? */
  touched = false;
  /** Clicking the left stick keeps you running until you ease off. */
  sprint = false;
  private way: Way | null = null;
  private wait = 0;

  read(g: PadSource | null, dt: number): void {
    this.hit.clear();
    this.step = null;
    if (!g) {
      this.down.clear();
      this.walkX = this.walkY = this.lookX = this.lookY = 0;
      this.touched = this.sprint = false;
      this.way = null;
      return;
    }
    ORDER.forEach((name, i) => {
      const b = g.buttons[i];
      const was = this.down.has(name);
      // Triggers travel, so let go a little later than you press.
      const on = !!b && (b.pressed && name !== 'lt' && name !== 'rt' ? true : b.value > (was ? 0.2 : 0.35));
      if (on && !was) this.hit.add(name);
      if (on) this.down.add(name);
      else this.down.delete(name);
    });
    const [wx, wy] = stick(g.axes[0] ?? 0, g.axes[1] ?? 0);
    this.walkX = wx;
    this.walkY = wy ? -wy : 0;
    const [lx, ly] = stick(g.axes[2] ?? 0, g.axes[3] ?? 0);
    // Slow near the middle, for aiming. Fast at the rim, for turning corners.
    const curve = Math.hypot(lx, ly) ** 0.9;
    this.lookX = lx * curve;
    this.lookY = ly * curve;
    const push = Math.hypot(wx, wy);
    if (this.hit.has('l3')) this.sprint = !this.sprint;
    if (push < 0.5) this.sprint = false;
    this.touched = this.hit.size > 0 || this.down.size > 0 || push > 0.3 || Math.hypot(lx, ly) > 0.3;

    let way: Way | null = null;
    for (const w of ['up', 'down', 'left', 'right'] as const) if (this.down.has(w)) way = w;
    if (!way && push > 0.55) way = Math.abs(wx) > Math.abs(wy) ? (wx > 0 ? 'right' : 'left') : wy > 0 ? 'down' : 'up';
    if (way !== this.way) {
      this.way = this.step = way;
      this.wait = WAIT;
    } else if (way && (this.wait -= dt) <= 0) {
      this.step = way;
      this.wait = AGAIN;
    }
  }
}
