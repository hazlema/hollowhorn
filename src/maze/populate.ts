import { Rng } from '../core/rng';
import { type DeedId, NAMES, pickDeeds } from './deeds';
import type { FloorSpec, MonsterKind } from './floors';
import { CELL, type Dir, DIRS, DX, DZ, type Maze, opposite, WALL_T } from './maze';
import type { RingSpot } from './rings';

export type ItemKind = 'bolts' | 'medkit' | 'map' | 'key' | 'relic' | 'food' | 'bow' | 'cloak';
export type PropKind = 'barrel' | 'crate' | 'keg' | 'crates' | 'rubble' | 'candles' | 'sword';

export interface Placed {
  x: number;
  z: number;
  yaw: number;
  cell: number;
}
export interface FloorPlan {
  start: number;
  startYaw: number;
  exit: number;
  /** Direction from the exit cell's centre to the gate. */
  gateDir: Dir;
  gateWall: number;
  items: (Placed & { kind: ItemKind })[];
  chests: (Placed & { loot: ItemKind[]; gold: boolean })[];
  monsters: (Placed & { kind: MonsterKind; asleep: boolean })[];
  torches: (Placed & { dir: Dir; wall: number })[];
  tapestries: (Placed & { dir: Dir; wall: number; art: number })[];
  props: (Placed & { kind: PropKind })[];
  rings: { a: RingSpot; b: RingSpot }[];
  /** Rooms with no way in but a false wall. The wall stands in the maze like any other. */
  secrets: { cell: number; wall: number; /** From the room out through the false wall. */ dir: Dir }[];
  spikes: { cell: number; x: number; z: number }[];
  /** Blades swing across the corridor, which runs along `dir`. */
  blades: { cell: number; x: number; z: number; dir: Dir; phase: number }[];
  /** Cold braziers, if this floor asks for them to be lit. */
  fires: Placed[];
  deeds: DeedId[];
  /** Which of the monsters has a name, if this floor asks for its head. */
  champion: { index: number; name: string } | null;
}

/** Yaw that makes something face along a direction, for models that look down +z. */
export const yawOf = (d: Dir): number => Math.atan2(DX[d], DZ[d]);

