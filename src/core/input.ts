import { type Brand, brandOf, buttonName, Pad, PAD_CODES, type PadButton, type PadSource } from './pad';

/** Look speed of a stick pushed all the way, in pixels of mouse movement a second. */
const TURN = 1400;
const TILT = 760;
const STAMPS = 8;

/** Keyboard, mouse buttons, wheel, captured pointer movement and a controller, read once per frame. */
export class Input {
  private readonly down = new Set<string>();
  private readonly hit = new Set<string>();
  /** The same for the controller, so that losing the pointer doesn't let go of its buttons. */
  private readonly padDown = new Set<string>();
  private readonly padHit = new Set<string>();
  readonly pad = new Pad();
  private padIndex = -1;
  brand: Brand = 'xbox';
  /** What you touched last. */
  device: 'keys' | 'pad' = 'keys';
  onDevice: (() => void) | null = null;
  /** The stencil a controller stamps next. */
  stencil = 0;
  onStencil: (() => void) | null = null;
  rumbles = true;
  dx = 0;
  dy = 0;
  /** From the left stick, -1 to 1. Up and right are positive. */
  walkX = 0;
  walkY = 0;
  wheel = 0;
  enabled = false;
  /** Where the browser refuses to capture the pointer, steer with the bare cursor instead. */
  loose = false;
  private edge = 0;
  onLockLost: (() => void) | null = null;

