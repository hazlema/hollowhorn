import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { FLOORS } from '../src/maze/floors';
import { DIRS, DX, DZ, Maze, opposite } from '../src/maze/maze';
import { populate } from '../src/maze/populate';
import { CHARGE, COLD, outward, RING_R, RingPair } from '../src/maze/rings';

const DT = 1 / 60;
const pair = (): RingPair => new RingPair({ x: 0, z: 0, cell: 0 }, { x: 50, z: 50, cell: 9 }, 0);
/** Stand somewhere for a while. Returns the ring you came out of, and when. */
const stand = (p: RingPair, x: number, z: number, seconds: number, able = true): { out: number; at: number } => {
  for (let t = 0; t < seconds; t += DT) {
    const out = p.update(DT, x, z, able);
    if (out !== -1) return { out, at: t + DT };
  }
  return { out: -1, at: seconds };
};

describe('ring pair', () => {
  it('takes you to the twin once you have stood in it long enough, both ways', () => {
    const p = pair();
    const go = stand(p, 0.4, -0.3, 5);
    expect(go.out).toBe(1);
    expect(go.at).toBeCloseTo(CHARGE, 1);
    stand(p, 20, 20, COLD + 1);
    expect(stand(p, 50, 50.5, 5).out).toBe(0);
  });

  it('ignores you if you only run across', () => {
    const p = pair();
    // Walking pace, straight through the middle, over and over.
    for (let lap = 0; lap < 10; lap++) for (let x = -4; x < 4; x += 4.7 * DT) expect(p.update(DT, x, 0, true)).toBe(-1);
  });

  it('loses its charge when you step out', () => {
    const p = pair();
    stand(p, 0, 0, CHARGE * 0.8);
    expect(p.charge).toBeGreaterThan(0.7);
    stand(p, RING_R + 0.1, 0, 0.6);
    expect(p.charge).toBe(0);
  });

  it('starts over when a blow lands', () => {
    const p = pair();
    stand(p, 0, 0, CHARGE * 0.9);
    p.update(DT, 0, 0, false);
    expect(p.charge).toBe(0);
    expect(stand(p, 0, 0, CHARGE * 0.9).out).toBe(-1);
  });

  it('does not throw you straight back, however long you wait there', () => {
    const p = pair();
    expect(stand(p, 0, 0, 5).out).toBe(1);
    expect(stand(p, 50, 50, COLD * 3).out).toBe(-1);
    // Step off and on again, and it works.
    stand(p, 45, 50, 0.2);
    expect(stand(p, 50, 50, 5).out).toBe(0);
  });

  it('stays cold for a while after a jump', () => {
    const p = pair();
    stand(p, 0, 0, 5);
    expect(p.cold).toBeCloseTo(COLD, 1);
    stand(p, 45, 50, 0.2);
    expect(stand(p, 50, 50, COLD * 0.5).out).toBe(-1);
    expect(p.charge).toBe(0);
  });
});

describe('outward', () => {
  it('turns you along a straight run if there is one, as little as it can', () => {
    for (const s of [1, 2, 3, 4, 5]) {
      const m = Maze.generate(9, 9, new Rng(s), { braid: 0.4 });
      for (let c = 0; c < m.size; c++) for (let yaw = -3; yaw < 3; yaw += 0.7) {
        const y = outward(m, c, yaw);
        const d = DIRS.find((k) => Math.abs(DX[k] - Math.sin(y)) < 1e-6 && Math.abs(DZ[k] - Math.cos(y)) < 1e-6)!;
        expect(m.open(c, d)).toBe(true);
        // The camera stands behind you, so there should be no wall there.
        const through = m.exits(c).filter((e) => m.open(c, opposite(e)));
        if (through.length) expect(through).toContain(d);
        const off = (a: number): number => Math.cos(a - yaw);
        for (const e of through.length ? through : m.exits(c)) expect(off(y)).toBeGreaterThanOrEqual(off(Math.atan2(DX[e], DZ[e])) - 1e-9);
      }
    }
  });
});

describe('placing rings', () => {
  for (const spec of FLOORS) {
    it(`links far parts of floor ${spec.id}`, () => {
      for (let s = 1; s <= 200; s++) {
        const rng = new Rng(s * 7919);
        const m = Maze.generate(spec.w, spec.h, rng, spec.maze);
        const p = populate(m, spec, rng);
        expect(p.rings).toHaveLength(spec.rings);
        const from = m.distances(p.start);
        const cells = p.rings.flatMap((r) => [r.a.cell, r.b.cell]);
        expect(new Set(cells).size).toBe(cells.length);
        const taken = new Set([p.start, p.exit, ...p.items.map((i) => i.cell), ...p.chests.map((c) => c.cell), ...p.monsters.map((o) => o.cell), ...p.props.map((o) => o.cell)]);
        for (const c of cells) {
          expect(taken.has(c)).toBe(false);
          expect(from[c]).toBeGreaterThanOrEqual(3);
          // On a straight run, so you can walk on and the camera has room behind you.
          expect(m.exits(c).some((d) => m.open(c, opposite(d)))).toBe(true);
        }
        // Worth using: a real walk apart.
        for (const r of p.rings) expect(m.distances(r.a.cell)[r.b.cell]).toBeGreaterThanOrEqual(spec.w * 0.7);
      }
    });
  }

  it('leaves everything else on a floor where it was', () => {
    // Rings are placed last, so a shared seed still gives the maze people know.
    const spec = FLOORS[1];
    const build = (rings: number): ReturnType<typeof populate> => {
      const rng = new Rng(77);
      return populate(Maze.generate(spec.w, spec.h, rng, spec.maze), { ...spec, rings, secrets: 0, spikes: 0, blades: [] }, rng);
    };
    const [none, some] = [build(0), build(1)];
    for (const k of ['start', 'exit', 'items', 'chests', 'monsters', 'torches', 'tapestries'] as const) expect(some[k]).toEqual(none[k]);
  });
});
