import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({ stdin: { contents: "export * from './jurassic/skeleton.js'; export * from './jurassic/simulation.js'; export * from './jurassic/world.js'; export * from './jurassic/renderer.js'; export * from './jurassic/assets.js'; export * from './jurassic/terrain.js'; export * from './jurassic/wildlife.js'; export * from './jurassic/spatial.js'; export * from './jurassic/habitat.js'; export * from './jurassic/landscape.js'; export * from './jurassic/camping.js'; export * from './jurassic/adventure-world.js'; export * from './jurassic/weather.js'; export * from './jurassic/ocean.js';", resolveDir: root }, write: false, bundle: true, format: 'cjs', platform: 'node', target: 'es2022', loader: { '.bin': 'binary', '.jpg': 'dataurl', '.png': 'dataurl' }, define: { __DEV__: 'false' },
  plugins: [{ name: 'abyssal-math', setup(b) { b.onLoad({ filter: /[\\/]src[\\/]math\.js$/ }, ({ path: p }) => ({ contents: readFileSync(p, 'utf8') + '\nexport { Mesh, icosphere, surfaceNets, sampler3, rnd, rr, rseed, vnoise, fbm, clamp, mix, sstep };', loader: 'js' })); } }] });
const module = { exports: {} }; new Function('module', 'exports', bundle.outputFiles[0].text)(module, module.exports);
const { newGame, movePlayer, updateSurvival, updateCreatures, interact, eat, inspect, ground, makeCreatures, makeWorld, saveGame, loadGame, SAVE_KEY, DAY_SECONDS, CACHE, SPRING, SPECIES, FLORA, writeLightMatrix, detailedAnimals, unpackMesh, writeTransform } = module.exports;
const { LIMIT, MAP_SPAN, WATER_SOURCES, CACHES, LANDMARKS, REGIONS, regionAt, coastHeight, nearestWater, indexColliders, nearby, groundCreature, gaitStep } = module.exports;
let cachedWorld; const testWorld = () => cachedWorld ||= makeWorld();
test('revised animal anatomy is finite, rigged and assigned the embedded skin material', () => {
  const meshes = detailedAnimals();
  for (const [species, key] of [[1, 'allo'], [2, 'crypto'], [4, 'diplo'], [5, 'cerato']]) {
    const { vertices, indices } = meshes[key], joints = new Set();
    assert.equal(SPECIES[species].material, 3);
    for (let i = 0; i < vertices.length; i += 16) {
      for (let k = 0; k < 16; k++) assert.ok(Number.isFinite(vertices[i + k]), `${key} attribute ${i + k}`);
      assert.ok(vertices[i + 15] >= 0 && vertices[i + 15] <= 1); joints.add(vertices[i + 9]);
      if (vertices[i + 10] === -99 && vertices[i + 2] < (key === 'diplo' ? -9 : -2)) assert.ok(vertices[i + 9] >= 15, `${key} detached facial feature`);
    }
    assert.ok(joints.has(15)); if (key !== 'diplo') assert.ok(joints.has(16));
    for (const index of indices) assert.ok(index < vertices.length / 16);
    if (key === 'crypto') for (const joint of [6, 7, 8, 9]) assert.ok(joints.has(joint), 'four independently rigged flippers');
    else for (const joint of [10, 12, 14]) assert.ok(joints.has(joint));
  }
});
test('bundled internet skin matches its recorded CC0 source checksum', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'assets/appearance-sources.json'), 'utf8'));
  assert.equal(manifest.texture.license, 'CC0-1.0');
  assert.equal(createHash('sha256').update(readFileSync(path.join(root, 'assets/reptile-skin.png'))).digest('hex'), manifest.texture.sha256);
  assert.equal(module.exports.animalTextures.length, 4); assert.match(module.exports.animalTextures[3][0], /^data:image\/png;base64,/);
});
const tick = (game, input, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) movePlayer(game, input, 1 / 60, []); };

test('walking stays above terrain and jumping returns to the ground', () => {
  const g = newGame(), y = g.player.y; tick(g, { jump: true }, .12); assert.ok(g.player.y > y + .3);
  tick(g, {}, 3); assert.ok(Math.abs(g.player.y - ground(g.player.x, g.player.z) - 1.7) < .001);
  tick(g, { forward: true }, 8); assert.ok(g.player.y >= ground(g.player.x, g.player.z) + 1.69);
});
test('crossing the shoreline transitions to swimming and allows diving and surfacing', () => {
  const g = newGame(); g.player.x = 75; g.player.z = 30; g.player.y = ground(75, 30) + 1.7; g.player.yaw = Math.PI / 2;
  tick(g, { forward: true }, 25); assert.ok(ground(g.player.x, g.player.z) < -.9); assert.ok(g.player.y < 1);
  tick(g, { dive: true }, 3); assert.ok(g.player.y < -3);
  tick(g, { jump: true }, 4); assert.ok(g.player.y > 0);
});
test('oxygen only drains underwater; fresh water and supplies restore resources', () => {
  const g = newGame(); g.player.y = -2; updateSurvival(g, 10); assert.equal(g.oxygen, 73); g.player.y = 3; updateSurvival(g, 1); assert.equal(g.oxygen, 97);
  Object.assign(g.player, { ...SPRING, y: ground(SPRING.x, SPRING.z) + 1.7 }); interact(g); assert.equal(g.thirst, 100); assert.equal(g.drank, true);
  Object.assign(g.player, { ...CACHE, y: ground(CACHE.x, CACHE.z) + 1.7 }); interact(g); assert.equal(g.rations, 4); interact(g); assert.equal(g.rations, 4);
  g.hunger = 40; eat(g); assert.equal(g.hunger, 78); assert.equal(g.rations, 3);
});
test('an ocean visit cannot refill thirst, and a depleted cache has a cooldown', () => {
  const g = newGame(); g.player.x = 150; g.player.z = 30; g.player.y = .5; const thirst = g.thirst; interact(g); assert.equal(g.thirst, thirst);
  Object.assign(g.player, { ...CACHE, y: ground(CACHE.x, CACHE.z) + 1.7 }); interact(g); g.elapsed = 301; interact(g); assert.equal(g.rations, 6);
});
test('land predators attack nearby players but do not chase them into the sea', () => {
  const g = newGame(), animals = makeCreatures(), c = animals.find(c => c.species === 1);
  g.player.x = c.x + 2; g.player.z = c.z; g.player.y = ground(c.x, c.z) + 1.7;
  c.yaw = Math.PI / 2;
  updateCreatures(g, animals, .016); assert.equal(g.health, 100);
  for (let i = 0; i < 40; i++) updateCreatures(g, animals, 1 / 60);
  assert.ok(g.health < 100); const h = g.health;
  updateCreatures(g, animals, .016); assert.equal(g.health, h); // attack cooldown
  g.player.y = -.5; updateCreatures(g, animals, .016); assert.ok(!['Approaching', 'Attacking'].includes(c.state));
});
test('observation requires facing wildlife and cannot cross the air/water boundary', () => {
  const g = newGame(), animal = { x: g.player.x, z: g.player.z - 10, y: g.player.y - 2, species: 0 };
  g.player.yaw = 0; g.player.pitch = 0; assert.equal(inspect(g, [animal]), animal);
  g.player.yaw = Math.PI; assert.equal(inspect(g, [animal]), null);
  g.player.yaw = 0; animal.species = 2; animal.y = -4; assert.equal(inspect(g, [animal]), null);
});
test('death and the full-day objective lead to distinct outcomes', () => {
  const g = newGame(); g.health = 1; g.oxygen = 0; g.player.y = -3; updateSurvival(g, 1); assert.equal(g.dead, true);
  const win = newGame(); win.elapsed = DAY_SECONDS; updateSurvival(win, .01); assert.equal(win.won, false);
  win.discovered = SPECIES.map((_, i) => i); win.drank = win.supplied = true; updateSurvival(win, .01); assert.equal(win.won, true);
});
test('saves round-trip and malformed or finished saves are ignored', () => {
  const memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  const g = newGame(); g.discovered = [0, 2]; g.elapsed = 120; assert.equal(saveGame(g, storage), true); assert.equal(loadGame(storage).elapsed, 120);
  memory.set(SAVE_KEY, '{broken'); assert.equal(loadGame(storage), null);
  g.player.x = 1e9; saveGame(g, storage); assert.equal(loadGame(storage), null);
  g.player.x = 10; g.dead = true; saveGame(g, storage); assert.equal(loadGame(storage), null);
  const denied = { getItem() { throw new Error('Storage blocked'); }, setItem() { throw new Error('Storage blocked'); } };
  assert.equal(loadGame(denied), null); assert.equal(saveGame(newGame(), denied), false);
});

