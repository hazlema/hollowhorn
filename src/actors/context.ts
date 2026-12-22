import type { Assets } from '../core/assets';
import type { Sound, Voice } from '../core/audio';
import type { FloorSpec } from '../maze/floors';
import type { Maze } from '../maze/maze';
import type { Fx } from '../world/fx';
import type { Items } from '../world/items';
import type { Level } from '../world/level';
import type { Paint } from '../world/paint';
import type { Shots } from '../world/shots';
import type { Monster } from './monster';
import type { Player } from './player';

/** What everything alive on a floor can see and touch. */
export interface Ctx {
  assets: Assets;
  sound: Sound;
  fx: Fx;
  spec: FloorSpec;
  maze: Maze;
  level: Level;
  paint: Paint;
  player: Player;
  monsters: Monster[];
  shots: Shots;
  items: Items;
  /** Steps from every cell to the player. */
  nav: Int16Array;
  stats: Stats;
  voice(x: number, z: number): Voice;
  /** A loud noise that wakes things nearby. */
  noise(cell: number, reach: number): void;
  say(text: string, seconds?: number): void;
  toast(text: string): void;
  smash(wall: number): void;
  /** Run something later in game time, so pausing holds it back. */
  after(seconds: number, run: () => void): void;
  onKill(m: Monster): void;
  onKey(): void;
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
}
export const freshStats = (): Stats => ({ time: 0, kills: 0, fired: 0, landed: 0, walked: 0, painted: 0, hurt: 0 });
