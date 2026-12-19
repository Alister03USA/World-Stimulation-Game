// Downsample highlights before the optical diffusion pass. The interface is DOM
// composited after the canvas, so text and crosshairs remain sharp.
const shader = /*wgsl*/ `
@group(0) @binding(0) var linearClamp: sampler;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@vertex fn vertex(@builtin(vertex_index) idx: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i32(idx & 1u)*4-1), f32(i32(idx >> 1u)*4-1), 0., 1.);
}
@fragment fn extract(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(scene));
  let uv = p.xy / ceil(size * .25);
  var sum = vec3f(0.);
  for (var j = -1; j <= 1; j += 2) {
    for (var i = -1; i <= 1; i += 2) {
      let c = textureSampleLevel(scene,linearClamp,uv + vec2f(f32(i),f32(j))/size,0.).rgb;
      let l = dot(c,vec3f(.24,.65,.11));
      sum += c*c*smoothstep(.7,.98,l);
    }
  }
  return vec4f(sum*.25,1.);
}
@fragment fn composite(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let uv = p.xy / vec2f(textureDimensions(scene));
  let px = 1. / vec2f(textureDimensions(glow));
  let c = textureSampleLevel(scene,linearClamp,uv,0.).rgb;
  var halo = vec3f(0.);
  for (var k = 0; k < 12; k++) {
    let a = f32(k)*2.399963;
    let r = .55 + f32(k)*.38;
    halo += textureSampleLevel(glow,linearClamp,uv + vec2f(cos(a),sin(a))*r*px,0.).rgb;
  }
  let film = sqrt(c*c + (1.-c)*halo*.0085);
  let dither = fract(52.982 * fract(dot(p.xy,vec2f(.06711,.005837)))) - .5;
  return vec4f(film + dither/255.,1.);
}
`;

export async function makeCinema(device, format) {
  const module = device.createShaderModule({code:shader});
  const pipe = entryPoint => device.createRenderPipelineAsync({
    layout:'auto', vertex:{module,entryPoint:'vertex'}, fragment:{module,entryPoint,targets:[{format}]}
  });
  const [extract, composite] = await Promise.all([pipe('extract'),pipe('composite')]);
  const sampler = device.createSampler({minFilter:'linear',magFilter:'linear'});
  let frame, halo, source, blurred, brightBind, filmBind;
  function resize(w,h) {
    frame?.destroy(); halo?.destroy();
    const texture = size => device.createTexture({size,format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT});
    frame=texture([w,h]); halo=texture([Math.ceil(w/4),Math.ceil(h/4)]);
    source=frame.createView(); blurred=halo.createView();
    const bind = (pipeline,items) => device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:items.map((resource,binding)=>({resource,binding}))});
    brightBind=bind(extract,[sampler,source]); filmBind=bind(composite,[sampler,source,blurred]);
  }
  function finish(encoder,output) {
    for (const [pipeline,bind,view] of [[extract,brightBind,blurred],[composite,filmBind,output]]) {
      const pass = encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}]});
      pass.setPipeline(pipeline); pass.setBindGroup(0,bind); pass.draw(3); pass.end();
    }
  }
  return {resize,finish,get source() { return source; }};
}
