import type { Assets } from '../core/assets';
import type { Sound, Voice } from '../core/audio';
import type { Difficulty } from '../maze/difficulty';
import type { FloorSpec } from '../maze/floors';
import type { Maze } from '../maze/maze';
import type { BowId, CloakId } from '../maze/loot';
import type { RelicId } from '../maze/relics';
import type { Scent } from '../maze/scent';
import type { Fires } from '../world/fires';
import type { Fx } from '../world/fx';
import type { Items } from '../world/items';
import type { Level } from '../world/level';
import type { Paint } from '../world/paint';
import type { Prints } from '../world/prints';
import type { Secrets } from '../world/secrets';
import type { Shots } from '../world/shots';
import type { Traps } from '../world/traps';
import type { Monster } from './monster';
import type { Player } from './player';

/** What everything alive on a floor can see and touch. */
export interface Ctx {
  assets: Assets;
  sound: Sound;
  fx: Fx;
  spec: FloorSpec;
  hard: Difficulty;
  maze: Maze;
  level: Level;
  paint: Paint;
  player: Player;
  monsters: Monster[];
  shots: Shots;
  items: Items;
  traps: Traps;
  secrets: Secrets;
  prints: Prints;
  fires: Fires;
  /** Fresh paint, as the monsters see it. */
  scent: Scent;
  /** Steps from every cell to the player. */
  nav: Int16Array;
  stats: Stats;
  voice(x: number, z: number): Voice;
  /** A loud noise that wakes things nearby. */
  noise(cell: number, reach: number): void;
  say(text: string, seconds?: number): void;
  /** Say something only the first time it happens in a session. */
  once(key: string, text: string, seconds?: number): void;
  toast(text: string): void;
  smash(wall: number): void;
  /** Run something later in game time, so pausing holds it back. */
  after(seconds: number, run: () => void): void;
  onKill(m: Monster): void;
  onKey(): void;
  /** What the next relic chest holds, or null when you own everything. */
  nextRelic(): RelicId | null;
  onRelic(id: RelicId): void;
  onBow(id: BowId): void;
  onCloak(id: CloakId): void;
  /** A brazier was lit. */
  onFire(): void;
  /** What to press for something, as text for whatever you play with. */
  key(code: string): string;
  onHit(head: boolean, dead: boolean): void;
}

export interface Stats {
  time: number;
  kills: number;
  fired: number;
  landed: number;
  walked: number;
  painted: number;
  hurt: number;
  /** Hidden rooms found. */
  secrets: number;
  deeds: number;
}
export const freshStats = (): Stats => ({ time: 0, kills: 0, fired: 0, landed: 0, walked: 0, painted: 0, hurt: 0, secrets: 0, deeds: 0 });
