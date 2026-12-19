export const common = /*wgsl*/`
struct Globals { vp: mat4x4f, camera: vec4f, sun: vec4f, resolution: vec4f, right: vec4f, up: vec4f, forward: vec4f, misc: vec4f, lightVP: mat4x4f, effects: vec4f, weather: vec4f, weatherMotion: vec4f, exposure: vec4f };
@group(0) @binding(0) var<uniform> g: Globals;
@group(0) @binding(1) var surfaceSampler: sampler;
@group(0) @binding(2) var albedoMap: texture_2d_array<f32>;
@group(0) @binding(3) var normalMap: texture_2d_array<f32>;
@group(0) @binding(4) var ormMap: texture_2d_array<f32>;
@group(0) @binding(5) var shadowMap: texture_depth_2d;
@group(0) @binding(6) var shadowSampler: sampler_comparison;
@group(0) @binding(7) var relief: texture_2d<f32>;
const PI: f32 = 3.14159265;
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2f(1., 0.)), u.x), mix(hash(i + vec2f(0., 1.)), hash(i + 1.), u.x), u.y); }
fn sky(rd: vec3f) -> vec3f {
  let day = g.sun.w; let h = pow(max(rd.y, 0.), .5);
  let dusk = (1. - smoothstep(.18, .62, day)) * smoothstep(.1, .23, day);
  let horizon = mix(vec3f(.56, .71, .82), vec3f(1.55, .51, .21), dusk);
  var c = mix(horizon, vec3f(.068, .235, .49), h) * (.012 + .988 * day) + vec3f(.58, .72, 1.) * g.exposure.y;
  let mu = max(dot(rd, g.sun.xyz), 0.);
  c += vec3f(1., .88, .64) * pow(mu, 1200.) * day * 10. * smoothstep(.1,.2,day) * (1. - g.weather.x * .97);
  c += vec3f(.34, .23, .10) * pow(mu, 14.) * day * smoothstep(.1,.2,day) * (1. - g.weather.x);
  if (rd.y > .025) {
    let q = rd.xz / (rd.y + .17) * 2. + g.weatherMotion.yz * g.weatherMotion.x * (.003 + g.weather.w * .006);
    let n = noise(q) * .51 + noise(q * 2.1) * .25 + noise(q * 4.1) * .14 + noise(q * 8.7) * .07 + noise(q * 17.) * .03;
    let cloud = smoothstep(mix(.64, .18, g.weather.x), mix(.84, .48, g.weather.x), n) * smoothstep(.025, .25, rd.y);
    c = mix(c, mix(vec3f(.95, .95, .87), vec3f(.28, .34, .38), g.weather.x) * (.045 + .955 * day), cloud * .94);
    let moon = normalize(vec3f(-.42,.54,.63));
    let moonCos = max(dot(rd,moon),0.);
    let moonlight = (1. - smoothstep(.1,.21,day)) * (1.-cloud);
    c += vec3f(.69,.8,1.) * (smoothstep(.99982,.99989,moonCos)*1.4 + pow(moonCos,310.)*.093) * moonlight;
    c += vec3f(step(.998, hash(floor(rd.xz / max(rd.y, .08) * 350.))) * (1. - smoothstep(.08, .3, day)) * .7 * (1. - cloud));
  }
  return mix(c, vec3f(.48, .56, .57) * (.04 + .96 * day), g.weather.z * .35 * (1. - h));
}
fn dayFactor() -> f32 { return g.sun.w * (1. - g.weather.x * .92); }
fn atmosphere(color: vec3f, wp: vec3f) -> vec3f {
  let v = wp - g.camera.xyz; let d = max(length(v), .001); let rd = v / d; var wet = 0.;
  if (g.camera.y < 0. && wp.y < 0.) { wet = d; }
  else if (g.camera.y < 0.) { wet = d * clamp(-g.camera.y / (wp.y - g.camera.y), 0., 1.); }
  else if (wp.y < 0.) { wet = d * clamp(-wp.y / (g.camera.y - wp.y), 0., 1.); }
  let trans = exp(-vec3f(.105, .041, .028) * wet);
  let depthLight = exp(min(0., g.camera.y) * .035);
  let water = vec3f(.018, .17, .23) * (.2 + .8 * g.sun.w) * depthLight;
  let column = wp.xz - wp.y * g.sun.xz / max(.35, g.sun.y);
  let beams = smoothstep(.27, .84, noise(column * .32 + g.camera.w * .07));
  let shaft = (.16 + pow(max(dot(rd, g.sun.xyz), 0.), 9.)) * (.26 + beams) * .21 * dayFactor();
  let c = color * trans + water * (1. - trans) + vec3f(.22, .38, .35) * shaft * min(wet * .15, 1.) * depthLight;
  let haze = (1. - exp(-max(d - wet, 0.) * (.0019 + g.weather.z * .019))) * mix(.7, .98, g.weather.z);
  let drift = g.weatherMotion.yz*g.camera.w*.24;
  let bank = noise((wp.xz+g.camera.xz)*.015 + drift*.06);
  let low = exp(-max(0., wp.y + g.camera.y - 8.) * .035) * (.46 + bank*1.13);
  let mist = (1. - exp(-max(d - wet, 0.) * .003)) * low * (.55 + g.weather.z);
  let evening = smoothstep(.1,.23,g.sun.w)*(1.-smoothstep(.25,.67,g.sun.w));
  let air = mix(vec3f(.32,.475,.59), mix(vec3f(.97,.79,.54),vec3f(1.7,.64,.29),evening), pow(max(dot(rd, g.sun.xyz), 0.), 4.)) * g.sun.w;
  var result = mix(c, air, clamp(haze + mist, 0., .97));
  // Integrate sun visibility through the near canopy, where the depth map has coverage.
  if (g.exposure.z > .5 && wet < .01 && dayFactor() > .04 && d > 3.) {
    let span = min(d, 64.);
    var lit = 0.;
    for (var j = 0; j < 6; j++) {
      let point = g.camera.xyz + rd * ((f32(j) + .47) * span / 6.);
      let clip = g.lightVP * vec4f(point, 1.);
      let uv = vec2f(.5 + clip.x * .5, .5 - clip.y * .5);
      lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv, clip.z - .0002);
    }
    let scatter = (.045 + .53 * pow(max(dot(rd, g.sun.xyz), 0.), 6.)) * (.39 + g.weather.z + evening*.67);
    result += vec3f(1.,.85,.59) * (lit / 6.) * scatter * dayFactor() * (1. - exp(-span * .039));
  }
  return result;
}
fn display(c0: vec3f, uv: vec2f) -> vec3f {
  let luma = dot(c0,vec3f(.2126,.7152,.0722));
  let warm = (1. - smoothstep(.16,.72,g.sun.w))*smoothstep(.1,.26,g.sun.w);
  let shadows = mix(vec3f(.91,.978,1.045),vec3f(1.),smoothstep(.015,.19,luma));
  let highlights = mix(vec3f(1.),vec3f(1.065,1.015,.91),smoothstep(.15,.85,luma));
  let grade = shadows * highlights * vec3f(1.+warm*.08,1.,1.-warm*.09);
  let x = max(mix(vec3f(luma),c0,.955)*grade*1.12,vec3f(0.));
  var c = clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), vec3f(0.), vec3f(1.));
  c = pow(c, vec3f(1. / 2.2)); let v = uv - .5; c *= 1. - dot(v, v) * .24;
  return mix(c, vec3f(.58, .055, .02), g.misc.y * .35);
}
fn visibility(p: vec3f, normal: vec3f) -> f32 {
  let c = g.lightVP * vec4f(p + normal * .035, 1.); let uv = vec2f(c.x * .5 + .5, .5 - c.y * .5);
  if (any(uv < vec2f(.003)) || any(uv > vec2f(.997)) || c.z < 0. || c.z > 1.) { return 1.; }
  let bias = max(.00009, .00038 * (1. - max(dot(normal, g.sun.xyz), 0.))); var sum = 0.;
  if (g.exposure.z < .5) { return textureSampleCompareLevel(shadowMap, shadowSampler, uv, c.z - bias); }
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { sum += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) / 2048., c.z - bias); } }
  return sum / 9.;
}
`;

