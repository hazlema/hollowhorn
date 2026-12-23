import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { FLOORS } from '../src/maze/floors';
import { CELL, DIRS, Maze, opposite, WALL_H, WALL_T } from '../src/maze/maze';
import { populate } from '../src/maze/populate';

const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

describe('maze', () => {
  it('connects every cell on every floor', () => {
    for (const spec of FLOORS) for (const s of seeds) {
      const m = Maze.generate(spec.w, spec.h, new Rng(s), spec.maze);
      expect(Math.min(...m.distances(0))).toBe(0);
    }
  });

  it('lets nothing be shoved through a wall', () => {
    for (const seed of seeds) {
      const m = Maze.generate(8, 6, new Rng(seed), { braid: 0.5 });
      const rng = new Rng(seed);
      for (let i = 0; i < 60; i++) {
        const c = Math.floor(rng.next() * m.size);
        const p = { x: m.centreX(c), z: m.centreZ(c) };
        const a = rng.next() * Math.PI * 2;
        const was = { ...p };
        m.slide(p, Math.sin(a) * 4.5, Math.cos(a) * 4.5, 0.42);
        const to = m.cellAt(p.x, p.z);
        // Either still in the same room, or in one you can walk to in a few steps.
        expect(p.x > 0 && p.z > 0 && p.x < m.w * CELL && p.z < m.h * CELL).toBe(true);
        expect(m.distances(m.cellAt(was.x, was.z))[to]).toBeLessThanOrEqual(2);
      }
    }
  });

  it('agrees on a wall from both sides', () => {
    const m = Maze.generate(8, 6, new Rng(3), { braid: 0.5 });
    for (let c = 0; c < m.size; c++) for (const d of DIRS) {
      const n = m.neighbour(c, d);
      if (n < 0) continue;
      expect(m.wallId(c, d)).toBe(m.wallId(n, opposite(d)));
      expect(m.open(c, d)).toBe(m.open(n, opposite(d)));
    }
  });

  it('is the same for the same seed', () => {
    const a = Maze.generate(9, 9, new Rng(42), FLOORS[0].maze);
    const b = Maze.generate(9, 9, new Rng(42), FLOORS[0].maze);
    expect(a.walls).toEqual(b.walls);
  });

  it('leads downhill to the goal from anywhere', () => {
    const m = Maze.generate(10, 10, new Rng(5), { braid: 0.3 });
    const dist = m.distances(37);
    for (let c = 0; c < m.size; c++) {
      let at = c;
      for (let i = 0; i < 200 && at !== 37; i++) at = m.neighbour(at, m.downhill(at, dist) as 0);
      expect(at).toBe(37);
    }
  });
});

describe('raycast', () => {
  it('hits the first closed wall at its face', () => {
    const m = Maze.generate(8, 8, new Rng(11), { braid: 0.4 });
    for (let c = 0; c < m.size; c++) for (const d of DIRS) {
      let steps = 0;
      let at = c;
      while (m.open(at, d)) { at = m.neighbour(at, d); steps++; }
      const dx = [0, 1, 0, -1][d];
      const dz = [-1, 0, 1, 0][d];
      const hit = m.raycast(m.centreX(c), 1.5, m.centreZ(c), dx, 0, dz, 1000);
      expect(hit?.kind).toBe('wall');
      expect(hit?.t).toBeCloseTo((steps + 0.5) * CELL - WALL_T / 2, 4);
      expect(hit?.nx).toBeCloseTo(-dx);
      expect(hit?.nz).toBeCloseTo(-dz);
      expect(hit?.wall).toBe(m.wallId(at, d));
    }
  });

  it('finds floor and ceiling, and flies over walls', () => {
    const m = new Maze(3, 3);
    expect(m.raycast(7.5, 2, 7.5, 0, -1, 0, 50)?.kind).toBe('floor');
    expect(m.raycast(7.5, 2, 7.5, 0, 1, 0, 50)).toBeNull();
    expect(m.raycast(7.5, 2, 7.5, 0, 1, 0, 50, true)?.kind).toBe('ceiling');
    expect(m.raycast(7.5, WALL_H + 1, 7.5, 1, 0, 0, 5)).toBeNull();
  });

  it('never lets a random ray slip out of a sealed cell', () => {
    const m = new Maze(3, 3);
    const rng = new Rng(9);
    for (let i = 0; i < 3000; i++) {
      const a = rng.range(0, Math.PI * 2);
      const hit = m.raycast(7.5 + rng.range(-1.5, 1.5), 2, 7.5 + rng.range(-1.5, 1.5), Math.cos(a), 0, Math.sin(a), 40);
      expect(hit).not.toBeNull();
      expect(Math.abs(hit!.x - 7.5)).toBeLessThanOrEqual(CELL / 2);
      expect(Math.abs(hit!.z - 7.5)).toBeLessThanOrEqual(CELL / 2);
    }
  });
});

