import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { FLOORS } from '../src/maze/floors';
import { Maze, opposite } from '../src/maze/maze';
import { FRESH, NOSE, type Red, Scent } from '../src/maze/scent';

const maze = (seed: number): Maze => Maze.generate(9, 9, new Rng(seed), FLOORS[0].maze);
const whiff = (m: Maze, cell: number, at: number) => ({ cell, x: m.centreX(cell), z: m.centreZ(cell), at, hex: 0 });

describe('fresh paint', () => {
  it('leads the dead to it, step by step, from anywhere in reach', () => {
    for (let s = 1; s < 15; s++) {
      const m = maze(s);
      const scent = new Scent();
      scent.add(whiff(m, 40, 10));
      const steps = m.distances(40);
      for (let c = 0; c < m.size; c++) {
        let at = c;
        const from = steps[c];
        for (let i = 0; i < NOSE && at !== 40; i++) {
          const d = scent.follow(m, at, 12, new Map());
          if (d === null) break;
          at = m.neighbour(at, d);
        }
        expect(at === 40).toBe(from <= NOSE);
      }
    }
  });

  it('stops smelling, so an old trail draws nobody', () => {
    const m = maze(3);
    const scent = new Scent();
    scent.add(whiff(m, 40, 0));
    const next = m.neighbour(40, m.exits(40)[0]);
    expect(scent.follow(m, next, FRESH - 1, new Map())).not.toBeNull();
    expect(scent.follow(m, next, FRESH + 1, new Map())).toBeNull();
  });

  it('is only interesting once, unless you paint there again', () => {
    const m = maze(3);
    const scent = new Scent();
    scent.add(whiff(m, 40, 10));
    const seen = new Map([[40, 20]]);
    const next = m.neighbour(40, m.exits(40)[0]);
    expect(scent.here(40, 21, new Map())).not.toBeNull();
    expect(scent.here(40, 21, seen)).toBeNull();
    expect(scent.follow(m, next, 21, seen)).toBeNull();
    scent.add(whiff(m, 40, 30));
    expect(scent.follow(m, next, 31, seen)).toBe(opposite(m.exits(40)[0]));
  });

  it('draws them along a trail towards its fresh end', () => {
    // A straight corridor: painted at 1 long ago, and just now at 5.
    const m = new Maze(9, 1);
    for (let c = 0; c < 8; c++) m.walls[m.wallId(c, 1)] = 0;
    const scent = new Scent();
    scent.add(whiff(m, 1, 0));
    scent.add(whiff(m, 5, 50));
    expect(scent.follow(m, 3, 51, new Map())).toBe(1);
  });
});

describe('red paint', () => {
  // One long corridor, with a wall at its east end.
  const hall = (): Maze => {
    const m = new Maze(6, 2);
    for (let c = 0; c < 5; c++) m.walls[m.wallId(c, 1)] = 0;
    return m;
  };
  const red = (m: Maze, more: Partial<Red> = {}): Red => ({ x: 29.65, z: 2.5, nx: -1, nz: 0, wall: m.wallId(5, 1), amount: 1, at: 10, ...more });

  it('draws a charge when there is a clear run at it', () => {
    const m = hall();
    const scent = new Scent();
    scent.splash(red(m));
    expect(scent.bait(m, 7.5, 2.5, 12)?.wall).toBe(m.wallId(5, 1));
    expect(scent.bait(m, 7.5, 7.5, 12)).toBeNull(); // next corridor
    expect(scent.bait(m, 27, 2.5, 12)).toBeNull(); // no room to run
    expect(scent.bait(m, 7.5, 2.5, 80)).toBeNull(); // dry
  });

  it('needs more than a speck, but adds up while you spray', () => {
    const m = hall();
    const scent = new Scent();
    for (let i = 0; i < 10; i++) scent.splash(red(m, { amount: 1 / 60 }));
    expect(scent.bait(m, 7.5, 2.5, 12)).toBeNull();
    for (let i = 0; i < 20; i++) scent.splash(red(m, { amount: 1 / 60 }));
    expect(scent.reds).toHaveLength(1);
    expect(scent.bait(m, 7.5, 2.5, 12)).not.toBeNull();
  });

  it('works once, and not on a wall it would only graze', () => {
    const m = hall();
    const scent = new Scent();
    scent.splash(red(m, { x: 27.5, z: 0.35, nx: 0, nz: 1, wall: m.wallId(5, 0) }));
    expect(scent.bait(m, 7.5, 2.5, 12)).toBeNull();
    scent.splash(red(m));
    scent.spend(scent.bait(m, 7.5, 2.5, 12)!);
    expect(scent.bait(m, 7.5, 2.5, 12)).toBeNull();
  });
});
