import { Geometry } from './geometry.js';
import { makeOceanMeshes } from './ocean-assets.js';
import { ground } from './terrain.js';
import { detailHash as hash } from './habitat.js';
import { indexColliders, nearby, overlapsHeight } from './spatial.js';

export const OCEAN_LIFE = [
  { id: 'fish', name: 'Jurassic fish schools', detail: 'Lineage-inspired fish move together, scatter from danger and regroup. Their colors are artistic reconstructions.' },
  { id: 'ammonite', name: 'Ammonites', detail: 'Coiled-shell cephalopods drift above the seabed. Shell ribs and short visible arms distinguish them from fish.' },
  { id: 'belemnite', name: 'Belemnites', detail: 'Squid-like cephalopods cruise in small groups. Their soft bodies are artistic reconstructions informed by Jurassic fossils.' }
];
export const OCEAN_HABITATS = [
  { name: 'Sandy shallows', x: 112, z: 35, radius: 28, minDepth: 3, maxDepth: 8 },
  { name: 'Lagoon reef', x: 280, z: 180, radius: 60, minDepth: 8, maxDepth: 15 },
  { name: 'Offshore shelf', x: 445, z: 205, radius: 30, minDepth: 15, maxDepth: 25 }
];
export function waterLineClear(from, to, colliders = []) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, distance = Math.hypot(dx, dy, dz);
  for (let i = 1, steps = Math.max(12, Math.ceil(distance / .5)); i < steps; i++) { const t = i / steps; if (ground(from.x + dx * t, from.z + dz * t) > from.y + dy * t) return false; }
  const horizontal = dx * dx + dz * dz;
  return !nearby(colliders, from.x, from.z, distance + 1).some(c => { const t = Math.max(.01, Math.min(.99, ((c.x - from.x) * dx + (c.z - from.z) * dz) / Math.max(.001, horizontal))); return overlapsHeight(c, from.y + dy * t, from.y + dy * t) && Math.hypot(from.x + dx * t - c.x, from.z + dz * t - c.z) < c.radius; });
}
export function inspectOcean(game, world) {
  const p = game.player; if (p.y >= 0 || !world.ocean) return null;
  const f = [Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)];
  let selected = null, nearest = 18;
  for (const o of world.ocean.animals) {
    const dx = o.x - p.x, dy = o.y - p.y, dz = o.z - p.z, d = Math.hypot(dx, dy, dz);
    if (d < nearest && (dx * f[0] + dy * f[1] + dz * f[2]) / Math.max(.001, d) > .965 && waterLineClear(p, o, world.colliders)) { selected = o; nearest = d; }
  }
  return selected;
}
export function diveStatus(game) {
  const depth = Math.max(0, -game.player.y), ascentOxygen = (depth / 3 + 2) * 2.7;
  return { depth, surfaceNow: depth > .15 && (game.oxygen <= 30 || game.oxygen <= ascentOxygen + 10) };
}
export function addOceanWorld(world) {
  Object.assign(world.meshes, makeOceanMeshes());
  const objects = [], animals = [], colliders = [...world.colliders];
  const add = (mesh, x, z, scale = 1, yaw = 0, y = ground(x, z) + .025) => { const o = { mesh, x, y, z, scale, yaw, noShadow: ['shell', 'algae'].includes(mesh) }; objects.push(o); return o; };
  for (const habitat of OCEAN_HABITATS) for (let i = 0; i < 240; i++) {
    const a = hash(i, habitat.x, 1) * Math.PI * 2, r = Math.sqrt(hash(i, habitat.z, 2)) * habitat.radius, x = habitat.x + Math.sin(a) * r, z = habitat.z + Math.cos(a) * r, depth = -ground(x, z);
    if (depth < habitat.minDepth || depth > habitat.maxDepth) continue;
    const mesh = i % 9 === 0 ? 'urchin' : i % 4 === 0 ? 'algae' : 'shell'; add(mesh, x, z, .65 + hash(x, z) * .75, a);
  }
  // Dedicated algae replace decorative underwater ferns without changing resource or object IDs.
  for (const o of world.objects) if (o.mesh === 'weed' && o.y < -1) o.mesh = 'algae';
  const rock = new Geometry(); rock.ellipsoid([0, 0, 0], [1, .85, 1], [.27, .31, .25], 41, 2); world.meshes.reefRock = rock.finish();
  const archX = 345, archZ = 205, floor = ground(archX, archZ);
  for (let i = 0; i <= 12; i++) {
    const a = i / 12 * Math.PI, x = archX + Math.cos(a) * 6, y = floor + 1.2 + Math.sin(a) * 5.2, o = add('reefRock', x, archZ, 1.2, i, y);
    colliders.push({ x, z: archZ, radius: 1.2, bottom: y - 1.02, top: y + 1.02 });
    if (i === 0 || i === 12) { add('reefRock', x, archZ, 1.4, 0, floor + .3); colliders.push({ x, z: archZ, radius: 1.4, bottom: floor - 1, top: floor + 1.5 }); }
    o.noShadow = false;
  }
  for (let i = 0; i < 28; i++) {
    const a = i * 2.399, x = 280 + Math.sin(a) * (22 + i % 4 * 8), z = 180 + Math.cos(a) * (22 + i % 4 * 8), y = ground(x, z);
    if (y > -6 || y < -18 || Math.hypot(x - archX, z - archZ) < 12 || nearby(colliders, x, z, 4).some(c => Math.hypot(x - c.x, z - c.z) < c.radius + 2.2)) continue;
    const scale = .7 + hash(i, 44) * .8; add('reefRock', x, z, scale, a, y + .3); colliders.push({ x, z, radius: scale, bottom: y - scale, top: y + .3 + scale * .85 });
    add('urchin', x + scale * .3, z, 1, a, y + .3 + scale * .85);
  }
  const spawn = (mesh, x, z, count, school, depth) => {
    for (let i = 0; i < count; i++) {
      const a = i * 2.399, ox = x + Math.sin(a) * (1 + i % 5), oz = z + Math.cos(a) * (1 + i % 5), y = Math.max(ground(ox, oz) + 1.2, -depth);
      const o = add(mesh, ox, oz, mesh === 'fish' ? .65 + i % 4 * .15 : 1, a, y); Object.assign(o, { id: mesh + '-' + animals.length, kind: mesh, school, homeX: x, homeZ: z, homeDepth: depth, phase: a, panic: 0, speed: .4, noShadow: true }); o.initial = { x: ox, y, z: oz, yaw: a }; animals.push(o);
    }
  };
  spawn('fish', 112, 35, 24, 0, 4); spawn('fish', 260, 172, 24, 1, 7); spawn('fish', 433, 224, 24, 2, 12);
  spawn('ammonite', 265, 180, 6, 3, 8); spawn('ammonite', 340, 205, 6, 4, 9);
  spawn('belemnite', 300, 215, 8, 5, 8); spawn('belemnite', 425, 225, 8, 6, 12);
  world.objects.push(...objects); world.colliders = indexColliders(colliders); world.adventure.staticColliders = world.colliders;
  world.ocean = { objects, animals, habitats: OCEAN_HABITATS, arch: { x: archX, z: archZ, y: floor } };
}
export function resetOcean(world) { for (const o of world.ocean.animals) Object.assign(o, o.initial, { panic: 0, speed: .4, active: true }); }
export function stepOcean(game, world, creatures, dt) {
  if (game.dead || game.won) return;
  const p = game.player, predators = creatures.filter(c => c.role === 'marine' && c.species !== 6), time = game.elapsed;
  for (const o of world.ocean.animals) {
    const danger = p.y < 0 && Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) < 5 ? p : predators.find(c => Math.hypot(o.x - c.x, o.z - c.z) < 7);
    o.panic = danger ? 2 : Math.max(0, o.panic - dt);
    const phase = time * (o.kind === 'fish' ? .16 : .06) + o.school, targetX = o.homeX + Math.sin(phase) * 5 + Math.sin(o.phase) * 2, targetZ = o.homeZ + Math.cos(phase) * 5 + Math.cos(o.phase) * 2;
    let dx = targetX - o.x, dz = targetZ - o.z;
    if (danger) { dx = (o.x - danger.x) * 3; dz = (o.z - danger.z) * 3; }
    const desired = Math.atan2(-dx, -dz), turn = Math.atan2(Math.sin(desired - o.yaw), Math.cos(desired - o.yaw));
    o.yaw += Math.max(-dt * 2, Math.min(dt * 2, turn)); o.speed += ((o.panic ? 2.4 : o.kind === 'ammonite' ? .22 : .75) - o.speed) * Math.min(1, dt * 3);
    const nx = o.x - Math.sin(o.yaw) * o.speed * dt, nz = o.z - Math.cos(o.yaw) * o.speed * dt;
    const clear = ground(nx, nz) < -2 && Math.hypot(nx - o.homeX, nz - o.homeZ) < 17 && !nearby(world.colliders, nx, nz, 2).some(c => overlapsHeight(c, o.y - .3, o.y + .3) && Math.hypot(nx - c.x, nz - c.z) < c.radius + .4);
    if (clear) { o.x = nx; o.z = nz; } else { o.yaw += dt * 3; o.panic = 0; }
    const desiredY = Math.max(ground(o.x, o.z) + 1.1, -o.homeDepth + Math.sin(time * .7 + o.phase) * .35); o.y += (desiredY - o.y) * Math.min(1, dt * 2); o.y = Math.min(-.5, Math.max(ground(o.x, o.z) + .7, o.y)); o.gait = time * (o.panic ? 12 : 5) + o.phase;
  }
}
