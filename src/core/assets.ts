import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import { litBy } from '../world/light';

const base = import.meta.env.BASE_URL;
export const url = (p: string): string => `${base}${p}`;
/** Built with `npm run build:artifact`, to run as a claude.ai artifact. */
export const ARTIFACT = import.meta.env.MODE === 'artifact';
const model = (n: string): string => url(`models/${n}.${ARTIFACT ? 'json' : 'glb'}`);

export interface CharacterProto {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
}
export interface PropProto {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

const CHARACTERS = ['rogue', 'bull', 'skeleton_minion', 'skeleton_rogue', 'skeleton_warrior', 'skeleton_mage'] as const;
const PROPS = ['torch', 'torch_mounted', 'barrel_large', 'box_large', 'crates_stacked', 'keg', 'key', 'candle_triple', 'rubble_half',
  'sword_shield_broken', 'bolt', 'skeleton_blade', 'skeleton_axe', 'skeleton_shield_large_a', 'skeleton_staff'] as const;
const TEXTURES = ['paint', 'tapestries', 'sky', 'relics', 'goods'] as const;

export type CharacterName = (typeof CHARACTERS)[number];
export type PropName = (typeof PROPS)[number];

export class Assets {
  readonly characters = new Map<CharacterName, CharacterProto>();
  readonly props = new Map<PropName, PropProto>();
  readonly chests = new Map<'chest' | 'chest_gold', THREE.Object3D>();
  readonly textures = new Map<string, THREE.Texture>();
  // Pictures load through <img>. The default fetches embedded ones as blobs, which strict hosts block.
  private readonly gltf = new GLTFLoader().register((parser) => {
    const inner = parser as unknown as { textureLoader: THREE.TextureLoader; loadBuffer(i: number): Promise<ArrayBuffer> };
    inner.textureLoader = new THREE.TextureLoader();
    const open = parser.json as OpenModel;
    if (open.numbers) inner.loadBuffer = async () => pack(open);
    return { name: 'house-rules' };
  });
  private readonly tex = new THREE.TextureLoader();
  anisotropy = 8;
  /** Geometry that belongs to loaded models, so nothing else may free it. */
  readonly shared = new Set<THREE.BufferGeometry>();

  async load(progress: (done: number, total: number) => void): Promise<void> {
    const jobs: (() => Promise<void>)[] = [
      ...CHARACTERS.map((n) => async () => {
        const g = await this.gltf.loadAsync(model(n));
        this.characters.set(n, { scene: mergeSkinned(g.scene), clips: new Map(g.animations.map((a) => [a.name, a])) });
      }),
      ...PROPS.map((n) => async () => {
        const g = await this.gltf.loadAsync(model(n));
        this.props.set(n, flatten(g.scene));
      }),
      ...(['chest', 'chest_gold'] as const).map((n) => async () => {
        const g = await this.gltf.loadAsync(model(n));
        g.scene.traverse((o) => {
          if (o instanceof THREE.Mesh) o.material = litBy(tidy(o.material as THREE.MeshStandardMaterial), 'thing');
        });
        this.chests.set(n, g.scene);
      }),
      ...TEXTURES.map((n) => async () => void (await this.texture(n, n !== 'paint'))),
      ...[1, 2, 3].flatMap((f) => [
        ...['a', 'b', 'c'].flatMap((v) => [`wall${f}${v}`, `wall${f}${v}_n`]),
        `floor${f}`, `floor${f}_n`,
      ]).map((n) => async () => void (await this.texture(n, !n.endsWith('_n')))),
    ];
    let done = 0;
    progress(0, jobs.length);
    await Promise.all(jobs.map(async (j) => {
      await j();
      progress(++done, jobs.length);
    }));
    // One rig, one set of moves.
    const moves = this.character('skeleton_minion').clips;
    for (const n of ['skeleton_rogue', 'skeleton_warrior', 'skeleton_mage'] as const) this.character(n).clips = moves;
    for (const p of this.props.values()) this.shared.add(p.geometry);
    for (const o of [...this.chests.values(), ...[...this.characters.values()].map((c) => c.scene)]) {
      o.traverse((m) => {
        if (m instanceof THREE.Mesh) this.shared.add(m.geometry as THREE.BufferGeometry);
      });
    }
  }

