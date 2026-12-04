/**
 * Procedural instruments on Web Audio: music box, soft bass, sleigh bells, church
 * bell, and a small room reverb. No sound files: everything is oscillators and
 * generated noise.
 */
import { midiToHz } from './score';

/** One second of white noise, shared by every noise-based sound. */
export function noiseBuffer(ctx: BaseAudioContext, seconds = 1): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  // Deterministic LCG: no Math.random needed, and the same hiss every time.
  let s = 12345;
  for (let i = 0; i < d.length; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    d[i] = (s / 4294967296) * 2 - 1;
  }
  return buf;
}

/** Stereo reverb impulse: decaying noise, a little darker toward the tail. */
export function reverbImpulse(ctx: BaseAudioContext, seconds = 2.4): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let s = 777 + c * 991;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      const n = (s / 4294967296) * 2 - 1;
      const t = i / len;
      lp += (n - lp) * (0.5 - 0.4 * t);
      d[i] = lp * Math.pow(1 - t, 3.2);
    }
  }
  return buf;
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function osc(ctx: BaseAudioContext, type: OscillatorType, hz: number, t: number, stop: number, out: AudioNode, gain: number, attack: number, decay: number, detune = 0): void {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = hz;
  o.detune.value = detune;
  const g = ctx.createGain();
  env(g, t, gain, attack, decay);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + stop);
}

/**
 * Music box tine: a pure fundamental, a quieter octave, and a bright inharmonic
 * "ping" that dies fast (the comb plucked by the pin).
 */
export function musicBox(ctx: BaseAudioContext, out: AudioNode, t: number, midi: number, vel: number): void {
  const f = midiToHz(midi);
  // Low tines ring longer.
  const decay = 0.9 + Math.max(0, 84 - midi) * 0.035;
  const v = vel * 0.22;
  osc(ctx, 'sine', f, t, decay + 0.1, out, v, 0.003, decay);
  osc(ctx, 'sine', f * 2, t, decay * 0.6, out, v * 0.28, 0.003, decay * 0.5, 4);
  osc(ctx, 'sine', f * 5.43, t, 0.12, out, v * 0.16, 0.001, 0.07);
}

/** Soft round bass: triangle with a quick swell, like a muted celesta low note. */
export function bass(ctx: BaseAudioContext, out: AudioNode, t: number, midi: number, vel: number): void {
  const f = midiToHz(midi);
  osc(ctx, 'triangle', f, t, 0.9, out, vel * 0.22, 0.02, 0.8);
  osc(ctx, 'sine', f * 2, t, 0.5, out, vel * 0.06, 0.01, 0.4);
}

/**
 * Sleigh bells: a shake is a few tiny jingles a few ms apart, each a burst of
 * noise through two narrow high band-passes (the bells' ring).
 */
export function sleighBells(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, t: number, vel: number, jingles = 4): void {
  for (let i = 0; i < jingles; i++) {
    const at = t + i * (0.014 + i * 0.004);
    const v = vel * 0.16 * (1 - i * 0.18);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.value = 6800 + i * 900;
    bp1.Q.value = 9;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 10400 - i * 600;
    bp2.Q.value = 12;
    const g = ctx.createGain();
    env(g, at, v * 4, 0.002, 0.11);
    src.connect(bp1).connect(g);
    src.connect(bp2).connect(g);
    g.connect(out);
    src.start(at, (i * 0.137) % 0.8);
    src.stop(at + 0.16);
  }
}

/** Church bell: inharmonic partials with a long hum. `hz` is the strike tone. */
export function churchBell(ctx: BaseAudioContext, out: AudioNode, t: number, hz: number, vel: number): void {
  const partials: [number, number, number][] = [
    [0.5, 0.5, 4.5], // hum
    [1, 0.7, 3.2],
    [1.19, 0.45, 2.4], // minor third: the bell's colour
    [1.5, 0.3, 2.0],
    [2, 0.35, 1.6],
    [2.74, 0.18, 1.0],
    [3.76, 0.1, 0.6],
  ];
  for (const [ratio, amp, dec] of partials) osc(ctx, 'sine', hz * ratio, t, dec + 0.1, out, vel * amp * 0.2, 0.004, dec);
}

/** Glockenspiel: bright, short, slightly inharmonic bar. Doubles a melody an octave up. */
export function glock(ctx: BaseAudioContext, out: AudioNode, t: number, midi: number, vel: number): void {
  const f = midiToHz(midi);
  osc(ctx, 'sine', f, t, 0.9, out, vel * 0.12, 0.002, 0.8);
  osc(ctx, 'sine', f * 2.76, t, 0.35, out, vel * 0.05, 0.001, 0.3);
  osc(ctx, 'sine', f * 5.4, t, 0.15, out, vel * 0.025, 0.001, 0.1);
}

/**
 * Warm string pad for one chord: detuned saws through a soft lowpass, slow swell
 * and release. `dur` in seconds.
 */
export function pad(ctx: BaseAudioContext, out: AudioNode, t: number, midis: number[], dur: number, vel: number): void {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1300;
  lp.Q.value = 0.4;
  const g = ctx.createGain();
  const peak = vel * 0.05;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + Math.min(0.5, dur * 0.4));
  g.gain.setValueAtTime(peak, t + dur * 0.85);
  g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
  lp.connect(g).connect(out);
  for (const m of midis) {
    for (const det of [-9, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midiToHz(m);
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.5);
    }
  }
}
