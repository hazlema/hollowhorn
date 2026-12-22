import type { MazeOptions } from './maze';

export type MonsterKind = 'minion' | 'rogue' | 'warrior' | 'mage' | 'minotaur';

export interface FloorSpec {
  id: 1 | 2 | 3;
  name: string;
  /** Shown while the floor is being built. */
  intro: string;
  goal: string;
  w: number;
  h: number;
  maze: MazeOptions;
  keys: number;
  monsters: Partial<Record<MonsterKind, number>>;
  bolts: number;
  medkits: number;
  maps: number;
  chests: number;
  /** Linked pairs of rune circles. */
  rings: number;
  spikes: number;
  /** Swinging blades, by the number in each corridor. */
  blades: readonly number[];
  /** Rooms behind a false wall. The first hides a relic. */
  secrets: number;
  torchGap: number;
  roofed: boolean;
}

export const FLOORS: readonly FloorSpec[] = [
  {
    id: 1,
    name: 'The Overgrown Ward',
    intro: 'They gave Theseus a thread. They gave you a flask of paint. Moonlight still reaches this far down, so use it while you have it.',
    goal: 'Find the brass key, then the gate',
    w: 9, h: 9,
    maze: { straightness: 0.4, braid: 0.45, chambers: 2 },
    keys: 1,
    monsters: { minion: 8, rogue: 2 },
    bolts: 4, medkits: 2, maps: 1, chests: 3, rings: 1,
    spikes: 3, blades: [], secrets: 1,
    torchGap: 3, roofed: false,
  },
  {
    id: 2,
    name: 'The Ossuary',
    intro: 'The last ones to try are stacked in the walls. Some of them are still trying.',
    goal: 'Find both brass keys, then the gate',
    w: 11, h: 11,
    maze: { straightness: 0.3, braid: 0.4, chambers: 3 },
    keys: 2,
    monsters: { minion: 7, rogue: 4, warrior: 3, mage: 2 },
    bolts: 6, medkits: 3, maps: 1, chests: 5, rings: 1,
    spikes: 4, blades: [1, 1], secrets: 1,
    torchGap: 3, roofed: true,
  },
  {
    id: 3,
    name: 'The Labyrinth',
    intro: 'It has heard you since the first floor. It wears the last key around its neck.',
    goal: 'Kill the Minotaur and take its key',
    w: 12, h: 12,
    maze: { straightness: 0.55, braid: 0.65, chambers: 5 },
    keys: 0,
    monsters: { minion: 5, rogue: 3, warrior: 3, mage: 3, minotaur: 1 },
    bolts: 13, medkits: 6, maps: 2, chests: 6, rings: 2,
    spikes: 4, blades: [2, 1, 2], secrets: 2,
    torchGap: 3, roofed: false,
  },
];
