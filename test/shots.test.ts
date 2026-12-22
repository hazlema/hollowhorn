// @ts-expect-error The game itself has no use for Node's types.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../src/actors/context';
import { Shots } from '../src/world/shots';

/** Which way the point of the real bolt model faces: the end that narrows to nothing, along its longest side. */
function pointOf(file: string): THREE.Vector3 {
  const glb = readFileSync(file);
  const size = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + size).toString());
  const a = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  const view = gltf.bufferViews[a.bufferView];
  const at = 28 + size + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const all: number[][] = Array.from({ length: a.count }, (_, i) => [0, 1, 2].map((k) => glb.readInt16LE(at + i * (view.byteStride ?? 6) + k * 2) / 32767));
  const long = [0, 1, 2].reduce((m, k) => (a.max[k] - a.min[k] > a.max[m] - a.min[m] ? k : m), 0);
  const wide = (end: number): number => Math.max(...all.filter((v) => Math.abs(v[long] - end) < 0.01).map((v) => Math.hypot(...v.filter((_, k) => k !== long))));
  const [lo, hi] = [a.min[long] / 32767, a.max[long] / 32767];
  return new THREE.Vector3().setComponent(long, wide(lo) < wide(hi) ? -1 : 1);
}

describe('crossbow bolts', () => {
  it('fly point first, whichever way you shoot', () => {
    const point = pointOf('public/models/bolt.glb');
    const shots = new Shots(() => new THREE.Mesh());
    shots.ctx = { stats: { fired: 0 } } as unknown as Ctx;
    const from = new THREE.Vector3(3, 1.4, -2);
    for (const way of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.6, 0.3, -0.7], [-0.4, -0.5, 0.2], [0, 1, 0], [0, -1, 0]]) {
      const d = new THREE.Vector3(...way).normalize();
      shots.fire(from, from.clone().addScaledVector(d, 9));
      const bolt = shots.group.children.at(-1)!;
      expect(point.clone().applyQuaternion(bolt.quaternion).dot(d), `shot along ${way}`).toBeCloseTo(1);
    }
  });
});