test('release excludes development fixtures and preserves the upstream license and demo', () => {
  const html = readFileSync(path.join(root, '..', 'index.html'), 'utf8');
  assert.ok(!html.includes('jurassicDev')); assert.ok(!html.includes('dev-tools'));
  assert.ok(html.includes('Copyright (c) 2026 Maksymilian Dendura'));
  assert.ok(html.includes('Permission is hereby granted, free of charge'));
  assert.ok(readFileSync(path.join(root, '..', 'abyssal.html'), 'utf8').includes('Abyssal Garden'));
});
test('the procedural world builds finite indexed geometry and the original plus optional species', () => {
  const w = testWorld(); assert.ok(w.objects.length > 900); assert.ok(w.colliders.length > 100);
  for (const [name, mesh] of Object.entries(w.meshes)) { assert.ok(mesh.vertices.every(Number.isFinite), name); assert.ok(mesh.indices.every(i => i < mesh.vertices.length / 16), name); }
  assert.deepEqual([...new Set(makeCreatures().map(c => c.species))], [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const name of ['tree', 'ginkgo', 'cycad', 'treefern', 'fern', 'horsetail']) assert.ok(w.objects.some(o => o.mesh === name), name);
});

test('expanded Jurassic catalog uses distinct models and roles', () => {
  assert.equal(SPECIES.length, 8); assert.equal(FLORA.length, 6);
  assert.equal(new Set(SPECIES.map(s => s.mesh)).size, 8);
  assert.equal(SPECIES[3].name, 'Brachiosaurus'); assert.equal(SPECIES[4].name, 'Diplodocus'); assert.equal(SPECIES[5].name, 'Ceratosaurus');
  const animals = makeCreatures();
  for (const c of animals) { assert.equal(c.role, SPECIES[c.species].role); assert.equal(c.material, SPECIES[c.species].material); }
});

test('detailed meshes retain UVs, deformation weights, and smooth finite normals', () => {
  const models = detailedAnimals();
  for (const [name, m] of Object.entries(models)) {
    assert.ok(m.indices.length > 12000, name); assert.equal(m.vertices.length % 16, 0);
    for (let i = 0; i < m.vertices.length; i += 16) {
      assert.ok(m.vertices.subarray(i, i + 16).every(Number.isFinite), name);
      assert.ok(m.vertices[i + 15] >= 0 && m.vertices[i + 15] <= 1, name);
    }
  }
  assert.ok(models.stego.vertices.some((v, i) => i % 16 === 15 && v > .5));
  assert.throws(() => unpackMesh(new Uint8Array(16)), /Unsupported/);
});

test('new predator uses the same attack cooldown and water escape rules', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 5);
  g.player.x = c.x + 2; g.player.z = c.z; g.player.y = ground(c.x, c.z) + 1.7;
  c.yaw = Math.PI / 2;
  updateCreatures(g, [c], .016); assert.equal(g.health, 100);
  for (let i = 0; i < 40; i++) updateCreatures(g, [c], 1 / 60);
  assert.equal(g.health, 87);
  updateCreatures(g, [c], .016); assert.equal(g.health, 87);
  g.player.y = -.5; updateCreatures(g, [c], .016); assert.ok(!['Approaching', 'Attacking'].includes(c.state));
});

test('existing three-species saves keep observations while the expanded goal requires six', () => {
  const g = newGame(), memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  g.discovered = [0, 1, 2]; g.elapsed = DAY_SECONDS; g.drank = g.supplied = true;
  saveGame(g, storage); const restored = loadGame(storage); assert.deepEqual(restored.discovered, [0, 1, 2]);
  updateSurvival(restored, .01); assert.equal(restored.won, false);
  restored.discovered.push(3, 4, 5); updateSurvival(restored, .01); assert.equal(restored.won, true);
});

test('shadow projection stays finite and centers its tracked region', () => {
  const out = new Float32Array(64), light = [.4, .8, -.4], l = Math.hypot(...light); writeLightMatrix(out, 44, 20, 10, -30, light.map(v => v / l));
  assert.ok(out.every(Number.isFinite));
  const m = out.subarray(44), p = [20, 10, -30];
  assert.ok(Math.abs(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) < .00001);
  assert.ok(Math.abs(m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) < .00001);
  assert.ok(Math.abs(m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] - .5) < .00001);
});

const wildlifeTick = (g, animals, seconds, colliders = []) => { for (let t = 0; t < seconds; t += 1 / 60) { g.clock += 1 / 60; g.elapsed += 1 / 60; updateCreatures(g, animals, 1 / 60, colliders); } };
const placePlayer = (g, x, z) => Object.assign(g.player, { x, z, y: ground(x, z) + 1.7 });

test('predators notice a nearby player, accelerate gradually and keep gait phase continuous', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 1); placePlayer(g, c.x, c.z - 8); c.yaw = 0;
  const phase = c.gait; updateCreatures(g, [c], 1 / 60); assert.equal(c.state, 'Chasing'); assert.ok(c.speed > 0 && c.speed < .1); assert.ok(c.gait >= phase);
  wildlifeTick(g, [c], .5); assert.ok(c.speed > .3 && c.speed < 1.3); const gait = c.gait;
  placePlayer(g, c.x, c.z - 14); updateCreatures(g, [c], 1 / 60); assert.ok(c.gait >= gait && c.gait - gait < .3);
});

test('distant players behind a predator or behind an obstacle are not automatically detected', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 1); c.yaw = 0; placePlayer(g, c.x, c.z + 15);
  updateCreatures(g, [c], .016); assert.equal(c.memory, 0); assert.equal(c.state, 'Patrolling');
  placePlayer(g, c.x, c.z - 15); const blocker = { x: c.x, z: c.z - 7, radius: 1.5 };
  updateCreatures(g, [c], .016, [blocker]); assert.equal(c.memory, 0);
  updateCreatures(g, [c], .016); assert.ok(c.memory > 0); assert.equal(c.state, 'Stalking');
});

test('predators search the last seen area and eventually abandon a lost player', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 1); c.yaw = 0; placePlayer(g, c.x, c.z - 12);
  updateCreatures(g, [c], .016); assert.ok(c.memory > 0); placePlayer(g, -100, 40);
  wildlifeTick(g, [c], 5.2); assert.equal(c.state, 'Searching');
  wildlifeTick(g, [c], 7); assert.equal(c.state, 'Patrolling'); assert.equal(c.memory, 0);
});

test('an attack has a windup and can be interrupted by escaping into water', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 5); c.yaw = Math.PI / 2; placePlayer(g, c.x + 2, c.z);
  wildlifeTick(g, [c], .25); assert.equal(g.health, 100); assert.equal(c.state, 'Attacking');
  g.player.y = -.5; wildlifeTick(g, [c], .5); assert.equal(g.health, 100); assert.equal(c.attackWindup, 0); assert.equal(c.memory, 0);
});

test('separated herbivores follow their herd, and respond to nearby predators', () => {
  const g = newGame(), herd = makeCreatures().filter(c => c.species === 0); placePlayer(g, 50, 90);
  herd[1].x = herd[0].x - 18; herd[1].z = herd[0].z; herd[1].y = ground(herd[1].x, herd[1].z);
  updateCreatures(g, herd, .016); assert.equal(herd[1].state, 'Following herd');
  const hunter = makeCreatures().find(c => c.species === 1); hunter.x = herd[0].x + 12; hunter.z = herd[0].z; hunter.y = ground(hunter.x, hunter.z);
  updateCreatures(g, [...herd, hunter], .016); assert.equal(herd[0].state, 'Fleeing');
});

test('thirsty herbivores seek freshwater and finish a drinking pause', () => {
  const g = newGame(), c = makeCreatures()[0]; placePlayer(g, -100, 70); c.thirst = .95;
  updateCreatures(g, [c], .016); assert.equal(c.state, 'Seeking water');
  const a = Math.atan2(c.homeZ - SPRING.z, c.homeX - SPRING.x) - .2;
  c.x = SPRING.x + Math.cos(a) * 6.8; c.z = SPRING.z + Math.sin(a) * 6.8; c.y = ground(c.x, c.z); c.speed = 0;
  wildlifeTick(g, [c], 7.5); assert.ok(c.thirst < .15); assert.equal(c.drinkTime, 0);
});

