// A small pooled soundscape inspired by Abyssal Garden's procedural Web Audio approach.
export function makeAudio() {
  let context, master, filter, landGain, seaGain, fireGain, rainGain, windGain, muted = false;
  let bed, nextBreath, nextCall, nextStorm, lastStep, prevTime;
  const voices = new Set();
  function reset() {
    nextBreath = nextCall = nextStorm = lastStep = prevTime = 0;
    for (const source of voices) source.stop();
    voices.clear();
  }
  reset();
  function start() {
    if (!context) {
      context = new AudioContext(); master = context.createGain(); master.gain.value = .12; master.connect(context.destination);
      const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate), values = buffer.getChannelData(0);
      let brown = 0; for (let i = 0; i < values.length; i++) { brown = (brown + (Math.random() * 2 - 1) * .025) / 1.02; values[i] = brown * 3; }
      const noise = context.createBufferSource(); noise.buffer = buffer; noise.loop = true;
      filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 680;
      seaGain = context.createGain(); seaGain.gain.value = .3; noise.connect(filter); filter.connect(seaGain); seaGain.connect(master); noise.start();
      landGain = context.createGain(); landGain.gain.value = .035; landGain.connect(master);
      for (const f of [73.42, 110, 146.83]) { const o = context.createOscillator(); o.frequency.value = f; o.connect(landGain); o.start(); }
      const crackle = context.createBuffer(1, context.sampleRate * 3, context.sampleRate), samples = crackle.getChannelData(0);
      let tail = 0; for (let i = 0; i < samples.length; i++) { if (Math.random() < .0014) tail = Math.random(); tail *= .975; samples[i] = (Math.random() * 2 - 1) * (.06 + tail * .75); }
      const fire = context.createBufferSource(); fire.buffer = crackle; fire.loop = true; fireGain = context.createGain(); fireGain.gain.value = 0; fire.connect(fireGain); fireGain.connect(master); fire.start();
      const rainBuffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate), drops = rainBuffer.getChannelData(0);
      for (let i = 0; i < drops.length; i++) drops[i] = (Math.random() * 2 - 1) * .65;
      bed = rainBuffer;
      const rain = context.createBufferSource(); rain.buffer = rainBuffer; rain.loop = true;
      const rainFilter = context.createBiquadFilter(); rainFilter.type = 'lowpass'; rainFilter.frequency.value = 3200;
      rainGain = context.createGain(); rainGain.gain.value = 0; rain.connect(rainFilter); rainFilter.connect(rainGain); rainGain.connect(master); rain.start();
      const wind = context.createBiquadFilter(); wind.type = 'lowpass'; wind.frequency.value = 420;
      windGain = context.createGain(); windGain.gain.value = 0; noise.connect(wind); wind.connect(windGain); windGain.connect(master);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  function update(underwater, coastal, paused, fireVolume = 0, weather = null, exposure = 1, depth = 0) {
    if (!context) return;
    const t = context.currentTime;
    master.gain.setTargetAtTime(muted || paused ? 0 : .12, t, .25);
    filter.frequency.setTargetAtTime(underwater ? Math.max(80, 180 + depth * 2) : 600, t, .3);
    landGain.gain.setTargetAtTime(underwater ? .003 : .035, t, .4);
    seaGain.gain.setTargetAtTime(underwater ? .8 : coastal ? .55 : .12, t, .3);
    fireGain.gain.setTargetAtTime(underwater ? 0 : Math.max(0, Math.min(1, fireVolume)) * .55, t, .2);
    rainGain.gain.setTargetAtTime(underwater ? 0 : (weather?.rain || 0) * (exposure ? .48 : .18), t, .6);
    windGain.gain.setTargetAtTime(underwater ? 0 : (weather?.wind || 0) * .65, t, .8);
  }
  // Short, enveloped voices share the ambient noise buffer. Pan is relative to the listener.
  function sound(hz, duration, gain, pan = 0, tone = false, delay = 0) {
    if (voices.size >= 22) return;
    const src = tone ? context.createOscillator() : context.createBufferSource();
    const env = context.createGain(), filter = context.createBiquadFilter(), spatial = context.createStereoPanner();
    const t = context.currentTime + delay;
    if (tone) {
      src.type = 'sawtooth'; src.frequency.setValueAtTime(hz, t);
      src.frequency.exponentialRampToValueAtTime(hz * 1.17, t + duration * .21);
      src.frequency.exponentialRampToValueAtTime(hz * .52, t + duration);
    } else src.buffer = bed;
    filter.type = tone ? 'lowpass' : 'bandpass'; filter.frequency.value = hz * (tone ? 4 : 1); filter.Q.value = .8;
    spatial.pan.value = Math.max(-1, Math.min(1, pan));
    env.gain.setValueAtTime(0,t); env.gain.linearRampToValueAtTime(gain,t + duration * .16);
    env.gain.exponentialRampToValueAtTime(.0001,t + duration);
    src.connect(filter).connect(env).connect(spatial).connect(master);
    voices.add(src); src.onended = () => voices.delete(src);
    if (tone) src.start(t); else src.start(t,Math.random() * .65);
    src.stop(t + duration);
  }
  function listen(g, creatures, weather, floor) {
    const p = g.player, t = g.elapsed, speed = Math.hypot(p.vx,p.vz);
    const dt = Math.max(0, Math.min(.13,t-prevTime)); prevTime=t;
    if (!context || muted || g.sleeping) return;
    if ((p.grounded || p.swimming) && speed > .25) {
      lastStep += dt * speed;
      if (lastStep > (p.swimming ? 2.1 : p.running ? 1.35 : .85)) {
        lastStep = 0;
        const water = floor < 0, power = p.crouching ? .11 : p.running ? .47 : .28;
        sound(water ? 490 : 128, water ? .52 : .2, power * 2);
        sound((water ? 1820 : floor < 4 ? 800 : 2680) * (.85+Math.random()*.3), .24, power*.65);
        if (floor > 4) sound(3600, .33, power*.24, .25, false, .09);
      }
    }
    if (t > nextBreath && p.y >= 0) {
      const effort = 1-g.stamina/100;
      sound(650+effort*200,.86,.042+effort*.25); sound(490,.91,.05+effort*.28,0,false,.78);
      nextBreath=t+3.7-effort*2.04;
    }
    if (weather.flash > .23 && t > nextStorm) {
      nextStorm=t+14; sound(81,3.15,2.1,.24,false,1.1); sound(154,2.2,.89,-.24,false,1.42);
    }
    if (t < nextCall) return;
    let best = 0, animal, pan;
    for (const c of creatures) {
      if ((c.role==='marine') !== (p.y<0)) continue;
      const dx = c.x-p.x, dz = c.z-p.z, d = Math.max(1,Math.hypot(dx,dz));
      const weight = (c.role==='hunter' ? 1.65 : 1) * Math.max(0,1-d/74) * (.4+Math.random());
      if (weight > best) { best=weight; animal=c; pan=(dx*Math.cos(p.yaw)+dz*Math.sin(p.yaw))/d; }
    }
    if (animal) {
      const pitch = [82,62,113,39,49,75,133,55][animal.species] / animal.scale;
      sound(pitch,1.52,.15*best,pan,true); sound(pitch*1.018,1.27,.12*best,pan,true,.06);
      sound(pitch*4,1.74,.55*best,pan);
    }
    nextCall=t+4+Math.random()*7;
  }
  return { start, update, listen, reset, toggle() { muted = !muted; return muted; }, get muted() { return muted; } };
}
