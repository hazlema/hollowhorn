import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { CharacterProto } from '../core/assets';

const UPPER = /^(spine|chest|head|upperarm|lowerarm|wrist|hand)/;
const splitCache = new WeakMap<THREE.AnimationClip, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();

function split(clip: THREE.AnimationClip): { upper: THREE.AnimationClip; lower: THREE.AnimationClip } {
  let s = splitCache.get(clip);
  if (!s) {
    s = {
      upper: new THREE.AnimationClip(`${clip.name}|u`, clip.duration, clip.tracks.filter((t) => UPPER.test(t.name))),
      lower: new THREE.AnimationClip(`${clip.name}|l`, clip.duration, clip.tracks.filter((t) => !UPPER.test(t.name))),
    };
    splitCache.set(clip, s);
  }
  return s;
}

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const P = new THREE.Vector3();
const SC = new THREE.Vector3();
const Q0 = new THREE.Quaternion();
const Q1 = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();

interface Play {
  speed?: number;
  fade?: number;
  once?: boolean;
  /** Start again even if this clip is already playing. */
  restart?: boolean;
}

class Layer {
  private current: THREE.AnimationAction | null = null;
  private from = 0;
  private t = 1;
  private fade = 0.15;
  private old: { a: THREE.AnimationAction; w: number }[] = [];

  play(a: THREE.AnimationAction, o: Play): void {
    const speed = o.speed ?? 1;
    if (this.current === a && !o.restart) {
      a.timeScale = speed;
      return;
    }
    const looping = !o.once;
    const prev = this.current;
    if (prev && prev !== a) this.old.push({ a: prev, w: prev.getEffectiveWeight() });
    const back = this.old.findIndex((x) => x.a === a);
    this.from = prev === a ? 1 : back >= 0 ? this.old[back].w : 0;
    if (back >= 0) this.old.splice(back, 1);
    // Keep the feet in step when one walk cycle blends into another.
    const sync = prev && prev !== a && looping && prev.loop === THREE.LoopRepeat ? (prev.time / prev.getClip().duration) * a.getClip().duration : 0;
    a.reset();
    a.enabled = true;
    a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, o.once ? 1 : Infinity);
    a.clampWhenFinished = true;
    a.timeScale = speed;
    a.time = sync;
    a.play();
    this.current = a;
    this.fade = prev ? o.fade ?? 0.15 : 0;
    this.t = this.fade <= 0 ? 1 : 0;
    this.apply();
  }

  private apply(): void {
    const p = this.t;
    this.current?.setEffectiveWeight(this.from + (1 - this.from) * p);
    for (const o of this.old) o.a.setEffectiveWeight(o.w * (1 - p));
    if (p >= 1) {
      for (const o of this.old) o.a.stop();
      this.old = [];
    }
  }

  update(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.fade);
    this.apply();
  }
}

/** An animated character whose arms and legs can do different things. */
export class Rig {
  readonly root: THREE.Object3D;
  readonly bones = new Map<string, THREE.Object3D>();
  private readonly mixer: THREE.AnimationMixer;
  private readonly upperLayer = new Layer();
  private readonly lowerLayer = new Layer();

  constructor(private readonly proto: CharacterProto, private readonly shared: ReadonlySet<THREE.BufferGeometry>) {
    this.root = cloneSkinned(proto.scene);
    this.root.traverse((o) => {
      if (o.name && !this.bones.has(o.name)) this.bones.set(o.name, o);
      // Each copy gets its own material, so one can flash without the rest.
      if (o instanceof THREE.Mesh) {
        const src = o.material as THREE.MeshStandardMaterial;
        const m = src.clone();
        m.onBeforeCompile = src.onBeforeCompile;
        m.customProgramCacheKey = src.customProgramCacheKey;
        o.material = m;
      }
    });
    this.mixer = new THREE.AnimationMixer(this.root);
  }

  bone(name: string): THREE.Object3D {
    const b = this.bones.get(name);
    if (!b) throw new Error(`No bone ${name}`);
    return b;
  }
  length(clip: string): number {
    return this.clip(clip).duration;
  }
  private clip(name: string): THREE.AnimationClip {
    const c = this.proto.clips.get(name);
    if (!c) throw new Error(`No animation ${name}`);
    return c;
  }
  upper(name: string, o: Play = {}): void {
    this.upperLayer.play(this.mixer.clipAction(split(this.clip(name)).upper), o);
  }
  lower(name: string, o: Play = {}): void {
    this.lowerLayer.play(this.mixer.clipAction(split(this.clip(name)).lower), o);
  }
  both(name: string, o: Play = {}): void {
    this.upper(name, o);
    this.lower(name, o);
  }

  /**
   * Point a bone's length along a direction in the character's own space, on top of the animation.
   * Call after update(), parents before children.
   */
  point(name: string, dir: THREE.Vector3, weight: number): void {
    const b = this.bone(name);
    b.updateWorldMatrix(true, false);
    b.matrixWorld.decompose(P, Q0, SC);
    this.root.matrixWorld.decompose(P, Q1, SC);
    A.set(0, 1, 0).applyQuaternion(Q0);
    B.copy(dir).normalize().applyQuaternion(Q1);
    Q2.setFromUnitVectors(A, B);
    if (weight < 1) Q2.slerp(Q1.identity(), 1 - weight);
    // World turn, expressed in the parent's space.
    b.parent!.matrixWorld.decompose(P, Q1, SC);
    b.quaternion.premultiply(Q0.copy(Q1).invert().multiply(Q2).multiply(Q1));
  }

  materials(): THREE.MeshStandardMaterial[] {
    const out: THREE.MeshStandardMaterial[] = [];
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) out.push(o.material);
    });
    return out;
  }

  update(dt: number): void {
    this.upperLayer.update(dt);
    this.lowerLayer.update(dt);
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.root.removeFromParent();
    for (const m of this.materials()) m.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
      // Model geometry is shared between copies. Shapes built by hand for one character are not.
      else if (o instanceof THREE.Mesh && !this.shared.has(o.geometry)) o.geometry.dispose();
    });
  }
}