test('terrain alignment and foot corrections stay bounded and reach the instance transform', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 3); placePlayer(g, c.x + 10, c.z);
  wildlifeTick(g, [c], 2); assert.ok(Math.abs(c.pitch) > .001 || Math.abs(c.roll) > .001);
  assert.ok(Math.abs(c.pitch) <= .27 && Math.abs(c.roll) <= .22); assert.ok(c.feet.every(v => Number.isFinite(v) && Math.abs(v) <= .7));
  const data = new Float32Array(36); writeTransform(data, 0, c); assert.ok(data.every(Number.isFinite));
  assert.ok(Math.abs(data[1]) > .001 || Math.abs(data[9]) > .001); assert.ok(Math.abs(data[24] - c.feet[0]) < .00001);
});

test('obstacle steering and bounded habitats remain stable over a long simulated encounter', () => {
  const g = newGame(), c = makeCreatures()[0]; placePlayer(g, 50, 100); c.timer = 18; c.yaw = 0; c.targetX = c.x; c.targetZ = c.z - 20;
  const obstacle = { x: c.x, z: c.z - 4, radius: 1.2 }; wildlifeTick(g, [c], 25, [obstacle]);
  assert.ok(Math.hypot(c.x - obstacle.x, c.z - obstacle.z) >= obstacle.radius + c.bodyRadius - .02);
  assert.ok(ground(c.x, c.z) > 2); assert.ok([c.x, c.y, c.z, c.gait, c.speed].every(Number.isFinite));
});

test('Stegosaurus head and tail weights match the common forward direction', () => {
  const { vertices: v } = detailedAnimals().stego; let heads = 0, tails = 0;
  for (let i = 0; i < v.length; i += 16) {
    if (v[i + 9] === 15 && v[i + 15] > .5) { assert.ok(v[i + 2] < 0); heads++; }
    if (v[i + 9] === 14 && v[i + 15] > .5) { assert.ok(v[i + 2] > 0); tails++; }
  }
  assert.ok(heads > 10 && tails > 10);
});

test('walking accelerates, releases smoothly and transitions into a sprint without an instant speed jump', () => {
  const g = newGame(); movePlayer(g, { forward: 1 }, 1 / 60, []); assert.ok(Math.hypot(g.player.vx, g.player.vz) < .6);
  tick(g, { forward: 1 }, 1); const walk = Math.hypot(g.player.vx, g.player.vz); assert.ok(walk > 2 && walk <= 3.21);
  movePlayer(g, { forward: 1, sprint: true }, 1 / 60, []); const run = Math.hypot(g.player.vx, g.player.vz); assert.ok(run > walk && run - walk < .6);
  tick(g, {}, .7); assert.ok(Math.hypot(g.player.vx, g.player.vz) < .03);
});

test('player collision slides past a trunk without penetrating or producing invalid velocity', () => {
  const g = newGame(), p = g.player; p.yaw = 0; const trunk = { x: p.x + .4, z: p.z - 2, radius: .8 };
  for (let i = 0; i < 180; i++) { movePlayer(g, { forward: 1 }, 1 / 60, [trunk]); assert.ok(Math.hypot(p.x - trunk.x, p.z - trunk.z) >= 1.149); }
  assert.ok([p.x, p.y, p.z, p.vx, p.vz].every(Number.isFinite)); assert.ok(p.z < trunk.z);
});

test('swimming keeps its state across the surface band and recovers onto shallow land', () => {
  const g = newGame(), p = g.player; p.x = 120; p.z = 30; p.y = 1.25; p.swimming = true;
  movePlayer(g, {}, .016, []); assert.equal(p.swimming, true);
  p.x = 56; p.z = 32; p.y = ground(56, 32) + 1.7; movePlayer(g, {}, .016, []); assert.equal(p.swimming, false); assert.ok(p.grounded);
});

test('the expanded region has separate wetlands, uplands and lagoon while retaining the starting terrain', () => {
  assert.equal(LIMIT, 600); assert.equal(MAP_SPAN, 1280); assert.equal(REGIONS.length, 5);
  for (const [x, z] of [[56, 32], [42, 16], [-27, -22], [132, 25], [-100.3, 40.7]]) {
    const x0 = Math.floor(x / 2) * 2, z0 = Math.floor(z / 2) * 2, u = (x - x0) / 2, v = (z - z0) / 2;
    const a = Math.fround(coastHeight(x0, z0)), b = Math.fround(coastHeight(x0 + 2, z0)), c = Math.fround(coastHeight(x0, z0 + 2)), d = Math.fround(coastHeight(x0 + 2, z0 + 2));
    const legacy = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    assert.ok(Math.abs(ground(x, z) - legacy) < .00001);
  }
  assert.ok(ground(-350, -260) > 35); assert.ok(ground(-170, 280) < 7); assert.ok(ground(330, 210) < -4);
  for (const p of REGIONS.slice(1)) assert.equal(regionAt(p.x, p.z, ground(p.x, p.z)), p.name);
});

test('terrain tiles join at the same heights and carry local positions for culling', () => {
  const w = testWorld(), tiles = w.objects.filter(o => o.mesh.startsWith('terrain_')); assert.equal(tiles.length, 400);
  const a = tiles.find(o => o.mesh === 'terrain_320_320'), b = tiles.find(o => o.mesh === 'terrain_352_320'), va = w.meshes[a.mesh].vertices, vb = w.meshes[b.mesh].vertices;
  for (let row = 0; row <= 32; row++) {
    const ia = (row * 33 + 32) * 16, ib = row * 33 * 16;
    assert.ok(Math.abs(va[ia + 1] + a.y - vb[ib + 1] - b.y) < .00001);
    assert.ok(Math.abs(va[ia] + a.x - vb[ib] - b.x) < .00001);
  }
});

test('all regional springs and caches work with separate persistent provision cooldowns', () => {
  const g = newGame(); assert.equal(WATER_SOURCES.length, 4); assert.equal(CACHES.length, 4); assert.equal(LANDMARKS.length, 6);
  for (const source of WATER_SOURCES) { placePlayer(g, source.x, source.z); g.thirst = 10; interact(g); assert.equal(g.thirst, 100); }
  for (const cache of CACHES) { placePlayer(g, cache.x, cache.z); const r = g.rations; interact(g); assert.equal(g.rations, r + 2); interact(g); assert.equal(g.rations, r + 2); }
  const memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) }; saveGame(g, storage); const restored = loadGame(storage);
  assert.ok(restored); const r = restored.rations; interact(restored); assert.equal(restored.rations, r);
});

test('regional wildlife keeps separate herds and valid land or sea homes', () => {
  const animals = makeCreatures(); assert.ok(animals.length >= 30); assert.ok(new Set(animals.map(c => c.herd)).size > 10);
  for (const c of animals) assert.ok(SPECIES[c.species].role === 'marine' ? ground(c.x, c.z) < -4 : ground(c.x, c.z) > .35, `${c.herd}: ${ground(c.x, c.z)}`);
  assert.equal(nearestWater(-350, -220).id, 'upland'); assert.equal(nearestWater(-170, 250).id, 'marsh');
});

test('spatial queries include large colliders across cell boundaries and omit distant cells', () => {
  const colliders = indexColliders([{ x: 23, z: 0, radius: 5 }, { x: 400, z: 400, radius: 2 }]);
  assert.equal(nearby(colliders, 28, 0, 1).length, 1); assert.equal(nearby(colliders, -300, -300, 2).length, 0);
});

test('an animal overlapping an obstacle can recover instead of remaining permanently pinned', () => {
  const g = newGame(), c = makeCreatures()[0]; placePlayer(g, 50, 100); c.timer = 19; c.targetX = c.x; c.targetZ = c.z - 14; c.yaw = 0;
  const obstacle = { x: c.x + .4, z: c.z, radius: 1 }; const before = Math.hypot(c.x - obstacle.x, c.z - obstacle.z);
  wildlifeTick(g, [c], 12, [obstacle]); assert.ok(Math.hypot(c.x - obstacle.x, c.z - obstacle.z) > before + 1);
});

test('a stance foot stays near its captured contact during a small turn', () => {
  const c = makeCreatures()[0]; c.speed = .5; c.gaitStrength = 1; c.gait = .5; groundCreature(c, 1); assert.ok(gaitStep(c, 0).stance);
  const anchor = { ...c.anchors[0] }; c.x += .08; c.yaw += .025; groundCreature(c, .1);
  assert.equal(c.anchors[0].x, anchor.x); assert.equal(c.anchors[0].z, anchor.z); assert.ok(c.footDrift.some(v => Math.abs(v) > .01));
  const data = new Float32Array(36); writeTransform(data, 0, c); assert.ok(Math.abs(data[28] - c.footDrift[0]) < .00001);
});

