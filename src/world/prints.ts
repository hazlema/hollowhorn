import * as THREE from 'three';
import { shared } from './light';

const MAX = 1200;
/** Seconds before a print has faded. */
const LAST = 45;

/** Left half: a bony foot. Right half: a cloven hoof. Both point up the picture. */
function printTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  const blob = (x: number, y: number, a: number, b: number, turn = 0): void => {
    g.beginPath();
    g.ellipse(x, y, a, b, turn, 0, 7);
    g.fill();
  };
  g.filter = 'blur(1.5px)';
  blob(64, 100, 13, 17);
  blob(62, 68, 10, 20);
  for (let i = 0; i < 5; i++) {
    blob(38 + i * 13, 42 - Math.sin((i / 4) * Math.PI) * 11, 4.5, 11, (i - 2) * 0.16);
    blob(37 + i * 13.5, 22 - Math.sin((i / 4) * Math.PI) * 9, 4, 5);
  }
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(192 + s * 5, 14);
    g.quadraticCurveTo(192 + s * 46, 30, 192 + s * 38, 104);
    g.quadraticCurveTo(192 + s * 16, 120, 192 + s * 6, 98);
    g.closePath();
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

const VERT = /* glsl */ `
attribute vec2 aMade; // when, and whose
uniform float uTime;
varying vec2 vUv;
varying float vA;
varying float vD;
void main() {
  vUv = vec2((uv.x + aMade.y) * 0.5, uv.y);
  float age = (uTime - aMade.x) / ${LAST.toFixed(1)};
  vA = clamp(1.0 - age, 0.0, 1.0);
  vec4 mv = viewMatrix * instanceMatrix * vec4(position, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uFog;
varying vec2 vUv;
varying float vA;
varying float vD;
void main() {
  float a = texture2D(uMap, vUv).a * vA * vA;
  gl_FragColor = vec4(vec3(0.32, 1.0, 0.55) * a * 1.05 * exp(-pow(abs(vD * uFog * 0.6), 2.0)), 1.0);
}`;

const M = new THREE.Matrix4();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3(0, 1, 0);

/** Where the dead have walked. Always recorded, but only the lantern shows it. */
export class Prints {
  readonly mesh: THREE.InstancedMesh;
  private readonly made: THREE.InstancedBufferAttribute;
  private next = 0;

  constructor(fog: number) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.made = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
    geo.setAttribute('aMade', this.made);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uMap: { value: printTexture() }, uTime: shared.uTime, uFog: { value: fog } },
    }), MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  /** One foot down. `side` is -1 for the left and 1 for the right. */
  tread(x: number, z: number, yaw: number, side: number, hoof: boolean): void {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    const size = hoof ? 0.66 : 0.42;
    const out = side * (hoof ? 0.42 : 0.14);
    // The top of the picture is the way it was going.
    Y.set(Math.sin(yaw), 0, Math.cos(yaw));
    X.crossVectors(Y, Z);
    M.makeBasis(X.clone().multiplyScalar(size), Y.clone().multiplyScalar(size), Z);
    M.setPosition(x + X.x * out, 0.014, z + X.z * out);
    this.mesh.setMatrixAt(i, M);
    this.made.setXY(i, shared.uTime.value, hoof ? 1 : 0);
    this.mesh.instanceMatrix.needsUpdate = this.made.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    const m = this.mesh.material as THREE.ShaderMaterial;
    (m.uniforms.uMap.value as THREE.Texture).dispose();
    m.dispose();
    this.mesh.dispose();
  }
}
