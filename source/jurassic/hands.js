import { surfaceNets, sampler3, clamp, sstep } from '../src/math.js';
import { Geometry } from './geometry.js';

// Millimetres from the wrist (open) or the centre of the handle (closed).
// Each row describes a tapered, elliptical section of the same skin surface.
function handVolume(closed) {
  const step = 2, origin = [-96, -182, -204], nx = 152, ny = 128, nz = 236;
  const field = new Float32Array(nx*ny*nz).fill(-30);
  function segment(a, b, blend) {
    const r = Math.max(a[3], b[3]) + blend + 4;
    const low = origin.map((v,k) => Math.max(0, Math.floor((Math.min(a[k],b[k])-v-r)/step)));
    const high = origin.map((v,k) => Math.ceil((Math.max(a[k],b[k])-v+r)/step));
    const [x0,y0,z0,r0,squash=1] = a;
    const dx = b[0]-x0, dy = (b[1]-y0)/squash, dz = b[2]-z0;
    const inv = 1/(dx*dx + dy*dy + dz*dz);
    for (let z=low[2]; z<=Math.min(nz-1,high[2]); z++) {
      const w = origin[2]+z*step-z0;
      for (let y=low[1]; y<=Math.min(ny-1,high[1]); y++) {
        const v = (origin[1]+y*step-y0)/squash;
        let index = low[0]+nx*(y+ny*z);
        for (let x=low[0]; x<=Math.min(nx-1,high[0]); x++,index++) {
          const u = origin[0]+x*step-x0, t = clamp((u*dx+v*dy+w*dz)*inv,0,1);
          const d = r0+(b[3]-r0)*t - Math.sqrt((u-t*dx)**2+(v-t*dy)**2+(w-t*dz)**2);
          const h = Math.max(0,blend-Math.abs(field[index]-d));
          field[index] = Math.max(field[index],d) + h*h/(4*blend);
        }
      }
    }
  }
  const sweep = (points,blend) => points.slice(1).forEach((b,i)=>segment(points[i],b,blend));
  const digits = [];
  if (closed) {
    sweep([[144,-118,200,48,.85],[91,-61,106,36,.84],[58,-24,47,30,.88],[49,-8,12,23]],10);
    sweep([[52,-9,24,20],[50,-5,-22,19],[49,10,-29,16]],9);
    sweep([[49,12,26,17],[50,17,-28,16]],9);
    // Four knuckles arc over the shaft. The thumb opposes them from below.
    for (let j=0; j<4; j++) {
      const z = [-32,-10,11,30][j], r = [10,10.6,9.6,8.6][j], reach = [0,4,2,-5][j];
      digits.push([[49,12,z,r+3],[37,32,z,r+2],[12,44,z,r],[-14,42,z,r-.8],[-28,30,z,r-.6],[-35,14-reach,z,r-1]]);
    }
    digits.push([[41,-19,5,19],[19,-29,-15,15],[-11,-30,-27,13],[-33,-16,-35,11],[-39,1,-37,10]]);
  } else {
    sweep([[58,-96,209,48,.79],[30,-43,111,38,.74],[4,-6,19,30,.71],[0,0,-12,32]],9);
    sweep([[0,0,-10,30,.62],[0,1,-48,39,.49],[0,2,-62,35]],8);
    sweep([[-15,-7,-27,21,.69],[-20,-8,-52,18]],6);
    sweep([[17,-6,-29,16,.7],[24,-5,-58,16]],6);
    for (let j=0; j<4; j++) {
      const x = [-31,-10,11,30][j], z = [-84,-88,-85,-77][j], y = [5,7,5,1][j];
      const r = [10.4,10.6,9.8,8.6][j], length = [70,78,73,58][j], spread = [-10,-2,6,14][j];
      digits.push([[x*.68,2,-47,15],[x,y,z,r+1.6],[x+spread*.38,y-2,z-length*.26,r-1],
        [x+spread*.63,y-5-j,z-length*.5,r],[x+spread*.88,y-9-j*1.5,z-length*.79,r-1.6],
        [x+spread,y-14-j*2,z-length,r-2]]);
    }
    digits.push([[-19,-6,-31,19],[-38,-11,-49,14],[-50,-15,-68,12],[-61,-19,-85,10.6],[-65,-24,-101,9.5]]);
    for (const finger of digits.slice(0,4)) {
      const [x,y,z] = finger[1];
      sweep([[x*.38,14,-11,3.1],[x*.73,17,-46,3],[x,y+8,z,3.5]],5);
    }
  }
  for (const digit of digits) {
    for (let k=1;k<digit.length;k++) segment(digit[k-1],digit[k],k===1 ? 7 : 1.7);
  }
  if (closed) {
    // Compress skin against the cylindrical handle without puncturing the palm.
    for (let i=0; i<field.length; i++) {
      if (field[i] < -5) continue;
      const x = origin[0]+(i%nx)*step, y = origin[1]+(Math.floor(i/nx)%ny)*step;
      field[i] = Math.min(field[i],Math.sqrt(x*x+(y-7)**2)-27);
    }
  }
  return {field, nx, ny, nz, origin, step, digits};
}

