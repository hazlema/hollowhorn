import { type Dir, DIRS, type Maze } from './maze';

/** What the narrator knows about the world when you walk into a junction. */
export interface Senses {
  /** Cells holding something alive. */
  monsters: ReadonlySet<number>;
  /** Cells holding something worth picking up. */
  loot: ReadonlySet<number>;
  /** Cells with a burning rune circle. */
  rings: ReadonlySet<number>;
  visited: ReadonlySet<number>;
  /** Paint colour names by cell. */
  paint: ReadonlyMap<number, string>;
  /** Distance to the current goal from each cell. */
  goal: Int16Array;
  minotaur: number;
}

type Side = 'ahead' | 'left' | 'right' | 'behind';

/** Which side of the traveller a maze direction lies on. Facing is the maze direction they look along. */
export function sideOf(facing: Dir, d: Dir): Side {
  return (['ahead', 'right', 'behind', 'left'] as const)[(d - facing + 4) % 4];
}

/** Nearest maze direction for a yaw, where yaw 0 looks along +z. */
export function facingFromYaw(yaw: number): Dir {
  const x = Math.sin(yaw);
  const z = Math.cos(yaw);
  if (Math.abs(x) > Math.abs(z)) return x > 0 ? 1 : 3;
  return z > 0 ? 2 : 0;
}

/** Cells reachable through one exit without coming back through the junction, nearest first. */
function beyond(m: Maze, from: number, d: Dir, steps: number): number[] {
  const first = m.neighbour(from, d);
  const seen = new Set([from, first]);
  let ring = [first];
  const out = [first];
  for (let i = 1; i < steps; i++) {
    const next: number[] = [];
    for (const c of ring) {
      for (const k of DIRS) {
        if (!m.open(c, k)) continue;
        const n = m.neighbour(c, k);
        if (seen.has(n)) continue;
        seen.add(n);
        next.push(n);
        out.push(n);
      }
    }
    ring = next;
  }
  return out;
}

const WHERE: Record<Side, string> = { ahead: 'ahead', left: 'to your left', right: 'to your right', behind: 'behind you' };

function list(parts: string[]): string {
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** Describe the choice at a junction the way a dungeon master would. Returns null where there is no real choice. */
export function describeJunction(m: Maze, cell: number, facing: Dir, s: Senses, roll: () => number): string | null {
  const exits = m.exits(cell);
  const forward = exits.filter((d) => sideOf(facing, d) !== 'behind');
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(roll() * a.length)];

  if (exits.length === 1 && sideOf(facing, exits[0]) === 'behind') {
    return pick(['Stone on three sides. The only way is back.', 'A dead end. Someone has scratched at the wall here.', 'The passage gives up. You will have to turn around.']);
  }
  if (exits.length < 3 || !forward.length) return null;

  const order: Side[] = ['left', 'ahead', 'right'];
  const openSides = order.filter((o) => forward.some((d) => sideOf(facing, d) === o));
  const shut = order.filter((o) => !openSides.includes(o));

  let text: string;
  if (openSides.length === 3) {
    text = pick(['The passage splits three ways.', 'Left, right and straight on: all three lie open.', 'A crossroads. Every way looks the same.']);
  } else if (openSides.length === 2) {
    const wall = WHERE[shut[0]];
    text = pick([
      `${cap(wall)} there is only wall. A hallway opens ${list(openSides.map((o) => WHERE[o]))}.`,
      `You could go ${openSides.map((o) => (o === 'ahead' ? 'straight on' : o)).join(' or ')}. ${cap(wall)}, cold stone.`,
    ]);
  } else {
    return null;
  }

  // One or two clues, most urgent first. The same clue on two sides is told once.
  type Kind = 'bull' | 'ring' | 'paint' | 'bones' | 'loot' | 'prints' | 'goal';
  const found = new Map<Kind, { where: string[]; extra?: string }>();
  const note = (k: Kind, where: string, extra?: string): void => {
    const f = found.get(k);
    if (!f) found.set(k, { where: [where], extra });
    else if (f.extra === extra) f.where.push(where);
  };
  for (const d of forward) {
    const side = sideOf(facing, d);
    const w = WHERE[side];
    const next = m.neighbour(cell, d);
    const reach = beyond(m, cell, d, 4);
    if (s.minotaur >= 0 && beyond(m, cell, d, 6).includes(s.minotaur)) note('bull', w);
    else if (reach.some((c) => s.monsters.has(c))) note('bones', w);
    if (reach.slice(0, 5).some((c) => s.rings.has(c))) note('ring', w);
    const paint = s.paint.get(next);
    if (paint) note('paint', w, paint);
    else if (s.visited.has(next)) note('prints', w);
    if (reach.slice(0, 5).some((c) => s.loot.has(c))) note('loot', w);
    if (s.goal[next] >= 0 && s.goal[next] < s.goal[cell] && roll() < 0.3) note('goal', side === 'ahead' ? 'forward' : side);
  }
  const words: Record<Kind, (w: string, extra: string) => string> = {
    bull: (w) => pick([`Something vast is breathing ${w}.`, `The floor trembles ${w}.`]),
    ring: (w) => pick([`The air hums ${w}.`, `Strange light moves on the stones ${w}.`]),
    paint: (w, c) => pick([`Your own ${c} paint glows ${w}.`, `You have marked the way ${w} in ${c}.`]),
    bones: (w) => pick([`Bones scrape on stone ${w}.`, `You hear dry teeth clicking ${w}.`, `Something shuffles ${w}.`]),
    loot: (w) => pick([`Something glints ${w}.`, `You catch a glimmer ${w}.`]),
    prints: (w) => `Your boot prints already lead ${w}.`,
    goal: (w) => `Your torch flame leans ${w}, as if drawn.`,
  };
  const told = (['bull', 'ring', 'paint', 'bones', 'loot', 'prints', 'goal'] as const)
    .filter((k) => found.has(k))
    .slice(0, 2)
    .map((k) => words[k](list(found.get(k)!.where), found.get(k)!.extra ?? ''));
  return [text, ...told].join(' ');
}