test('legacy player saves and higher upland saves load with safe reset movement', () => {
  const g = newGame(), memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  delete g.player.vx; delete g.player.vz; saveGame(g, storage); let loaded = loadGame(storage); assert.equal(loaded.player.x, g.player.x); assert.equal(loaded.player.vx, 0);
  placePlayer(g, -350, -260); saveGame(g, storage); loaded = loadGame(storage); assert.ok(loaded); assert.equal(loaded.player.z, -260); assert.ok(loaded.player.y >= ground(-350, -260) + 1.7);
});

test('a short rock does not become an invisible column above its actual height', () => {
  const g = newGame(), p = g.player, x = p.x, z = p.z, floor = ground(x, z); p.y = floor + 10; p.grounded = false; p.yaw = 0; p.vz = -3;
  const rock = { x, z: z - .2, radius: .8, bottom: floor - 1, top: floor + 1 };
  movePlayer(g, { forward: 1 }, .1, [rock]); assert.ok(Math.abs(p.x - x) < .001); assert.ok(p.z < z - .25 && p.z > z - .36);
});

test('marine animals steer around rock pinnacles at their swimming depth', () => {
  const g = newGame(), c = makeCreatures().find(c => c.herd === 'lagoon-marine'); placePlayer(g, 56, 32); c.yaw = 0; c.timer = 20; c.targetX = c.x; c.targetZ = c.z - 16;
  const rock = { x: c.x, z: c.z - 5, radius: 1, bottom: -12, top: 2 };
  for (let i = 0; i < 600; i++) { updateCreatures(g, [c], 1 / 60, [rock]); assert.ok(Math.hypot(c.x - rock.x, c.z - rock.z) > rock.radius + c.bodyRadius - .02); }
});

test('forest dressing follows the ground and leaves freshwater and supplies accessible', () => {
  const w = testWorld(), dressing = w.objects.filter(o => ['litter', 'pebbles', 'deadwood', 'stump'].includes(o.mesh));
  for (const mesh of ['litter', 'pebbles', 'deadwood', 'stump']) assert.ok(dressing.some(o => o.mesh === mesh), mesh);
  for (const o of dressing) {
    assert.ok(Math.abs(o.y - ground(o.x, o.z) - .018) < 1e-8);
    assert.ok([o.pitch, o.roll, o.scale].every(Number.isFinite));
    for (const water of WATER_SOURCES) assert.ok(Math.hypot(o.x - water.x, o.z - water.z) >= 3.5);
    for (const cache of CACHES) assert.ok(Math.hypot(o.x - cache.x, o.z - cache.z) >= 2);
  }
  for (const o of dressing.filter(o => o.mesh === 'stump')) {
    const collider = w.colliders.find(c => c.x === o.x && c.z === o.z); assert.ok(collider); assert.ok(collider.top - ground(o.x, o.z) < 2);
  }
});
test('close fern detail keeps the same silhouette and anchored leaf deformation', () => {
  const meshes = testWorld().meshes;
  for (const name of ['fern', 'treefern']) {
    const coarse = meshes[name], fine = meshes[name + '_detail']; assert.ok(fine.indices.length > coarse.indices.length);
    for (let axis = 0; axis < 3; axis++) {
      const extent = mesh => { let lo = Infinity, hi = -Infinity; for (let i = axis; i < mesh.vertices.length; i += 16) { lo = Math.min(lo, mesh.vertices[i]); hi = Math.max(hi, mesh.vertices[i]); } return [lo, hi]; };
      const a = extent(coarse), b = extent(fine); assert.ok(Math.abs(a[0] - b[0]) < .3 && Math.abs(a[1] - b[1]) < .3);
    }
    let roots = 0, tips = 0;
    for (let i = 0; i < fine.vertices.length; i += 16) if (fine.vertices[i + 9] === 30) {
      const weight = fine.vertices[i + 15]; assert.ok(weight >= 0 && weight <= 1); if (weight === 0) roots++; if (weight === 1) tips++;
    }
    assert.ok(roots && tips);
  }
});
test('shared forest habitat respects shoreline and slope and is deterministic', () => {
  const { forestHabitat, detailHash } = module.exports;
  assert.equal(forestHabitat(100, 30, -.5).canopy, 0); assert.equal(forestHabitat(-250, 50, 15, 2).canopy, 0);
  assert.deepEqual(forestHabitat(-205, 290, 3), forestHabitat(-205, 290, 3));
  assert.ok(forestHabitat(-205, 290, 3).moisture > forestHabitat(0, 80, 15).moisture);
  assert.equal(detailHash(-122, 65, 7), detailHash(-122, 65, 7));
  for (let i = 0; i < 100; i++) { const n = detailHash(i, -i, 4); assert.ok(n >= 0 && n < 1); }
});

