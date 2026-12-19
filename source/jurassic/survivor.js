import { handMeshes } from './assets.js';
import { Geometry } from './geometry.js';
import { groundTransform } from './landscape.js';
import { ground } from './terrain.js';
import { detailHash } from './habitat.js';

const poses = new WeakMap();
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function firstPersonView(g, dt, paused) {
  const p = g.player, speed = Math.hypot(p.vx, p.vz);
  if (!poses.has(p)) poses.set(p, { step: 0, weight: 0, reduced: reduced() });
  const pose = poses.get(p);
  if (!paused) {
    pose.step += speed * dt * (p.running ? 2.42 : 3.7);
    pose.weight += ((p.grounded ? Math.min(1, speed / 3) : 0) - pose.weight) * (1 - Math.exp(-dt * 10));
  }
  const amplitude = pose.reduced || p.climb || p.swimming || p.y < 1 ? 0 : 1;
  const sway = Math.sin(pose.step) * pose.weight * amplitude;
  const lift = Math.sin(pose.step * 2) * pose.weight * .019 + .005 * Math.sin(g.clock * (1.65 + (100 - g.stamina) * .023));
  return { ...p, y: p.y + lift * amplitude, sway, speed, reduced: pose.reduced };
}

function trackMesh(hunter) {
  const m = new Geometry(), mud = [.055,.038,.021];
  m.ellipsoid([0,0,0], [.13,.007,.145], mud, 57, 1);
  for (const s of [-1,0,1]) m.ellipsoid([s*.112,.001,-.12 + Math.abs(s)*.04], [.047,.006,hunter ? .15 : .073], mud, 57, 1);
  return m.finish();
}

function seedlings() {
  const m = new Geometry();
  for (let j = 0; j < 18; j++) {
    const a = j * 2.399, r = .52 * Math.sqrt(j / 18), x = Math.cos(a)*r, z = Math.sin(a)*r;
    const length = .065 + detailHash(j, 23)*.22;
    for (let k = 0; k < 4; k++) {
      const b = a + k*1.57, c = Math.cos(b), s = Math.sin(b), n = [-c*.6,.8,-s*.6];
      const color = [.043+.04*detailHash(k,j),.11+.10*detailHash(j,k),.025];
      const v = m.vertex([x,-.035,z], n, color, 30, [0,0]);
      for (const side of [-1,1]) m.vertex([x+c*length*.3-s*side*.018,length*.63,z+s*length*.3+c*side*.018],n,color,30,[side,.48]);
      m.vertex([x+c*length*.85,length*.8,z+s*length*.85],n,color.map(v=>v*1.5),30,[0,1]);
      m.tri(v,v+1,v+2); m.tri(v+1,v+3,v+2);
    }
  }
  return m.finish();
}

export function makeFieldKit(world) {
  // View geometry and transient scenery have a lifecycle independent of campsite reservations.
  const reserve = (mesh, extra) => {
    const instance = { mesh, ...extra, active: false };
    world.objects.push(instance);
    return instance;
  };
  const m = world.meshes;
  Object.assign(m, handMeshes());
  m.paw = trackMesh(false); m.claw = trackMesh(true); m.seedlings = seedlings();
  const pool = (mesh, count) => Array.from({length:count}, () => reserve(mesh, {noShadow:true}));
  return { hands: ['leftHand','rightHand','grip'].map(name => reserve(name,{noShadow:true})),
    tracks: [pool('paw',72),pool('claw',32)], next: [0,0], last: new Map(), cover: pool('seedlings', 1024) };
}

