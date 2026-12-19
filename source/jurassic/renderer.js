import { makeCinema } from './cinema.js';
import { BONE_COUNT, writeSkeleton } from './skeleton.js';
import { gaitStep } from './wildlife.js';
import { sceneShader, skyShader, waterShader, rainShader, planktonShader } from './shaders.js';
import { weatherAt, writeWeather } from './weather.js';
import { animalTextures as skins } from './assets.js';
import { surfaces } from './surfaces.js';
import { heights, GRID } from './terrain.js';
const animalTextures = [...skins, ...surfaces];
const REST_FEET = [0, 0, 0, 0], REST_CONTACTS = [0, 0, 0, 0, 0, 0, 0, 0];

export function writeTransform(a, offset, o) {
  const yaw = o.renderYaw ?? (o.role ? -(o.yaw ?? 0) : o.yaw ?? 0);
  const s = o.scale ?? 1, c = Math.cos(yaw), n = Math.sin(yaw), cp = Math.cos(o.pitch || 0), sp = Math.sin(o.pitch || 0), cr = Math.cos(o.roll || 0), sr = Math.sin(o.roll || 0);
  a.set([c * cr * s, sr * s, -n * cr * s, 0, (-c * sr * cp + n * sp) * s, cr * cp * s, (n * sr * cp + c * sp) * s, 0, (c * sr * sp + n * cp) * s, -cr * sp * s, (-n * sr * sp + c * cp) * s, 0, o.x || 0, o.y || 0, o.z || 0, 1, o.role && o.role !== 'marine' ? o.id * BONE_COUNT : o.phase || 0, o.gaitStrength ?? Math.min(1, (o.speed || 0) / .45), o.species === undefined ? 0 : o.species + 1, o.material || 0, o.gait || 0, o.headPose || 0, o.stride || 1, o.stepHeight || .18, ...(o.feet || REST_FEET), ...(o.footDrift || REST_CONTACTS)], offset);
  // Wrist rotations are relative to the view. The held tool shares this basis.
  if (o.turn || o.bank) {
    const ct = Math.cos(o.turn), st = Math.sin(o.turn), cb = Math.cos(o.bank), sb = Math.sin(o.bank);
    for (let i=offset; i<offset+3; i++) {
      const x = a[i]*ct - a[i+8]*st, y = a[i+4];
      a[i+8] = a[i]*st + a[i+8]*ct;
      a[i] = x*cb + y*sb;
      a[i+4] = y*cb - x*sb;
    }
  }
}

export function writeLightMatrix(out, offset, x, y, z, light) {
  const [lx, ly, lz] = light, len = Math.hypot(lz, lx), rx = lz / len, rz = -lx / len, fx = -lx, fy = -ly, fz = -lz;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy, r = 90, depth = 230;
  out.set([rx / r, ux / r, fx / depth, 0, 0, uy / r, fy / depth, 0, rz / r, uz / r, fz / depth, 0, -(rx * x + rz * z) / r, -(ux * x + uy * y + uz * z) / r, (115 - fx * x - fy * y - fz * z) / depth, 1], offset);
}

