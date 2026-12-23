import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { DIFFICULTIES, difficulty, kinder, temper } from '../src/maze/difficulty';
import { FLOORS, type FloorSpec } from '../src/maze/floors';
import { DIRS, Maze, opposite } from '../src/maze/maze';
import { type FloorPlan, populate } from '../src/maze/populate';
import { bundle, maxBolts, maxHp, type RelicId, relicOrder, RELICS, reloadTime, stepNoise } from '../src/maze/relics';
import { bladeAt, bladeHits, CLICK, EDGE, onPlate, PLATE, SpikePlate, SWING } from '../src/maze/traps';

const DT = 1 / 60;
const build = (spec: FloorSpec, seed: number): { m: Maze; p: FloorPlan } => {
  const rng = new Rng(seed);
  const m = Maze.generate(spec.w, spec.h, rng, spec.maze);
  return { m, p: populate(m, spec, rng) };
};
const seeds = Array.from({ length: 200 }, (_, i) => (i + 1) * 7919);

describe('spike plate', () => {
  /** Cross the middle of a plate at a steady pace. Are you still on it when the spikes come? */
  const cross = (speed: number, r: number): boolean => {
    const s = new SpikePlate();
    let hurt = false;
    for (let x = -4; x < 4; x += speed * DT) {
      const on = onPlate(0, 0, x, 0, r);
      s.update(DT, on);
      if (s.sharp && on) hurt = true;
    }
    return hurt;
  };

  it('lets you past if you sprint, and catches you at a walk', () => {
    expect(cross(6.9, 0)).toBe(false);
    expect(cross(4.7, 0)).toBe(true);
  });
  it('catches everything that chases you', () => {
    for (const run of [3, 3.7, 5.3]) expect(cross(run, 0.1)).toBe(true);
  });
  it('leaves room to edge past along the wall', () => {
    // A wall face is 2.15 m from the middle, and you are 0.42 m around.
    expect(PLATE).toBeLessThan(2.15 - 0.42 - 0.2);
  });
  it('warns, strikes once, sinks and is ready again', () => {
    const s = new SpikePlate();
    const seen: string[] = [];
    let struck = 0;
    for (let t = 0; t < 8; t += DT) {
      const e = s.update(DT, t < 0.1);
      if (e) seen.push(e);
      if (e === 'up') struck = t;
    }
    expect(seen).toEqual(['click', 'up', 'back', 'ready']);
    expect(struck).toBeCloseTo(CLICK, 1);
    expect(s.height).toBe(0);
  });
});

describe('swinging blade', () => {
  it('stays between the walls', () => {
    for (let t = 0; t < SWING; t += DT) expect(Math.abs(bladeAt(t, 0)) + EDGE).toBeLessThan(2.15);
  });
  it('gets you wherever you stand in its line, but leaves time to pass', () => {
    for (const across of [-1.7, -0.8, 0, 0.8, 1.7]) {
      let hit = 0;
      let gap = 0;
      let best = 0;
      for (let t = 0; t < SWING * 2; t += DT) {
        if (bladeHits(t, 0, 0, across, 0.42)) {
          hit++;
          gap = 0;
        } else best = Math.max(best, (gap += DT));
      }
      expect(hit).toBeGreaterThan(0);
      // Walking through the danger takes about a fifth of a second.
      expect(best).toBeGreaterThan(0.45);
    }
  });
  it('misses you two steps away', () => {
    for (let t = 0; t < SWING; t += DT) expect(bladeHits(t, 0, 0.9, 0, 0.42)).toBe(false);
  });
});

