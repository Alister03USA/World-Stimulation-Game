// Bake a seamless plate-and-groove height field, with independent occlusion,
// roughness and normal maps. No image downloads or runtime generation.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const width = 1024, cells = 44, heights = new Float32Array(width*width);
const normal = Buffer.alloc(width*width*3), arm = Buffer.alloc(width*width*3);
const clamp = v => Math.min(1, Math.max(0, v));
const hash = (x,y,s) => {
  const n = Math.sin((x+cells)%cells*127.1+(y+cells)%cells*311.7+s*73.4)*43758.5453;
  return n-Math.floor(n);
};
const centres = Array.from({length:cells*cells}, (_,i) => {
  const x=i%cells, y=Math.floor(i/cells);
  return [.14+.72*hash(x,y,2), .14+.72*hash(x,y,3), hash(x,y,4)];
});
for (let i=0;i<heights.length;i++) {
  const x=i%width/width*cells, y=Math.floor(i/width)/width*cells;
  let first=9, second=9, tint=0;
  for(let v=Math.floor(y)-1;v<=Math.floor(y)+1;v++) for(let u=Math.floor(x)-1;u<=Math.floor(x)+1;u++) {
    const [a,b,h]=centres[(v+cells)%cells*cells+(u+cells)%cells];
    const d = (u+a-x)**2 + (v+b-y)**2;
    if (d<first) { second=first; first=d; tint=h; }
    else if(d<second) second=d;
  }
  const edge=clamp((Math.sqrt(second)-Math.sqrt(first)) * 5.7);
  const dome=edge*(2-edge) * (1-.34*first);
  const grain=hash(i%width,Math.floor(i/width),5);
  heights[i]=dome*(.72+.28*tint)+.045*grain;
  arm.set([150+101*edge,213-64*dome+18*grain,255*tint],3*i);
}
const sample=(x,y)=>heights[((y+width)%width)*width+(x+width)%width];
for (let i=0;i<heights.length;i++) {
  const x=i%width, y=Math.floor(i/width);
  const a=sample(x-1,y)-sample(x+1,y), b=sample(x,y+1)-sample(x,y-1);
  const inv=127/Math.hypot(a,b,1.3);
  normal.set([128+a*inv,128+b*inv,128+1.3*inv],3*i);
}
for (const [name,map] of [['normal',normal],['arm',arm]]) {
  const file=fileURLToPath(new URL('../assets/scales-'+name+'.jpg',import.meta.url));
  await sharp(map,{raw:{width,height:width,channels:3}}).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toFile(file);
}
