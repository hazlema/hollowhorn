import type { FloorSpec } from './floors';

export type DifficultyId = 'gentle' | 'fair' | 'cruel';

export interface Difficulty {
  id: DifficultyId;
  name: string;
  blurb: string;
  /** Multipliers. "Fair" is all ones: the maze as it was first built. */
  hurt: number;
  foes: number;
  foeHp: number;
  supplies: number;
  /** How often the fallen turn out to be carrying something. */
  mercy: number;
  /** How long the Minotaur paws the ground before a charge. */
  warning: number;
  /** Health from one medkit. */
  heal: number;
  /** What you set out with, and never wake with less. */
  bolts: number;
  medkits: number;
}

export const DIFFICULTIES: readonly Difficulty[] = [
  {
    id: 'gentle', name: 'Gentle', blurb: 'Blows hurt half as much, fewer things hunt you, and supplies are easy to find.',
    hurt: 0.5, foes: 0.75, foeHp: 0.8, supplies: 1.5, mercy: 1.4, warning: 1.35, heal: 60, bolts: 14, medkits: 2,
  },
  {
    id: 'fair', name: 'Fair', blurb: 'The maze as it was built. Count your bolts.',
    hurt: 1, foes: 1, foeHp: 1, supplies: 1, mercy: 1, warning: 1, heal: 45, bolts: 8, medkits: 1,
  },
  {
    id: 'cruel', name: 'Cruel', blurb: 'More of them, hitting harder, and little left lying around.',
    hurt: 1.35, foes: 1.3, foeHp: 1.15, supplies: 0.7, mercy: 0.8, warning: 0.85, heal: 40, bolts: 8, medkits: 1,
  },
];

export const difficulty = (id: unknown): Difficulty => DIFFICULTIES.find((d) => d.id === id) ?? DIFFICULTIES[1];
/** One step kinder, or null at the bottom. */
export const kinder = (d: Difficulty): Difficulty | null => DIFFICULTIES[DIFFICULTIES.indexOf(d) - 1] ?? null;

/** A floor with its numbers set for a difficulty. There is always just the one Minotaur. */
export function temper(spec: FloorSpec, d: Difficulty): FloorSpec {
  const by = (n: number, k: number): number => (n ? Math.max(1, Math.round(n * k)) : 0);
  const monsters = Object.fromEntries(Object.entries(spec.monsters).map(([k, n]) => [k, k === 'minotaur' ? n : by(n, d.foes)]));
  return { ...spec, monsters, bolts: by(spec.bolts, d.supplies), medkits: by(spec.medkits, d.supplies), maps: by(spec.maps, Math.max(1, d.supplies)) };
}
