import type { RelicId } from './relics';

/* What the dead leave behind, besides bolts. Numbers are places on the 3 by 3 picture sheet, "goods". */

/** Eaten where it falls, and gone in a few seconds. */
export const FOODS = [
  { id: 'bread', name: 'Honey bread', does: 'Your wounds close as you walk.', short: 'you heal', seconds: 10, icon: 0, hex: 0xffc24a },
  { id: 'broth', name: 'Marrow broth', does: 'Blows hurt half as much.', short: 'blows hurt half as much', seconds: 20, icon: 1, hex: 0xe9e2c8 },
  { id: 'haunch', name: 'Spiced haunch', does: 'You load much faster.', short: 'you load faster', seconds: 20, icon: 2, hex: 0xff6a3c },
  { id: 'figs', name: 'Fleet figs', does: 'You run faster, and never tire.', short: 'you run faster, and never tire', seconds: 20, icon: 3, hex: 0xb27bff },
] as const;
export type FoodId = (typeof FOODS)[number]['id'];
export const food = (id: FoodId): (typeof FOODS)[number] => FOODS.find((f) => f.id === id)!;

/** Health a second from bread. */
export const BREAD = 2.8;
export const BROTH = 0.5;
export const HAUNCH = 0.6;
export const FIGS = 1.16;

export interface Bow {
  id: 'crossbow' | 'arbalest' | 'repeater' | 'trident';
  name: string;
  does: string;
  damage: number;
  /** Bolts that leave at once, for the price of one, and the angle between them. */
  fan: number;
  spread: number;
  /** Times the usual loading time. */
  load: number;
  /** Goes through whatever it hits. */
  pierces: boolean;
  /** Chance that a shot costs no bolt. */
  thrift: number;
  /** On the "goods" sheet. The crossbow you start with has no picture there. */
  icon: number;
  /** How it looks in the hand. */
  tint: number;
  size: number;
  /** How high its string sings. */
  pitch: number;
}
export type BowId = Bow['id'];
export const BOWS: readonly Bow[] = [
  { id: 'crossbow', name: 'Old Crossbow', does: 'The one you came down with.', damage: 40, fan: 1, spread: 0, load: 1, pierces: false, thrift: 0, icon: -1, tint: 0xffffff, size: 1, pitch: 1 },
  { id: 'arbalest', name: 'Black Arbalest', does: 'Hits twice as hard and goes right through, but loads slowly.', damage: 85, fan: 1, spread: 0, load: 1.75, pierces: true, thrift: 0, icon: 4, tint: 0x6b7078, size: 1.3, pitch: 0.72 },
  { id: 'repeater', name: 'Brass Repeater', does: 'Loads in a blink and often keeps its bolt, but each one hurts less.', damage: 27, fan: 1, spread: 0, load: 0.42, pierces: false, thrift: 0.4, icon: 5, tint: 0xffd98a, size: 0.95, pitch: 1.35 },
  { id: 'trident', name: 'Threefold Bow', does: 'Three bolts for the price of one. Best up close.', damage: 25, fan: 3, spread: 0.07, load: 1.25, pierces: false, thrift: 0, icon: 6, tint: 0xe0705c, size: 1.12, pitch: 0.88 },
];
export const bow = (id: unknown): Bow => BOWS.find((b) => b.id === id) ?? BOWS[0];

/** Dyes for your cloak. Only for looks, and yours for good. The first is the one you start in. */
export const CLOAKS = [
  { id: 'moss', name: 'Moss', hex: 0x0f8a5c, glow: 0 },
  { id: 'crimson', name: 'Oxblood', hex: 0xa3192a, glow: 0 },
  { id: 'midnight', name: 'Midnight', hex: 0x2f62ff, glow: 0 },
  { id: 'saffron', name: 'Saffron', hex: 0xd98a14, glow: 0 },
  { id: 'plum', name: 'Plum', hex: 0x7a2fa0, glow: 0 },
  { id: 'bone', name: 'Bone', hex: 0xcfc3a4, glow: 0 },
  { id: 'soot', name: 'Soot', hex: 0x3a3a40, glow: 0 },
  { id: 'wet', name: 'Wet Paint', hex: 0x1fe0c4, glow: 0.35 },
] as const;
export type CloakId = (typeof CLOAKS)[number]['id'];
export const cloak = (id: unknown): (typeof CLOAKS)[number] => CLOAKS.find((c) => c.id === id) ?? CLOAKS[0];

export type LootId = RelicId | FoodId | BowId | CloakId;

/** How often the ordinary dead carry something besides bolts and medkits. */
export const ODDS = { food: 0.34, cloak: 0.04, bow: 0.06 } as const;

/** Food for someone in this state. Bread turns up more when you are hurt. */
export function pickFood(health: number, roll: number): FoodId {
  const bread = health < 0.5 ? 0.55 : health < 0.85 ? 0.3 : 0.1;
  if (roll < bread) return 'bread';
  return (['broth', 'haunch', 'figs'] as const)[Math.min(2, Math.floor(((roll - bread) / (1 - bread)) * 3))];
}
/** One you don't have, or null. */
export const pickNew = <T>(all: readonly T[], have: (t: T) => boolean, roll: number): T | null => {
  const left = all.filter((t) => !have(t));
  return left[Math.min(left.length - 1, Math.floor(roll * left.length))] ?? null;
};
export const pickBow = (held: BowId, roll: number): BowId => pickNew(BOWS, (b) => b.id === 'crossbow' || b.id === held, roll)!.id;