export const sceneShader = common + /*wgsl*/`
@group(0) @binding(8) var<storage, read> bones: array<mat4x4f>;
struct Input {
  @location(0) p: vec3f, @location(1) n: vec3f, @location(2) color: vec3f, @location(3) joint: f32,
  @location(4) a: vec4f, @location(5) b: vec4f, @location(6) c: vec4f, @location(7) d: vec4f,
  @location(8) contact0: vec4f, @location(9) params: vec4f, @location(10) uv: vec2f, @location(11) pivot: vec3f, @location(12) weight: f32,
  @location(13) motion: vec4f, @location(14) feet: vec4f, @location(15) contact1: vec4f
};
struct Deformed { p: vec3f, n: vec3f };
fn rotateX(p: vec3f, a: f32) -> vec3f { return vec3f(p.x, p.y * cos(a) - p.z * sin(a), p.y * sin(a) + p.z * cos(a)); }
fn rotateY(p: vec3f, a: f32) -> vec3f { return vec3f(p.x * cos(a) + p.z * sin(a), p.y, -p.x * sin(a) + p.z * cos(a)); }
fn rotateZ(p: vec3f, a: f32) -> vec3f { return vec3f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a), p.z); }
// Interpolate adjacent bind-space bones across the knee, hock, neck and tail.
fn blendBone(a: mat4x4f, b: mat4x4f, w: f32) -> mat4x4f { return a * (1. - w) + b * w; }
fn skinLand(i: Input) -> Deformed {
  let base = u32(i.params.x);
  let species = i.params.z;
  let hunter = species == 2. || species == 6.;
  let root = bones[base];
  var pose = root;
  let y = i.p.y; let z = i.p.z;
  if (i.joint >= 10. && i.joint <= 13.) {
    let first = base + 1u + u32(i.joint - 10.) * 3u;
    let knee = select(i.pivot.y * .55, 1.43, hunter);
    let ankle = select(i.pivot.y * .17, .63, hunter);
    let upper = smoothstep(knee * .78, knee * 1.22, y);
    let lower = smoothstep(ankle * .65, ankle * 1.32, y);
    let leg = blendBone(bones[first+2u], blendBone(bones[first+1u], bones[first], upper), lower);
    pose = blendBone(root, leg, i.weight);
  } else if (i.joint == 14.) {
    let lengthZ = select(select(select(select(4.2, 3.7, species == 6.), 3.4, species == 1.), 5.3, species == 4.), 12.7, species == 5.);
    let segment = clamp((z - i.pivot.z) * 5. / lengthZ, 0., 3.999);
    let k = base + 17u + u32(segment);
    pose = blendBone(root, blendBone(bones[k], bones[k+1u], fract(segment)), i.weight);
  } else if (i.joint == 15. || i.joint == 16.) {
    let progress = select(select(select((-z - 1.2) / .83, (-z - 2.6) / 1.1, species == 1.), (y - 5.2) / 4.6, species == 4.), (-z - 2.7) / 4.65, species == 5.);
    let neck = blendBone(bones[base+13u], bones[base+14u], smoothstep(0., .5, progress));
    let head = blendBone(neck, bones[base+15u], smoothstep(.5, 1., progress));
    pose = blendBone(root, selectHead(head, bones[base+16u], i.joint == 16.), i.weight);
  } else if (i.joint == 17. || i.joint == 18.) {
    pose = blendBone(root, bones[base+22u+u32(i.joint-17.)], i.weight);
  }
  var p = i.p;
  let breath = sin(g.camera.w * 1.48 + f32(base) * .072);
  p.x *= 1. + .014 * breath * smoothstep(.5, 1.75, y) * (1. - smoothstep(.65, 2., abs(z)));
  return Deformed((pose * vec4f(p,1.)).xyz, normalize((pose * vec4f(i.n,0.)).xyz));
}
fn selectHead(head: mat4x4f, jaw: mat4x4f, lower: bool) -> mat4x4f {
  if (lower) { return jaw; }
  return head;
}
fn deform(i: Input) -> Deformed {
  var p = i.p; var normal = i.n; let moving = min(i.params.y, 1.);
  if (i.params.z > .5 && i.params.z < 6.5 && i.params.z != 3.) { return skinLand(i); }
  if (i.joint == 56. && i.weight > 0.) {
    let curl = i.params.x * i.weight;
    p = i.pivot + rotateX(p - i.pivot, curl);
    normal = rotateX(normal, curl);
  }
  if (i.joint == 16.) {
    let hinge = select(vec3f(0., 2.74, -2.02), vec3f(0., .13, -2.77), i.params.z == 3.);
    let jawHinge = vec3f(hinge.xy, select(hinge.z, hinge.z * .88, i.params.z == 6.));
    let angle = -.24 * i.motion.y; p = jawHinge + rotateX(p - jawHinge, angle); normal = rotateX(normal, angle);
  }
  if (i.joint == 14. || i.joint == 15. || i.joint == 16.) {
    let angle = sin(g.camera.w * select(.56, .25, i.joint >= 15.) + i.params.x + p.z * .12) * select(.065, .025, i.joint >= 15.);
    p = mix(p, i.pivot + rotateY(p - i.pivot, angle), i.weight); normal = normalize(mix(normal, rotateY(normal, angle), i.weight));
    if (i.joint >= 15.) { let dip = i.motion.y * select(select(.32, .12, i.params.z == 4.), .035, i.params.z == 2. || i.params.z == 3. || i.params.z == 6.); p = mix(p, i.pivot + rotateX(p - i.pivot, -dip), i.weight); normal = normalize(mix(normal, rotateX(normal, -dip), i.weight)); }
  }
  if (i.joint >= 6. && i.joint <= 9.) {
    let side = select(1., -1., i.joint == 7. || i.joint == 9.); let stroke = i.motion.x + select(0., .3, i.joint >= 8.);
    let angle = sin(stroke) * .38 * side; let twist = cos(stroke) * .14;
    p = i.pivot + rotateZ(rotateX(p - i.pivot, twist * i.weight), angle); normal = rotateZ(rotateX(normal, twist * i.weight), angle);
  }
  if (i.joint == 52.) {
    let h = clamp(p.y * 1.45, 0., 1.); let t = g.camera.w * 9. + i.d.x * 7.;
    p.x += h * (.075 * sin(t + p.y * 8.) + .08 * g.weather.w);
    p.z += h * .07 * cos(t * .65 + p.y * 10.);
    p.y *= 1. + .21 * sin(t + i.d.z * 13.);
  }
  if (i.joint == 54.) { p.x += sin(i.motion.x + p.z * 5.) * .045; }
  if (i.joint == 30.) {
    let wind = sin(g.camera.w * .75 + i.d.x * .055 + i.d.z * .08) + .35 * sin(g.camera.w * 1.7 + p.x * .4);
    p.x += wind * min(p.y, 25.) * .012 * (.5 + g.weather.w * 2.); p.z += sin(g.camera.w * .6 + i.d.x * .04) * p.y * .006 * (.5 + g.weather.w * 2.);
    let flutter = sin(g.camera.w * 2.3 + i.pivot.x * 3. + i.pivot.z * 2.) * .018 * i.weight;
    p.y += flutter; normal = rotateZ(normal, flutter * .6);
  }
  if (i.joint == 42. && i.params.z < .5 && p.y < .8) {
    let tx = clamp(abs(p.x) * .5, 0., 1.); let tz = clamp(abs(p.z) * .5, 0., 1.);
    let height = select(i.feet.y, i.feet.x, p.x >= 0.) * tx + select(i.feet.w, i.feet.z, p.z >= 0.) * tz;
    p.y += height * (1. - smoothstep(.35, .8, i.p.y));
  }
  if (i.joint >= 48. && i.joint <= 51. && p.y < 0.) { p.y = i.feet[i32(i.joint) - 48] - .05; }
  if (i.params.z > .5) {
    let torso = smoothstep(.2, 1.35, p.y) * (1. - smoothstep(.8, 3.2, abs(p.z)));
    p.x *= 1. + sin(g.camera.w * 1.55 + i.params.x) * (.004 + .013 * torso);
  }
  var result: Deformed; result.p = p; result.n = normal; return result;
}
struct Output {
  @builtin(position) position: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) color: vec3f,
  @location(3) uv: vec2f, @location(4) local: vec3f, @location(5) @interpolate(flat) material: vec3f, @location(6) localNormal: vec3f, @location(7) @interpolate(flat) surface: f32
};
@vertex fn vs(i: Input) -> Output {
  let d = deform(i); let m = mat4x4f(i.a, i.b, i.c, i.d); let wp = m * vec4f(d.p, 1.);
  var o: Output; o.position = g.vp * wp; o.world = wp.xyz; o.normal = normalize((m * vec4f(d.n, 0.)).xyz);
  o.color = i.color; o.uv = i.uv; o.local = i.p; o.localNormal = i.n; o.surface = i.joint; o.material = vec3f(i.params.w, i.params.z, select(0., 1., i.joint == 30.)); return o;
}
@vertex fn vsShadow(i: Input) -> @builtin(position) vec4f { let d = deform(i); return g.lightVP * mat4x4f(i.a, i.b, i.c, i.d) * vec4f(d.p, 1.); }
struct Finish { color: vec3f, normal: vec3f, occlusion: f32, roughness: f32 };
fn materialAt(uv: vec2f, dx: vec2f, dy: vec2f, id: i32) -> Finish {
  let color = textureSampleGrad(albedoMap, surfaceSampler, uv, id, dx, dy).rgb;
  let normal = textureSampleGrad(normalMap, surfaceSampler, uv, id, dx, dy).rgb * 2. - 1.;
  let arm = textureSampleGrad(ormMap, surfaceSampler, uv, id, dx, dy).rgb;
  return Finish(color, normal, arm.r, arm.g);
}
fn fresnel(f0: vec3f, cosine: f32) -> vec3f { return f0 + (1. - f0) * pow(1. - cosine, 5.); }
@fragment fn fs(i: Output, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let layer = i32(i.material.x + .5); let species = i.material.y; let leaf = i.material.z;
  let sampled = textureSample(albedoMap, surfaceSampler, i.uv, layer).rgb;
  let packedNormal = textureSample(normalMap, surfaceSampler, i.uv, layer).xyz * 2. - 1.;
  let orm = textureSample(ormMap, surfaceSampler, i.uv, layer).rgb;
  var normal = normalize(i.normal) * select(-1., 1., front); var albedo = i.color; var roughness = .85; var ao = 1.;
  let dp1 = dpdx(i.world); let dp2 = dpdy(i.world); let duv1 = dpdx(i.uv); let duv2 = dpdy(i.uv);
  let frequency = select(select(1.6, 1., species == 5.), 2.8, species == 3.); let q = i.local * frequency; let qx = dpdx(q); let qy = dpdy(q);
  let nearDetail = 1. - smoothstep(8., 32., length(i.world - g.camera.xyz)); let uvFootprint = max(length(duv1), length(duv2));
  let eye = layer == 3 && i.uv.x < -50. && i.uv.y > 10.;
  var pool = 0.;
  if (layer == 3) {
    let weights0 = pow(abs(normalize(i.localNormal)), vec3f(4.)); let weights = weights0 / max(dot(weights0, vec3f(1.)), .001);
    let skin = textureSampleGrad(albedoMap, surfaceSampler, q.yz, 3, qx.yz, qy.yz).rgb * weights.x + textureSampleGrad(albedoMap, surfaceSampler, q.xz, 3, qx.xz, qy.xz).rgb * weights.y + textureSampleGrad(albedoMap, surfaceSampler, q.xy, 3, qx.xy, qy.xy).rgb * weights.z;
    let detail = clamp(dot(skin, vec3f(.2126, .7152, .0722)) * 2.8, .55, 1.35); let mask = select(1., 0., i.uv.x < -50.);
    albedo *= mix(1., mix(1., detail, select(.58, .22, species == 3.)), mask); roughness = select(.66, .39, species == 3.);
    let folds = sin(i.local.z * 23. + i.local.y * 9. + noise(i.local.yz * 4.) * 6.);
    let ridges = vec3f(noise(q.yz * 43.), noise(q.xz * 43.), noise(q.xy * 43.)) - .5;
    normal = normalize(normal + (ridges * .32 + vec3f(.02, .03, .055) * folds) * nearDetail * mask);
    albedo *= 1. - mask * nearDetail * .11 * smoothstep(.65, 1., folds);
    if (mask == 0. && dot(albedo, vec3f(1.)) < .22) { roughness = .18; }
  } else if (layer > 0) {
    let tangent = dp1 * duv2.y - dp2 * duv1.y; let bitangent = dp2 * duv1.x - dp1 * duv2.x;
    if (dot(tangent, tangent) > 1e-12 && dot(bitangent, bitangent) > 1e-12) {
      let t = normalize(tangent); let b = normalize(bitangent); normal = normalize(t * packedNormal.x * .7 + b * packedNormal.y * .7 + normal * packedNormal.z);
    }
    albedo = sampled; roughness = clamp(orm.g, .48, .98); ao = mix(.8, 1., orm.r);
  } else if (species > .5) {
    let stripe = smoothstep(.24, .68, noise(i.local.yz * vec2f(.8, 1.4)) + sin(i.local.z * 2.1 + i.local.y * .7) * .18);
    let scales = noise(i.local.xz * 37. + i.local.y * 13.); let belly = 1. - smoothstep(-.7, .1, normal.y);
    albedo *= mix(.55, 1.15, stripe) * (.85 + .25 * scales);
    albedo = mix(albedo, vec3f(.48, .43, .30), belly * .65);
    normal = normalize(normal + vec3f(noise(i.local.yz * 35.) - .5, noise(i.local.xz * 35.) - .5, scales - .5) * .095);
    roughness = .74;
  } else {
    let n = noise(i.world.xz * 3.1 + i.world.y * .4); let broadNoise = noise(i.world.xz * .22);
    albedo *= (.81 + .19 * broadNoise + n * .17);
    if (i.surface == 40.) {
      let p = i.world.xz; let forest = i.uv.x; let moisture = i.uv.y; let slope = 1. - abs(normal.y);
      let patches = noise(p * .38); let grain = noise(p * 47.); let grit = smoothstep(.76, .92, noise(p * 14.));
      let sand = 1. - smoothstep(.6, 4., i.world.y); let mud = moisture * (1. - smoothstep(1., 6., i.world.y));
      let ripples = sin(p.x * 8. + sin(p.y * 1.8) * 2.) * .025 * sand * nearDetail;
      albedo *= .91 + patches * .15 + ((grain - .5) * .17 + grit * .12 + ripples) * nearDetail;
      albedo = mix(albedo, vec3f(.12, .105, .065) * (.8 + patches * .35), mud * .44);
      let moss = smoothstep(.55, .76, patches) * forest * moisture * (1. - smoothstep(.4, .65, slope));
      albedo = mix(albedo, vec3f(.11, .15, .045), moss * .5); roughness = mix(.94, .58, mud);
      let beach = 1. - smoothstep(1.4, 5.8, i.world.y + patches * 1.2);
      let floorTex = materialAt(p * .36, dp1.xz * .36, dp2.xz * .36, 4);
      let other = materialAt(p.yx * .28, dp1.zx * .28, dp2.zx * .28, select(8, 5, beach > .001));
      let amount = select(smoothstep(.34, .78, patches * .67 + broadNoise * .33) * forest, beach, beach > .001);
      let tint = mix(vec3f(.78, 1.16, .75), vec3f(1.35, 1.23, 1.08), beach);
      let base = mix(floorTex.color, other.color, amount);
      albedo = mix(base * tint, albedo * (.32 + base * 3.6), .35);
      ao = mix(floorTex.occlusion, other.occlusion, amount) * (1. - .24 * forest);
      roughness = mix(floorTex.roughness, other.roughness, amount);
      let bump = mix(floorTex.normal.xy, other.normal.yx, amount);
      pool = smoothstep(.66, .94, g.weatherMotion.w) * (1. - smoothstep(.002, .025, slope)) * smoothstep(.54, .70, patches + grain * .04) * smoothstep(0., 1., i.world.y);
      normal = normalize(mix(normal + vec3f(bump.x, 0., -bump.y) * .82, vec3f(0., 1., 0.), pool));
      roughness = mix(roughness, .14, pool);
    } else if (i.surface == 41.) {
      let axis = abs(normal);
      let plane = select(select(vec3f(1., 0., 0.), vec3f(0., 0., 1.), axis.x > axis.z), vec3f(1., 0., 0.), axis.y > .68);
      let vertical = select(vec3f(0., 1., 0.), vec3f(0., 0., 1.), axis.y > .68);
      let rock = materialAt(vec2f(dot(i.world, plane), dot(i.world, vertical)) * .33, vec2f(dot(dp1, plane), dot(dp1, vertical)) * .33, vec2f(dot(dp2, plane), dot(dp2, vertical)) * .33, 7);
      albedo *= rock.color * 3.4 + .24; ao = rock.occlusion;
      normal = normalize(normal + (plane * rock.normal.x - vertical * rock.normal.y) * .73);
      let layers = sin(i.world.y * 8. + noise(i.world.xz * 2.) * 2.); let mineral = noise(i.world.xz * 17. + i.world.y * 9.);
      albedo *= .84 + .19 * noise(i.world.xz * .7 + i.world.y) + (mineral - .5) * .20 * nearDetail;
      albedo *= 1. - smoothstep(.86, 1., abs(layers)) * .13 * nearDetail;
      let damp = 1. - smoothstep(.1, 2.8, i.world.y); roughness = mix(.87, .48, damp); albedo *= 1. - damp * .25;
      albedo = mix(albedo, vec3f(.13, .17, .065), smoothstep(.55, .8, noise(i.world.xz * .9)) * max(normal.y, 0.) * .3);
    } else if (i.surface == 42. || i.surface == 44.) {
      let a = select(atan2(i.local.x, i.local.z), atan2(i.local.x, i.local.y - .34), i.surface == 44.); let along = select(i.local.y, i.local.z, i.surface == 44.);
      let barkUV = vec2f(a / PI, -along * .56);
      let bark = materialAt(barkUV, vec2f(length(dp1.xz), dp1.y) * .56, vec2f(length(dp2.xz), dp2.y) * .56, 6);
      albedo *= vec3f(.23) + bark.color * 5.1;
      normal = normalize(normal + vec3f(normal.z * bark.normal.x, bark.normal.y, -normal.x * bark.normal.x) * .76);
      ao = bark.occlusion;
      let furrows = noise(vec2f(a * 19., along * 1.4)); let splits = smoothstep(.68, .85, noise(vec2f(a * 37., along * .75)));
      albedo *= .65 + furrows * .65 - splits * .17 * nearDetail;
      let moss = (1. - smoothstep(.2, 2., i.local.y)) * smoothstep(.43, .75, noise(i.world.xz * 2.));
      albedo = mix(albedo, vec3f(.12, .15, .045), moss * .42); roughness = .91;
    } else if (i.surface == 45.) {
      let r = length(i.uv); let rings = sin(r * 65. + noise(i.uv * 7.) * 2.);
      albedo *= mix(.92, .83 + smoothstep(-.4, .5, rings) * .19, 1. - smoothstep(.02, .12, uvFootprint)); roughness = .94;
    } else if (leaf > .5) {
      let veinWidth = max(.025, uvFootprint * 1.2); let midrib = 1. - smoothstep(veinWidth, veinWidth * 2., abs(i.uv.x));
      let vein = 1. - smoothstep(.055 + uvFootprint, .13 + uvFootprint, abs(sin((i.uv.y * 11. - abs(i.uv.x) * 2.) * PI)));
      let detail = 1. - smoothstep(.025, .12, uvFootprint); albedo *= 1. + (midrib * .18 + vein * .09) * detail;
      albedo *= .93 + noise(i.local.xz * 30. + i.local.y * 11.) * .10 * nearDetail; roughness = .72;
    } else if (i.surface == 43.) { albedo *= .82 + noise(i.world.xz * 28.) * .35; roughness = .98; }
  }
  if (i.surface == 58.) {
    let uv = vec2f(i.local.x + i.local.z, i.local.y + i.local.z * .35);
    let grain = noise(uv * vec2f(6., 96.) + noise(uv * 9.) * 1.6);
    albedo *= .55 + .55 * grain + .21 * noise(uv * 32.);
    roughness = .81;
  }
  if (i.surface == 57.) {
    albedo *= .84 + .32 * noise(i.world.xz * 64.);
    roughness = .67;
  }
  if (i.surface == 56.) {
    let point = i.local * 1000.;
    let skinUV = point.xz + point.y * vec2f(.41,.72);
    let pores = noise(skinUV*1.7);
    let pigment = noise(skinUV*.09);
    let nail = smoothstep(-.18,.17,i.uv.x);
    let cuticle = 1.-smoothstep(.02,.34,abs(i.uv.x));
    let dirt = smoothstep(.63,.89,noise(skinUV*.18)+pores*.11);
    albedo = i.color * (.91 + pigment*.13 + pores*.065 - .16*dirt);
    albedo = mix(albedo,vec3f(.72,.406,.303),nail) * (1.-cuticle*.22);
    roughness = mix(.58+pores*.08,.32,nail) - g.weatherMotion.w*.16;
    let grain = vec3f(pores,noise(skinUV.yx*1.3),noise(skinUV*1.1))-.5;
    normal = normalize(normal + grain*(.08+.09*i.uv.y)*(1.-nail));
  }
  if (species > .5 && species < 6.5 && species != 3. && nearDetail > .01 && i.uv.x > -50.) {
    // Rest-space projection follows the skin. Derivatives convert the scale slopes
    // to the deformed surface frame without a seam at the dominant axis.
    let coord = q * .68; let dx = qx * .68; let dy = qy * .68;
    let wn = pow(abs(i.localNormal), vec3f(4.)); let w = wn / max(.001, wn.x + wn.y + wn.z);
    let sx = textureSampleGrad(normalMap,surfaceSampler,coord.yz,3,dx.yz,dy.yz).xy * 2. - 1.;
    let sy = textureSampleGrad(normalMap,surfaceSampler,coord.xz,3,dx.xz,dy.xz).xy * 2. - 1.;
    let sz = textureSampleGrad(normalMap,surfaceSampler,coord.xy,3,dx.xy,dy.xy).xy * 2. - 1.;
    let slope = vec3f(0.,sx.x,-sx.y)*w.x + vec3f(sy.x,0.,-sy.y)*w.y + vec3f(sz.x,-sz.y,0.)*w.z;
    let a = cross(dp2,normal); let b = cross(normal,dp1); let det = dot(dp1,a);
    let gradient = (dot(slope,dx)*a + dot(slope,dy)*b) * sign(det) / max(abs(det),1e-9);
    let strength = nearDetail * select(.48,.78,layer == 3);
    normal = normalize(normal + gradient * strength / max(1.,length(gradient)));
    let plates = textureSampleGrad(ormMap,surfaceSampler,coord.yz,3,dx.yz,dy.yz).rgb*w.x +
      textureSampleGrad(ormMap,surfaceSampler,coord.xz,3,dx.xz,dy.xz).rgb*w.y +
      textureSampleGrad(ormMap,surfaceSampler,coord.xy,3,dx.xy,dy.xy).rgb*w.z;
    ao *= mix(1., plates.x, strength);
    roughness = mix(roughness,plates.y,strength*.65);
    albedo *= 1. + ((plates.z - .5)*.28 + (plates.x-1.)*.55)*strength;
    let wetSkin = g.weatherMotion.w * (.4 + .6 * max(normal.y,0.));
    roughness = mix(roughness,.32,wetSkin); albedo *= 1. - wetSkin*.16;
  }
  if (eye) { roughness = .13; }
  let damp = g.weatherMotion.w * max(normal.y, .15) * select(0., 1., i.surface >= 30. && i.surface <= 45.);
  albedo *= 1. - damp * .22; roughness = mix(roughness, max(.24, roughness * .6), damp);
  let light = g.sun.xyz; let view = normalize(g.camera.xyz - i.world); let halfVector = normalize(light + view);
  let nl = max(dot(normal, light), 0.); let nv = max(dot(normal, view), .001); let nh = max(dot(normal, halfVector), 0.); let vh = max(dot(view, halfVector), 0.);
  let alpha = roughness * roughness; let a2 = alpha * alpha; let den = nh * nh * (a2 - 1.) + 1.; let distribution = a2 / max(PI * den * den, .0001);
  let k = (roughness + 1.) * (roughness + 1.) / 8.; let geometry = nv / (nv * (1. - k) + k) * nl / max(nl * (1. - k) + k, .001);
  let f = fresnel(vec3f(.035), vh); let specular = f * distribution * geometry / max(4. * nv * nl, .001);
  let shadow = visibility(i.world, normal); let day = g.sun.w;
  let depthLight = exp(min(0., i.world.y) * .035);
  let sunlight = mix(vec3f(3.9, 1.82, .84), vec3f(3.45, 3.15, 2.83), smoothstep(.14, .72, day));
  let radiance = mix(vec3f(.65, 1., 1.7), sunlight, smoothstep(.1, .22, day)) * day * (1. - g.weather.x * .82) * depthLight; let diffuse = albedo * (1. - f) / PI;
  let up = normal.y * .5 + .5;
  // Scattered skylight fades more slowly than direct sun in the last daylight.
  let twilight = smoothstep(.10,.24,day) * (1. - smoothstep(.34,.78,day));
  let ambient = mix(vec3f(.075,.065,.048), vec3f(.16,.215,.27), up) * (.10 + .90 * day + .32 * twilight) * (1. - g.weather.x * .2);
  var color = (diffuse + specular) * radiance * nl * shadow + albedo * ambient * ao * depthLight;
  if (i.surface == 56.) {
    let wrap = max(0.,dot(normal,light)+.36)/1.36;
    let scatter = albedo * vec3f(.42,.22,.16) * (wrap - nl) * radiance * shadow;
    color += scatter + albedo * vec3f(.16,.126,.11) * (.13+.87*day) * depthLight;
  }
  color += vec3f(.72, .83, 1.) * albedo * g.exposure.y * up;
  if (pool > .001) { color = mix(color, sky(reflect(-view, normal)), pool * (.18 + .69 * pow(1. - nv, 4.))); }
  if (species > .5) {
    let rim = pow(1. - clamp(nv,0.,1.), 3.);
    let bounce = mix(vec3f(.125,.09,.047), vec3f(.19,.30,.42), up);
    let skyFill = day + .45 * twilight;
    let edge = mix(vec3f(.58,.76,1.), vec3f(1.,.62,.31), twilight * max(0.,dot(-view,light)));
    color += (albedo * bounce * .32 + edge * rim * (.018 + .068 * up)) * skyFill * ao * depthLight;
    if (eye) {
      let reflection = reflect(-view,normal);
      let glint = pow(max(dot(reflection,normalize(vec3f(-.38,.71,-.22))),0.),80.);
      color += (vec3f(.57,.72,.92)*smoothstep(.24,1.,reflection.y)*.2 + glint*.91) * day;
    }
  }
  let fireVector = g.effects.xyz - i.world; let fireDistance = length(fireVector);
  color += albedo * vec3f(3.8, 1.5, .35) * g.effects.w * (.92 + .08 * sin(g.camera.w * 13.) + .07 * cos(g.camera.w * 23.)) * max(0., dot(normal, normalize(fireVector + vec3f(0., .001, 0.)))) / (1. + fireDistance * fireDistance * .55);
  if (i.surface == 52.) { color = mix(vec3f(6., 2.2, .34), vec3f(2.2, .19, .012), smoothstep(.08, .61, i.local.y)) * (1. + sin(g.camera.w * 11. + i.local.y * 5.) * .16); }
  if (i.surface == 53.) {
    color = vec3f(.25, .24, .21) * (.4 + g.sun.w * .6);
    let density = (.14 + .24 * noise(i.world.xz * 11. + g.camera.w * .37)) * abs(dot(view, normal));
    if (hash(floor(i.position.xy)) > density) { discard; }
  }
  if (i.surface == 46.) { color = i.color * 1.5; if (fract((i.position.x + i.position.y) * .18) > .55) { discard; } }
  color += albedo * leaf * max(dot(-normal, light), 0.) * radiance * shadow * .09;
  if (i.world.y < 0.) {
    let p = i.world.xz * .75 + vec2f(g.camera.w * .3, sin(g.camera.w * .2)); let caustic = pow(max(0., sin(p.x + sin(p.y)) * sin(p.y + cos(p.x))), 5.);
    color += albedo * vec3f(.25, .45, .39) * caustic * exp(i.world.y * .065) * day * shadow;
  }
  return vec4f(display(atmosphere(color, i.world), i.position.xy / g.resolution.xy), 1.);
}
`;

