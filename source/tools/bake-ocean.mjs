import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({ entryPoints: [path.join(root, 'jurassic/ocean-assets.js')], bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022', plugins: [{ name: 'math', setup(b) { b.onLoad({ filter: /[\\/]src[\\/]math\.js$/ }, ({ path: p }) => ({ contents: readFileSync(p, 'utf8') + '\nexport { Mesh, icosphere };', loader: 'js' })); } }] });
const ocean = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
for (const [name, mesh] of [['ophthalmosaurus', ocean.makeMarineReptile()], ['liopleurodon', ocean.makeMarineReptile(true)], ...['fish', 'ammonite', 'belemnite'].map(name => [name, ocean.makeSmallMarine(name)])]) {
  const { vertices, indices } = mesh, header = Buffer.alloc(16); header.write('JUR2'); header.writeUInt32LE(vertices.length / 16, 4); header.writeUInt32LE(indices.length, 8); header.writeUInt32LE(64, 12);
  writeFileSync(path.join(root, 'assets', name + '.bin'), Buffer.concat([header, Buffer.from(vertices.buffer), Buffer.from(indices.buffer)]));
  console.log(`${name}: ${vertices.length / 16} vertices, ${indices.length / 3} triangles`);
}