  constructor(private readonly el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.touch('keys');
      if (this.enabled && ['Space', 'Tab', 'KeyF', 'KeyE', 'KeyQ', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      this.down.add(e.code);
      // A tap in a menu is not for the game, or it would go off the moment you return.
      if (this.enabled) this.hit.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    addEventListener('mousedown', () => this.touch('keys'));
    el.addEventListener('mousedown', (e) => {
      if (!this.active) {
        // Started with a controller, and now a hand is on the mouse.
        if (this.enabled) void this.lock();
        return;
      }
      // Or the middle button starts the browser's own scrolling.
      if (e.button === 1) e.preventDefault();
      this.down.add(`Mouse${e.button}`);
      this.hit.add(`Mouse${e.button}`);
    });
    addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    // Everywhere, not only over the view: you may still be holding the walk button when a menu opens.
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6 && (this.locked || !this.enabled)) this.touch('keys');
      if (!this.active) return;
      const x = e.clientX / innerWidth;
      this.edge = x < 0.12 ? (x - 0.12) / 0.12 : x > 0.88 ? (x - 0.88) / 0.12 : 0;
      // Some browsers report one huge jump right after capture.
      if (Math.abs(e.movementX) > 350 || Math.abs(e.movementY) > 350) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Pressing the wheel to spray often rolls it a notch, and that must not change the colour.
      if (this.active && !this.down.has('Mouse1')) this.wheel += Math.sign(e.deltaY);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) {
        this.down.clear();
        this.onLockLost?.();
      }
    });
  }

  private touch(d: 'keys' | 'pad'): void {
    if (this.device === d) return;
    this.device = d;
    this.edge = 0;
    this.onDevice?.();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }
  private get active(): boolean {
    return this.enabled && (this.locked || this.loose);
  }
  async lock(): Promise<void> {
    if (this.loose || this.locked) return;
    try {
      await this.el.requestPointerLock();
    } catch (e) {
      // Sandboxed frames forbid capture outright. Pressing Escape a moment ago only delays it.
      if (e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'NotSupportedError' || e.name === 'WrongDocumentError')) this.loose = true;
      else this.onLockLost?.();
    }
  }
  /** Cursor resting near a side of the window keeps turning, since it can go no further. */
  drift(dt: number): void {
    if (this.loose && this.enabled) this.dx += this.edge * dt * 900;
  }
  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  /** Read the controllers. Call once a frame, in menus too. */
  poll(pads: readonly (PadSource | null)[], dt: number): void {
    const usable = pads.filter((p): p is PadSource => !!p && p.connected && p.mapping === 'standard');
    // Stay with the one in your hands, unless another one is touched.
    const busy = usable.find((p) => p.index !== this.padIndex && p.buttons.some((b) => b.pressed));
    const mine = usable.find((p) => p.index === this.padIndex);
    const g = busy && !this.pad.down.size ? busy : mine ?? usable[0] ?? null;
    const other = !!g && g.index !== this.padIndex;
    this.padIndex = g?.index ?? -1;
    this.pad.read(g, dt);
    if (g && this.pad.touched) {
      this.brand = brandOf(g.id);
      if (other && this.device === 'pad') this.onDevice?.();
      this.touch('pad');
    }

    this.padDown.clear();
    this.padHit.clear();
    for (const b of this.pad.down) if (PAD_CODES[b]) this.padDown.add(PAD_CODES[b]);
    for (const b of this.pad.hit) if (PAD_CODES[b]) this.padHit.add(PAD_CODES[b]);
    if (this.pad.sprint) this.padDown.add('ShiftLeft');
    if (this.pad.hit.has('lb')) this.padHit.add(`Digit${this.stencil + 1}`);
    this.walkX = this.enabled ? this.pad.walkX : 0;
    this.walkY = this.enabled ? this.pad.walkY : 0;
    if (!this.enabled) return;
    this.dx += this.pad.lookX * TURN * dt;
    this.dy += this.pad.lookY * TILT * dt;
    this.wheel += Number(this.pad.hit.has('down')) - Number(this.pad.hit.has('up'));
    const turn = Number(this.pad.hit.has('right')) - Number(this.pad.hit.has('left'));
    if (turn) {
      this.stencil = (this.stencil + turn + STAMPS) % STAMPS;
      this.onStencil?.();
    }
  }

  /** Shake the controller, if it can and you are holding it. Both strengths run from 0 to 1. */
  rumble(strong: number, weak: number, ms: number): void {
    if (this.device !== 'pad' || !this.rumbles || this.padIndex < 0) return;
    const g = navigator.getGamepads()[this.padIndex] as (Gamepad & { vibrationActuator?: GamepadHapticActuator }) | null;
    void g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
  }

  /** What to press for a key code, in the words of whatever is in your hands. */
  label(code: string): string {
    if (this.device === 'pad') {
      if (code.startsWith('Digit')) return buttonName('lb', this.brand);
      if (code === 'ShiftLeft') return buttonName('l3', this.brand);
      if (code === 'Escape') return buttonName('start', this.brand);
      const b = (Object.keys(PAD_CODES) as PadButton[]).find((k) => PAD_CODES[k] === code);
      if (b) return buttonName(b, this.brand);
    }
    return { Mouse0: 'Left click', ShiftLeft: 'Shift', Escape: 'Esc' }[code] ?? code.replace(/^(Key|Digit)/, '');
  }

  /** The name of a controller button. */
  button(b: string): string {
    return buttonName(b as PadButton, this.brand);
  }
  /** A controller is plugged in, but the browser can't tell which button is which. */
  static strange(pads: readonly (PadSource | null)[]): boolean {
    const all = pads.filter((p) => p?.connected);
    return all.length > 0 && !all.some((p) => p!.mapping === 'standard');
  }

  held(...codes: string[]): boolean {
    return this.enabled && codes.some((c) => this.down.has(c) || this.padDown.has(c));
  }
  pressed(...codes: string[]): boolean {
    return this.enabled && codes.some((c) => this.hit.has(c) || this.padHit.has(c));
  }
  /** Test hook: act as if a key were held or tapped. */
  fake(code: string, on: boolean): void {
    if (on) {
      if (!this.down.has(code)) this.hit.add(code);
      this.down.add(code);
    } else this.down.delete(code);
  }
  endFrame(): void {
    this.hit.clear();
    this.dx = this.dy = this.wheel = 0;
  }
}