const camp = module.exports;
const campWorld = () => ({ ...testWorld(), colliders: testWorld().adventure.staticColliders });
function aim(g, point, distance = 2.5) {
  Object.assign(g.player, { x: point.x, z: point.z + distance, y: ground(point.x, point.z + distance) + 1.7, yaw: 0, swimming: false, climb: null });
  g.player.pitch = Math.atan2(point.y - g.player.y, distance);
}
function stocked() { const g = newGame(); Object.assign(g.inventory, { wood: 40, stone: 30, fiber: 40, provisions: 2 }); return g; }
function findSite(g, w, type = 'tent') {
  const origin = g.camp.tent || { x: 54, z: 52 };
  for (let r = 0; r < (type === 'tent' ? 90 : 12); r += 1.5) for (let j = 0; j < 24; j++) {
    const a = j * Math.PI / 12, s = camp.candidateAt(type, origin.x + Math.sin(a) * r, origin.z + Math.cos(a) * r, 0);
    if (!camp.placementCheck(g, w, s)) return s;
  }
  throw Error('No suitable ' + type + ' site');
}
function buildAt(g, w, site) {
  Object.assign(g.player, { x: site.x, z: site.z + 4, y: ground(site.x, site.z + 4) + 1.7, yaw: 0, swimming: false });
  g.placement = { type: site.type, yaw: site.yaw, distance: 4 }; return camp.placeStructure(g, w);
}
function faceCamp(g, type) { const t = camp.campTarget(g, type); aim(g, t, 2); }
test('starter resources are finite, unique, accessible on land, and sufficient for the campsite loop', () => {
  const w = campWorld(), nodes = w.adventure.nodes.filter(n => n.id.startsWith('starter-'));
  assert.equal(nodes.length, 24); assert.equal(new Set(w.adventure.nodes.map(n => n.id)).size, w.adventure.nodes.length);
  for (const n of nodes) { assert.ok(Math.hypot(n.x - 56, n.z - 32) < 40); assert.ok(ground(n.x, n.z) > .8); }
  for (const item of ['wood', 'stone', 'fiber']) assert.ok(nodes.filter(n => n.item === item).reduce((a, n) => a + n.yield, 0) >= 20);
  assert.ok(w.adventure.climbs.length > 5);
});
test('gathering uses the same target as the prompt and cannot repeat, collect remotely or overfill', () => {
  const w = campWorld(), g = newGame(), n = w.adventure.nodes.find(n => n.id === 'starter-0'); aim(g, { ...n, y: n.y + .25 });
  assert.equal(camp.resolveTarget(g, w)?.id, n.id); assert.equal(camp.useTarget(g, w).ok, true); assert.equal(g.inventory.wood, n.yield);
  assert.equal(camp.gather(g, w, n).ok, false); assert.equal(g.inventory.wood, n.yield);
  const other = w.adventure.nodes.find(o => o.item === 'wood' && o.id !== n.id); assert.equal(camp.gather(g, w, other).ok, false);
  g.depleted = []; g.inventory.wood = 39; assert.equal(camp.gather(g, w, n).ok, false); assert.equal(g.depleted.length, 0);
});
test('recipes are atomic, tools cannot be crafted twice, and timber requires the equipped hatchet', () => {
  const w = campWorld(), g = newGame(); assert.equal(camp.craft(g, 'hatchet').ok, false); assert.equal(g.inventory.wood, 0);
  Object.assign(g.inventory, { wood: 4, stone: 3, fiber: 2 }); assert.equal(camp.craft(g, 'hatchet').ok, true); assert.deepEqual([g.inventory.wood, g.inventory.stone, g.inventory.fiber], [2, 1, 1]);
  assert.equal(camp.craft(g, 'hatchet').ok, false); assert.equal(g.inventory.wood, 2);
  const n = w.adventure.nodes.find(n => n.requires); aim(g, { ...n, y: n.y + .25 });
  assert.equal(camp.gather(g, w, n).ok, false); const out = camp.useTool(g, w, []); assert.equal(out.ok, true, out.message); assert.equal(g.inventory.wood, 8);
});
test('construction rejects invalid locations without charging and creates bounded dynamic colliders', () => {
  const w = campWorld(), g = stocked(); const original = { ...g.inventory }, staticCount = w.colliders.length;
  assert.match(camp.placementCheck(g, w, camp.candidateAt('tent', 130, 30)), /water|dry/);
  assert.ok(camp.placementCheck(g, w, camp.candidateAt('tent', CACHE.x, CACHE.z)));
  assert.ok(camp.placementCheck(g, w, camp.candidateAt('chest', 54, 52))); assert.deepEqual(g.inventory, original);
  const site = findSite(g, w), out = buildAt(g, w, site); assert.equal(out.ok, true, out.message); assert.equal(g.inventory.wood, 32); assert.equal(g.inventory.fiber, 32); assert.ok(w.colliders.length > staticCount);
  const blocked = camp.placementCheck(g, w, site); assert.ok(blocked); assert.equal(g.inventory.wood, 32);
  const fire = findSite(g, w, 'fire'); assert.ok(Math.hypot(fire.x - site.x, fire.z - site.z) >= 3); assert.equal(buildAt(g, w, fire).ok, true);
  assert.ok(w.colliders.filter(c => c.owner === 'fire').every(c => c.top - c.bottom < 2));
});
test('storage conserves every item and packing cannot discard stored items or overflow refunds', () => {
  const w = campWorld(), g = stocked(); assert.equal(buildAt(g, w, findSite(g, w)).ok, true); assert.equal(buildAt(g, w, findSite(g, w, 'chest')).ok, true); faceCamp(g, 'chest');
  const wood = g.inventory.wood; assert.equal(camp.campAction(g, w, 'chest', 'deposit', 'wood', 5).ok, true); assert.equal(g.inventory.wood + g.camp.chest.storage.wood, wood);
  assert.equal(camp.campAction(g, w, 'chest', 'pack').ok, false); assert.equal(camp.campAction(g, w, 'chest', 'withdraw', 'wood', 6).ok, false);
  assert.equal(camp.campAction(g, w, 'chest', 'withdraw', 'wood', 5).ok, true); g.inventory.wood = 40; assert.equal(camp.campAction(g, w, 'chest', 'pack').ok, false);
  g.inventory.wood = 20; assert.equal(camp.campAction(g, w, 'chest', 'pack').ok, true); assert.equal(g.inventory.wood, 26); assert.equal(g.camp.chest, undefined);
});
test('fire cooking consumes one provision, follows simulation time and preserves a full output slot', () => {
  const w = campWorld(), g = stocked(); buildAt(g, w, findSite(g, w)); buildAt(g, w, findSite(g, w, 'fire')); faceCamp(g, 'fire');
  const act = action => camp.campAction(g, w, 'fire', action);
  assert.equal(act('cook').ok, false); assert.equal(act('fuel').ok, true); assert.equal(g.camp.fire.fuel, 60); act('light'); assert.equal(act('cook').ok, true); assert.equal(g.inventory.provisions, 1);
  assert.equal(act('cook').ok, false); assert.equal(act('pack').ok, false);
  camp.stepAdventure(g, {}, 4, w); assert.equal(g.camp.fire.cooking, 6); assert.equal(g.camp.fire.fuel, 56);
  camp.stepAdventure(g, {}, 6, w); assert.equal(g.camp.fire.ready, true); assert.equal(g.camp.fire.cooking, 0); assert.equal(g.camp.fire.fuel, 50);
  g.inventory.meals = 10; assert.equal(act('collect').ok, false); assert.equal(g.camp.fire.ready, true); g.inventory.meals = 0; assert.equal(act('collect').ok, true); assert.equal(g.inventory.meals, 1);
  g.hunger = 20; assert.equal(camp.eatMeal(g).ok, true); assert.equal(g.hunger, 75); assert.equal(g.inventory.meals, 0);
});
test('tent rest doubles idle stamina recovery without pausing survival or preventing damage', () => {
  const w = campWorld(), g = stocked(); buildAt(g, w, findSite(g, w)); faceCamp(g, 'tent'); g.stamina = 10;
  assert.equal(camp.campAction(g, w, 'tent', 'rest').ok, true); const hunger = g.hunger;
  camp.stepAdventure(g, {}, .1, w); movePlayer(g, {}, .1, w.colliders); updateSurvival(g, .1); assert.ok(Math.abs(g.stamina - 12) < .001); assert.ok(g.hunger < hunger); assert.ok(g.elapsed > 0);
  camp.stepAdventure(g, { forward: 1 }, .1, w); assert.equal(g.resting, false);
});
test('spear defense costs stamina, interrupts bites, respects cooldown and does not create kills', () => {
  const w = campWorld(), g = newGame(); g.tools.spear = true; g.equipped = 'spear';
  const c = makeCreatures().find(c => c.role === 'hunter'); Object.assign(c, { x: g.player.x, z: g.player.z - 2, y: ground(g.player.x, g.player.z), attackWindup: .5 }); g.player.yaw = 0; g.player.pitch = 0;
  assert.equal(camp.useTool(g, w, [c]).ok, true); assert.equal(g.stamina, 80); assert.equal(c.attackWindup, 0); assert.equal(c.defendUntil, 2); assert.equal(c.resistUntil, 8); assert.equal(c.health, undefined);
  assert.equal(camp.useTool(g, w, [c]).ok, false); g.elapsed = 2; camp.useTool(g, w, [c]); assert.equal(c.defendUntil, 2); assert.equal(g.stamina, 60);
  g.stamina = 19; g.elapsed = 4; assert.equal(camp.useTool(g, w, [c]).ok, false); assert.equal(g.stamina, 19);
});
test('climbing uses a bounded route, forces descent on exhaustion and permits safe perch recovery', () => {
  const w = campWorld(), g = newGame(), tree = w.adventure.climbs[0]; aim(g, { ...tree, y: tree.y + 1.4 }, 1.8);
  assert.equal(camp.resolveTarget(g, w)?.kind, 'climb'); assert.equal(camp.useTarget(g, w).ok, true); g.stamina = 8;
  camp.stepAdventure(g, { forward: 1 }, 1, w); assert.equal(g.stamina, 0); assert.equal(g.player.climb.height, 1.5);
  camp.stepAdventure(g, { forward: 1 }, 1, w); assert.equal(g.player.climb, null); assert.ok(Math.abs(g.player.y - ground(tree.x, tree.z) - 1.7) < .001);
  g.player.climb = { id: tree.id, height: 6, descending: false, entry: { x: tree.x, z: tree.z } }; g.stamina = 10; camp.stepAdventure(g, {}, 1, w); assert.equal(g.stamina, 20); assert.equal(g.campTasks.climbed, true);
  assert.equal(camp.beginPlacement(g, 'tent').ok, false); assert.equal(camp.useTool(g, w, []).ok, false);
});
test('version two saves preserve depleted nodes, storage and cooking; old saves migrate and climbs resume at ground', () => {
  const memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) }, w = campWorld(), g = stocked();
  buildAt(g, w, findSite(g, w)); buildAt(g, w, findSite(g, w, 'fire')); faceCamp(g, 'fire'); camp.campAction(g, w, 'fire', 'fuel'); camp.campAction(g, w, 'fire', 'light'); camp.campAction(g, w, 'fire', 'cook'); camp.stepAdventure(g, {}, 4, w);
  g.depleted = ['starter-0']; saveGame(g, storage); const loaded = loadGame(storage, w); assert.ok(loaded); assert.deepEqual(loaded.depleted, g.depleted); assert.equal(loaded.camp.fire.cooking, 6); assert.equal(loaded.camp.fire.fuel, 56);
  const old = { ...newGame(), version: 1, elapsed: 30, discovered: [1, 2] }; delete old.inventory; delete old.camp; memory.set(SAVE_KEY, JSON.stringify(old)); const migrated = loadGame(storage, w); assert.equal(migrated.elapsed, 30); assert.deepEqual(migrated.discovered, [1, 2]); assert.equal(migrated.inventory.wood, 0);
  const tree = w.adventure.climbs[0]; g.player.climb = { id: tree.id, height: 5, entry: { x: tree.x, z: tree.z } }; saveGame(g, storage); const reset = loadGame(storage, w); assert.ok(reset); assert.equal(reset.player.climb, null); assert.equal(reset.player.x, tree.x); assert.equal(reset.player.y, ground(tree.x, tree.z) + 1.7);
  g.inventory.wood = -1; saveGame(g, storage); assert.equal(loadGame(storage, w), null);
});
test('held tools stay ahead and to the right at every player heading', () => {
  const w = campWorld(), g = newGame(); g.equipped = 'spear'; g.tools.spear = true;
  for (const yaw of [-2.7, -.9, 0, .9, 2.7]) {
    g.player.yaw = yaw; camp.syncAdventure(g, w); const tool = w.adventure.tools.spear, dx = tool.x - g.player.x, dz = tool.z - g.player.z;
    assert.ok(tool.active); assert.ok(Math.abs(dx * Math.sin(yaw) - dz * Math.cos(yaw) - .47) < .001); assert.ok(Math.abs(dx * Math.cos(yaw) + dz * Math.sin(yaw) - .32) < .001);
    const matrix = new Float32Array(36); writeTransform(matrix, 0, tool); const fx = -matrix[8], fz = -matrix[10]; assert.ok(fx * Math.sin(yaw) - fz * Math.cos(yaw) > .7);
  }
});
test('bare hands mirror skin, preserve nails and bound the mesh budget', () => {
  const {leftHand, rightHand, grip} = campWorld().meshes;
  for (const mesh of [leftHand,rightHand,grip]) {
    assert.ok(mesh.vertices.every(Number.isFinite));
    assert.ok(mesh.indices.length > 3000 && mesh.indices.length <= 31000);
    assert.ok(mesh.indices.every(i => i*16 < mesh.vertices.length));
    let nails = 0;
    for (let i=0; i<mesh.vertices.length; i+=16) {
      assert.equal(mesh.vertices[i+9],56);
      if (mesh.vertices[i+10] > 0) nails++;
    }
    assert.ok(nails>50);
  }
  for (let i=0; i<leftHand.vertices.length; i+=16) {
    assert.equal(leftHand.vertices[i],-rightHand.vertices[i]);
    assert.equal(leftHand.vertices[i+3],-rightHand.vertices[i+3]);
  }
  const v = grip.vertices;
  for (let i=0; i<v.length; i+=16) {
    if (Math.abs(v[i+2])<.05) assert.ok(Math.hypot(v[i],v[i+1]-.007) > .0265);
  }
});
test('bare hands curl on collection and the grip tracks tool rotations throughout a swing', () => {
  const w = campWorld(), a = w.adventure, g = newGame(), view = {...g.player, speed:0, sway:0};
  const [left,right,grip] = a.field.hands;
  camp.syncAdventure(g,w,view);
  assert.ok(left.active && right.active && !grip.active);
  const rest = right.phase, height = right.y;
  g.toolMotion = .125; camp.syncAdventure(g,w,view);
  assert.ok(right.phase<rest-.4 && right.y>height+.08);
  for (const tool of ['spear','hatchet']) for (const motion of [0,.225,.45]) {
    g.equipped = tool; g.tools[tool] = true; g.toolMotion = motion;
    camp.syncAdventure(g,w,view);
    const item = a.tools[tool];
    assert.ok(grip.active && item.active && !left.active && !right.active);
    for (const k of ['x','y','z','pitch','yaw','turn','bank']) assert.equal(grip[k],item[k]);
  }
  g.player.swimming = true; camp.syncAdventure(g,w,view);
  assert.ok(left.active && right.active && !grip.active && !a.tools.hatchet.active);
  g.player.swimming = false; g.player.climb = {height:1}; camp.syncAdventure(g,w,view);
  assert.ok(left.active && right.active && !grip.active && left.phase !== right.phase);
  g.dead = true; camp.syncAdventure(g,w,view); assert.ok(a.field.hands.every(o => !o.active));
});
test('new expeditions clear campsite instances, previews, depletion and dynamic collisions', () => {
  const w = campWorld(), g = stocked(); buildAt(g, w, findSite(g, w)); g.depleted = ['starter-0']; camp.syncAdventure(g, w); assert.ok(w.adventure.built.tent.active);
  const fresh = newGame(); camp.rebuildCampColliders(fresh, w); camp.syncAdventure(fresh, w); assert.equal(w.colliders.length, w.adventure.staticColliders.length);
  assert.ok(w.adventure.reserved.every(o => o.active === false)); assert.ok(w.adventure.resourceObjects.every(o => o.active)); assert.equal(fresh.camp.fire, undefined);
});
test('obstructions and finished expeditions block gathering, tools and cooking advancement', () => {
  const w = campWorld(), g = newGame(), n = w.adventure.nodes[0]; aim(g, { ...n, y: n.y + .25 });
  const wall = { x: (g.player.x + n.x) / 2, z: (g.player.z + n.z) / 2, radius: .8, bottom: -50, top: 200 }; w.colliders = indexColliders([wall]);
  assert.equal(camp.gather(g, w, n).ok, false); assert.equal(g.inventory.wood, 0);
  g.dead = true; g.camp.fire = { fuel: 60, burning: true, cooking: 10 }; camp.stepAdventure(g, {}, 5, w); assert.equal(g.camp.fire.fuel, 60); assert.equal(g.camp.fire.cooking, 10); assert.equal(camp.useTool(g, w, []).ok, false);
});

