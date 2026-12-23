import type { MonsterKind } from './floors';
import { Rng } from '../core/rng';

/** Things that change how you play, kept until the run ends. In the order of the picture sheet. */
export const RELICS = [
  { id: 'boots', name: 'Softstep Boots', does: 'Your steps wake nothing, and sleepers let you come closer.' },
  { id: 'ember', name: 'Cinder Bolts', does: 'Whatever you shoot catches fire.' },
  { id: 'lantern', name: 'Tracker’s Lantern', does: 'Their footprints glow, and your light reaches further.' },
  { id: 'heart', name: 'Ox Heart', does: 'You can take a quarter more punishment.' },
  { id: 'knife', name: 'Leech Knife', does: 'Your knife cuts deeper, and every cut heals you.' },
  { id: 'quiver', name: 'Deep Quiver', does: 'Carry 36 bolts, and find one more in every bundle.' },
  { id: 'coin', name: 'Ferryman’s Coin', does: 'Once on every floor, death turns you away.' },
  { id: 'crank', name: 'Greased Windlass', does: 'Your crossbow loads a third faster.' },
  { id: 'thread', name: 'Theseus’s Thread', does: 'Stand still, and it pulls towards what you seek.' },
] as const;

export type RelicId = (typeof RELICS)[number]['id'];
export type Relics = ReadonlySet<RelicId>;

export const relic = (id: RelicId): (typeof RELICS)[number] => RELICS.find((r) => r.id === id)!;
/** Where a relic sits on the 3 by 3 picture sheet. */
export const relicCell = (id: RelicId): { c: number; r: number } => {
  const i = RELICS.findIndex((r) => r.id === id);
  return { c: i % 3, r: Math.floor(i / 3) };
};

/** What the relic chests of a floor hold, first opened first. The same seed gives the same order. */
export function relicOrder(seed: number, owned: Iterable<RelicId>): RelicId[] {
  const have = new Set(owned);
  return new Rng(seed ^ 0x9e11c).shuffle(RELICS.map((r) => r.id)).filter((id) => !have.has(id));
}

/* What each one is worth. */
export const maxHp = (r: Relics): number => (r.has('heart') ? 125 : 100);
export const maxBolts = (r: Relics): number => (r.has('quiver') ? 36 : 24);
export const bundle = (r: Relics, n: number): number => n + (r.has('quiver') && n > 1 ? 1 : 0);
export const reloadTime = (r: Relics): number => (r.has('crank') ? 0.62 : 0.95);
/** How far away your footsteps are heard, in cells. */
export const stepNoise = (r: Relics, sprinting: boolean): number => (r.has('boots') ? 0 : sprinting ? 2 : 1);
/** How close you may come to something asleep, as a share of the usual distance. */
export const stealth = (r: Relics): number => (r.has('boots') ? 0.45 : 1);
export const knifeBlow = (r: Relics): { damage: number; heals: number } => (r.has('knife') ? { damage: 38, heals: 7 } : { damage: 20, heals: 0 });
/** Is the blow going into its back? The direction points from you into it. */
export const behind = (yaw: number, dx: number, dz: number): boolean => Math.cos(Math.atan2(dx, dz) - yaw) > 0.35;
/** Times the knife's damage. The Minotaur's hide is too thick for it to matter where. */
export const backstab = (kind: MonsterKind, yaw: number, dx: number, dz: number): number => (kind !== 'minotaur' && behind(yaw, dx, dz) ? 3 : 1);
/** Fire does its work after the bolt: damage each second, for so many seconds. */
export const BURN = { rate: 7, time: 3 } as const;
/** Health you are left with when the ferryman refuses you. */
export const COIN_HP = 35;