/** Decide where everything on a floor goes. Pure data, so it can be tested without a renderer. */
export function populate(m: Maze, spec: FloorSpec, rng: Rng): FloorPlan {
  const used = new Set<number>();
  const walls = new Set<number>();

  // Start in the dead end nearest a corner. The gate goes in the far reaches.
  const ends = m.deadEnds();
  const corners = [m.cell(0, 0), m.cell(m.w - 1, 0), m.cell(0, m.h - 1), m.cell(m.w - 1, m.h - 1)];
  const start = rng.pick(corners);
  const fromStart = m.distances(start);
  const isOuterCell = (c: number): boolean => m.cx(c) === 0 || m.cy(c) === 0 || m.cx(c) === m.w - 1 || m.cy(c) === m.h - 1;
  let exit = -1;
  for (let c = 0; c < m.size; c++) {
    if (c === start || !isOuterCell(c)) continue;
    if (exit < 0 || fromStart[c] > fromStart[exit]) exit = c;
  }
  const gateDir = DIRS.filter((d) => m.neighbour(exit, d) < 0).sort((a, b) => {
    // Prefer a gate you walk straight into.
    const ax = m.open(exit, opposite(a)) ? 0 : 1;
    const bx = m.open(exit, opposite(b)) ? 0 : 1;
    return ax - bx;
  })[0];
  const gateWall = m.wallId(exit, gateDir);
  used.add(start).add(exit);
  walls.add(gateWall);

  const at = (c: number, spread = 0): Placed => ({
    cell: c,
    x: m.centreX(c) + rng.range(-spread, spread),
    z: m.centreZ(c) + rng.range(-spread, spread),
    yaw: rng.range(0, Math.PI * 2),
  });
  /** Against the back wall of a cell, facing the way in. */
  const backed = (c: number): Placed => {
    const e = m.exits(c)[0] ?? 0;
    const back = opposite(e);
    const off = CELL / 2 - WALL_T / 2 - 0.75;
    const solid = !m.open(c, back);
    return {
      cell: c,
      x: m.centreX(c) + (solid ? DX[back] * off : 0),
      z: m.centreZ(c) + (solid ? DZ[back] * off : 0),
      yaw: yawOf(e),
    };
  };

  const items: FloorPlan['items'] = [];
  const chests: FloorPlan['chests'] = [];

  // Keys: dead ends far from the start, the gate and each other.
  const anchors = [start, exit];
  for (let i = 0; i < spec.keys; i++) {
    const field = m.distances(anchors);
    const pool = ends.filter((c) => !used.has(c));
    const all = pool.length ? pool : Array.from({ length: m.size }, (_, c) => c).filter((c) => !used.has(c));
    const c = all.reduce((a, b) => (field[b] > field[a] ? b : a));
    items.push({ ...at(c), kind: 'key' });
    used.add(c);
    anchors.push(c);
  }

  // Chests fill the remaining dead ends, so exploring one is never wasted.
  const spare = rng.shuffle(ends.filter((c) => !used.has(c)));
  const others = rng.shuffle(Array.from({ length: m.size }, (_, c) => c).filter((c) => !used.has(c) && !ends.includes(c)));
  for (let i = 0; i < spec.chests; i++) {
    const c = spare.shift() ?? others.shift();
    if (c === undefined) break;
    used.add(c);
    const gold = i === 0;
    const loot: ItemKind[] = gold ? ['relic', 'bolts', 'bolts', 'medkit'] : rng.chance(0.4) ? ['bolts', 'medkit'] : ['bolts', 'bolts'];
    chests.push({ ...backed(c), loot, gold });
  }

  // Loose supplies: spread out by always choosing the emptiest region.
  const loose: ItemKind[] = [
    ...Array<ItemKind>(spec.bolts).fill('bolts'),
    ...Array<ItemKind>(spec.medkits).fill('medkit'),
    ...Array<ItemKind>(spec.maps).fill('map'),
  ];
  rng.shuffle(loose);
  const taken = [start, ...chests.map((c) => c.cell)];
  // The first bundle sits close to the start, as a taught lesson.
  const near = Array.from({ length: m.size }, (_, c) => c).filter((c) => fromStart[c] === 2 && !used.has(c));
  if (near.length) {
    const c = near[0];
    items.push({ ...at(c, 0.8), kind: 'bolts' });
    used.add(c);
    taken.push(c);
    loose.splice(loose.indexOf('bolts'), 1);
  }
  for (const kind of loose) {
    const field = m.distances(taken);
    const pool = Array.from({ length: m.size }, (_, c) => c).filter((c) => !used.has(c));
    if (!pool.length) break;
    pool.sort((a, b) => field[b] - field[a]);
    const c = pool[rng.int(Math.min(5, pool.length))];
    items.push({ ...at(c, 1.0), kind });
    used.add(c);
    taken.push(c);
  }

  // Monsters keep away from the start, and from one another.
  const monsters: FloorPlan['monsters'] = [];
  const lairs: number[] = [];
  const kinds: MonsterKind[] = [];
  for (const [k, n] of Object.entries(spec.monsters) as [MonsterKind, number][]) for (let i = 0; i < n; i++) kinds.push(k);
  kinds.sort((a, b) => Number(b === 'minotaur') - Number(a === 'minotaur'));
  for (const kind of kinds) {
    const safe = kind === 'minotaur' ? Math.max(...fromStart) * 0.55 : kind === 'minion' ? 4 : 6;
    const crowd = lairs.length ? m.distances(lairs) : null;
    const pool = Array.from({ length: m.size }, (_, c) => c).filter((c) => fromStart[c] >= safe && !lairs.includes(c) && c !== exit);
    if (!pool.length) break;
    pool.sort((a, b) => (crowd ? crowd[b] - crowd[a] : 0));
    const c = pool[rng.int(Math.max(1, Math.floor(pool.length * 0.5)))];
    lairs.push(c);
    monsters.push({ ...at(c, kind === 'minotaur' ? 0 : 1.0), kind, asleep: kind === 'minion' ? rng.chance(0.65) : kind === 'warrior' && rng.chance(0.4) });
  }

  // Torches: walk the maze and light a wall wherever it has been dark for a while.
  const torches: FloorPlan['torches'] = [];
  const onWall = (c: number, d: Dir, off: number): Placed => {
    const r = CELL / 2 - WALL_T / 2 - off;
    return { cell: c, x: m.centreX(c) + DX[d] * r, z: m.centreZ(c) + DZ[d] * r, yaw: yawOf(opposite(d)) };
  };
  const freeWall = (c: number): Dir | -1 => {
    const list = rng.shuffle(DIRS.filter((d) => !m.open(c, d) && !walls.has(m.wallId(c, d))));
    return list.length ? list[0] : -1;
  };
  const light = (c: number): void => {
    const d = freeWall(c);
    if (d === -1) return;
    const id = m.wallId(c, d);
    walls.add(id);
    torches.push({ ...onWall(c, d, 0.02), dir: d, wall: id });
  };
  light(start);
  const order = Array.from({ length: m.size }, (_, c) => c).sort((a, b) => fromStart[a] - fromStart[b]);
  for (const c of order) {
    if (c === exit) continue;
    const lit = torches.length ? m.distances(torches.map((t) => t.cell))[c] : 99;
    if (lit >= spec.torchGap && rng.chance(0.85)) light(c);
  }

  // Tapestries are landmarks: each picture hangs once, at a junction if possible.
  const tapestries: FloorPlan['tapestries'] = [];
  const spots = rng.shuffle(Array.from({ length: m.size }, (_, c) => c)).sort((a, b) => m.exits(b).length - m.exits(a).length);
  for (let art = 0; art < 6; art++) {
    const far = tapestries.length ? m.distances(tapestries.map((t) => t.cell)) : null;
    const c = spots.find((s) => freeWall(s) !== -1 && s !== exit && (!far || far[s] >= 4));
    if (c === undefined) break;
    const d = freeWall(c) as Dir;
    walls.add(m.wallId(c, d));
    tapestries.push({ ...onWall(c, d, 0.03), dir: d, wall: m.wallId(c, d), art });
  }

  // Clutter hugs the corners, out of the walking line.
  const props: FloorPlan['props'] = [];
  const kindsByFloor: Record<number, PropKind[]> = {
    1: ['barrel', 'crate', 'rubble', 'keg', 'barrel'],
    2: ['candles', 'candles', 'rubble', 'sword', 'barrel', 'crates'],
    3: ['rubble', 'sword', 'crates', 'barrel', 'rubble'],
  };
  for (let c = 0; c < m.size; c++) {
    if (c === start || c === exit || chests.some((k) => k.cell === c) || !rng.chance(0.42)) continue;
    // A corner needs two solid walls.
    const quads = ([[0, 1], [1, 2], [2, 3], [3, 0]] as [Dir, Dir][]).filter(([a, b]) => !m.open(c, a) && !m.open(c, b));
    if (!quads.length) continue;
    const [a, b] = rng.pick(quads);
    const off = CELL / 2 - 1.15;
    const kind = rng.pick(kindsByFloor[spec.id]);
    props.push({
      cell: c, kind,
      x: m.centreX(c) + (DX[a] + DX[b]) * off,
      z: m.centreZ(c) + (DZ[a] + DZ[b]) * off,
      yaw: rng.range(0, Math.PI * 2),
    });
  }

  // Rune circles come last, so adding them moved nothing else. One of the first pair lies on your early
  // rounds, its twin a long walk off. They keep clear of lairs, keys and the gate as far as the floor allows.
  const rings: FloorPlan['rings'] = [];
  const cells = Array.from({ length: m.size }, (_, c) => c);
  const calm = m.distances([exit, ...lairs, ...items.filter((i) => i.kind === 'key').map((i) => i.cell)]);
  const farthest = Math.max(...fromStart);
  // Room to walk on, and for the camera to stand behind you.
  const straight = (c: number): boolean => m.exits(c).some((d) => m.open(c, opposite(d)));
  const spot = (c: number): RingSpot => ({ cell: c, x: m.centreX(c), z: m.centreZ(c) });
  for (let i = 0; i < spec.rings; i++) {
    for (const slack of [3, 2, 1]) {
      const others = rings.flatMap((r) => [r.a.cell, r.b.cell]);
      const apart = others.length ? m.distances(others) : null;
      const free = cells.filter((c) => !used.has(c) && calm[c] >= slack && fromStart[c] >= 3 && straight(c) && (!apart || apart[c] >= slack));
      const pairs = rng.shuffle(free.filter((c) => i > 0 || fromStart[c] <= farthest * 0.45)).flatMap((a) => {
        const walk = m.distances(a);
        const far = free.filter((c) => walk[c] >= Math.max(spec.w * 0.7, Math.max(...walk) * 0.6));
        return far.length ? [{ a, b: rng.pick(far) }] : [];
      });
      if (!pairs.length) continue;
      rings.push({ a: spot(pairs[0].a), b: spot(pairs[0].b) });
      used.add(pairs[0].a).add(pairs[0].b);
      break;
    }
  }

  // Secrets and traps have dice of their own, and also move nothing that was here before them.
  const dice = new Rng(Math.floor(rng.next() * 2 ** 31) ^ 0x5ec2e7);
  const ringCells = rings.flatMap((r) => [r.a.cell, r.b.cell]);
  const taboo = new Set([start, exit, ...ringCells]);
  const full = new Set([...taboo, ...items.map((i) => i.cell), ...chests.map((c) => c.cell), ...lairs]);
  const secrets = hideRooms(m, spec.secrets, start, taboo, full, dice);
  secrets.forEach((s, i) => {
    // The chest faces the false wall, which no longer counts as a way in.
    const back = opposite(s.dir);
    const off = CELL / 2 - WALL_T / 2 - 0.75;
    chests.push({
      cell: s.cell, x: m.centreX(s.cell) + DX[back] * off, z: m.centreZ(s.cell) + DZ[back] * off, yaw: yawOf(s.dir), gold: i === 0,
      loot: i === 0 ? ['relic', 'bolts', 'bolts', 'medkit'] : ['bolts', 'bolts', 'bolts', 'medkit', 'map'],
    });
    full.add(s.cell);
  });

  // Traps lie in plain corridors: one way in, one way on, nothing worth picking up.
  const walk = m.distances(start);
  const halls = dice.shuffle(cells.filter((c) => {
    const e = m.exits(c);
    return e.length === 2 && e[1] === opposite(e[0]) && !full.has(c) && walk[c] >= 3;
  }));
  const set: number[] = [];
  const hall = (): number | undefined => {
    for (const gap of [4, 3, 2]) {
      const far = set.length ? m.distances(set) : null;
      const i = halls.findIndex((c) => !far || far[c] >= gap);
      if (i < 0) continue;
      const [c] = halls.splice(i, 1);
      set.push(c);
      return c;
    }
    return undefined;
  };
  const spikes: FloorPlan['spikes'] = [];
  const blades: FloorPlan['blades'] = [];
  for (const n of spec.blades) {
    const c = hall();
    if (c === undefined) break;
    const dir = m.exits(c)[0];
    const phase = dice.next();
    for (let i = 0; i < n; i++) {
      // Two in a row swing a quarter turn apart, so one good moment doesn't carry you past both.
      const o = (i - (n - 1) / 2) * 1.9;
      blades.push({ cell: c, x: m.centreX(c) + DX[dir] * o, z: m.centreZ(c) + DZ[dir] * o, dir, phase: phase + i * 0.25 });
    }
  }
  for (let i = 0; i < spec.spikes; i++) {
    const c = hall();
    if (c === undefined) break;
    spikes.push({ cell: c, x: m.centreX(c), z: m.centreZ(c) });
  }

  // Deeds last of all. Braziers stand well apart, against bare walls, where nothing else is.
  const pretend = new Set(secrets.map((s) => s.wall));
  const cold: Placed[] = [];
  const quiet = dice.shuffle(cells.filter((c) => !full.has(c) && !set.includes(c) && walk[c] >= 2));
  while (cold.length < 3) {
    const far = m.distances([start, ...cold.map((f) => f.cell)]);
    let best: { c: number; d: Dir } | null = null;
    for (const c of quiet) {
      if (cold.some((f) => f.cell === c) || (best && far[c] <= far[best.c])) continue;
      const d = DIRS.find((k) => !m.open(c, k) && !walls.has(m.wallId(c, k)) && !pretend.has(m.wallId(c, k)));
      if (d !== undefined) best = { c, d };
    }
    if (!best) break;
    cold.push(onWall(best.c, best.d, 0.55));
  }
  const able = monsters.filter((k) => k.kind !== 'minotaur' && k.kind !== 'mage');
  const strong = able.filter((k) => k.kind !== 'minion');
  const deeds = pickDeeds(spec.id, { fires: cold.length === 3, champion: able.length > 0, traps: spikes.length + blades.length > 1 }, dice);
  const name = dice.pick(NAMES);
  const champion = deeds.includes('champion') ? { index: monsters.indexOf(dice.pick(strong.length ? strong : able)), name } : null;
  const fires = deeds.includes('fires') ? cold : [];

  const underfoot = new Set([...ringCells, ...set, ...secrets.map((s) => s.cell), ...fires.map((f) => f.cell)]);

  const startYaw = yawOf(m.exits(start)[0] ?? 0);
  return { start, startYaw, exit, gateDir, gateWall, items, chests, monsters, torches, tapestries, props: props.filter((p) => !underfoot.has(p.cell)), rings, secrets, spikes, blades, fires, deeds, champion };
}