test('chest capacity is exactly one hundred units and rejected transfers conserve supplies', () => {
  const w = campWorld(), g = stocked(); buildAt(g, w, findSite(g, w)); buildAt(g, w, findSite(g, w, 'chest')); faceCamp(g, 'chest');
  g.rations = 101; assert.equal(camp.campAction(g, w, 'chest', 'deposit', 'rations', 100).ok, true); assert.equal(g.rations, 1);
  assert.equal(camp.campAction(g, w, 'chest', 'deposit', 'rations', 1).ok, false); assert.equal(g.camp.chest.storage.rations, 100); assert.equal(g.rations, 1);
  assert.equal(camp.campAction(g, w, 'chest', 'withdraw', 'rations', 100).ok, true); assert.equal(g.rations, 101); assert.equal(g.camp.chest.storage.rations, 0);
});

test('land predators cannot bite an unreachable perch and marine animals retain their normal behavior', () => {
  const g = newGame(), c = makeCreatures().find(c => c.role === 'hunter'); g.player.climb = { height: 6 }; g.player.y += 6;
  Object.assign(c, { x: g.player.x, z: g.player.z - 2, attackWindup: .5 }); const health = g.health;
  for (let i = 0; i < 120; i++) updateCreatures(g, [c], 1 / 60, []);
  assert.equal(c.state, 'Watching'); assert.equal(c.attackWindup, 0); assert.equal(g.health, health);
  const marine = makeCreatures().find(c => c.role === 'marine'); g.player.x = marine.x; g.player.z = marine.z;
  updateCreatures(g, [marine], .1, []); assert.notEqual(marine.state, 'Watching');
});

test('weather fronts are bounded, repeatable and continuous across every phase boundary', () => {
  const { weatherAt } = module.exports, keys = ['cloud', 'rain', 'fog', 'wind', 'wetness'];
  for (let time = 0; time < 1900; time += .7) {
    const w = weatherAt(time); assert.deepEqual(w, weatherAt(time));
    for (const key of keys) assert.ok(Number.isFinite(w[key]) && w[key] >= 0 && w[key] <= 1);
    assert.ok(Math.abs(Math.hypot(w.windX, w.windZ) - 1) < 1e-9);
  }
  for (const time of [110, 200, 305, 380, 465, 600, 710, 800, 1200]) for (const key of keys) assert.ok(Math.abs(weatherAt(time - .001)[key] - weatherAt(time + .001)[key]) < .001);
  assert.equal(weatherAt(60).rain, 0); assert.ok(weatherAt(255).rain > .5); assert.ok(weatherAt(425).fog > .8); assert.equal(weatherAt(550).rain, 0);
});

test('weather resumes from saved simulation time and a fresh expedition starts clear', () => {
  const { weatherAt } = module.exports, g = newGame(), memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  g.elapsed = 255; const before = weatherAt(g.elapsed); saveGame(g, storage); const loaded = loadGame(storage, campWorld());
  assert.deepEqual(weatherAt(loaded.elapsed), before); assert.deepEqual(weatherAt(g.elapsed), before);
  assert.equal(weatherAt(newGame().elapsed).rain, 0); assert.equal(weatherAt(newGame().elapsed).phase, 0);
  updateSurvival(loaded, 1); assert.equal(weatherAt(loaded.elapsed).time, before.time + 1);
});

