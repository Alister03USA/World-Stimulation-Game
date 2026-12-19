// Bake authored continuous-skin meshes once, so players do not wait for sculpting at startup.
import { MeshoptSimplifier } from 'meshoptimizer';
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({ stdin: { contents: "export * from './appearance.js'; export * from './hands.js';", resolveDir: path.join(root, 'jurassic') }, bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022',
  plugins: [{ name: 'abyssal-math', setup(b) { b.onLoad({ filter: /[\\/]src[\\/]math\.js$/ }, ({ path: p }) => ({ contents: readFileSync(p, 'utf8') + '\nexport { Mesh, icosphere, surfaceNets, sampler3, rnd, rr, rseed, vnoise, fbm, clamp, mix, sstep };', loader: 'js' })); } }] });
const sculpt = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
await MeshoptSimplifier.ready;
function hand(closed) {
  const {vertices,indices} = sculpt.sculptHand(closed);
  // Preserve high-curvature joints, nail margins and creases during simplification.
  const attrs = new Float32Array(vertices.length/16*5);
  for (let i=0,j=0; i<vertices.length; i+=16,j+=5) {
    attrs.set(vertices.subarray(i+3,i+6),j);
    attrs.set(vertices.subarray(i+10,i+12),j+3);
  }
  const [tri] = MeshoptSimplifier.simplifyWithAttributes(indices,vertices,16,attrs,5,[.006,.006,.006,.005,.003],null,10000*3,.01);
  const [remap,count] = MeshoptSimplifier.compactMesh(tri);
  const packed = new Float32Array(count*16);
  remap.forEach((to,i) => { if (to < count) packed.set(vertices.subarray(i*16,i*16+16),to*16); });
  return {vertices:packed, indices:tri.slice()};
}
for (const [name, make] of [['allosaurus', () => sculpt.makeAllosaurus()], ['ceratosaurus', () => sculpt.makeAllosaurus(true)], ['diplodocus', sculpt.makeDiplodocus], ['cryptoclidus', sculpt.makeCryptoclidus], ['hand-open', () => hand(false)], ['hand-grip', () => hand(true)]]) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
  const { vertices, indices } = make(), header = Buffer.alloc(16); header.write('JUR2'); header.writeUInt32LE(vertices.length / 16, 4); header.writeUInt32LE(indices.length, 8); header.writeUInt32LE(64, 12);
  writeFileSync(path.join(root, 'assets', name + '.bin'), Buffer.concat([header, Buffer.from(vertices.buffer), Buffer.from(indices.buffer)]));
  console.log(`${name}: ${vertices.length / 16} vertices, ${indices.length / 3} triangles`);
}
