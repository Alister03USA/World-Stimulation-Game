import { Geometry } from './geometry.js';

const ivory = [.66, .64, .47], dark = [.018, .028, .027];
function skin(g, profile, color, joint = 0) {
  const sides = 28;
  for (let k = 0; k < profile.length; k++) for (let i = 0; i <= sides; i++) {
    const [z, y, rx, ry] = profile[k], a = i / sides * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    const above = Math.max(0, c), stripe = .93 + .07 * Math.sin(z * 13 + a * 4), shade = (.56 + above * .6) * stripe;
    const previous = profile[Math.max(0, k - 1)], next = profile[Math.min(profile.length - 1, k + 1)], slope = (next[2] - previous[2]) / Math.max(.01, next[0] - previous[0]);
    const n = [s / Math.max(.04, rx), c / Math.max(.04, ry), -slope], length = Math.hypot(...n);
    g.vertex([s * rx, y + c * ry, z], n.map(v => v / length), color.map((v, j) => v * shade + (1 - above) * [.12, .13, .12][j]), joint, [i / sides, k / profile.length], [0, y, 1.2], joint === 14 ? 1 : 0);
    if (k && i) { const at = k * (sides + 1) + i; g.quad(at, at - 1, at - sides - 2, at - sides - 1); }
  }
}
function flipper(g, side, z, length, width, color, joint) {
  const start = g.vertices.length, pivot = [side * .42, -.1, z];
  skinFin(g, [[side * .38, -.08, z - width], [side * (length + .3), -.22, z + .38], [side * (length + .05), -.28, z + .66], [side * .48, -.12, z + width]], color, joint);
  for (let i = start; i < g.vertices.length; i += 16) { g.vertices.splice(i + 12, 3, ...pivot); g.vertices[i + 15] = Math.min(1, Math.abs(g.vertices[i] - pivot[0]) / length); }
}
function skinFin(g, points, color, joint = 0) {
  const base = g.vertices.length / 16;
  for (const offset of [-.035, .035]) for (const p of points) g.vertex([p[0], p[1] + offset, p[2]], [0, Math.sign(offset), 0], color, joint);
  g.quad(base, base + 1, base + 2, base + 3); g.quad(base + 7, base + 6, base + 5, base + 4);
  for (let i = 0; i < 4; i++) g.quad(base + i, base + (i + 1) % 4, base + (i + 1) % 4 + 4, base + i + 4);
}
export function makeMarineReptile(pliosaur = false) {
  const g = new Geometry(), color = pliosaur ? [.15, .23, .22] : [.16, .25, .33];
  const profile = pliosaur ? [[-3.5, .08, .025, .035], [-3.3, .09, .23, .16], [-2.85, .14, .39, .28], [-2.3, .18, .44, .38], [-1.9, .12, .32, .30], [-1.5, 0, .32, .34], [-1.1, 0, .54, .52], [-.4, 0, .72, .65], [.5, 0, .68, .61], [1.2, 0, .48, .44], [1.8, 0, .28, .26], [2.5, 0, .15, .16], [3.4, -.02, .015, .025]] : [[-2.5, .03, .015, .02], [-2.2, .04, .08, .07], [-1.7, .08, .14, .14], [-1.35, .11, .28, .30], [-.95, .06, .44, .47], [-.4, 0, .53, .54], [.2, 0, .50, .52], [.7, -.03, .36, .40], [1.2, -.07, .17, .22], [1.8, -.12, .07, .13], [2.3, -.15, .015, .035]];
  skin(g, profile, color);
  for (const side of [-1, 1]) {
    flipper(g, side, pliosaur ? -.75 : -.65, pliosaur ? 1.45 : .95, .28, color, side < 0 ? 7 : 6);
    flipper(g, side, pliosaur ? 1.05 : .65, pliosaur ? 1.2 : .42, .22, color, side < 0 ? 9 : 8);
    const z = pliosaur ? -2.35 : -1.32, x = pliosaur ? .40 : .26, y = pliosaur ? .30 : .23;
    g.ellipsoid([side * x, y, z], [.07, .09, .09], ivory, 0, 2); g.ellipsoid([side * (x + .035), y, z - .015], [.045, .065, .063], dark, 0, 2);
    g.ellipsoid([side * (x + .05), y + .025, z - .045], [.012, .018, .018], [.8, .87, .86], 0, 1);
    const start = pliosaur ? -3.28 : -2.3, end = pliosaur ? -2 : -1.55;
    g.tube([[side * .045, -.015, start], [side * (pliosaur ? .31 : .1), -.05, end]], .012, dark, 0, 6);
    for (let i = 0; i < (pliosaur ? 18 : 12); i++) { const t = i / (pliosaur ? 18 : 12), z = start + (end - start) * t, x = side * (.045 + t * (pliosaur ? .28 : .07)); g.tube([[x, -.01, z], [x, -.06 - (pliosaur ? .06 : .015) * Math.sin(t * Math.PI), z]], k => k ? .001 : pliosaur ? .022 : .009, ivory, 0, 6); }
  }
  if (!pliosaur) {
    // Dorsal fin and vertical crescent tail distinguish the ichthyosaur silhouette.
    const dorsal = g.vertices.length / 16; for (const p of [[0, .44, -.15], [0, 1.06, .12], [0, .39, .8]]) g.vertex(p, [1, 0, 0], color); g.tri(dorsal, dorsal + 1, dorsal + 2);
    for (const side of [-1, 1]) { const base = g.vertices.length / 16; for (const [y, z] of [[-.15, 1.8], [side * .95 - .15, 2.65], [side * .49 - .15, 2.13]]) g.vertex([0, y, z], [1, 0, 0], color, 14, [0, 0], [0, -.15, 1.7], 1); g.tri(base, base + 1, base + 2); }
  }
  return g.finish();
}
export function makeSmallMarine(kind) {
  const g = new Geometry();
  if (kind === 'fish') {
    skin(g, [[-.52, 0, .01, .015], [-.35, 0, .09, .14], [-.1, 0, .12, .2], [.2, 0, .08, .13], [.42, 0, .018, .035]], [.29, .42, .43]);
    for (const side of [-1, 1]) { g.ellipsoid([side * .075, .04, -.34], [.025, .027, .028], dark, 0, 1); const at = g.vertices.length / 16; for (const p of [[0, 0, .35], [0, .22, .65], [0, -.22, .65]]) g.vertex(p, [1, 0, 0], [.19, .29, .27], 54); g.tri(at, at + 1, at + 2); }
  } else if (kind === 'ammonite') {
    const points = []; for (let i = 0; i <= 120; i++) { const a = i / 120 * Math.PI * 5.5, r = .035 + i / 120 * .45; points.push([Math.sin(a) * r, Math.cos(a) * r, 0]); }
    g.tube(points, i => .018 + i / 120 * .075, [.52, .40, .26], 0, 10);
    for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2; g.tube([[Math.sin(a) * .38, Math.cos(a) * .38, -.075], [Math.sin(a) * .49, Math.cos(a) * .49, 0], [Math.sin(a) * .38, Math.cos(a) * .38, .075]], .012, [.30, .24, .17], 0, 6); }
    for (let i = 0; i < 7; i++) g.tube([[.3, -.25, 0], [.4 + i * .025, -.4, .05], [.35 + i * .04, -.58, -.05]], .012, [.38, .25, .18], 54, 6);
  } else {
    skin(g, [[-.6, 0, .005, .005], [-.4, 0, .075, .075], [.15, 0, .12, .12], [.4, 0, .06, .06]], [.35, .27, .20]);
    for (let i = 0; i < 9; i++) { const a = i * Math.PI * 2 / 9; g.tube([[0, 0, .3], [Math.sin(a) * .13, Math.cos(a) * .13, .62], [Math.sin(a) * .2, Math.cos(a) * .2, .78]], .012, [.44, .31, .22], 54, 6); }
  }
  return g.finish();
}
export function makeOceanMeshes() {
  const algae = new Geometry(), urchin = new Geometry(), shell = new Geometry();
  for (let i = 0; i < 7; i++) { const a = i * 2.399, h = .7 + i % 3 * .45; algae.tube([[0, 0, 0], [Math.sin(a) * .16, h * .5, Math.cos(a) * .16], [Math.sin(a) * .35, h, Math.cos(a) * .35]], .022, [.17, .24, .075], 30, 6); for (let j = 1; j < 5; j++) algae.ellipsoid([Math.sin(a) * j * .07, h * j / 5, Math.cos(a) * j * .07], [.11, .21, .035], [.21, .28, .08], 30, 1); }
  urchin.ellipsoid([0, .12, 0], [.17, .12, .17], [.17, .12, .15], 0, 2);
  for (let i = 0; i < 45; i++) { const a = i * 2.399, y = .1 + (i % 7) / 7 * .85, r = Math.sqrt(1 - y * y); urchin.tube([[Math.sin(a) * r * .12, .12 + y * .08, Math.cos(a) * r * .12], [Math.sin(a) * r * .32, .12 + y * .28, Math.cos(a) * r * .32]], .008, [.24, .18, .22], 0, 5); }
  shell.ellipsoid([0, .025, 0], [.12, .035, .17], ivory, 0, 2);
  return { ophthal: makeMarineReptile(), liop: makeMarineReptile(true), fish: makeSmallMarine('fish'), ammonite: makeSmallMarine('ammonite'), belemnite: makeSmallMarine('belemnite'), algae: algae.finish(), urchin: urchin.finish(), shell: shell.finish() };
}
