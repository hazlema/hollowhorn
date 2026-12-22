import * as THREE from 'three';

export interface Theme {
  fog: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  moon: { color: number; power: number; dir: [number, number, number] } | null;
  torch: number;
  torchPower: number;
  rim: number;
  sky: { tint: number; power: number } | null;
  flame: [number, number];
  /** Floating motes: colour and how many. */
  motes: { color: number; rate: number; rise: number };
  wallTint: number;
  floorTint: number;
  gate: number;
  exposure: number;
  roughFloor: number;
}

export const THEMES: Record<1 | 2 | 3, Theme> = {
  1: {
    fog: 0x141d31, fogDensity: 0.034,
    hemiSky: 0x6f8fd0, hemiGround: 0x1d2418, hemi: 1.0,
    moon: { color: 0xa9c4ff, power: 2.3, dir: [0.52, 0.95, 0.36] },
    torch: 0xff9a46, torchPower: 2.6, rim: 0x33476f,
    sky: { tint: 0xffffff, power: 1.1 },
    flame: [0xffd27a, 0xff6a1f],
    motes: { color: 0xc9e26a, rate: 7, rise: 0.12 },
    wallTint: 0xffffff, floorTint: 0xd8dde6, gate: 0x9fd0ff, exposure: 1.12, roughFloor: 0.62,
  },
  2: {
    fog: 0x15110c, fogDensity: 0.042,
    hemiSky: 0x9a8a6a, hemiGround: 0x2a2118, hemi: 0.62,
    moon: null,
    torch: 0xffa24d, torchPower: 2.2, rim: 0x3a3324,
    sky: null,
    flame: [0xffdc8c, 0xff7a24],
    motes: { color: 0xd8c39a, rate: 9, rise: 0.05 },
    wallTint: 0xa89d8c, floorTint: 0xa89c8a, gate: 0xffd48a, exposure: 1.08, roughFloor: 0.8,
  },
  3: {
    fog: 0x1c0806, fogDensity: 0.036,
    hemiSky: 0x8f6a72, hemiGround: 0x3a1a16, hemi: 1.0,
    moon: { color: 0xff7a4c, power: 1.5, dir: [-0.42, 0.9, 0.55] },
    torch: 0xff9248, torchPower: 2.7, rim: 0x5a2a20,
    sky: { tint: 0xff4a24, power: 0.8 },
    flame: [0xffc25a, 0xff3f12],
    motes: { color: 0xff7a2a, rate: 26, rise: 0.75 },
    wallTint: 0xb9c0c2, floorTint: 0xc4c8c8, gate: 0xfff0c4, exposure: 1.22, roughFloor: 0.6,
  },
};

export const color = (hex: number): THREE.Color => new THREE.Color(hex);
