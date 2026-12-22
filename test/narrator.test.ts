import { describe, expect, it } from 'vitest';
import { type Dir, Maze } from '../src/maze/maze';
import { describeJunction, facingFromYaw, type Senses, sideOf } from '../src/maze/narrator';

const blank = (m: Maze): Senses => ({
  monsters: new Set(), loot: new Set(), rings: new Set(), visited: new Set(), paint: new Map(), goal: new Int16Array(m.size).fill(-1), minotaur: -1,
});
/** 3x3 maze with the middle cell open in the given directions. */
function junction(open: Dir[]): Maze {
  const m = new Maze(3, 3);
  for (const d of open) m.walls[m.wallId(4, d)] = 0;
  return m;
}

describe('narrator', () => {
  it('turns directions into sides', () => {
    expect(sideOf(0, 1)).toBe('right');
    expect(sideOf(0, 3)).toBe('left');
    expect(sideOf(2, 1)).toBe('left');
    expect(sideOf(1, 3)).toBe('behind');
    expect(facingFromYaw(0)).toBe(2);
    expect(facingFromYaw(Math.PI)).toBe(0);
    expect(facingFromYaw(Math.PI / 2)).toBe(1);
  });

  it('says which side is wall and which is hallway', () => {
    // Facing north, came from the south, open west and north, wall to the east.
    const m = junction([0, 2, 3]);
    for (let r = 0; r < 1; r += 0.1) {
      const t = describeJunction(m, 4, 0, blank(m), () => r)!;
      expect(t.toLowerCase()).toContain('to your right');
      expect(t).toMatch(/left/);
      expect(t).toMatch(/ahead|straight on/);
    }
  });

  it('stays quiet in plain corridors and speaks at dead ends', () => {
    const hall = junction([0, 2]);
    expect(describeJunction(hall, 4, 0, blank(hall), () => 0)).toBeNull();
    const end = junction([2]);
    expect(describeJunction(end, 4, 0, blank(end), () => 0)).toMatch(/three sides/);
    expect(describeJunction(end, 4, 2, blank(end), () => 0)).toBeNull();
  });

  it('hints at a rune circle nearby', () => {
    const m = junction([0, 1, 2, 3]);
    const t = describeJunction(m, 4, 0, { ...blank(m), rings: new Set([1]) }, () => 0)!;
    expect(t).toContain('The air hums ahead');
  });

  it('warns about monsters and remembers your paint', () => {
    const m = junction([0, 1, 2, 3]);
    const s = { ...blank(m), monsters: new Set([3]), paint: new Map([[5, 'crimson']]) };
    const t = describeJunction(m, 4, 0, s, () => 0)!;
    expect(t).toContain('Bones scrape on stone to your left');
    expect(t).toContain('crimson paint glows to your right');
  });
});
