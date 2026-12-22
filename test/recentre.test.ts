import { describe, expect, it } from 'vitest';
import { LEVEL, type Pose, Recentre } from '../src/actors/recentre';

const DT = 1 / 60;
const still: Pose = { busy: false, walking: false, facing: 0 };
const run = (r: Recentre, view: { yaw: number; pitch: number }, seconds: number, pose = still, mouse: (i: number) => [number, number] = () => [0, 0]): void => {
  for (let i = 0; i < Math.round(seconds / DT); i++) r.update(DT, ...mouse(i), pose, view);
};

describe('camera lock', () => {
  it('waits a second, then eases back to level and behind the hero', () => {
    const r = new Recentre();
    const v = { yaw: 1.2, pitch: 0.5 };
    run(r, v, 0.95);
    expect(v).toEqual({ yaw: 1.2, pitch: 0.5 });
    run(r, v, 0.35);
    expect(v.yaw).toBeLessThan(1.2);
    expect(v.yaw).toBeGreaterThan(0.1);
    run(r, v, 1);
    expect(v.yaw).toBeCloseTo(0, 3);
    expect(v.pitch).toBeCloseTo(LEVEL, 3);
  });

  it('never jumps', () => {
    const r = new Recentre();
    const v = { yaw: Math.PI - 0.01, pitch: -0.9 };
    let most = 0;
    for (let i = 0; i < 200; i++) {
      const was = v.yaw;
      r.update(DT, 0, 0, still, v);
      most = Math.max(most, Math.abs(v.yaw - was));
    }
    expect(v.yaw).toBeCloseTo(0, 3);
    expect(most).toBeLessThan(0.08);
  });

  it('takes the short way round', () => {
    const r = new Recentre();
    const v = { yaw: 3, pitch: LEVEL };
    run(r, v, 3, { ...still, facing: -3 });
    expect(v.yaw).toBeCloseTo(2 * Math.PI - 3, 3);
  });

  it('gives way to the mouse at once, and counts from when it stops', () => {
    const r = new Recentre();
    const v = { yaw: 1, pitch: LEVEL };
    run(r, v, 1.2);
    r.update(DT, 300, 0, still, v);
    const held = v.yaw;
    run(r, v, 0.9);
    expect(v.yaw).toBe(held);
    run(r, v, 1.2);
    expect(v.yaw).toBeCloseTo(0, 3);
  });

  it('ignores a trembling hand but not a slow, deliberate look', () => {
    const r = new Recentre();
    const a = { yaw: 1, pitch: LEVEL };
    run(r, a, 3, still, (i) => [i % 12 === 0 ? (i % 24 ? 1 : -1) : 0, 0]);
    expect(a.yaw).toBeCloseTo(0, 3);
    const s = new Recentre();
    const b = { yaw: 1, pitch: LEVEL };
    run(s, b, 3, still, () => [1, 0]);
    expect(b.yaw).toBe(1);
  });

  it('levels the view while walking but leaves the heading alone', () => {
    const r = new Recentre();
    const v = { yaw: 1, pitch: 0.4 };
    // Strafing: the body always points a quarter turn off the camera.
    for (let i = 0; i < 300; i++) r.update(DT, 0, 0, { busy: false, walking: true, facing: v.yaw + Math.PI / 2 }, v);
    expect(v.yaw).toBe(1);
    expect(v.pitch).toBeCloseTo(LEVEL, 3);
  });

  it('holds still while busy or switched off', () => {
    const r = new Recentre();
    const v = { yaw: 1, pitch: 0.4 };
    run(r, v, 3, { ...still, busy: true });
    expect(v).toEqual({ yaw: 1, pitch: 0.4 });
    r.on = false;
    run(r, v, 3);
    expect(v).toEqual({ yaw: 1, pitch: 0.4 });
  });
});