test('rain shelter uses the rotated tent roof and never shelters players beside or above it', () => {
  const { rainExposure } = module.exports, tent = { x: 5, z: 8, y: 3, yaw: Math.PI / 3 };
  assert.equal(rainExposure({ x: 5, z: 8, y: 4.7 }, tent), 0);
  assert.equal(rainExposure({ x: 5, z: 8, y: 6 }, tent), 1);
  assert.equal(rainExposure({ x: 9, z: 8, y: 4.7 }, tent), 1);
  const edge = { x: 5 + Math.cos(tent.yaw), z: 8 - Math.sin(tent.yaw), y: 4.7 };
  assert.equal(rainExposure(edge, tent), 1); assert.equal(rainExposure({ ...edge, y: 3.4 }, tent), 0);
  assert.equal(rainExposure({ x: 0, z: 0, y: -2 }), 0); assert.equal(rainExposure({ x: 0, z: 0, y: 2 }), 1);
});

test('weather uniforms retain existing fire and light slots without overflowing the buffer', () => {
  const { weatherAt, writeWeather } = module.exports, uniforms = new Float32Array(76).fill(-1), weather = weatherAt(255);
  writeWeather(uniforms, weather, 0); assert.ok(uniforms.subarray(0, 64).every(v => v === -1));
  assert.equal(uniforms[68], 255); assert.equal(uniforms[72], 0); assert.ok(uniforms.every(Number.isFinite));
});

test('ocean habitats add fixed populations and keep dressing on accessible seabed', () => {
  const w = testWorld(), { animals, habitats } = w.ocean;
  assert.equal(animals.filter(o => o.kind === 'fish').length, 72); assert.equal(animals.filter(o => o.kind === 'ammonite').length, 12); assert.equal(animals.filter(o => o.kind === 'belemnite').length, 16);
  assert.equal(new Set(animals.map(o => o.id)).size, 100); assert.equal(habitats.length, 3);
  for (const h of habitats) assert.ok(w.ocean.objects.filter(o => ['algae', 'shell', 'urchin'].includes(o.mesh) && Math.hypot(o.x - h.x, o.z - h.z) <= h.radius).length > 10, h.name);
  for (const o of animals) assert.ok(o.y > ground(o.x, o.z) + .6 && o.y < 0, o.id);
  assert.equal(makeCreatures().length, 35); assert.ok(ground(445, 205) < -8);
});

test('schooling stays bounded, scatters from swimmers and resets existing instance references', () => {
  const w = testWorld(), g = newGame(), o = w.ocean.animals[0], reference = o; Object.assign(g.player, { x: o.x + .1, y: o.y, z: o.z });
  module.exports.stepOcean(g, w, [], .1); assert.ok(o.panic > 0); g.player.y = 2;
  for (let i = 0; i < 1800; i++) { g.elapsed += 1 / 60; module.exports.stepOcean(g, w, [], 1 / 60); }
  for (const a of w.ocean.animals) { assert.ok(Math.hypot(a.x - a.homeX, a.z - a.homeZ) < 17.1); assert.ok(a.y >= ground(a.x, a.z) + .6); assert.equal(a.panic, 0); }
  const x = o.x; g.dead = true; module.exports.stepOcean(g, w, [], 2); assert.equal(o.x, x);
  module.exports.resetOcean(w); assert.equal(w.ocean.animals[0], reference); assert.equal(o.x, o.initial.x); assert.equal(o.panic, 0);
});

test('Ophthalmosaurus avoids swimmers without attacking and periodically breathes at the surface', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 6); Object.assign(g.player, { x: c.x, y: c.y, z: c.z - 2 });
  updateCreatures(g, [c], .1, []); assert.equal(c.state, 'Moving away'); assert.equal(g.health, 100);
  c.breathAt = 0;
  let surfaced = false, breathed = false;
  for (let i = 0; i < 1000; i++) { g.elapsed += .016; updateCreatures(g, [c], .016, []); surfaced ||= c.state === 'Surfacing'; breathed ||= c.state === 'Breathing'; }
  assert.ok(surfaced && breathed); assert.ok(c.breathAt > g.elapsed); assert.equal(g.health, 100);
});

test('Liopleurodon investigates, telegraphs bites and respects damage and cooldown', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 7); Object.assign(g.player, { x: c.x, y: c.y, z: c.z - 2 }); c.breathAt = 100; c.yaw = 0;
  updateCreatures(g, [c], .1, []); assert.equal(c.state, 'Investigating'); assert.equal(g.health, 100);
  c.investigation = 2.5; c.attackWindup = 0; updateCreatures(g, [c], .84, []); assert.equal(g.health, 100); assert.equal(c.state, 'Attacking');
  updateCreatures(g, [c], .02, []); assert.equal(g.health, 80); assert.equal(c.cooldown, 3.5);
  updateCreatures(g, [c], 1, []); assert.equal(g.health, 80); assert.ok(c.speed <= 4.2);
});

test('offshore predator abandons shallow-water targets and stays within its home leash', () => {
  const g = newGame(), c = makeCreatures().find(c => c.species === 7); c.breathAt = 1000; c.memory = 5; c.attackWindup = .8;
  Object.assign(g.player, { x: 112, z: 35, y: -.5 }); updateCreatures(g, [c], .1, []); assert.equal(c.memory, 0); assert.equal(c.attackWindup, 0); assert.equal(g.health, 100);
  c.x = c.homeX + 63; c.yaw = Math.PI / 2; c.targetX = c.x + 20; c.targetZ = c.z;
  for (let i = 0; i < 300; i++) updateCreatures(g, [c], .016, []);
  assert.ok(Math.hypot(c.x - c.homeX, c.z - c.homeZ) <= 65);
});

test('underwater observations share facing and solid-rock obstruction checks', () => {
  const w = testWorld(), g = newGame(), o = w.ocean.animals.find(o => o.kind === 'ammonite');
  Object.assign(g.player, { x: o.x, y: o.y, z: o.z + 2, yaw: 0, pitch: 0 }); const open = { ocean: { animals: [o] }, colliders: [] };
  assert.equal(module.exports.inspectOcean(g, open), o); g.player.yaw = Math.PI; assert.equal(module.exports.inspectOcean(g, open), null); g.player.yaw = 0;
  open.colliders = [{ x: o.x, z: o.z + 1, radius: .4, bottom: o.y - 1, top: o.y + 1 }]; assert.equal(module.exports.inspectOcean(g, open), null);
  const c = makeCreatures().find(c => c.species === 6); Object.assign(c, { x: o.x, y: o.y, z: o.z }); assert.equal(inspect(g, [c], open.colliders), null);
});

test('original six observations still win and optional discoveries cannot substitute for one', () => {
  const g = newGame(); g.elapsed = DAY_SECONDS; g.drank = g.supplied = true; g.discovered = [0, 1, 2, 3, 4, 6, 7]; g.oceanObserved = ['fish', 'ammonite', 'belemnite']; updateSurvival(g, .01); assert.equal(g.won, false);
  g.discovered.push(5); updateSurvival(g, .01); assert.equal(g.won, true);
  const original = newGame(); Object.assign(original, { elapsed: DAY_SECONDS, drank: true, supplied: true, discovered: [0, 1, 2, 3, 4, 5] }); updateSurvival(original, .01); assert.equal(original.won, true);
});

test('version three persists optional discoveries and migrates old camps and observations', () => {
  const g = stocked(), w = campWorld(), memory = new Map(), storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  buildAt(g, w, findSite(g, w)); g.depleted = ['starter-0']; g.discovered = [0, 2, 6]; g.oceanObserved = ['fish']; g.elapsed = 255; saveGame(g, storage);
  const loaded = loadGame(storage, w); assert.deepEqual(loaded.oceanObserved, ['fish']); assert.deepEqual(loaded.discovered, [0, 2, 6]); assert.equal(loaded.camp.tent.x, g.camp.tent.x); assert.equal(loaded.elapsed, 255);
  const data = JSON.parse(memory.get(SAVE_KEY)); data.version = 2; delete data.oceanObserved; memory.set(SAVE_KEY, JSON.stringify(data)); const migrated = loadGame(storage, w); assert.ok(migrated); assert.deepEqual(migrated.oceanObserved, []); assert.deepEqual(migrated.depleted, ['starter-0']); assert.equal(migrated.camp.tent.x, g.camp.tent.x);
  data.version = 3; data.oceanObserved = ['invalid']; memory.set(SAVE_KEY, JSON.stringify(data)); assert.equal(loadGame(storage, w), null);
});