async function makeSurfaceTextures(device) {
  const textures = ['rgba8unorm-srgb', 'rgba8unorm', 'rgba8unorm'].map(format => device.createTexture({ size: [1024, 1024, animalTextures.length], format, mipLevelCount: 11, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }));
  const defaults = [[255, 255, 255, 255], [128, 128, 255, 255], [255, 210, 0, 255]];
  for (let channel = 0; channel < 3; channel++) for (let mip = 0; mip < 11; mip++) {
    const w = Math.max(1, 1024 >> mip), pixels = new Uint8Array(w * w * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set(defaults[channel], i);
    for (let layer = 0; layer < animalTextures.length; layer++) device.queue.writeTexture({ texture: textures[channel], mipLevel: mip, origin: [0, 0, layer] }, pixels, { bytesPerRow: w * 4 }, [w, w, 1]);
  }
  await Promise.all(animalTextures.slice(1).flatMap((channels, layer) => channels.map(async (url, channel) => {
    if (!url) return;
    const blob = await (await fetch(url)).blob(), image = await createImageBitmap(blob, { resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high', colorSpaceConversion: 'none' });
    for (let mip = 0; mip < 11; mip++) {
      const w = Math.max(1, 1024 >> mip), small = mip ? await createImageBitmap(image, { resizeWidth: w, resizeHeight: w, resizeQuality: 'high', colorSpaceConversion: 'none' }) : image;
      device.queue.copyExternalImageToTexture({ source: small }, { texture: textures[channel], mipLevel: mip, origin: [0, 0, layer + 1] }, [w, w]);
      if (mip) small.close();
    }
    image.close();
  })));
  return textures;
}

export async function makeRenderer(canvas, world, creatures, onError) {
  if (!navigator.gpu) throw new Error('WebGPU is unavailable. Try a current Chrome or Edge with hardware acceleration enabled.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU graphics adapter is available. Try Chrome or Edge with hardware acceleration enabled.');
  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', e => onError(e.error.message));
  device.lost.then(info => { if (info.reason !== 'destroyed') onError('The graphics device was lost. Reload to resume your saved expedition.'); });
  const context = canvas.getContext('webgpu'), format = navigator.gpu.getPreferredCanvasFormat(), globals = new Float32Array(76);
  const cinema = await makeCinema(device, format);
  const uniform = device.createBuffer({ size: globals.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const textures = await makeSurfaceTextures(device), sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 4 });
  const shadowTexture = device.createTexture({ size: [2048, 2048], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const dummyShadow = device.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING });
  const compare = device.createSampler({ compare: 'less-equal', minFilter: 'linear', magFilter: 'linear' });
  const relief = device.createTexture({ size: [GRID + 1, GRID + 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: relief }, heights, { bytesPerRow: (GRID + 1) * 4 }, [GRID + 1, GRID + 1]);
  const poses = new Float32Array(creatures.length * BONE_COUNT * 16);
  const palette = device.createBuffer({ size: poses.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 8, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ...[2, 3, 4].map(binding => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } })),
    { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } }
  ] });
  const makeBind = shadow => device.createBindGroup({ layout, entries: [{ binding: 8, resource: { buffer: palette } }, { binding: 7, resource: relief.createView() }, { binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: sampler }, ...textures.map((t, i) => ({ binding: i + 2, resource: t.createView({ dimension: '2d-array' }) })), { binding: 5, resource: shadow.createView() }, { binding: 6, resource: compare }] });
  const bind = makeBind(shadowTexture), shadowBind = makeBind(dummyShadow);
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const modules = [sceneShader, skyShader, waterShader, rainShader, planktonShader].map(code => device.createShaderModule({ code }));
  for (const module of modules) {
    const compilation = await module.getCompilationInfo();
    const errors = compilation.messages.filter(m => m.type === 'error');
    if (errors.length) throw new Error(errors.map(e => `Shader line ${e.lineNum}: ${e.message}`).join('\n'));
  }
  const vertexLayout = { arrayStride: 64, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32' }, { shaderLocation: 10, offset: 40, format: 'float32x2' }, { shaderLocation: 11, offset: 48, format: 'float32x3' }, { shaderLocation: 12, offset: 60, format: 'float32' }] };
  const instanceLayout = { arrayStride: 144, stepMode: 'instance', attributes: [...Array.from({ length: 4 }, (_, i) => ({ shaderLocation: i + 4, offset: i * 16, format: 'float32x4' })), ...[[9, 64], [13, 80], [14, 96], [8, 112], [15, 128]].map(([shaderLocation, offset]) => ({ shaderLocation, offset, format: 'float32x4' }))] };
  const pipe = (module, buffers, water = false, sky = false) => device.createRenderPipelineAsync({
    layout: pipelineLayout, vertex: { module, entryPoint: 'vs', buffers }, fragment: { module, entryPoint: 'fs', targets: [{ format, blend: water ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: !water && !sky, depthCompare: sky ? 'always' : 'less-equal' }, multisample: { count: 4 }
  });
  const [scene, sky, water, rain, plankton] = await Promise.all([pipe(modules[0], [vertexLayout, instanceLayout]), pipe(modules[1], [], false, true), pipe(modules[2], [], true), pipe(modules[3], [], true), pipe(modules[4], [], true)]);
  const shadowPipeline = await device.createRenderPipelineAsync({ layout: pipelineLayout, vertex: { module: modules[0], entryPoint: 'vsShadow', buffers: [vertexLayout, instanceLayout] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 1.4 } });
  const upload = (data, usage) => { const buffer = device.createBuffer({ size: Math.max(4, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(buffer, 0, data); return buffer; };
  const meshes = new Map(Object.entries(world.meshes).map(([name, mesh]) => {
    let radius = 0, top = 0; for (let i = 0; i < mesh.vertices.length; i += 16) { radius = Math.max(radius, Math.hypot(mesh.vertices[i], mesh.vertices[i + 1], mesh.vertices[i + 2])); top = Math.max(top, mesh.vertices[i + 1]); }
    return [name, { vertex: upload(mesh.vertices, GPUBufferUsage.VERTEX), index: upload(mesh.indices, GPUBufferUsage.INDEX), count: mesh.indices.length, radius, top }];
  }));
  const groups = [];
  for (const name of meshes.keys()) {
    const objects = world.objects.filter(o => o.mesh === name || o.detailMesh === name);
    const animals = creatures.filter(o => o.mesh === name), all = [...objects, ...animals];
    if (!all.length) continue;
    const data = new Float32Array(all.length * 36); all.forEach((o, i) => writeTransform(data, i * 36, o));
    groups.push({ name, mesh: meshes.get(name), all, data, buffer: upload(data, GPUBufferUsage.VERTEX), shadowData: new Float32Array(data.length), shadowBuffer: upload(data, GPUBufferUsage.VERTEX), count: all.length, shadowCount: all.length });
  }
  let depth, multisample, width = 0, height = 0, quality = 1, frames = 0, time = 0, lastResize = 0;
  let preset = 'auto';
  const qualityLimit = matchMedia('(pointer:coarse)').matches ? 0.65 : 1;
  function resize() {
    const scale = Math.min(devicePixelRatio, 1.5) * (preset === 'high' ? 1 : preset === 'performance' ? .62 : Math.min(quality, qualityLimit)), aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    let w = Math.max(2, Math.round(canvas.clientWidth * scale)), h = Math.max(2, Math.round(canvas.clientHeight * scale));
    if (w * h > 2560 * 1440) { h = Math.round(Math.sqrt(2560 * 1440 / aspect)); w = Math.round(h * aspect); }
    if (w === width && h === height) return;
    width = canvas.width = w; height = canvas.height = h; depth?.destroy(); multisample?.destroy();
    context.configure({ device, format, alphaMode: 'opaque' });
    cinema.resize(w,h);
    depth = device.createTexture({ size: [w, h], format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    multisample = device.createTexture({ size: [w, h], format, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT });
  }
  function render(player, clock, daylight, damage, dt, fire = null, weather = weatherAt(0), exposure = 1, paused = false) {
    if (!paused && preset === 'auto') { frames++; time += dt; }
    if (time > 2 && clock - lastResize > 3) { const fps = frames / time; if (fps < 43 && quality > .5) quality = Math.max(.55, quality - .1); else if (fps > 56) quality = Math.min(1, quality + .05); frames = 0; time = 0; lastResize = clock; }
    resize();
    const cp = Math.cos(player.pitch), sp = Math.sin(player.pitch), sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
    const fx = sy * cp, fy = sp, fz = -cy * cp, rx = cy, rz = sy, ux = -sy * sp, uy = cp, uz = cy * sp;
    const aspect = width / height, tan = .66, sx = 1 / (tan * aspect), py = 1 / tan, near = .12, far = 1100;
    const a = far / (far - near), b = -far * near / (far - near), x = player.x, y = player.y, z = player.z;
    globals.set([rx * sx, ux * py, fx * a, fx, 0, uy * py, fy * a, fy, rz * sx, uz * py, fz * a, fz, -(rx * x + rz * z) * sx, -(ux * x + uy * y + uz * z) * py, -(fx * x + fy * y + fz * z) * a + b, -(fx * x + fy * y + fz * z)]);
    const angle = (clock / 720) * Math.PI * 2 + .23, sunY = Math.sin(angle), sunX = Math.cos(angle) * .91, sunZ = -.39 + Math.sin(angle)*.16;
    const sunL = Math.hypot(sunX, Math.max(.08, sunY), sunZ);
    globals.set([x, y, z, clock], 16); globals.set([sunX / sunL, Math.max(.08, sunY) / sunL, sunZ / sunL, daylight], 20);
    globals.set([width, height, 1, y < 0 ? 1 : 0, rx, 0, rz, tan * aspect, ux, uy, uz, tan, fx, fy, fz, near, clock / 720, damage, 0, 0], 24);
    writeLightMatrix(globals, 44, x, Math.max(y - 1.7, 0) + 4, z, globals.subarray(20, 23)); globals.set(fire?.burning ? [fire.x, fire.y + .8, fire.z, 1] : [0, 0, 0, 0], 60);
    writeWeather(globals, weather, exposure);
    globals[73] = weather.flash || 0;
    globals[74] = preset === 'performance' ? 0 : 1;
    device.queue.writeBuffer(uniform, 0, globals);
    for (const c of creatures) writeSkeleton(poses, c, clock, gaitStep);
    device.queue.writeBuffer(palette, 0, poses);
    for (const group of groups) {
      let visible = 0, shadowCount = 0;
      const fine = group.name.endsWith('_detail'), clutter = ['litter', 'pebbles', 'seedlings', 'paw', 'claw'].includes(group.name);
      const farLimit = fine ? 22 : ['shell', 'urchin', 'algae', 'fish', 'ammonite', 'belemnite'].includes(group.name) ? 45 : clutter ? 38 : group.name.startsWith('terrain_') ? 650 : ['arch', 'spire'].includes(group.name) ? 400 : ['tree', 'coniferBroad', 'ginkgo'].includes(group.name) ? 260 : ['fern', 'horsetail'].includes(group.name) ? 65 : ['weed', 'cycad'].includes(group.name) ? 85 : 200;
      for (const o of group.all) {
        if (o.active === false) continue;
        const dx = o.x - x, dy = o.y - y, dz = o.z - z, radius = (o.scale || 1) * group.mesh.radius;
        const distance = Math.hypot(dx, dz), shadowLimit = ['fern', 'horsetail', 'weed', 'cycad'].includes(group.name) ? 45 : 135;
        if (!fine && !clutter && !o.noShadow && distance < shadowLimit + radius) writeTransform(group.shadowData, shadowCount++ * 36, o);
        if (group.name === 'seedlings' && distance > (preset === 'performance' ? 10 : 21)) continue;
        const forward = dx * fx + dy * fy + dz * fz;
        if (fine ? distance > 22 : o.detailMesh && distance <= 22) continue;
        if (distance > farLimit + radius || forward < -radius) continue;
        if (Math.abs(dx * rx + dz * rz) > Math.max(0, forward) * tan * aspect + radius * 2) continue;
        if (Math.abs(dx * ux + dy * uy + dz * uz) > Math.max(0, forward) * tan + radius * 2) continue;
        writeTransform(group.data, visible++ * 36, o);
      }
      group.count = visible;
      group.shadowCount = shadowCount;
      if (visible) device.queue.writeBuffer(group.buffer, 0, group.data, 0, visible * 36);
      if (shadowCount) device.queue.writeBuffer(group.shadowBuffer, 0, group.shadowData, 0, shadowCount * 36);
    }
    const encoder = device.createCommandEncoder();
    const shadowPass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowTexture.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
    shadowPass.setBindGroup(0, shadowBind); shadowPass.setPipeline(shadowPipeline);
    for (const group of groups) if (group.shadowCount) { shadowPass.setVertexBuffer(0, group.mesh.vertex); shadowPass.setVertexBuffer(1, group.shadowBuffer); shadowPass.setIndexBuffer(group.mesh.index, 'uint32'); shadowPass.drawIndexed(group.mesh.count, group.shadowCount); }
    shadowPass.end();
    const output = context.getCurrentTexture().createView(), film = preset === 'high' || (preset === 'auto' && quality >= .8);
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: multisample.createView(), resolveTarget: film ? cinema.source : output, loadOp: 'clear', storeOp: 'discard', clearValue: [0.12, .25, .29, 1] }], depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 } });
    pass.setBindGroup(0, bind); pass.setPipeline(sky); pass.draw(3); pass.setPipeline(scene);
    for (const group of groups) if (group.count) { pass.setVertexBuffer(0, group.mesh.vertex); pass.setVertexBuffer(1, group.buffer); pass.setIndexBuffer(group.mesh.index, 'uint32'); pass.drawIndexed(group.mesh.count, group.count); }
    pass.setPipeline(water); pass.draw(160 * 160 * 6);
    if (weather.rain > .005 && exposure > 0 && player.y >= 0) { pass.setPipeline(rain); pass.draw(6 * 640); }
    if (player.y < 0) { pass.setPipeline(plankton); pass.draw(6 * 256); }
    pass.end();
    if (film) cinema.finish(encoder,output);
    device.queue.submit([encoder.finish()]);
  }
  return { render, device, setQuality(value) { preset = value; frames = time = lastResize = 0; }, get size() { return [width, height]; } };
}