/**
 * Close off some rooms behind a false wall. Dead ends are rare, so a room in a loop will do if the rest of the
 * maze still holds together without it. Changes the maze.
 */
function hideRooms(m: Maze, n: number, start: number, taboo: ReadonlySet<number>, full: ReadonlySet<number>, dice: Rng): FloorPlan['secrets'] {
  const out: FloorPlan['secrets'] = [];
  const from = m.distances(start);
  for (const gap of [4, 2, 1]) {
    for (const c of dice.shuffle(Array.from({ length: m.size }, (_, i) => i))) {
      if (out.length >= n) return out;
      const ways = m.exits(c);
      if (full.has(c) || from[c] < 3 || ways.length > 2 || !ways.length || ways.some((d) => taboo.has(m.neighbour(c, d)))) continue;
      // Rooms keep apart, and never open into one another.
      const apart = (o: number): number => Math.abs(m.cx(o) - m.cx(c)) + Math.abs(m.cy(o) - m.cy(c));
      if (out.some((o) => apart(o.cell) < gap || o.cell === c)) continue;
      for (const d of ways) m.walls[m.wallId(c, d)] = 1;
      const left = m.distances(start);
      if (left.some((v, i) => v < 0 && i !== c && !out.some((o) => o.cell === i))) {
        for (const d of ways) m.walls[m.wallId(c, d)] = 0;
        continue;
      }
      const dir = dice.pick(ways);
      out.push({ cell: c, wall: m.wallId(c, dir), dir });
    }
  }
  return out;
}
