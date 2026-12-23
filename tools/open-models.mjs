// claude.ai reviews every file of an artifact before strangers may open it, and it cannot look inside a .glb.
// This unpacks each .glb in a built folder: its picture as a PNG beside it, its shapes and moves as lists of numbers.
// The result is glTF, except that "numbers" stands in for the binary buffer. src/core/assets.ts puts it back together.
// Usage: node tools/open-models.mjs <built folder>/models
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
if (dir.startsWith(path.resolve(import.meta.dirname, '../public'))) throw new Error('Give it a built folder, not the originals');

const PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** Bytes per number, and how to read one. Six digits is finer than anyone can see, and halves the length. */
const KINDS = {
  5121: [1, (d, o) => d.readUInt8(o)],
  5122: [2, (d, o) => d.readInt16LE(o)],
  5123: [2, (d, o) => d.readUInt16LE(o)],
  5126: [4, (d, o) => Number(d.readFloatLE(o).toPrecision(6))],
};

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
  const glb = fs.readFileSync(path.join(dir, file));
  if (glb.toString('latin1', 0, 4) !== 'glTF') throw new Error(`Not a model: ${file}`);
  // 12 bytes of header, then two chunks. Each starts with its length and its kind.
  const split = 20 + glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.toString('utf8', 20, split));
  const data = glb.subarray(split + 8, split + 8 + glb.readUInt32LE(split));
  const views = gltf.bufferViews;

  for (const image of gltf.images ?? []) {
    const { byteOffset = 0, byteLength } = views[image.bufferView];
    if (image.mimeType !== 'image/png') throw new Error(`Expected a PNG: ${file}`);
    image.uri = `${image.name}.png`;
    fs.writeFileSync(path.join(dir, image.uri), data.subarray(byteOffset, byteOffset + byteLength));
    delete image.bufferView;
  }

  let end = 0;
  gltf.bufferViews = [];
  gltf.numbers = gltf.accessors.map((a) => {
    const view = views[a.bufferView];
    const [size, read] = KINDS[a.componentType];
    const width = PARTS[a.type];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const step = view.byteStride ?? width * size;
    const list = [];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) list.push(read(data, start + i * step + k * size));
    // Side by side from here on, each list starting on a multiple of four.
    a.bufferView = gltf.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: list.length * size }) - 1;
    delete a.byteOffset;
    end = Math.ceil((end + list.length * size) / 4) * 4;
    return list;
  });
  gltf.buffers = [{ byteLength: end }];

  fs.writeFileSync(path.join(dir, file.replace(/\.glb$/, '.json')), JSON.stringify(gltf));
  fs.rmSync(path.join(dir, file));
}