describe('clear', () => {
  it('agrees with the exact ray caster along corridors', () => {
    const m = Maze.generate(9, 9, new Rng(4), { braid: 0.4 });
    for (let a = 0; a < m.size; a++) for (let b = 0; b < m.size; b++) {
      if (m.cx(a) !== m.cx(b) && m.cy(a) !== m.cy(b)) continue;
      const p = [m.centreX(a), m.centreZ(a), m.centreX(b), m.centreZ(b)] as const;
      expect(m.clear(...p)).toBe(m.sees(...p));
    }
  });

  it('never sees through a wall that blocks the exact caster head-on', () => {
    const m = new Maze(4, 4);
    expect(m.clear(2.5, 2.5, 7.5, 2.5)).toBe(false);
    expect(m.clear(2.5, 2.5, 7.4, 7.3)).toBe(false);
    expect(m.clear(1, 1, 4, 4)).toBe(true);
  });
});

describe('collide', () => {
  it('keeps a walker inside the maze whatever it does', () => {
    const m = Maze.generate(7, 7, new Rng(21), { braid: 0.5 });
    const rng = new Rng(2);
    const p = { x: m.centreX(0), z: m.centreZ(0) };
    let a = 0;
    for (let i = 0; i < 20000; i++) {
      if (i % 40 === 0) a = rng.range(0, Math.PI * 2);
      const before = m.cellAt(p.x, p.z);
      p.x += Math.cos(a) * 0.2;
      p.z += Math.sin(a) * 0.2;
      m.collide(p, 0.45);
      const after = m.cellAt(p.x, p.z);
      expect(p.x > 0.7 && p.z > 0.7 && p.x < 7 * CELL - 0.7 && p.z < 7 * CELL - 0.7).toBe(true);
      if (before !== after) expect(DIRS.some((d) => m.open(before, d) && m.neighbour(before, d) === after)).toBe(true);
    }
  });

  it('routes bodies around pillars, not into them', () => {
    // A walker that only ever heads for `toward` must arrive, whatever its start, target and girth.
    for (const spec of FLOORS) for (const s of seeds.slice(0, 12)) {
      const rng = new Rng(s);
      const m = Maze.generate(spec.w, spec.h, rng, spec.maze);
      for (const r of [0.4, 0.95]) for (let k = 0; k < 12; k++) {
        const spot = (): { x: number; z: number } => {
          const c = rng.int(m.size);
          const p = { x: m.centreX(c) + (rng.next() - 0.5) * 3, z: m.centreZ(c) + (rng.next() - 0.5) * 3 };
          m.collide(p, r);
          return p;
        };
        const to = spot();
        const dist = m.distances(m.cellAt(to.x, to.z));
        const at = spot();
        let steps = 0;
        while (Math.hypot(to.x - at.x, to.z - at.z) > 0.3 && steps++ < 4000) {
          const w = m.toward(at.x, at.z, to.x, to.z, r, dist);
          const d = Math.hypot(w.x - at.x, w.z - at.z) || 1;
          const go = Math.min(0.1, d);
          at.x += ((w.x - at.x) / d) * go;
          at.z += ((w.z - at.z) / d) * go;
          m.collide(at, r);
        }
        expect(steps).toBeLessThan(4000);
      }
    }
  });
});

describe('populate', () => {
  for (const spec of FLOORS) {
    it(`builds a fair floor ${spec.id}`, () => {
      for (const s of seeds) {
        const rng = new Rng(s);
        const m = Maze.generate(spec.w, spec.h, rng, spec.maze);
        const p = populate(m, spec, rng);
        const from = m.distances(p.start);
        expect(p.items.filter((i) => i.kind === 'key')).toHaveLength(spec.keys);
        expect(p.exit).not.toBe(p.start);
        expect(from[p.exit]).toBeGreaterThanOrEqual(spec.w / 2);
        expect(m.isOuter(p.gateWall)).toBe(true);
        expect(m.walls[p.gateWall]).toBe(1);
        const wanted = Object.values(spec.monsters).reduce((a, b) => a + b, 0);
        expect(p.monsters.length).toBe(wanted);
        for (const mon of p.monsters) expect(from[mon.cell]).toBeGreaterThanOrEqual(4);
        // Nothing shares a wall face.
        const faces = [p.gateWall, ...p.torches.map((t) => t.wall), ...p.tapestries.map((t) => t.wall)];
        expect(new Set(faces).size).toBe(faces.length);
        for (const t of [...p.torches, ...p.tapestries]) expect(m.walls[t.wall]).toBe(1);
        expect(p.torches.length).toBeGreaterThan(m.size / 14);
        // Loose supplies never overlap.
        const cells = [...p.items, ...p.chests].map((i) => i.cell);
        expect(new Set(cells).size).toBe(cells.length);
      }
    });
  }
});