export const skyShader = common + /*wgsl*/`
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1), 1., 1.); }
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let uv = p.xy / g.resolution.xy; let q = vec2f(uv.x * 2. - 1., 1. - uv.y * 2.);
  let rd = normalize(g.forward.xyz + g.right.xyz * q.x * g.right.w + g.up.xyz * q.y * g.up.w);
  let surfaceShimmer = .85 + .15 * sin(rd.x * 37. + rd.z * 29. + g.camera.w * 1.6);
  let color = select(sky(rd), vec3f(.015, .17, .23) * (.25 + .75 * g.sun.w) * exp(min(0., g.camera.y) * .025) * (1. + max(rd.y, 0.) * surfaceShimmer * .65), g.camera.y < 0.);
  return vec4f(display(color, uv), 1.);
}
`;

export const waterShader = common + /*wgsl*/`
struct WaterOutput { @builtin(position) position: vec4f, @location(0) world: vec3f };
// Quadratic spacing keeps the wave mesh dense beside the swimmer and sparse offshore.
@vertex fn vs(@builtin(vertex_index) i: u32) -> WaterOutput {
  let cell = i / 6u;
  let corner = array<vec2f,6>(vec2f(0.,0.), vec2f(1.,0.), vec2f(0.,1.), vec2f(0.,1.), vec2f(1.,0.), vec2f(1.,1.));
  let q = (vec2f(f32(cell % 160u), f32(cell / 160u)) + corner[i % 6u] - 80.) / 80.;
  let delta = q * (29. + q * q * 1120.);
  let p = g.camera.xz + delta;
  let t = g.camera.w;
  let fade = smoothstep(.6, 3., length(delta)) * (1. - smoothstep(28., 110., length(delta)));
  let swell = sin(p.x * .35 + t) * .13 + sin(p.y * .30 + t * .7) * .16 + sin(dot(p,vec2f(.84,.46)) - t * 1.45) * .046;
  var o: WaterOutput;
  o.world = vec3f(p.x, swell * fade * (.46 + g.weather.w), p.y);
  o.position = g.vp * vec4f(o.world, 1.); return o;
}
@fragment fn fs(i: WaterOutput) -> @location(0) vec4f {
  let t = g.camera.w; let p = i.world.xz;
  let grid = clamp((p + 640.) * .5, vec2f(0.), vec2f(639.999));
  let cell = vec2i(grid); let f = fract(grid);
  let depth = -mix(mix(textureLoad(relief, cell, 0).r, textureLoad(relief, cell + vec2i(1, 0), 0).r, f.x),
                   mix(textureLoad(relief, cell + vec2i(0, 1), 0).r, textureLoad(relief, cell + vec2i(1, 1), 0).r, f.x), f.y);
  let chop = noise(p * 1.6 + t * .37) + .48 * noise(p * 5.3 - t * .75);
  let crest = sin(depth * 6. + t * 1.9 + chop * 1.8);
  let foam = (1. - smoothstep(.06, 1.6, depth)) * smoothstep(.47, 1., crest + .36 * chop) * smoothstep(.22, .9, chop);
  let oblique = cos(dot(p,vec2f(.84,.46)) - t * 1.45);
  let slope = -vec2f(cos(p.x * .35 + t) * .046 + oblique * .039, cos(p.y * .30 + t * .7) * .048 + oblique * .021);
  let small = vec2f(noise(p * 3.1 + t * .56), noise(p * 4.5 - t * .32)) - .5;
  let rainRipple = sin(p.x * 22. + t * 16.) * cos(p.y * 19. - t * 13.) * g.weather.y * .025;
  var normal = normalize(vec3f(small.x * .095 + slope.x * (.65 + g.weather.w) + rainRipple, 1., small.y * .095 + slope.y * (.65 + g.weather.w) - rainRipple)); let view = normalize(g.camera.xyz - i.world); let below = g.camera.y < 0.; if (below) { normal = -normal; }
  let fresnel = .04 + .96 * pow(1. - abs(dot(view, normal)), 4.); let reflection = sky(reflect(-view, normal));
  let sparkle = pow(max(dot(reflect(-g.sun.xyz, normal), view), 0.), 260.) * g.sun.w * (1. - g.weather.x * .95);
  let sea = mix(vec3f(.035, .34, .27), vec3f(.008, .072, .13), smoothstep(.35, 14., depth)) * (.18 + .82 * g.sun.w);
  var color = mix(sea, reflection, fresnel * .85) + vec3f(1., .85, .57) * sparkle * 3.;
  color = mix(color, vec3f(.82, .94, .92) * g.sun.w, foam * .9);
  if (below) { color = mix(vec3f(.10, .32, .39), reflection * .7, fresnel); }
  return vec4f(display(atmosphere(color, i.world), i.position.xy / g.resolution.xy), select(mix(.2, .86, smoothstep(0., 6., depth)) + fresnel * .13 + foam * .5, .70, below));
}
`;

