import * as THREE from 'three';

const M = new THREE.Matrix4();
const MAX = 64;

/** Soft round shadows that ground characters where the real lights can't. */
export class Blobs {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main() { float a = smoothstep(1.0, 0.1, length(vUv)); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * 0.62); }',
    }), MAX);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  begin(): void {
    this.n = 0;
  }
  add(x: number, z: number, r: number): void {
    if (this.n < MAX) this.mesh.setMatrixAt(this.n++, M.makeScale(r * 2, 1, r * 2).setPosition(x, 0.02, z));
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
