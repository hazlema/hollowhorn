/** Keyboard, mouse buttons, wheel and captured pointer movement, read once per frame. */
export class Input {
  private readonly down = new Set<string>();
  private readonly hit = new Set<string>();
  dx = 0;
  dy = 0;
  wheel = 0;
  enabled = false;
  /** Where the browser refuses to capture the pointer, steer with the bare cursor instead. */
  loose = false;
  private edge = 0;
  onLockLost: (() => void) | null = null;

  constructor(private readonly el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (this.enabled && ['Space', 'Tab', 'KeyF', 'KeyE', 'KeyQ', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      this.down.add(e.code);
      // A tap in a menu is not for the game, or it would go off the moment you return.
      if (this.enabled) this.hit.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    el.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      // Or the middle button starts the browser's own scrolling.
      if (e.button === 1) e.preventDefault();
      this.down.add(`Mouse${e.button}`);
      this.hit.add(`Mouse${e.button}`);
    });
    addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    // Everywhere, not only over the view: you may still be holding the walk button when a menu opens.
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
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
      if (this.active) this.wheel += Math.sign(e.deltaY);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) {
        this.down.clear();
        this.onLockLost?.();
      }
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }
  private get active(): boolean {
    return this.locked || (this.loose && this.enabled);
  }
  async lock(): Promise<void> {
    if (this.loose) return;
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
  held(...codes: string[]): boolean {
    return this.enabled && codes.some((c) => this.down.has(c));
  }
  pressed(...codes: string[]): boolean {
    return this.enabled && codes.some((c) => this.hit.has(c));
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
