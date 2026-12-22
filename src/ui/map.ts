import { CELL, type Maze } from '../maze/maze';
import { type Mark, PAINTS } from '../world/paint';

export interface MapInfo {
  maze: Maze;
  marks: readonly Mark[];
  visited: ReadonlySet<number>;
  route: readonly [number, number][];
  exit: number;
  start: number;
  gate: { x: number; z: number };
  keys: readonly { x: number; z: number }[];
  chests: readonly { x: number; z: number }[];
  me?: { x: number; z: number; yaw: number };
  title: string;
}

const INK = '#3a2413';

/** Draw a floor on parchment in brown ink, with your own paint marks on top. */
export function drawMap(canvas: HTMLCanvasElement, parchment: CanvasImageSource, icons: readonly HTMLCanvasElement[][], o: MapInfo): void {
  const g = canvas.getContext('2d')!;
  const S = canvas.width;
  g.clearRect(0, 0, S, S);
  g.drawImage(parchment, 0, 0, S, S);
  const m = o.maze;
  const pad = 128;
  const u = (S - pad * 2) / (Math.max(m.w, m.h) * CELL);
  const ox = (S - m.w * CELL * u) / 2;
  const oy = (S - m.h * CELL * u) / 2 + 22;
  const X = (x: number): number => ox + x * u;
  const Y = (z: number): number => oy + z * u;
  // A shaky hand, but the same shake each time.
  const jit = (n: number): number => (((Math.sin(n * 127.1) * 43758.5) % 1) + 1) % 1 * 4 - 2;

  g.save();
  g.textAlign = 'center';
  g.fillStyle = INK;
  g.font = '58px "Pirata One"';
  g.fillText(o.title, S / 2, 104);

  // Where you have walked.
  g.fillStyle = 'rgba(122, 78, 32, 0.17)';
  for (const c of o.visited) g.fillRect(X(m.cx(c) * CELL), Y(m.cy(c) * CELL), CELL * u, CELL * u);

  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = INK;
  for (let id = 0; id < m.walls.length; id++) {
    if (!m.walls[id]) continue;
    const p = m.wallPos(id);
    const [ax, az, bx, bz] = p.horizontal ? [p.x - CELL / 2, p.z, p.x + CELL / 2, p.z] : [p.x, p.z - CELL / 2, p.x, p.z + CELL / 2];
    g.lineWidth = m.isOuter(id) ? 7 : 4.5;
    g.globalAlpha = 0.86;
    g.beginPath();
    g.moveTo(X(ax) + jit(id), Y(az) + jit(id + 7));
    g.quadraticCurveTo(X((ax + bx) / 2) + jit(id + 31) * 1.3, Y((az + bz) / 2) + jit(id + 53) * 1.3, X(bx) + jit(id + 11), Y(bz) + jit(id + 17));
    g.stroke();
  }
  g.globalAlpha = 1;

  if (o.route.length > 1) {
    g.strokeStyle = 'rgba(160, 32, 24, 0.75)';
    g.lineWidth = 3.2;
    g.setLineDash([9, 8]);
    g.beginPath();
    o.route.forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z))));
    g.stroke();
    g.setLineDash([]);
  }

  for (const k of o.marks) {
    const x = X(k.x);
    const y = Y(k.z);
    if (k.stencil < 0) {
      g.fillStyle = `#${PAINTS[k.color].hex.toString(16).padStart(6, '0')}`;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(x, y, 6.5, 0, 7);
      g.fill();
    } else {
      g.globalAlpha = 1;
      g.drawImage(icons[k.color][k.stencil], x - 17, y - 17, 34, 34);
    }
  }
  g.globalAlpha = 1;

  const label = (x: number, z: number, text: string, size = 30): void => {
    g.font = `italic ${size}px "IM Fell English"`;
    g.fillStyle = INK;
    g.fillText(text, X(x), Y(z) + size * 0.32);
  };
  for (const c of o.chests) {
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.strokeRect(X(c.x) - 9, Y(c.z) - 6, 18, 13);
    g.beginPath();
    g.moveTo(X(c.x) - 9, Y(c.z) - 1);
    g.lineTo(X(c.x) + 9, Y(c.z) - 1);
    g.stroke();
  }
  g.fillStyle = '#8c1d12';
  for (const k of o.keys) {
    // An X marks the spot.
    g.strokeStyle = '#a02018';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(X(k.x) - 12, Y(k.z) - 12);
    g.lineTo(X(k.x) + 12, Y(k.z) + 12);
    g.moveTo(X(k.x) + 12, Y(k.z) - 12);
    g.lineTo(X(k.x) - 12, Y(k.z) + 12);
    g.stroke();
  }
  label(m.centreX(o.start), m.centreZ(o.start), 'stairs', 24);
  label(m.centreX(o.exit), m.centreZ(o.exit), 'gate', 28);
  g.strokeStyle = '#a02018';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(X(o.gate.x), Y(o.gate.z), 10, 0, 7);
  g.stroke();

  if (o.me) {
    g.translate(X(o.me.x), Y(o.me.z));
    // Map up is -z. Yaw 0 looks along +z, which is down.
    g.rotate(Math.PI - o.me.yaw);
    g.fillStyle = '#0e6f62';
    g.strokeStyle = '#f3e3ba';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -19);
    g.lineTo(12, 13);
    g.lineTo(0, 6);
    g.lineTo(-12, 13);
    g.closePath();
    g.stroke();
    g.fill();
  }
  g.restore();
}