export function placeHands(g, a, view) {
  const p = g.player, t = g.clock, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const holding = g.equipped !== 'hands' && !p.swimming && !p.climb && !g.placement;
  const spear = g.equipped === 'spear', swing = Math.sin(g.toolMotion / (holding ? .45 : .25) * Math.PI);
  const reach = Math.max(0,swing), moving = (view.speed || 0) > .2;
  const aspect = typeof innerWidth === 'undefined' ? 1.6 : innerWidth / innerHeight;
  const width = Math.min(.32, aspect * .211);
  const narrow = Math.min(1,aspect/.93);
  for (const o of [...a.field.hands,...Object.values(a.tools)]) o.active = false;
  if (g.dead || g.won || g.sleeping || g.placement) return;
  for (const side of [-1,1]) {
    const grip = holding && side === 1;
    if (holding && !grip) continue;
    const stroke = p.climb ? Math.sin(p.climb.height*3.6)*side : p.swimming ? Math.sin(t*(moving?3.7:1.45))*side : 0;
    const gait = (view.sway || 0)*side, breath = view.reduced ? 0 : Math.sin(t*1.65+side*.4);
    const action = side === 1 ? reach : 0;
    let x = side*width + .015*gait, y = -.249 + .016*gait + .008*side + .004*breath, d = .39 + .033*gait;
    let pitch = p.pitch + .086 + .04*gait, turn = side*(.31*narrow+.04*gait), bank = side*.24;
    let flex = -.018 + .022*breath - .09*Math.abs(gait);
    if (grip) {
      x -= action*.11; y += .042 + action*.09; d += .08 + action*(spear ? .31 : .115);
      pitch += spear ? .12-action*.1 : .68-action*1.12;
      turn = .19*narrow; bank = -.12;
    } else if (p.swimming || p.climb) {
      y = (p.climb ? -.068 : -.14) + stroke*.099; d = .405+.095*stroke;
      x += side*.027*Math.cos(t*3); pitch += p.climb ? 1.12 : -.13+.17*stroke;
      turn = side*(p.climb ? .1 : .29)*narrow; bank = side*(p.climb ? .13 : .23+.21*stroke);
      flex = p.climb ? -.55+.33*stroke : .08*stroke;
    } else {
      y += action*.103; d += action*.20; x -= action*.1;
      flex -= action*.58; bank += action*.19;
    }
    // Outside the render loop, preserve the stable resting tool socket used by interactions.
    const forward = view === p && grip ? .47 : cp*d - sp*y;
    const pose = {active:true,x:view.x+cy*x+sy*forward,y:view.y+sp*d+cp*y,z:view.z+sy*x-cy*forward,yaw:-p.yaw,pitch,turn,bank,scale:1};
    Object.assign(a.field.hands[grip ? 2 : side === 1 ? 1 : 0],pose,{phase:flex});
    if (grip) Object.assign(a.tools[g.equipped], pose, {scale:spear ? .78 : .82});
  }
}

// Keep a fixed grid of ground cover around the player. Only the entering rows move.
export function updateField(g, world, creatures) {
  const f = world.adventure.field, p = g.player, gx = Math.floor(p.x/1.45), gz = Math.floor(p.z/1.45);
  if (f.owner !== g) {
    f.owner = g; f.last.clear(); f.next.fill(0);
    for (const list of f.tracks) for (const track of list) track.active = false;
  }
  if (gx !== f.gx || gz !== f.gz) {
    f.gx = gx; f.gz = gz;
    for (let x=gx-16;x<gx+16;x++) for (let z=gz-16;z<gz+16;z++) {
      const o = f.cover[(x&31)*32+(z&31)];
      if (o.gx===x && o.gz===z) continue;
      o.gx=x; o.gz=z;
      const px = (x+detailHash(x,z,9))*1.45, pz = (z+detailHash(x,z,7))*1.45;
      o.active = ground(px,pz) > 2.8 && detailHash(x,z,16) > .18;
      if (o.active) Object.assign(o,groundTransform(px,pz,.45+detailHash(x,z,19)*1.06,detailHash(x,z)*6.28));
    }
  }
  for (const list of f.tracks) for (const mark of list) if (mark.active && g.elapsed > mark.until) mark.active=false;
  for (const c of creatures) {
    if (c.role==='marine' || c.speed<.15 || Math.hypot(p.x-c.x,p.z-c.z)>55) continue;
    const step = Math.floor(c.gait / Math.PI);
    if (f.last.get(c.id)===step) continue;
    f.last.set(c.id,step);
    const kind = Number(c.role==='hunter'), pool = f.tracks[kind], side = (step%2?1:-1)*c.bodyRadius*.53;
    const x=c.x+Math.cos(c.yaw)*side, z=c.z+Math.sin(c.yaw)*side;
    Object.assign(pool[f.next[kind]++%pool.length],groundTransform(x,z,c.bodyRadius*1.13,-c.yaw),{active:true,until:g.elapsed+52});
  }
}
