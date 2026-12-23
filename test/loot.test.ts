import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { count, DEEDS, freshDeeds, PER_FLOOR } from '../src/maze/deeds';
import { DIFFICULTIES, temper } from '../src/maze/difficulty';
import { FLOORS } from '../src/maze/floors';
import { BOWS, CLOAKS, FOODS, pickBow, pickFood, pickNew } from '../src/maze/loot';
import { Maze } from '../src/maze/maze';
import { populate } from '../src/maze/populate';

describe('loot', () => {
  it('offers bread to the wounded, and everything sooner or later', () => {
    const share = (hp: number): number => Array.from({ length: 1000 }, (_, i) => pickFood(hp, i / 1000)).filter((f) => f === 'bread').length / 1000;
    expect(share(0.3)).toBeGreaterThan(0.5);
    expect(share(1)).toBeLessThan(0.15);
    for (const hp of [0.2, 0.7, 1]) expect(new Set(Array.from({ length: 1000 }, (_, i) => pickFood(hp, i / 1000))).size).toBe(FOODS.length);
  });

  it('never drops the weapon you hold, or the one you started with', () => {
    for (const held of BOWS) for (let r = 0; r < 1; r += 0.01) {
      const b = pickBow(held.id, r);
      expect(b).not.toBe(held.id);
      expect(b).not.toBe('crossbow');
    }
  });

  it('runs out of cloaks when you have them all', () => {
    expect(pickNew(CLOAKS, () => true, 0.5)).toBeNull();
    expect(pickNew(CLOAKS, (c) => c.id !== 'soot', 0.99)?.id).toBe('soot');
  });

  it('keeps every weapon worth carrying: no bow hurts less for each bolt spent', () => {
    for (const b of BOWS) expect((b.damage * b.fan) / (1 - b.thrift)).toBeGreaterThanOrEqual(40);
  });
});

describe('deeds', () => {
  it('can be done on every floor, whatever the maze and the difficulty', () => {
    const met = new Set<string>();
    for (const base of FLOORS) for (const d of DIFFICULTIES) for (let s = 1; s < 60; s++) {
      const spec = temper(base, d);
      const rng = new Rng(s * 7919);
      const m = Maze.generate(spec.w, spec.h, rng, spec.maze);
      const p = populate(m, spec, rng);
      const from = m.distances(p.start);
      expect(p.deeds).toHaveLength(PER_FLOOR);
      p.deeds.forEach((k) => met.add(k));
      if (spec.id === 3) expect([...p.deeds].sort()).toEqual(['champion', 'fires']);
      expect(p.champion !== null).toBe(p.deeds.includes('champion'));
      if (p.champion) expect(['minion', 'rogue', 'warrior']).toContain(p.monsters[p.champion.index].kind);
      expect(p.fires).toHaveLength(p.deeds.includes('fires') ? DEEDS.fires.need : 0);
      const taken = new Set([p.start, p.exit, ...p.items.map((i) => i.cell), ...p.chests.map((c) => c.cell), ...p.rings.flatMap((r) => [r.a.cell, r.b.cell]), ...p.spikes.map((t) => t.cell), ...p.blades.map((t) => t.cell), ...p.props.map((o) => o.cell)]);
      const hung = new Set([...p.torches, ...p.tapestries].map((t) => t.wall));
      for (const f of p.fires) {
        expect(from[f.cell]).toBeGreaterThan(0);
        expect(taken.has(f.cell)).toBe(false);
        expect(m.cellAt(f.x, f.z)).toBe(f.cell);
        const near = [0, 1, 2, 3].map((k) => m.wallId(f.cell, k as 0)).filter((w) => Math.hypot(m.wallPos(w).x - f.x, m.wallPos(w).z - f.z) < 1.2);
        expect(near.filter((w) => hung.has(w))).toEqual([]);
      }
    }
    expect(met.size).toBe(Object.keys(DEEDS).length);
  });

  it('counts up, and finishes once', () => {
    const list = freshDeeds(['fires', 'champion'], 'Wat Candlewick');
    expect(list[1].text).toContain('Wat Candlewick');
    expect([count(list, 'fires'), count(list, 'fires')]).toEqual([null, null]);
    expect(count(list, 'fires')?.id).toBe('fires');
    expect(count(list, 'fires')).toBeNull();
    expect(count(list, 'heads')).toBeNull();
  });
});