// A fixed pool of depth-tested world-space streaks, without per-frame particle allocations.
export const rainShader = common + /*wgsl*/`
struct RainOutput { @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) alpha: f32, @location(2) worldY: f32 };
@vertex fn vs(@builtin(vertex_index) index: u32) -> RainOutput {
  let id = f32(index / 6u); let seed = vec2f(id, id * .73);
  let corners = array<vec2f, 6>(vec2f(-1., 0.), vec2f(1., 0.), vec2f(-1., 1.), vec2f(-1., 1.), vec2f(1., 0.), vec2f(1., 1.));
  let uv = corners[index % 6u]; let t = g.weatherMotion.x; let drift = g.weatherMotion.yz * g.weather.w * 3.;
  let xz = fract((vec2f(hash(seed), hash(seed + 17.)) * 40. + drift * t - g.camera.xz) / 40.) * 40. + g.camera.xz - 20.;
  let y = fract((hash(seed + 41.) * 30. - t * (12. + hash(seed + 9.) * 4.) - g.camera.y) / 30.) * 30. + g.camera.y - 10.;
  let size = .3 + hash(seed + 3.) * .35; let point = vec3f(xz.x, y, xz.y) + vec3f(drift.x, -14., drift.y) * (uv.y * size / 14.) + g.right.xyz * uv.x * .009;
  let distance = length(point - g.camera.xyz); var o: RainOutput; o.position = g.vp * vec4f(point, 1.); o.uv = uv; o.worldY = point.y;
  o.alpha = smoothstep(.4, 2., distance) * (1. - smoothstep(15., 22., distance)) * smoothstep(hash(seed + 81.) - .1, hash(seed + 81.) + .1, g.weather.y) * g.exposure.x;
  return o;
}
@fragment fn fs(i: RainOutput) -> @location(0) vec4f {
  if (i.worldY < 0.) { discard; }
  let opacity = (1. - abs(i.uv.x)) * sin(i.uv.y * PI) * i.alpha * .45;
  return vec4f(vec3f(.48, .59, .65) * (.25 + g.sun.w * .65), opacity);
}
`;

