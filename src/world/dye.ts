import * as THREE from 'three';
import { type CloakId, cloak } from '../maze/loot';

/** Is this one of the greens and teals that cloth is painted in? Skin, leather and iron are not. */
const cloth = (r: number, g: number, b: number): boolean => g > r * 1.6 && b > r * 1.1 && b > g * 0.42 && Math.max(g, b) - r > 22;

/** A copy of part of a picture with its green cloth dyed another colour. Folds and shading stay. */
export function dye(img: CanvasImageSource, x: number, y: number, w: number, h: number, hex: number, size = w): { all: HTMLCanvasElement; only: HTMLCanvasElement } {
  const make = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = Math.round((size * h) / w);
    return [c, c.getContext('2d', { willReadFrequently: true })!];
  };
  const [all, g] = make();
  g.drawImage(img, x, y, w, h, 0, 0, all.width, all.height);
  const d = g.getImageData(0, 0, all.width, all.height);
  const [only, o] = make();
  const m = o.createImageData(only.width, only.height);
  const to = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  for (let i = 0; i < d.data.length; i += 4) {
    const [r, gr, b] = [d.data[i], d.data[i + 1], d.data[i + 2]];
    m.data[i + 3] = 255;
    if (!cloth(r, gr, b)) continue;
    const shade = Math.max(gr, b) / 140;
    for (let k = 0; k < 3; k++) {
      d.data[i + k] = Math.min(255, to[k] * shade);
      m.data[i + k] = 255 * Math.min(1, shade);
    }
  }
  g.putImageData(d, 0, 0);
  o.putImageData(m, 0, 0);
  return { all, only };
}

const vat = new Map<CloakId, { map: THREE.Texture; mask: THREE.Texture }>();

/** Dress the hero. The first cloak is the one the model comes in. */
export function wear(mat: THREE.MeshStandardMaterial, plain: THREE.Texture, id: CloakId): void {
  const c = cloak(id);
  if (c.id === 'moss') mat.map = plain;
  else {
    let t = vat.get(c.id);
    if (!t) {
      const img = plain.image as HTMLImageElement;
      const { all, only } = dye(img, 0, 0, img.width, img.height, c.hex);
      const tex = (canvas: HTMLCanvasElement): THREE.Texture => {
        const n = new THREE.CanvasTexture(canvas, undefined, plain.wrapS, plain.wrapT, plain.magFilter, plain.minFilter);
        n.flipY = plain.flipY;
        n.colorSpace = plain.colorSpace;
        n.anisotropy = plain.anisotropy;
        n.channel = plain.channel;
        return n;
      };
      vat.set(c.id, (t = { map: tex(all), mask: tex(only) }));
    }
    mat.map = t.map;
  }
  mat.emissiveMap = c.glow ? vat.get(c.id)!.mask : null;
  mat.emissive.setHex(c.glow ? c.hex : 0).multiplyScalar(c.glow);
  mat.needsUpdate = true;
}
