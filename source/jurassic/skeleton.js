// Rest-space bones for the five land animals. Each palette holds a root, four
// sets of thigh/shin/foot, three cervical joints, jaw, five tail joints and two arms.
export const BONE_COUNT = 24;
export const FOOTPRINTS = [
  [[-.59,-2.74],[-.51,.14],[.55,-2.55],[.49,-.46]],
  [[.61,.04],[.61,.04],[-.61,.04],[-.61,.04]], [],
  [[-1.02,-3.91],[-.9,-.31],[1.04,-3.88],[.9,-.73]],
  [[.88,-1.58],[.88,1.42],[-.88,-1.58],[-.88,1.42]],
  [[.61,.035],[.61,.035],[-.61,.035],[-.61,.035]]
];
const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
const smooth = (a,b,x) => { const t = clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
const necks = [
  [[1.76,-2.49],[1.51,-3.1],[1.37,-3.72]],
  [[2.47,-.95],[2.83,-1.53],[3.03,-2.03]], [],
  [[4.58,-3.53],[6.85,-4.38],[9.78,-5.26]],
  [[3.64,-2.36],[3.65,-4.45],[3.43,-7.35]],
  [[2.47,-.84],[2.83,-1.34],[3.03,-1.79]]
];
const tailLengths = [3.4,4.2,0,5.3,12.7,3.7];
const tailRoots = [[1.68,1.1],[2.48,1.3],[],[2.96,1.4],[3.5,2.3],[2.48,1.14]];

// Replace the old bounding-box split, which assigned parts of the hind feet
// to the front limbs. The imported animals stand well forward of mesh centre.
export function bindLimbs(mesh, species) {
  const v = mesh.vertices, large = species === 3;
  for (let i = 0; i < v.length; i += 16) {
    const x = v[i], y = v[i+1], z = v[i+2];
    const leg = (x > 0 ? 2 : 0) + Number(z > (large ? -2.14 : -1.36));
    const [fx,fz] = FOOTPRINTS[species][leg], top = large ? 3.54 : 1.45;
    if (v[i+9] >= 10 && v[i+9] <= 13) { v[i+9] = 0; v[i+15] = 0; }
    const lateral = Math.abs(x-fx), axial = Math.abs(z-fz);
    const w = (1-smooth(top*.43,top,y)) * (1-smooth(large ? .68 : .38, large ? 1.06 : .77,axial)) * (1-smooth(large ? .61 : .34, large ? .94 : .57,lateral));
    if (w > 0 && z < (large?1.15:1)) {
      v[i+9] = 10+leg; v.set([fx,top,fz,w],i+12);
    }
  }
  return mesh;
}

// Column-major rigid transform rotating about a bind-space pivot.
function hinge(y,z,pitch,yaw=0,dx=0,dy=0,dz=0) {
  const c=Math.cos(pitch), s=Math.sin(pitch), a=Math.cos(yaw), b=Math.sin(yaw);
  return [a,0,-b,0, b*s,c,a*s,0, b*c,-s,a*c,0,
    dx-b*(s*y+c*z),dy+y-c*y+s*z,dz+z-a*(s*y+c*z),1];
}
function child(parent, local) {
  const out = new Array(16);
  for (let j=0;j<16;j+=4) for (let i=0;i<4;i++)
    out[i+j] = parent[i]*local[j] + parent[i+4]*local[j+1] + parent[i+8]*local[j+2] + parent[i+12]*local[j+3];
  return out;
}

// Solve in the sagittal plane. The hind knee folds forward, the elbow back.
// Outside reach, keep the ankle locked and distribute the residual over the shin.
function legPose(out, base, c, leg, step, sway, bob) {
  const hunter = c.role === 'hunter', front = !(leg%2) && !hunter, scaleZ = c.species === 5 ? .88 : 1;
  const z = FOOTPRINTS[c.species][leg][1];
  const hip = hunter ? 2.44 : c.species===3 ? 3.54 : c.species===4 ? 3 : 1.45;
  const ankle = hunter ? .63 : hip*.17, knee = hunter ? 1.43 : hip*.55;
  const hz = hunter ? .7*scaleZ : z + (front ? .19 : -.04);
  const kz = hunter ? -.1*scaleZ : z + (front ? .17 : -.14)*hip;
  const az = hunter ? .46*scaleZ : z+.06;
  const upper = Math.hypot(hip-knee,kz-hz), lower = Math.hypot(knee-ankle,az-kz);
  const dx = c.footDrift[leg*2], dy = c.feet[leg]+step.lift, dz = step.z+c.footDrift[leg*2+1];
  const h = hip+bob-ankle-dy, d = az+dz-hz, distance = clamp(Math.hypot(h,d),Math.abs(upper-lower)+.001,upper+lower);
  const bend = Math.acos(clamp((distance*distance+upper*upper-lower*lower)/(2*distance*upper),-1,1));
  const angle = Math.atan2(d,h) + (front?bend:-bend);
  const ky = hip+bob - upper*Math.cos(angle), newZ = hz + upper*Math.sin(angle);
  const thigh = Math.atan2(kz-hz,hip-knee) - angle;
  const shin = Math.atan2(az-kz,knee-ankle) - Math.atan2(az+dz-newZ,ky-ankle-dy);
  const toe = step.stance ? 0 : -step.lift*.55;
  out.set(hinge(hip,hz,thigh,0,sway,bob),base);
  out.set(hinge(knee,kz,shin,0,(sway+dx)*.5,ky-knee,newZ-kz),base+16);
  out.set(hinge(.09,z,toe,0,dx,dy,dz),base+32);
}

export function writeSkeleton(out, c, clock, stepFor) {
  if (c.role === 'marine') return;
  const base = c.id*BONE_COUNT*16, put = (i,m) => out.set(m,base+i*16);
  const pace = c.gaitStrength || 0, phase = c.gait, t = clock + c.phase;
  const hunter = c.role === 'hunter', giant = c.role === 'giant';
  const sway = Math.sin(phase)*pace*(giant ? .058 : .036);
  const bob = -.026*pace*(1+Math.cos(phase*2)) + .009*Math.sin(t*1.42);
  const body = hinge(0,0,0,0,sway,bob);
  put(0,body);
  for (let k=0;k<4;k++) legPose(out,base+16*(1+k*3),c,k,stepFor(c,k),sway,bob);
  const look = c.lookYaw || 0, feed = c.headPose || 0;
  const dip = hunter ? .17 : c.species===3 ? .67 : c.species===4 ? .43 : .46;
  let parent = body;
  for (const [k,[y,z]] of necks[c.species].entries()) {
    const nod = Math.sin(t*.77-k*.35)*.009 + Math.cos(phase*2-k*.41)*pace*.008;
    const pitch = -feed*dip*[.5,.36,.14][k] + nod;
    parent = child(parent,hinge(y,z,pitch,Math.sin(t*.46-k*.23)*.017 + look*[.24,.34,.42][k]));
    put(13+k,parent);
  }
  const bite = c.state === 'Attacking' ? Math.sin(Math.min(1,c.attackWindup/.55)*Math.PI) : 0;
  put(16,child(parent,hinge(2.74,c.species===5?-1.778:-2.02,-.038-.37*bite-.058*feed)));
  parent = body;
  const [y,z] = tailRoots[c.species];
  for (let k=0;k<5;k++) {
    const wave = Math.sin(t*.71-k*.58)*.024 + Math.sin(phase-k*.69)*pace*.036;
    const turn = clamp(c.turnRate || 0,-1,1)*(.038-k*.004);
    parent = child(parent,hinge(y,z+tailLengths[c.species]*k/5,.012*Math.cos(t*.68-k*.62),wave+turn));
    put(17+k,parent);
  }
  for (let k=0;k<2;k++) put(22+k,child(body,hinge(2.5,-.94,Math.sin(phase+k*Math.PI)*pace*.15-.09*feed)));
}
