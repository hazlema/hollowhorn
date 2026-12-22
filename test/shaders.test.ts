import { LuminosityHighPassShader } from 'three/addons/shaders/LuminosityHighPassShader.js';
import { describe, expect, it } from 'vitest';
import { skipBroken } from '../src/render/post';

/**
 * In a shader, pow() of a negative number is not a number. Some graphics cards then paint the pixel at full
 * brightness, and bloom spreads that over the whole screen. The base can go negative where you least expect it:
 * antialiasing samples a little outside a shape, so "1.0 - uv.y" dips below zero along its rim.
 */
const sources = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });

const bases = (src: string): { line: number; base: string }[] => {
  const out: { line: number; base: string }[] = [];
  for (const m of src.matchAll(/(?<![.\w])pow\(/g)) {
    const from = m.index + m[0].length;
    let depth = 0;
    let i = from;
    for (; depth > 0 || src[i] !== ','; i++) depth += src[i] === '(' ? 1 : src[i] === ')' ? -1 : 0;
    out.push({ line: src.slice(0, from).split('\n').length, base: src.slice(from, i).trim() });
  }
  return out;
};

describe('shaders', () => {
  it('finds the base of a power, brackets and all', () => {
    expect(bases('a = pow(max(0.0, 1.0 - r), 1.6);\nb = 2.0 * pow(1.0 - vUv.y, 5.0);')).toEqual([{ line: 1, base: 'max(0.0, 1.0 - r)' }, { line: 2, base: '1.0 - vUv.y' }]);
  });

  it('never raise a number to a power that could be negative', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const risky = Object.entries(sources).flatMap(([f, src]) => bases(src).filter((b) => !/^(max\(0\.0, .*\)|abs\(.*\))$/.test(b.base)).map((b) => `${f}:${b.line} pow(${b.base}, …)`));
    expect(risky).toEqual([]);
  });

  it('keep broken pixels out of the bloom, also after an update of three.js', () => {
    expect(skipBroken(LuminosityHighPassShader.fragmentShader)).toContain('isnan( texel )');
  });
});