describe('secret rooms and traps on a floor', () => {
  for (const spec of FLOORS) {
    it(`are all there on floor ${spec.id}, and nothing you need is locked away`, () => {
      for (const s of seeds) {
        const { m, p } = build(spec, s);
        const from = m.distances(p.start);
        const hidden = new Set(p.secrets.map((r) => r.cell));
        expect(p.secrets).toHaveLength(spec.secrets);
        expect(hidden.size).toBe(spec.secrets);
        for (let c = 0; c < m.size; c++) expect(from[c] < 0).toBe(hidden.has(c));
        for (const c of [p.exit, ...p.items.map((i) => i.cell), ...p.monsters.map((i) => i.cell), ...p.rings.flatMap((r) => [r.a.cell, r.b.cell])]) expect(hidden.has(c)).toBe(false);
        for (const r of p.secrets) {
          // One false wall into a part of the maze you can reach, with nothing hung on it.
          expect(m.wallId(r.cell, r.dir)).toBe(r.wall);
          expect(m.walls[r.wall]).toBe(1);
          expect(m.isOuter(r.wall)).toBe(false);
          expect(from[m.neighbour(r.cell, r.dir)]).toBeGreaterThanOrEqual(0);
          expect([...p.torches, ...p.tapestries].some((t) => t.wall === r.wall)).toBe(false);
          expect(p.chests.filter((k) => k.cell === r.cell)).toHaveLength(1);
        }
        // A relic in the open and one behind the first false wall.
        expect(p.chests.filter((k) => k.loot.includes('relic')).map((k) => hidden.has(k.cell)).sort()).toEqual([false, true]);

        expect(p.spikes).toHaveLength(spec.spikes);
        expect(p.blades).toHaveLength(spec.blades.reduce((a, b) => a + b, 0));
        const full = new Set([p.start, p.exit, ...p.items.map((i) => i.cell), ...p.chests.map((i) => i.cell), ...p.monsters.map((i) => i.cell), ...p.props.map((i) => i.cell), ...p.rings.flatMap((r) => [r.a.cell, r.b.cell])]);
        const traps = [...new Set([...p.spikes, ...p.blades].map((t) => t.cell))];
        expect(traps).toHaveLength(spec.spikes + spec.blades.length);
        for (const c of traps) {
          expect(full.has(c)).toBe(false);
          expect(from[c]).toBeGreaterThanOrEqual(3);
          const e = m.exits(c);
          expect(e).toHaveLength(2);
          expect(e[1]).toBe(opposite(e[0]));
        }
        for (const b of p.blades) expect(m.exits(b.cell)).toContain(b.dir);
      }
    });
  }

  it('move nothing that was there before', () => {
    for (const spec of FLOORS) {
      const a = build(spec, 77).p;
      const b = build({ ...spec, secrets: 0, spikes: 0, blades: [] }, 77).p;
      for (const k of ['start', 'exit', 'items', 'monsters', 'torches', 'tapestries', 'rings'] as const) expect(a[k]).toEqual(b[k]);
      expect(a.chests.slice(0, b.chests.length)).toEqual(b.chests);
    }
  });

  it('keep the maze sound from both sides of every wall', () => {
    const { m } = build(FLOORS[2], 5);
    for (let c = 0; c < m.size; c++) for (const d of DIRS) if (m.neighbour(c, d) >= 0) expect(m.open(c, d)).toBe(m.open(m.neighbour(c, d), opposite(d)));
  });
});

describe('relics', () => {
  it('never offer one you own, and give the same order for the same seed', () => {
    const owned: RelicId[] = ['boots', 'coin'];
    const a = relicOrder(42, owned);
    expect(a).toEqual(relicOrder(42, owned));
    expect([...a, ...owned].sort()).toEqual(RELICS.map((r) => r.id).sort());
    expect(new Set(seeds.map((s) => relicOrder(s, [])[0])).size).toBe(RELICS.length);
  });
  it('are more than one run can hold, so runs differ', () => {
    expect(FLOORS.length * 2).toBeLessThan(RELICS.length);
  });
  it('do what they say', () => {
    const none = new Set<RelicId>();
    const all = new Set(RELICS.map((r) => r.id));
    expect([maxHp(none), maxBolts(none), reloadTime(none), stepNoise(none, true), stepNoise(none, false), bundle(none, 3)]).toEqual([100, 24, 0.95, 2, 1, 3]);
    expect([maxHp(all), maxBolts(all), stepNoise(all, true), bundle(all, 3), bundle(all, 1)]).toEqual([125, 36, 0, 4, 1]);
    expect(reloadTime(all) / reloadTime(none)).toBeCloseTo(2 / 3, 1);
  });
});

describe('difficulty', () => {
  it('leaves the game as it was on Fair', () => {
    for (const spec of FLOORS) expect(temper(spec, difficulty('fair'))).toEqual(spec);
  });
  it('falls back to Fair for an old or broken save', () => {
    for (const x of [undefined, null, 'easy', 3]) expect(difficulty(x).id).toBe('fair');
  });
  it('gets harder in every way from one to the next', () => {
    for (let i = 1; i < DIFFICULTIES.length; i++) {
      const [a, b] = [DIFFICULTIES[i - 1], DIFFICULTIES[i]];
      expect(kinder(b)).toBe(a);
      for (const k of ['hurt', 'foes', 'foeHp'] as const) expect(b[k]).toBeGreaterThan(a[k]);
      for (const k of ['supplies', 'mercy', 'warning', 'heal'] as const) expect(b[k]).toBeLessThan(a[k]);
      for (const k of ['pace', 'wits'] as const) expect(b[k]).toBeGreaterThanOrEqual(a[k]);
    }
    expect(kinder(DIFFICULTIES[0])).toBeNull();
  });
  it('still builds a full floor, with one Minotaur', () => {
    for (const d of DIFFICULTIES) for (const base of FLOORS) {
      const spec = temper(base, d);
      expect(spec.monsters.minotaur).toBe(base.monsters.minotaur);
      for (const s of seeds.slice(0, 60)) {
        const { p } = build(spec, s);
        expect(p.monsters).toHaveLength(Object.values(spec.monsters).reduce((a, b) => a + b, 0));
        expect(p.items.filter((i) => i.kind === 'medkit')).toHaveLength(spec.medkits);
        expect(p.secrets).toHaveLength(spec.secrets);
        expect(p.spikes).toHaveLength(spec.spikes);
      }
    }
  });
});
