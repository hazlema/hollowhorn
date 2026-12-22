import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/core/input';

/** Just enough of a browser to press keys in. */
let win: EventTarget;
const key = (type: 'keydown' | 'keyup', code: string): void => {
  win.dispatchEvent(Object.assign(new Event(type), { code, repeat: false }));
};

describe('input', () => {
  beforeEach(() => {
    win = new EventTarget();
    vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
    vi.stubGlobal('document', new EventTarget());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('forgets keys tapped while a menu is open', () => {
    const input = new Input(new EventTarget() as HTMLElement);
    key('keydown', 'KeyH');
    key('keyup', 'KeyH');
    input.enabled = true;
    expect(input.pressed('KeyH')).toBe(false);
  });

  it('keeps you walking if you still hold the key when the menu closes', () => {
    const input = new Input(new EventTarget() as HTMLElement);
    key('keydown', 'KeyW');
    input.enabled = true;
    expect(input.held('KeyW')).toBe(true);
    key('keyup', 'KeyW');
    expect(input.held('KeyW')).toBe(false);
  });

  it('reports a tap once while you play', () => {
    const input = new Input(new EventTarget() as HTMLElement);
    input.enabled = true;
    key('keydown', 'KeyH');
    expect(input.pressed('KeyH')).toBe(true);
    input.endFrame();
    expect(input.pressed('KeyH')).toBe(false);
  });
});