test('dive warnings allow ascent time without altering the existing oxygen budget', () => {
  const g = newGame(); g.player.y = -25; g.oxygen = 36; assert.equal(module.exports.diveStatus(g).surfaceNow, true);
  g.oxygen = 100; assert.equal(module.exports.diveStatus(g).surfaceNow, false); const oxygen = g.oxygen; updateSurvival(g, 1); assert.equal(g.oxygen, oxygen - 2.7);
  g.player.y = .5; g.oxygen = 10; assert.equal(module.exports.diveStatus(g).surfaceNow, false);
});

test('swimming cannot ascend through bounded overhead rock or descend through its top', () => {
  const g = newGame(), p = g.player; Object.assign(p, { x: 130, z: 34, y: -4, swimming: true, vy: 0 });
  const roof = [{ x: p.x, z: p.z, radius: 2, bottom: -3.5, top: -2 }];
  for (let i = 0; i < 60; i++) movePlayer(g, { jump: 1 }, 1 / 60, roof); assert.ok(p.y <= -3.6 + .001);
});

test('soaking chills the survivor and proximity to a lit campfire speeds recovery', () => {
  const g = newGame();
  g.player.swimming = true;
  for (let i = 0; i < 800; i++) updateSurvival(g, .1);
  assert.equal(g.condition.wet, 1); assert.ok(g.condition.temperature < 36);
  g.player.swimming = false;
  const away = structuredClone(g);
  g.camp.fire = { x: g.player.x + 1, z: g.player.z, burning: true };
  for (let i = 0; i < 160; i++) { updateSurvival(g, .1); updateSurvival(away, .1); }
  assert.ok(g.condition.temperature > away.condition.temperature && g.condition.wet < away.condition.wet);
});
test('bleeding persists across reload and dressing consumes exactly two fiber once for a minor wound', () => {
  const g = newGame(), store = new Map(), storage = { setItem: (k,v) => store.set(k,v), getItem: k => store.get(k) };
  Object.assign(g.condition, { bleeding: .5, injury: .35, fatigue: .25 });
  updateSurvival(g, 1); assert.ok(g.health < 100); saveGame(g, storage);
  const restored = loadGame(storage, testWorld()); assert.deepEqual(restored.condition, g.condition);
  assert.equal(module.exports.bandage(restored).ok, false); assert.ok(restored.condition.bleeding);
  restored.inventory.fiber = 3; assert.ok(module.exports.bandage(restored).ok);
  assert.equal(restored.inventory.fiber, 1); assert.equal(restored.condition.bleeding, 0);
  assert.equal(module.exports.bandage(restored).ok, false); assert.equal(restored.inventory.fiber, 1);
  const old = JSON.parse(store.get(SAVE_KEY)); delete old.condition; store.set(SAVE_KEY, JSON.stringify(old));
  assert.deepEqual(loadGame(storage, testWorld()).condition, newGame().condition);
});
test('crouching lowers the eye and walk speed, then standing restores height', () => {
  const g = newGame(); tick(g, { crouch: 1, forward: 1, sprint: 1 }, .6);
  assert.ok(g.player.crouching && !g.player.running && g.stamina === 100);
  assert.ok(Math.hypot(g.player.vx,g.player.vz) < 1.5);
  assert.ok(g.player.y - ground(g.player.x,g.player.z) < 1.23);
  tick(g, {}, .8); assert.ok(Math.abs(g.player.y - ground(g.player.x,g.player.z) - 1.7) < .01);
});
test('sleep restores fatigue without skipping time and movement wakes the player', () => {
  const w = campWorld(), g = stocked(); buildAt(g,w,findSite(g,w)); faceCamp(g,'tent');
  g.condition.fatigue = .6; assert.ok(camp.campAction(g,w,'tent','sleep').ok);
  const before = g.elapsed; camp.stepAdventure(g,{},.1,w); updateSurvival(g,.1);
  assert.ok(g.sleeping && g.condition.fatigue < .6); assert.equal(g.elapsed,before+.1);
  camp.stepAdventure(g,{forward:1},.1,w); updateSurvival(g,.1);
  assert.ok(!g.sleeping && !g.resting);
});

test('land rigs produce finite, separate poses with the ankle pinned to its sampled step', () => {
  const { BONE_COUNT, writeSkeleton, FOOTPRINTS } = module.exports;
  const list = makeCreatures(), poses = new Float32Array(list.length * BONE_COUNT * 16).fill(NaN);
  for (const c of list.filter(c => c.role !== 'marine')) {
    c.gaitStrength = 1; c.gait = 1.1; c.turnRate = .2; c.lookYaw = .3;
    groundCreature(c, .1); writeSkeleton(poses, c, 15, gaitStep);
    const base = c.id * BONE_COUNT * 16;
    assert.ok(poses.subarray(base, base+BONE_COUNT*16).every(Number.isFinite));
    for (const [leg, [,z]] of FOOTPRINTS[c.species].entries()) {
      const step = gaitStep(c,leg), index = base + (3 + leg*3)*16;
      const y = .09 * poses[index+5] + z * poses[index+9] + poses[index+13];
      assert.ok(Math.abs(y - (.09 + c.feet[leg] + step.lift)) < .00001);
    }
    assert.notDeepEqual(poses.slice(base+13*16,base+14*16),poses.slice(base+15*16,base+16*16));
    assert.notDeepEqual(poses.slice(base+17*16,base+18*16),poses.slice(base+21*16,base+22*16));
  }
});
test('stance compensates forward motion at every heading and scale', () => {
  const data = new Float32Array(36);
  for (const c of makeCreatures().filter(a => a.role !== 'marine')) for (const yaw of [-2.7,-1.57,0,.9,2.6]) {
    Object.assign(c, { yaw, gait: .15, gaitStrength: 1, pitch: 0, roll: 0 });
    writeTransform(data,0,c);
    const before = gaitStep(c,0);
    c.gait += .5;
    const after = gaitStep(c,0), distance = .5 * c.stride * c.scale / (2 * Math.PI);
    assert.ok(before.stance && after.stance);
    assert.ok(Math.abs(distance * Math.sin(yaw) + data[8] * (after.z-before.z)) < 1e-6);
    assert.ok(Math.abs(-distance * Math.cos(yaw) + data[10] * (after.z-before.z)) < 1e-6);
  }
});
test('imported quadrupeds have four independently skinned soles', () => {
  const meshes = detailedAnimals();
  for (const key of ['stego','brachio']) {
    const v = meshes[key].vertices, counts = [0,0,0,0];
    for (let i = 0; i < v.length; i+=16) {
      if (v[i+1] < .22 && v[i+15] > .75 && v[i+9]>=10 && v[i+9]<=13) counts[v[i+9]-10]++;
    }
    assert.ok(counts.every(x => x > 20), key + ' sole counts ' + counts);
  }
});
test('skull and jaw triangles face the same direction as their vertex normals', () => {
  const meshes = detailedAnimals();
  for (const key of ['allo', 'cerato', 'diplo', 'crypto']) {
    const {vertices: v, indices: ids} = meshes[key];
    let count = 0;
    for (let t = 0; t < ids.length; t += 3) {
      const a = ids[t]*16, b = ids[t+1]*16, c = ids[t+2]*16;
      if (v[a+9] < 15 || v[a+9] > 16 || v[a+10] !== 0 || v[a+11] !== 0) continue;
      const x = v[b]-v[a], y = v[b+1]-v[a+1], z = v[b+2]-v[a+2];
      const u = v[c]-v[a], w = v[c+1]-v[a+1], h = v[c+2]-v[a+2];
      const normal = i => v[a+i] + v[b+i] + v[c+i];
      const dot = (y*h-z*w)*normal(3) + (z*u-x*h)*normal(4) + (x*w-y*u)*normal(5);
      assert.ok(dot > 0, key + ' inward triangle ' + t/3);
      count++;
    }
    assert.ok(count > 100, key);
  }
});
test('turns and bite windup propagate through the articulated jaw', () => {
  const {BONE_COUNT, writeSkeleton} = module.exports, c=makeCreatures().find(c => c.role==='hunter');
  const pose = new Float32Array((c.id+1)*BONE_COUNT*16), index=(c.id*BONE_COUNT+16)*16;
  writeSkeleton(pose,c,1,gaitStep); const closed=pose.slice(index,index+16);
  c.state='Attacking'; c.attackWindup=.275; writeSkeleton(pose,c,1,gaitStep);
  assert.ok(Math.abs(pose[index+6]-closed[6])>.2);
  c.attackWindup=.55; writeSkeleton(pose,c,1,gaitStep);
  assert.deepEqual(pose.slice(index,index+16),closed);
});
