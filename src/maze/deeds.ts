import type { Rng } from '../core/rng';

/** Things worth doing on a floor besides leaving it. */
export const DEEDS = {
  fires: { need: 3, text: 'Light the old fires', done: 'The old fires burn. Their warmth stays with you.', gives: '+10 health for good, and every wound closed' },
  champion: { need: 1, text: 'Put {name} to rest', done: '{name} is at rest. What they carried is yours.', gives: 'A weapon' },
  heads: { need: 3, text: 'Drop three with a shot to the head', done: 'Clean work. The maze pays its debts.', gives: 'A relic' },
  traps: { need: 2, text: 'Let the maze kill two of them', done: 'You let the maze do your killing. It seems pleased.', gives: 'A relic' },
} as const;
export type DeedId = keyof typeof DEEDS;
/** Every floor has this many. */
export const PER_FLOOR = 2;
/** Health for good from a full set of fires. */
export const WARMTH = 10;

export const NAMES = ['Osric the Unburied', 'Sister Marrow', 'Hob Threefingers', 'The Tollkeeper', 'Wat Candlewick', 'Old Ashgrave'] as const;

/** One big deed and one trial, or on the last floor both the big ones. */
export function pickDeeds(floor: 1 | 2 | 3, has: { fires: boolean; champion: boolean; traps: boolean }, dice: Rng): DeedId[] {
  const big = dice.shuffle((['fires', 'champion'] as const).filter((d) => has[d]));
  const trials = dice.shuffle((['heads', 'traps'] as const).filter((d) => d === 'heads' || has.traps));
  return (floor === 3 ? [...big, ...trials] : [...big.slice(0, 1), ...trials, ...big.slice(1)]).slice(0, PER_FLOOR);
}

export interface Deed {
  id: DeedId;
  have: number;
  need: number;
  text: string;
  done: boolean;
}
export const freshDeeds = (ids: readonly DeedId[], name: string): Deed[] =>
  ids.map((id) => ({ id, have: 0, need: DEEDS[id].need, text: DEEDS[id].text.replace('{name}', name), done: false }));
/** Count one more towards a deed. Returns it if that was the last one needed. */
export function count(deeds: Deed[], id: DeedId): Deed | null {
  const d = deeds.find((o) => o.id === id && !o.done);
  if (!d) return null;
  d.have++;
  d.done = d.have >= d.need;
  return d.done ? d : null;
}
