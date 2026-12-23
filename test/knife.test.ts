import { describe, expect, it } from 'vitest';
import { behind, backstab } from '../src/maze/relics';

describe('the knife', () => {
  // A creature facing +z. The blow's direction points from you into it.
  it('finds the back only from behind', () => {
    expect(behind(0, 0, 1)).toBe(true);
    expect(behind(0, 0, -1)).toBe(false);
    expect(behind(0, 1, 0)).toBe(false);
    expect(behind(0, Math.sin(0.6), Math.cos(0.6))).toBe(true);
  });
  it('turns with the creature', () => {
    for (const yaw of [-7, -Math.PI, -1, 0.5, 2, Math.PI, 9]) {
      expect(behind(yaw, Math.sin(yaw), Math.cos(yaw))).toBe(true);
      expect(behind(yaw, -Math.sin(yaw), -Math.cos(yaw))).toBe(false);
    }
  });
  it('goes three times as deep there, but never into the Minotaur', () => {
    expect(backstab('warrior', 0, 0, 1)).toBe(3);
    expect(backstab('warrior', 0, 0, -1)).toBe(1);
    expect(backstab('minotaur', 0, 0, 1)).toBe(1);
  });
});
