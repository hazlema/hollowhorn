import { describe, expect, it } from 'vitest';
import { photoName } from '../src/ui/photo';

describe('picture name', () => {
  const at = { floor: 0, seed: 1234567, x: 43.149, z: 28.28, yaw: 4.668, pitch: -0.405 };

  it('says which floor, which maze, where you stood and which way you looked', () => {
    expect(photoName(at)).toBe('hollowhorn-floor1-seed1234567-x43.1-z28.3-yaw267-pitch-23.png');
  });

  it('keeps the heading between 0 and 359 however far you have turned', () => {
    expect(photoName({ ...at, yaw: 4.668 - Math.PI * 6 })).toContain('-yaw267-');
    expect(photoName({ ...at, yaw: Math.PI * 2 - 0.001 })).toContain('-yaw0-');
  });

  it('never writes minus zero', () => {
    expect(photoName({ ...at, x: -0.01, pitch: -0.001 })).toContain('-x0.0-');
    expect(photoName({ ...at, x: -0.01, pitch: -0.001 })).toContain('-pitch0.png');
  });

  it('uses only characters every system accepts in a file name', () => {
    expect(photoName(at)).toMatch(/^[\w.-]+$/);
  });
});
