// Sora Drift — organic procedural Web Audio engine.
// Wind-rush bed (filtered pink noise that follows speed), pentatonic harp + crystal bell
// chords for rings, airy whooshes for thermals / boosts, soft chimes for books.

const PENTA = [0, 2, 4, 7, 9]; // major pentatonic
const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  muted = false;
  private windGain!: GainNode;
  private windBP!: BiquadFilterNode;
  private windLP!: BiquadFilterNode;
  private padGain!: GainNode;
  private padFilter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private pinkBuf!: AudioBuffer;
  private started = false;
  private lastSpeed = 0;

  unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 20; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.noiseBuf = this.makeNoise(false);
    this.pinkBuf = this.makeNoise(true);
    this.startBeds();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  private makeNoise(pink: boolean) {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    if (!pink) { for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; return buf; }
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    }
    return buf;
  }

  private loopNoise(buf: AudioBuffer) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf; s.loop = true; s.start();
    return s;
  }

  private startBeds() {
    if (this.started || !this.ctx) return;
    this.started = true;
    const ctx = this.ctx;
    // Wind bed
    const src = this.loopNoise(this.pinkBuf);
    this.windBP = ctx.createBiquadFilter(); this.windBP.type = "bandpass"; this.windBP.frequency.value = 420; this.windBP.Q.value = 0.55;
    this.windLP = ctx.createBiquadFilter(); this.windLP.type = "lowpass"; this.windLP.frequency.value = 1400;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.16;
    src.connect(this.windBP).connect(this.windLP).connect(this.windGain).connect(this.master);
    // slow gust LFO
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.05;
    lfo.connect(lfoG).connect(this.windGain.gain); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.07;
    const lfo2G = ctx.createGain(); lfo2G.gain.value = 180;
    lfo2.connect(lfo2G).connect(this.windBP.frequency); lfo2.start();

    // Warm ambient pad: detuned sines through a soft lowpass, very quiet
    this.padFilter = ctx.createBiquadFilter(); this.padFilter.type = "lowpass"; this.padFilter.frequency.value = 900; this.padFilter.Q.value = 0.4;
    this.padGain = ctx.createGain(); this.padGain.gain.value = 0.0;
    this.padFilter.connect(this.padGain).connect(this.master);
    const chord = [50, 57, 62, 66, 69]; // D major add9
    chord.forEach((m, i) => {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator(); o.type = i % 2 ? "triangle" : "sine";
        o.frequency.value = midi(m); o.detune.value = det;
        const g = ctx.createGain(); g.gain.value = 0.035;
        o.connect(g).connect(this.padFilter); o.start();
      }
    });
    this.padGain.gain.setTargetAtTime(0.55, ctx.currentTime, 2.5);
  }

  /** speed: 0..1 normalized flight speed; diving adds airy brightness */
  setFlight(speed: number, diving: boolean, playing: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.4, speed));
    this.lastSpeed = s;
    this.windBP.frequency.setTargetAtTime(320 + s * 900 + (diving ? 260 : 0), t, 0.15);
    this.windLP.frequency.setTargetAtTime(1100 + s * 3200, t, 0.2);
    this.windGain.gain.setTargetAtTime((playing ? 0.2 : 0.13) + s * 0.28, t, 0.25);
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  /** Plucked harp-like tone: sine fundamental + soft triangle partial, gentle lowpass */
  private pluck(freq: number, t: number, peak: number, decay: number, dest?: AudioNode) {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(freq * 6, t); lp.frequency.exponentialRampToValueAtTime(freq * 1.6, t + decay);
    const g = ctx.createGain(); this.env(g, t, peak, 0.006, decay);
    const o1 = ctx.createOscillator(); o1.type = "triangle"; o1.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = freq * 2; const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o1.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(dest || this.master);
    o1.start(t); o2.start(t); o1.stop(t + decay + 0.1); o2.stop(t + decay + 0.1);
  }

  /** Crystal bell: sine + inharmonic partials */
  private bell(freq: number, t: number, peak: number, decay: number) {
    const ctx = this.ctx!;
    [[1, 1], [2.76, 0.28], [5.4, 0.08]].forEach(([r, a]) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = freq * r;
      const g = ctx.createGain(); this.env(g, t, peak * a, 0.004, decay * (r === 1 ? 1 : 0.5));
      o.connect(g).connect(this.master); o.start(t); o.stop(t + decay + 0.1);
    });
  }

  /** Ring pass: climbs a dreamy major-9th progression as the chain grows */
  ring(chain: number, boost: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    const step = Math.max(0, chain - 1);
    const base = 62 + PENTA[step % 5] + 12 * Math.min(2, Math.floor(step / 5));
    // harp arpeggio: root, fifth, ninth, octave
    const arp = [0, 7, 14, 12];
    arp.forEach((iv, i) => this.pluck(midi(base + iv), t + i * 0.055, 0.16, 1.3));
    this.bell(midi(base + 24), t + 0.02, 0.07, 1.8);
    if (boost) {
      // harmonic chord swell
      [0, 4, 7, 11, 14].forEach((iv, i) => this.pluck(midi(base + iv + 12), t + 0.12 + i * 0.03, 0.11, 2.2));
      this.whoosh(0.9, 0.8);
    }
  }

  orb(n: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = 81 + PENTA[n % 5] + 12 * (Math.floor(n / 5) % 2);
    this.bell(midi(m), t, 0.07, 0.9);
  }

  whoosh(strength = 0.6, dur = 0.6) {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const s = this.loopNoise(this.pinkBuf);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(1800 + strength * 1200, t + dur * 0.45); bp.frequency.exponentialRampToValueAtTime(400, t + dur);
    const g = ctx.createGain(); this.env(g, t, 0.35 * strength, dur * 0.35, dur * 0.65);
    s.connect(bp).connect(g).connect(this.master); s.stop(t + dur + 0.1);
  }

  thermal() { this.whoosh(0.7, 1.1); if (this.ctx) { const t = this.ctx.currentTime; [0, 7, 12].forEach((iv, i) => this.pluck(midi(74 + iv), t + 0.1 + i * 0.08, 0.07, 1.4)); } }

  blessing() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [0, 4, 7, 11, 14, 16].forEach((iv, i) => { this.bell(midi(72 + iv), t + i * 0.09, 0.06, 2.0); });
  }

  hit() {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const s = this.loopNoise(this.noiseBuf);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(120, t + 0.5);
    const g = ctx.createGain(); this.env(g, t, 0.5, 0.01, 0.5);
    s.connect(lp).connect(g).connect(this.master); s.stop(t + 0.6);
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.4);
    const og = ctx.createGain(); this.env(og, t, 0.35, 0.01, 0.45);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.5);
  }

  book() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [76, 81, 83, 88].forEach((m, i) => this.bell(midi(m), t + i * 0.14, 0.08, 2.2));
  }

  win() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const seq = [[0, 0], [4, 0.18], [7, 0.36], [11, 0.54], [14, 0.72], [12, 1.0]];
    seq.forEach(([iv, d]) => { this.pluck(midi(62 + iv), t + d, 0.15, 2.4); this.bell(midi(74 + iv), t + d, 0.05, 2.6); });
    [0, 4, 7, 11].forEach((iv) => this.pluck(midi(50 + iv), t + 1.0, 0.1, 3.2));
  }

  click() {
    if (!this.ctx) return;
    this.pluck(midi(79), this.ctx.currentTime, 0.06, 0.35);
  }
}

export const audio = new AudioEngine();