const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const unit = a => a.map(v=>v/Math.hypot(...a));

function fingerDetail(points, j, closed) {
  const tip = points.at(-1), axis = unit(sub(tip,points.at(-2)));
  const up = closed ? [-1,0,0] : j===4 ? [-.58,.81,0] : [0,1,0];
  const back = unit(up.map((v,k)=>v-axis[k]*dot(axis,up)));
  const folds = [1,3,4].map(k=>({p:points[k],dir:unit(sub(points[Math.min(k+1,points.length-1)],points[k-1]))}));
  return {tip,axis,back,folds};
}

// The nail margin and folds are continuous scalar fields, interpolated on the
// skin so they stay attached during flexion. No separate floating nail meshes.
export function sculptHand(closed) {
  const {field,nx,ny,nz,origin,step,digits} = handVolume(closed);
  const {pos,idx} = surfaceNets(field,nx,ny,nz), sample = sampler3(field,nx,ny,nz);
  const detail = digits.map((d,j)=>fingerDetail(d,j,closed));
  const mesh = new Geometry();
  for (let i=0;i<pos.length;i+=3) {
    const u=pos[i], v=pos[i+1], w=pos[i+2];
    const p = [origin[0]+u*step,origin[1]+v*step,origin[2]+w*step], [x,y,z] = p;
    const n = unit([sample(u-.65,v,w)-sample(u+.65,v,w),sample(u,v-.65,w)-sample(u,v+.65,w),sample(u,v,w-.65)-sample(u,v,w+.65)]);
    let nail = -2, fold = 0, flush = 0;
    for (const {tip,axis,back,folds} of detail) {
      const dx=x-tip[0], dy=y-tip[1], dz=z-tip[2], d2=dx*dx+dy*dy+dz*dz;
      if (d2 < 450) {
        const along = dx*axis[0]+dy*axis[1]+dz*axis[2], h = dx*back[0]+dy*back[1]+dz*back[2];
        const across = Math.max(0,d2-along*along-h*h);
        const margin = 1-(across/(tip[3]*.69)**2)**1.5-Math.abs((along+1.9)/(tip[3]*.88))**3;
        nail = Math.max(nail,Math.min(margin,h-3,dot(back,n)*3-1));
        flush = Math.max(flush,1-d2/450);
      }
      for (const {p:q,dir} of folds) {
        const a=x-q[0], b=y-q[1], c=z-q[2], r2=a*a+b*b+c*c;
        if (r2>324) continue;
        const t = a*dir[0]+b*dir[1]+c*dir[2]+.024*(a*a+c*c);
        const crease = Math.exp(-t*t*.56)+.55*Math.exp(-((t-3.2)**2)*.84);
        fold = Math.max(fold,crease*sstep(324,110,r2));
        flush = Math.max(flush,1-r2/324);
      }
    }
    const palm = sstep(.1,-.8,n[1])*sstep(15,-40,z), sun = .85+.15*sstep(-.8,.6,n[1]);
    const skin = [.52+.09*flush+.11*palm,.247-.038*flush+.048*palm,.148-.018*flush+.052*palm];
    const color = skin.map(channel=>channel*sun*(1-.19*fold));
    const flex = closed || x < -49 ? 0 : sstep(-82,-119,z);
    const hingeZ = -.111+.012*sstep(15,44,x);
    mesh.vertex(p.map(c=>c*.001),n,color,56,[nail,fold],[0,0,hingeZ],flex);
  }
  return {vertices:new Float32Array(mesh.vertices), indices:idx.slice()};
}
