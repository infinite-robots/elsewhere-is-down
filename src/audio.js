// ---------------------------------------------------------------------------
// Everything is synthesised; there are no audio files.
//
// The room tone is a Shepard-Risset glissando: octave-spaced partials that
// seem to rise forever without getting anywhere, the acoustic cousin of a
// staircase that climbs back to its own foot. Each gravity has its own key.
// ---------------------------------------------------------------------------

const KEYS = [98.0, 73.42, 87.31]; // root per gravity (X, Y, Z): G2, D2, F2

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.key = 1;
    this.phase = 0;
  }

  // `given` lets a test render the same sound graph offline.
  start(given) {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !given) return;
    const ctx = (this.ctx = given || new AC());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 2.5);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);

    // stone-hall reverb: four damped feedback delays
    const wet = (this.wet = ctx.createGain());
    wet.gain.value = 0.55;
    const revOut = ctx.createGain();
    revOut.gain.value = 0.5;
    revOut.connect(master);
    for (const t of [0.097, 0.131, 0.173, 0.211]) {
      const d = ctx.createDelay(0.5);
      d.delayTime.value = t;
      const fb = ctx.createGain();
      fb.gain.value = 0.62;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2100;
      wet.connect(d);
      d.connect(lp).connect(fb).connect(d);
      lp.connect(revOut);
    }
    this.dry = ctx.createGain();
    this.dry.connect(master);
    this.dry.connect(wet);

    // endless staircase drone
    const pad = (this.pad = ctx.createGain());
    pad.gain.value = 0.16;
    const padLp = ctx.createBiquadFilter();
    padLp.type = 'lowpass';
    padLp.frequency.value = 900;
    pad.connect(padLp);
    padLp.connect(master);
    padLp.connect(wet);
    this.partials = [];
    const N = 6;
    for (let i = 0; i < N; i++) {
      for (const [ratio, level] of [
        [1, 1],
        [1.4983, 0.5],
      ]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        const g = ctx.createGain();
        g.gain.value = 0;
        o.connect(g).connect(pad);
        o.start();
        this.partials.push({ o, g, i, ratio, level });
      }
    }
    this.N = N;
    this.root = KEYS[1];

    // air
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = b * 0.985 + (Math.random() * 2 - 1) * 0.12;
      data[i] = b;
    }
    const air = ctx.createBufferSource();
    air.buffer = buf;
    air.loop = true;
    const airG = (this.airG = ctx.createGain());
    airG.gain.value = 0.11;
    const airF = (this.airF = ctx.createBiquadFilter());
    airF.type = 'bandpass';
    airF.frequency.value = 320;
    airF.Q.value = 0.4;
    air.connect(airF).connect(airG).connect(master);
    air.start();

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // falling water: hiss with a low body, silent until something is near it
    const wlen = ctx.sampleRate * 2.5;
    const wbuf = ctx.createBuffer(1, wlen, ctx.sampleRate);
    const wd = wbuf.getChannelData(0);
    for (let i = 0; i < wlen; i++) wd[i] = Math.random() * 2 - 1;
    const water = ctx.createBufferSource();
    water.buffer = wbuf;
    water.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 420;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'bandpass';
    rumble.frequency.value = 170;
    rumble.Q.value = 0.8;
    const rg = ctx.createGain();
    rg.gain.value = 1.6;
    this.fallG = ctx.createGain();
    this.fallG.gain.value = 0;
    water.connect(hp).connect(lp).connect(this.fallG);
    water.connect(rumble).connect(rg).connect(this.fallG);
    this.fallG.connect(master);
    this.fallG.connect(wet);
    water.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.08);
  }

  suspend(on) {
    if (!this.ctx) return;
    if (on) this.ctx.suspend();
    else this.ctx.resume();
  }

  update(dt, outdoors, fall = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    this.fallG.gain.setTargetAtTime(0.42 * fall, ctx.currentTime, 0.25);
    this.phase = (this.phase + dt / 46) % this.N;
    const target = KEYS[this.key];
    this.root += (target - this.root) * (1 - Math.exp(-dt * 1.2));
    const N = this.N;
    for (const p of this.partials) {
      const x = ((p.i + this.phase) / N) % 1; // 0..1 across the stack; wraps only where it is silent
      const f = this.root * 0.5 * Math.pow(2, x * N) * p.ratio;
      const w = Math.pow(Math.sin(Math.PI * x), 2.2);
      p.o.frequency.setTargetAtTime(f, ctx.currentTime, 0.05);
      p.g.gain.setTargetAtTime(w * p.level * 0.5, ctx.currentTime, 0.1);
    }
    this.pad.gain.setTargetAtTime(outdoors ? 0.07 : 0.16, ctx.currentTime, 0.6);
    this.airG.gain.setTargetAtTime(outdoors ? 0.3 : 0.11, ctx.currentTime, 0.6);
    this.airF.frequency.setTargetAtTime(outdoors ? 900 : 320, ctx.currentTime, 0.6);
  }

  setKey(g) {
    this.key = g;
  }

  footstep(outdoors, run) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.7 + Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = outdoors ? 2400 + Math.random() * 1200 : 650 + Math.random() * 500;
    f.Q.value = outdoors ? 0.7 : 1.6;
    const g = ctx.createGain();
    const v = (run ? 0.34 : 0.22) * (0.8 + Math.random() * 0.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + (outdoors ? 0.16 : 0.09));
    src.connect(f).connect(g).connect(this.dry);
    src.start(t, Math.random() * 0.2, 0.2);
    // heel
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(120 + Math.random() * 30, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(outdoors ? 0.07 : 0.16, t);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.09);
    o.connect(og).connect(this.dry);
    o.start(t);
    o.stop(t + 0.1);
  }

  land(hard) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 + 0.4 * hard, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.3);
    o.connect(g).connect(this.dry);
    o.start(t);
    o.stop(t + 0.32);
    this.footstep(false, true);
  }

  // the room turning over
  turn(dur, toKey) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2.2;
    f.frequency.setValueAtTime(220, t);
    f.frequency.exponentialRampToValueAtTime(1300, t + dur * 0.55);
    f.frequency.exponentialRampToValueAtTime(260, t + dur + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    src.connect(f).connect(g).connect(this.dry);
    src.start(t);
    src.stop(t + dur + 0.35);
    // two soft notes: the old key yields to the new one
    const notes = [KEYS[this.key] * 4, KEYS[toKey] * 4 * 1.5];
    notes.forEach((fr, i) => this._bell(fr, t + i * dur * 0.55, 0.05, 1.6));
    this.key = toKey;
  }

  _bell(freq, when, vol, decay) {
    const ctx = this.ctx;
    for (const [r, a] of [
      [1, 1],
      [2.0, 0.35],
      [2.76, 0.22],
      [5.4, 0.08],
    ]) {
      const o = ctx.createOscillator();
      o.frequency.value = freq * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(vol * a, when + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, when + decay / Math.sqrt(r));
      o.connect(g).connect(this.dry);
      o.start(when);
      o.stop(when + decay + 0.1);
    }
  }

  // a locked door, tried
  knock() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [dt, v] of [
      [0, 0.5],
      [0.17, 0.36],
      [0.31, 0.2],
    ]) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(96, t + dt);
      o.frequency.exponentialRampToValueAtTime(44, t + dt + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(v, t + dt);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dt + 0.16);
      o.connect(g).connect(this.dry);
      o.start(t + dt);
      o.stop(t + dt + 0.18);
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1700;
      f.Q.value = 3;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(v * 0.25, t + dt);
      ng.gain.exponentialRampToValueAtTime(0.0008, t + dt + 0.05);
      src.connect(f).connect(ng).connect(this.dry);
      src.start(t + dt, 0, 0.08);
    }
  }

  // two heavy leaves swinging open
  creak(dur) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(58, t);
    o.frequency.linearRampToValueAtTime(96, t + dur * 0.6);
    o.frequency.linearRampToValueAtTime(70, t + dur);
    const wob = ctx.createOscillator();
    wob.frequency.value = 9;
    const wg = ctx.createGain();
    wg.gain.value = 7;
    wob.connect(wg).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 520;
    f.Q.value = 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.dry);
    o.start(t);
    wob.start(t);
    o.stop(t + dur + 0.05);
    wob.stop(t + dur + 0.05);
  }

  chime(n) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const scale = [1, 1.125, 1.25, 1.5, 1.6667, 2];
    const base = KEYS[this.key] * 4;
    this._bell(base * scale[n % 6], t, 0.1, 2.6);
    this._bell(base * scale[(n + 2) % 6] * 1.5, t + 0.16, 0.07, 2.8);
  }

  bell() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = KEYS[this.key] * 2;
    this._bell(base, t, 0.2, 5);
    this._bell(base * 1.5, t + 0.35, 0.13, 5);
    this._bell(base * 2, t + 0.7, 0.1, 5);
  }
}
