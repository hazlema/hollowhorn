import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/core/input';
import { brandOf, Pad, type PadSource, stick } from '../src/core/pad';

const DT = 1 / 60;
const BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];
/** A controller with some buttons down and the sticks pushed. */
const pad = (down: string[] = [], axes = [0, 0, 0, 0], more: Partial<PadSource> = {}): PadSource => ({
  id: 'Xbox 360 Controller', index: 0, connected: true, mapping: 'standard', axes,
  buttons: BUTTONS.map((b) => ({ pressed: down.includes(b), value: Number(down.includes(b)) })), ...more,
});

describe('stick', () => {
  it('ignores a thumb at rest and reaches full before the rim', () => {
    expect(stick(0.1, -0.12)).toEqual([0, 0]);
    expect(stick(0, 0.97)[1]).toBeCloseTo(1);
    expect(Math.hypot(...stick(0.8, 0.8))).toBeCloseTo(1);
  });
  it('keeps its direction', () => {
    const [x, y] = stick(0.3, 0.4);
    expect(Math.atan2(y, x)).toBeCloseTo(Math.atan2(0.4, 0.3));
  });
  it('survives a controller that reports nonsense', () => {
    expect(stick(NaN, 0.5)).toEqual([0, 0]);
  });
});

describe('controller', () => {
  it('reports a press once and a hold for as long as it lasts', () => {
    const p = new Pad();
    p.read(pad(['a']), DT);
    expect([p.hit.has('a'), p.down.has('a')]).toEqual([true, true]);
    p.read(pad(['a']), DT);
    expect([p.hit.has('a'), p.down.has('a')]).toEqual([false, true]);
    p.read(pad(), DT);
    expect(p.down.has('a')).toBe(false);
  });

  it('does not flutter while a trigger hovers around the point where it fires', () => {
    const p = new Pad();
    let hits = 0;
    for (const v of [0.1, 0.36, 0.33, 0.37, 0.3, 0.38, 0.1]) {
      const g = pad();
      p.read({ ...g, buttons: g.buttons.map((b, i) => (i === 7 ? { pressed: v > 0, value: v } : b)) }, DT);
      hits += Number(p.hit.has('rt'));
    }
    expect(hits).toBe(1);
    expect(p.down.has('rt')).toBe(false);
  });

  it('keeps you running after a click of the stick, until you ease off', () => {
    const p = new Pad();
    p.read(pad(['l3'], [0, -1, 0, 0]), DT);
    p.read(pad([], [0, -1, 0, 0]), DT);
    expect(p.sprint).toBe(true);
    p.read(pad([], [0, -0.3, 0, 0]), DT);
    expect(p.sprint).toBe(false);
  });

  it('steps through a menu once, then repeats if you keep holding', () => {
    const p = new Pad();
    const steps = (seconds: number): number => {
      let n = 0;
      for (let t = 0; t < seconds; t += DT) {
        p.read(pad(['down']), DT);
        n += Number(p.step === 'down');
      }
      return n;
    };
    expect(steps(0.3)).toBe(1);
    expect(steps(0.4)).toBeGreaterThan(2);
  });

  it('knows whose names to use', () => {
    expect(brandOf('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation');
    expect(brandOf('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo');
    expect(brandOf('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
  });
});

describe('playing with a controller', () => {
  let input: Input;
  let view: EventTarget;
  beforeEach(() => {
    const win = new EventTarget();
    vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
    vi.stubGlobal('dispatchEvent', win.dispatchEvent.bind(win));
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('innerWidth', 1000);
    view = new EventTarget();
    input = new Input(view as HTMLElement);
    input.enabled = true;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stands in for the keys', () => {
    input.poll([pad(['rt', 'lt', 'x'], [0, -1, 1, 0])], DT);
    expect(input.held('Mouse0')).toBe(true);
    expect(input.held('KeyR')).toBe(true);
    // The middle mouse button sprays. The trigger that aims must not.
    expect(input.held('Mouse1')).toBe(false);
    expect(input.pressed('KeyF')).toBe(true);
    expect(input.walkY).toBeCloseTo(1);
    expect(input.dx).toBeGreaterThan(10);
    expect(input.device).toBe('pad');
  });

  it('keeps the colour while the wheel is pressed, since pressing often rolls it a notch', () => {
    input.loose = true;
    const roll = (): boolean => view.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 100 }));
    roll();
    expect(input.wheel).toBe(1);
    input.endFrame();
    view.dispatchEvent(Object.assign(new Event('mousedown'), { button: 1 }));
    roll();
    expect([input.held('Mouse1'), input.wheel]).toEqual([true, 0]);
    dispatchEvent(Object.assign(new Event('mouseup'), { button: 1 }));
    roll();
    expect([input.held('Mouse1'), input.wheel]).toEqual([false, 1]);
  });

  it('ignores the mouse while a floor loads, though it already has hold of the pointer', () => {
    let asked = 0;
    Object.assign(view, { requestPointerLock: () => void asked++ });
    void input.lock();
    Object.assign(document, { pointerLockElement: view });
    void input.lock();
    // Asking again without a fresh click could be refused, and that would open the pause menu.
    expect(asked).toBe(1);
    const nudge = (): void => {
      dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 40, movementY: 9, clientX: 0 }));
      view.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0 }));
      view.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 100 }));
      dispatchEvent(Object.assign(new Event('mouseup'), { button: 0 }));
    };
    input.enabled = false;
    nudge();
    input.enabled = true;
    expect([input.dx, input.dy, input.wheel, input.pressed('Mouse0')]).toEqual([0, 0, 0, false]);
    nudge();
    expect([input.dx, input.dy, input.wheel, input.pressed('Mouse0')]).toEqual([40, 9, 1, true]);
  });

  it('stamps the shape chosen on the d-pad, all the way round', () => {
    input.poll([pad(['left'])], DT);
    expect(input.stencil).toBe(7);
    input.poll([pad([])], DT);
    input.poll([pad(['right'])], DT);
    input.poll([pad([])], DT);
    input.poll([pad(['right', 'lb'])], DT);
    // The stamp uses the shape you saw when you pressed.
    expect(input.pressed('Digit1')).toBe(true);
    expect(input.stencil).toBe(1);
  });

  it('leaves the game alone while a menu is open', () => {
    input.enabled = false;
    input.poll([pad(['a', 'up'], [0, -1, 1, 1])], DT);
    expect([input.walkY, input.dx, input.wheel]).toEqual([0, 0, 0]);
    expect(input.pad.hit.has('a')).toBe(true);
    input.enabled = true;
    // Still held from the menu, so it is not a new press.
    input.poll([pad(['a'])], DT);
    expect(input.pressed('Space')).toBe(false);
  });

  it('lets go of everything when the controller is unplugged', () => {
    input.poll([pad(['rt'], [1, 0, 0, 0])], DT);
    input.poll([null], DT);
    expect(input.held('Mouse0')).toBe(false);
    expect(input.walkX).toBe(0);
  });

  it('ignores controllers it cannot make sense of, and can tell', () => {
    const odd = pad(['a'], undefined, { mapping: '' });
    input.poll([odd], DT);
    expect(input.pressed('Space')).toBe(false);
    expect(Input.strange([odd])).toBe(true);
    expect(Input.strange([odd, pad()])).toBe(false);
    expect(Input.strange([null])).toBe(false);
  });

  it('listens to whichever controller you pick up', () => {
    const idle = pad([], undefined, { index: 0 });
    input.poll([idle, null], DT);
    input.poll([idle, pad(['a'], undefined, { index: 1, id: 'DualSense 054c' })], DT);
    expect(input.pressed('Space')).toBe(true);
    expect(input.label('Space')).toBe('✕');
  });

  it('names what is in your hands', () => {
    expect([input.label('KeyF'), input.label('Mouse0'), input.label('Digit3')]).toEqual(['F', 'Left click', '3']);
    input.poll([pad(['a'])], DT);
    expect([input.label('KeyF'), input.label('Mouse0'), input.label('Digit3'), input.label('ShiftLeft')]).toEqual(['X', 'RT', 'LB', 'L3']);
  });
});
