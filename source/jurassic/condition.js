import { clamp } from '../src/math.js';
import { weatherAt, rainExposure } from './weather.js';
import { DAY_SECONDS } from './geography.js';

export const freshCondition = () => ({ temperature: 37, wet: 0, fatigue: 0, bleeding: 0, injury: 0 });
export function restoreCondition(data) {
  const state = freshCondition();
  for (const key of Object.keys(state)) {
    const value = data?.[key];
    if (Number.isFinite(value)) state[key] = key === 'temperature' ? clamp(value, 33, 39) : clamp(value, 0, 1);
  }
  return state;
}

export function bandage(g) {
  if (!g.condition.bleeding && !g.condition.injury) return { ok: false, message: 'No wound to dress.' };
  if (g.player.climb || g.player.swimming || g.dead || g.won || g.inventory.fiber < 2) return { ok: false, message: 'Dressing a wound requires dry ground and 2 plant fiber.' };
  g.inventory.fiber -= 2;
  g.condition.bleeding = 0;
  g.condition.injury = Math.max(0, g.condition.injury - .6);
  return { ok: true, message: 'Wound dressed. Rest to recover.' };
}

export function stepCondition(g, dt) {
  const c = g.condition, p = g.player, fire = g.camp.fire, sky = weatherAt(g.elapsed);
  const sheltered = g.resting || (p.y >= 0 && !rainExposure(p, g.camp.tent));
  const heat = fire?.burning && p.y > 0 ? Math.max(0, 1 - Math.hypot(p.x - fire.x, p.z - fire.z) / 6) : 0;
  const sun = Math.max(0, Math.sin(g.clock / DAY_SECONDS * Math.PI * 2 + .23));
  const soak = p.swimming || p.y < 0 ? .65 : sheltered ? 0 : sky.rain * .055;
  c.wet = clamp(c.wet + dt * (soak - .004 - sun * .008 - heat * .055 - (sheltered ? .019 : 0)), 0, 1);
  const chill = c.wet * (2.4 + sky.wind * 1.5) * (sheltered ? .25 : 1);
  const target = 36.9 + sun * .26 + heat * 1.8 + (p.running ? .55 : 0) - chill;
  c.temperature = clamp(c.temperature + (target - c.temperature) * (1 - Math.exp(-dt / (heat ? 20 : 54))), 33, 39);
  c.fatigue = clamp(c.fatigue + dt * (g.sleeping ? -.052 : g.resting ? -.019 : .00062 + (p.running ? .003 : p.swimming ? .0018 : 0)), 0, 1);
  if (g.sleeping && (!g.resting || !c.fatigue || g.damage > 0 || c.bleeding > 0)) g.sleeping = g.resting = false;
  c.injury = Math.max(0, c.injury - dt * (g.resting ? .018 : .0015));
  c.bleeding = Math.max(0, c.bleeding - dt / 70);
  g.health = Math.max(0, g.health - dt * (c.bleeding * .65 + Math.max(0, 35 - c.temperature) * .5));
}

export function conditionText(g) {
  const c = g.condition;
  return [c.temperature.toFixed(1) + ' °C', c.wet > .5 && 'Soaked', c.temperature < 35.8 && 'Cold · seek fire', c.bleeding ? 'Bleeding · I to dress' : c.injury > .15 && 'Injured', c.fatigue > .65 && 'Exhausted · rest'].filter(Boolean).join('  ·  ');
}
