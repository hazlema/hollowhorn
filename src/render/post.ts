import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uPain: { value: 0 },
    uLow: { value: 0 },
    uGrey: { value: 0 },
    /** 1 at the moment a rune circle takes you, fading to 0. */
    uWarp: { value: 0 },
    /** How far the circle you stand in has charged. */
    uDraw: { value: 0 },
    uRune: { value: new THREE.Color(1, 1, 1) },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uPain, uLow, uGrey, uWarp, uDraw;
    uniform vec3 uRune;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 3.1) * 43758.5453); }
    void main() {
      vec2 p = vUv - 0.5;
      float r = dot(p, p);
      // A rune circle draws the middle of the picture closer as it charges, then lets it go with a ripple.
      // Never pushes outward: there is nothing past the edge to show.
      float w = uWarp * uWarp;
      float bend = 0.3 * uDraw * uDraw * max(0.0, 0.5 - r) + w * (0.35 * r + 0.035 + 0.035 * sin(sqrt(r) * 38.0 + uWarp * 16.0));
      vec2 q = vUv - p * bend;
      // Lens fringe, stronger when hurt.
      float k = (0.0016 + 0.006 * uPain) * r * 4.0 + (0.03 * w + 0.012 * uDraw * uDraw) * r * 2.0;
      vec3 c = vec3(texture2D(tDiffuse, q + p * k).r, texture2D(tDiffuse, q).g, texture2D(tDiffuse, q - p * k).b);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, vec3(l), max(uGrey, uLow * 0.45));
      c *= mix(1.0, smoothstep(0.78, 0.12, r), 0.62);
      float beat = 0.6 + 0.4 * sin(uTime * 5.5);
      float edge = smoothstep(0.08, 0.5, r);
      c = mix(c, vec3(0.42, 0.01, 0.0) * (0.5 + l), edge * clamp(uPain * 1.1 + uLow * 0.42 * beat, 0.0, 0.9));
      c += uRune * (w * w * 0.5 + (w * 0.45 + uDraw * uDraw * 0.45) * edge);
      c += (hash(vUv * 913.0) - 0.5) * 0.028;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/**
 * Bloom spreads bright pixels, and three.js lets one that is not a number count as the brightest there can be. On
 * some graphics cards a single one would then white out the screen, so leave those out.
 */
export function skipBroken(brightPass: string): string {
  return brightPass.replace(/vec4 texel = clamp\( texture2D\( tDiffuse, vUv \), 0\.0, 65504\.0 \);/, `vec4 texel = texture2D( tDiffuse, vUv );
    if ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );
    texel = clamp( texel, 0.0, 65504.0 );`);
}

/** Bloom, tone mapping and grading. Drops resolution by itself if the machine can't keep up. */
export class Post {
  private readonly composer: EffectComposer;
  private readonly pass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  private ratio: number;
  private slow = 0;
  private fast = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.ratio = Math.min(devicePixelRatio, 1.5);
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.pass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.65, 0.92);
    const bright = this.bloom.materialHighPassFilter;
    bright.fragmentShader = skipBroken(bright.fragmentShader);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.pass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.grade);
    this.resize();
  }

  resize(): void {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(innerWidth, innerHeight);
  }
  get height(): number {
    return innerHeight * this.ratio;
  }

  /** Feed real frame times. Returns true when the resolution changed. */
  adapt(dt: number): boolean {
    if (dt > 0.25) return false;
    this.slow = dt > 0.024 ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
    this.fast = dt < 0.0125 ? this.fast + dt : 0;
    const top = Math.min(devicePixelRatio, 1.5);
    if (this.slow > 1.5 && this.ratio > 0.55) this.ratio = Math.max(0.55, this.ratio * 0.82);
    else if (this.fast > 20 && this.ratio < top) this.ratio = Math.min(top, this.ratio * 1.15);
    else return false;
    this.slow = this.fast = 0;
    this.resize();
    return true;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.pass.scene = scene;
    this.pass.camera = camera;
    this.composer.render();
  }
}
