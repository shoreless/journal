// All of it synthesised: the sea, your breathing, your heart, the groaning, and the singing at the bottom.
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Sound {
  constructor() { this.on = false; this.ctx = null; this.nextBeat = 0; this.nextGroan = 0; }

  toggle() {
    if (!this.ctx) this.init();
    this.on = !this.on;
    this.ctx.resume();
    this.master.gain.setTargetAtTime(this.on ? .9 : 0, this.ctx.currentTime, .4);
    return this.on;
  }

  init() {
    const c = this.ctx = new AudioContext();
    this.master = c.createGain(); this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);

    const len = c.sampleRate * 4;
    this.white = c.createBuffer(1, len, c.sampleRate); this.brown = c.createBuffer(1, len, c.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { w[i] = Math.random() * 2 - 1; last = (last + .02 * w[i]) / 1.02; b[i] = last * 3.5; }

    const loop = (buf) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    // the body of the water
    this.ambF = c.createBiquadFilter(); this.ambF.type = 'lowpass'; this.ambF.frequency.value = 400;
    this.ambG = c.createGain(); this.ambG.gain.value = .5;
    loop(this.brown).connect(this.ambF).connect(this.ambG).connect(this.master);
    // the surface, washing, only near the top
    this.washF = c.createBiquadFilter(); this.washF.type = 'bandpass'; this.washF.frequency.value = 700; this.washF.Q.value = .6;
    this.washG = c.createGain(); this.washG.gain.value = 0;
    loop(this.white).connect(this.washF).connect(this.washG).connect(this.master);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = .13; lg.gain.value = .04; lfo.connect(lg).connect(this.washG.gain); lfo.start();

    // the surge: low noise that swells as the water swings you, and a swish over it near the top
    const sl = c.createBiquadFilter(); sl.type = 'lowpass'; sl.frequency.value = 170; sl.Q.value = .6;
    this.surgeG = c.createGain(); this.surgeG.gain.value = 0;
    loop(this.white).connect(sl).connect(this.surgeG).connect(this.master);
    const sb = c.createBiquadFilter(); sb.type = 'bandpass'; sb.frequency.value = 520; sb.Q.value = .7;
    this.swishG = c.createGain(); this.swishG.gain.value = 0;
    loop(this.white).connect(sb).connect(this.swishG).connect(this.master);
    // a 4 ms click: one snapping shrimp. A reef is thousands of them.
    const cl = Math.round(c.sampleRate * .004); this.clickBuf = c.createBuffer(1, cl, c.sampleRate);
    const cd = this.clickBuf.getChannelData(0); for (let i = 0; i < cl; i++) cd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (cl * .18));
    this.nextCrackle = c.currentTime;

    // the singing: low voices on a drone, through vowel filters that drift
    this.chantG = c.createGain(); this.chantG.gain.value = 0; this.chantG.connect(this.master);
    this.formants = [];
    const f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter();
    for (const f of [f1, f2]) { f.type = 'bandpass'; f.Q.value = 7; f.connect(this.chantG); this.formants.push(f); }
    f1.frequency.value = 400; f2.frequency.value = 850;
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 4.6; vg.gain.value = 1.2; vib.connect(vg); vib.start();
    for (const [hz, d] of [[55, 0], [55, 4], [82.4, -3], [110, 2], [110, -5], [164.8, 3]]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.detune.value = d; vg.connect(o.detune);
      const g = c.createGain(); g.gain.value = .5; o.connect(g); g.connect(f1); g.connect(f2); o.start();
    }
  }

  noiseBurst(t, dur, freq, q, peak, attack = .3, type = 'bandpass') {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.white;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + dur * attack); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 3); s.stop(t + dur + .05);
  }

  breathe(fast) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime + .02;
    // in, through the regulator
    this.noiseBurst(t, fast ? .8 : 1.15, 1500, .8, .16, .25);
    this.noiseBurst(t, fast ? .8 : 1.15, 3200, 2, .05, .2);
    // out, and the bubbles
    const ex = t + (fast ? 1.0 : 1.5);
    this.noiseBurst(ex, 1.3, 450, .7, .1, .15);
    for (let i = 0; i < 16; i++) {
      const bt = ex + Math.random() * 1.3, o = c.createOscillator(), g = c.createGain(), f0 = 250 + Math.random() * 500;
      o.frequency.setValueAtTime(f0, bt); o.frequency.exponentialRampToValueAtTime(f0 * 2.2, bt + .05);
      g.gain.setValueAtTime(0, bt); g.gain.linearRampToValueAtTime(.05, bt + .005); g.gain.exponentialRampToValueAtTime(.0005, bt + .07);
      o.connect(g).connect(this.master); o.start(bt); o.stop(bt + .08);
    }
  }

  groan(level = 1) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime + .05, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    const hz = 34 + Math.random() * 20;
    o.type = 'sawtooth'; o2.type = 'sawtooth';
    o.frequency.setValueAtTime(hz * 1.4, t); o.frequency.exponentialRampToValueAtTime(hz, t + 4);
    o2.frequency.setValueAtTime(hz * 1.42, t); o2.frequency.exponentialRampToValueAtTime(hz * .97, t + 4.5);
    f.type = 'lowpass'; f.frequency.value = 180; f.Q.value = 6;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.28 * level, t + 1.6); g.gain.linearRampToValueAtTime(0, t + 5.5);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.master); o.start(t); o2.start(t); o.stop(t + 6); o2.stop(t + 6);
  }

  click() { if (this.ctx && this.on) this.noiseBurst(this.ctx.currentTime, .04, 2500, 1, .2, .1, 'highpass'); }

  // Clicks at random (Poisson) times, high and faint, scattered left and right. Thick on the reef,
  // thinning as you go down, gone long before the bottom: the quiet down there is noticed.
  crackle(until, rate) {
    const c = this.ctx;
    if (rate < .05) { this.nextCrackle = until; return; }
    while (this.nextCrackle < until) {
      this.nextCrackle += -Math.log(1 - Math.random()) / rate;
      const src = c.createBufferSource(); src.buffer = this.clickBuf; src.playbackRate.value = .8 + Math.random() * .6;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000 + Math.random() * 3000;
      const g = c.createGain(); g.gain.value = .07 * Math.pow(Math.random(), 3);
      let node = src.connect(hp).connect(g);
      if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.random() * 2 - 1; node = node.connect(p); }
      node.connect(this.master); src.start(Math.max(this.nextCrackle, c.currentTime));
    }
  }

  update(dt, s) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime, d = s.depth;
    const sv = Math.min((s.surge || 0) / .5, 1.5), near = Math.exp(-d / 14);
    this.surgeG.gain.setTargetAtTime((.06 + .35 * sv) * (.3 + .7 * near), t, .15);
    this.swishG.gain.setTargetAtTime(.03 * sv * sv * near, t, .15);
    this.crackle(t + .25, 24 * sm(75, 10, d));
    this.ambF.frequency.setTargetAtTime(90 + 500 * Math.exp(-d / 40), t, .5);
    this.ambG.gain.setTargetAtTime(.35 + .4 * sm(0, 200, d), t, .5);
    this.washG.gain.setTargetAtTime(.09 * Math.exp(-d / 12), t, .5);

    // the heart, once you are deep enough to hear it
    const hl = sm(130, 210, d) * (s.ended ? 0 : 1);
    if (hl > 0 && t > this.nextBeat) {
      const bpm = 56 + 34 * sm(130, 330, d) + (s.lampDead ? 14 : 0);
      for (const [off, a] of [[0, .55], [.28, .35]]) {
        const bt = t + .02 + off, o = c.createOscillator(), g = c.createGain();
        o.frequency.setValueAtTime(62, bt); o.frequency.exponentialRampToValueAtTime(38, bt + .14);
        g.gain.setValueAtTime(0, bt); g.gain.linearRampToValueAtTime(a * hl, bt + .012); g.gain.exponentialRampToValueAtTime(.001, bt + .2);
        o.connect(g).connect(this.master); o.start(bt); o.stop(bt + .25);
      }
      this.nextBeat = t + 60 / bpm;
    }
    // the groaning of something large, a long way off
    if (d > 90 && t > this.nextGroan) { if (this.nextGroan) this.groan(.6 + Math.random() * .5); this.nextGroan = t + 18 + Math.random() * 25; }

    // the singing grows as you near the door
    const ch = sm(235, 320, d) * (.35 + .65 * s.nearDoor) * (s.ended ? 1.4 : 1);
    this.chantG.gain.setTargetAtTime(ch * .06, t, 1.2);
    const k = .5 + .5 * Math.sin(t * .17), k2 = .5 + .5 * Math.sin(t * .11 + 1);
    this.formants[0].frequency.setTargetAtTime(300 + 430 * k * k2, t, .3);
    this.formants[1].frequency.setTargetAtTime(840 + 250 * k, t, .3);
  }
}