export const planktonShader = common + /*wgsl*/`
struct Particle { @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) alpha: f32, @location(2) y: f32 };
@vertex fn vs(@builtin(vertex_index) index: u32) -> Particle {
  let id = f32(index / 6u); let seed = vec2f(id, id * .79); let t = g.camera.w;
  let corners = array<vec2f, 6>(vec2f(-1., -1.), vec2f(1., -1.), vec2f(-1., 1.), vec2f(-1., 1.), vec2f(1., -1.), vec2f(1., 1.)); let uv = corners[index % 6u];
  let initial = vec3f(hash(seed), hash(seed + 8.), hash(seed + 21.)) * 24.;
  let center = fract((initial + vec3f(t * .035, t * .015, sin(t * .03 + id) * .4) - g.camera.xyz) / 24.) * 24. + g.camera.xyz - 12.;
  let point = center + (g.right.xyz * uv.x + g.up.xyz * uv.y) * (.009 + hash(seed + 3.) * .015);
  var o: Particle; o.position = g.vp * vec4f(point, 1.); o.uv = uv; o.y = point.y; o.alpha = (1. - smoothstep(8., 12., length(point - g.camera.xyz))) * smoothstep(.3, 1., length(point - g.camera.xyz)); return o;
}
@fragment fn fs(i: Particle) -> @location(0) vec4f {
  if (i.y > -.1) { discard; } let alpha = max(0., 1. - dot(i.uv, i.uv)) * i.alpha * .35;
  return vec4f(vec3f(.46, .66, .58) * (.3 + g.sun.w * .5), alpha);
}
`;