  private async texture(name: string, srgb: boolean): Promise<THREE.Texture> {
    const t = await this.tex.loadAsync(url(`textures/${name}.webp`));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = this.anisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    this.textures.set(name, t);
    return t;
  }

  tex2(name: string): THREE.Texture {
    const t = this.textures.get(name);
    if (!t) throw new Error(`Texture not loaded: ${name}`);
    return t;
  }
  prop(name: PropName): PropProto {
    const p = this.props.get(name);
    if (!p) throw new Error(`Model not loaded: ${name}`);
    return p;
  }
  mesh(name: PropName): THREE.Mesh {
    const p = this.prop(name);
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  character(name: CharacterName): CharacterProto {
    const p = this.characters.get(name);
    if (!p) throw new Error(`Character not loaded: ${name}`);
    return p;
  }
}

/** A model unpacked by tools/open-models.mjs: one list of numbers for each accessor, instead of a binary buffer. */
interface OpenModel {
  numbers?: number[][];
  accessors: { bufferView: number; componentType: number }[];
  bufferViews: { byteOffset: number }[];
  buffers: { byteLength: number }[];
}
const KINDS: Record<number, new (b: ArrayBuffer, at: number, n: number) => { set(v: number[]): void }> = {
  5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5126: Float32Array,
};
function pack(m: OpenModel): ArrayBuffer {
  const out = new ArrayBuffer(m.buffers[0].byteLength);
  m.numbers!.forEach((list, i) => {
    const a = m.accessors[i];
    new KINDS[a.componentType](out, m.bufferViews[a.bufferView].byteOffset, list.length).set(list);
  });
  return out;
}

function tidy(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.roughness = 0.95;
  m.metalness = 0;
  if (m.map) m.map.anisotropy = 4;
  return m;
}

/** Bake a small static model into one geometry in its natural size. */
function flatten(scene: THREE.Object3D): PropProto {
  scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  let material: THREE.MeshStandardMaterial | null = null;
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = toFloat(o.geometry as THREE.BufferGeometry);
    g.applyMatrix4(o.matrixWorld);
    parts.push(g);
    material ??= litBy(tidy((o.material as THREE.MeshStandardMaterial).clone()), 'thing');
  });
  const geometry = parts.length === 1 ? parts[0] : BGU.mergeGeometries(parts);
  if (!geometry || !material) throw new Error('Empty model');
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, material };
}

/** Unpack compressed attributes to plain floats, keeping only what the game uses. */
function toFloat(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const a = src.getAttribute(name);
    const out = new Float32Array(src.getAttribute('position').count * size);
    if (a) {
      for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  return g;
}

/** KayKit characters come as ten skinned parts. One draw call per material is plenty. */
function mergeSkinned(scene: THREE.Object3D): THREE.Object3D {
  const groups = new Map<THREE.Material, THREE.SkinnedMesh[]>();
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) {
      const m = o.material as THREE.Material;
      groups.set(m, [...(groups.get(m) ?? []), o]);
    } else if (o instanceof THREE.Mesh) {
      o.material = litBy(tidy((o.material as THREE.MeshStandardMaterial).clone()), 'being');
      o.castShadow = true;
    }
  });
  for (const [mat, parts] of groups) {
    const geos = parts.map((p) => {
      const g = toFloat(p.geometry);
      const n = g.getAttribute('position').count;
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      const a = p.geometry.getAttribute('skinIndex');
      const b = p.geometry.getAttribute('skinWeight');
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
        si[i * 4 + k] = a.getComponent(i, k);
        sw[i * 4 + k] = b.getComponent(i, k);
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      return g;
    });
    const geo = geos.length === 1 ? geos[0] : BGU.mergeGeometries(geos);
    if (!geo) throw new Error('Could not merge character parts');
    const std = tidy((mat as THREE.MeshStandardMaterial).clone());
    const glow = mat.name === 'Glow';
    const mesh = new THREE.SkinnedMesh(geo, litBy(std, 'being'));
    mesh.name = glow ? 'eyes' : 'body';
    if (glow) std.emissiveIntensity = 2.2;
    mesh.castShadow = !glow;
    mesh.frustumCulled = false;
    const first = parts[0];
    first.parent?.add(mesh);
    mesh.bind(first.skeleton, first.bindMatrix);
    for (const p of parts) p.removeFromParent();
  }
  return scene;
}
