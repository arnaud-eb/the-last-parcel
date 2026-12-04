/**
 * All the game's sound: the music box score (scheduled a moment ahead on the audio
 * clock), the van (engine, tyre rumble, skids), and one-shot effects for game events.
 *
 * Browsers only allow audio after a tap or key press, so nothing is created until
 * `unlock()` runs inside one. Before that, events are still logged (the test hook reads
 * the log), they just make no sound.
 */
import type { AppEvent } from '../app';
import { barNotes, midiToHz, PIECES, pieceAt, tempoAt, type PieceId } from './score';
import { bass, churchBell, glock, musicBox, noiseBuffer, pad, reverbImpulse, sleighBells } from './synth';

export type SoundSettings = { music: number; sfx: number; muted: boolean };

export type VanSound = {
  phase: 'ready' | 'driving' | 'ended';
  paused: boolean;
  /** 0 at 4pm, 1 at 6pm. */
  progress: number;
  /** Game minutes since 4pm. */
  minutes: number;
  /** Signed forward speed, m/s. */
  speed: number;
  throttle: number;
  brake: number;
  /** Sideways sliding speed of the van, m/s (ice, handbrake turns). */
  slip: number;
  /** Wheels on the ground. */
  grounded: boolean;
};

const STORE_KEY = 'tlp.sound';
const LOOKAHEAD = 0.25;
const MAX_SPEED = 16;

function loadSettings(): SoundSettings {
  const d: SoundSettings = { music: 0.7, sfx: 0.9, muted: false };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Partial<SoundSettings> | null;
    if (s) return { music: s.music ?? d.music, sfx: s.sfx ?? d.sfx, muted: !!s.muted };
  } catch {
    // Storage blocked: defaults.
  }
  return d;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;

  // Van loops.
  private engA!: OscillatorNode;
  private engB!: OscillatorNode;
  private engFilter!: BiquadFilterNode;
  private engGain!: GainNode;
  private rumbleGain!: GainNode;
  private skidGain!: GainNode;
  private skidFilter!: BiquadFilterNode;

  private piece: PieceId = 'deck';
  private bar = 0;
  private step = 0;
  private nextStepAt = 0;
  private playing = false;
  private lastMinutes = 0;

  settings: SoundSettings = loadSettings();
  /** Recent one-shots, newest last (read by the test hook). */
  readonly log: string[] = [];
  /** Current tempo (bpm), for the hook and debug. */
  tempo = tempoAt(0);

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  get unlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  get musicBar(): number {
    return this.bar;
  }

  get musicPiece(): PieceId {
    return this.piece;
  }

  /** A new run: back to the top of the first carol. */
  reset(): void {
    this.piece = 'deck';
    this.bar = 0;
    this.step = 0;
    this.playing = false;
    this.lastMinutes = 0;
  }

  /** Call from a tap / key handler: browsers only start audio inside one. */
  unlock(): void {
    playThroughSilentSwitch();
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.noise = noiseBuffer(ctx);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = reverbImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.reverb.connect(wet).connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    const sfxSend = ctx.createGain();
    sfxSend.gain.value = 0.25;
    this.sfxBus.connect(sfxSend).connect(this.reverb);
    this.applyVolumes();

    // Engine: two detuned low oscillators through a lowpass that opens with the throttle.
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 260;
    this.engFilter.Q.value = 2.5;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engA = ctx.createOscillator();
    this.engA.type = 'sawtooth';
    this.engB = ctx.createOscillator();
    this.engB.type = 'square';
    const bMix = ctx.createGain();
    bMix.gain.value = 0.5;
    this.engA.connect(this.engFilter);
    this.engB.connect(bMix).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.sfxBus);
    this.engA.start();
    this.engB.start();

    // Tyres: one looping noise feeds a low rumble (snow and cobbles) and a skid hiss.
    const loop = ctx.createBufferSource();
    loop.buffer = this.noise;
    loop.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    loop.connect(lp).connect(this.rumbleGain).connect(this.sfxBus);
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 1100;
    this.skidFilter.Q.value = 1.4;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    loop.connect(this.skidFilter).connect(this.skidGain).connect(this.sfxBus);
    loop.start();
  }

  setSettings(s: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...s };
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.settings));
    } catch {
      // Not saved; still applied.
    }
    this.applyVolumes();
  }

  toggleMute(): void {
    this.setSettings({ muted: !this.settings.muted });
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.settings.muted ? 0 : 1;
    this.master.gain.setTargetAtTime(m, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.settings.music * 0.9, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.settings.sfx, t, 0.05);
  }

  private note(name: string): void {
    this.log.push(name);
    if (this.log.length > 40) this.log.shift();
  }

  /** Per frame: van loops, music scheduling, the clock bells. */
  update(s: VanSound): void {
    // The 5pm bell (end of express deliveries) and a double toll ten minutes before 6.
    if (s.phase === 'driving') {
      if (this.lastMinutes < 60 && s.minutes >= 60) this.bell(1);
      if (this.lastMinutes < 110 && s.minutes >= 110) this.bell(2);
    }
    this.lastMinutes = s.minutes;

    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const driving = s.phase === 'driving' && !s.paused;

    // Engine pitch follows a three-gear rev curve; the throttle opens the filter and adds growl.
    const v = Math.min(1, Math.abs(s.speed) / MAX_SPEED);
    const gear = Math.min(2, Math.floor(v * 3));
    const rev = v * 3 - gear;
    const rpm = 0.18 + 0.82 * (gear === 0 ? rev : 0.35 + rev * 0.65);
    const hz = 34 + rpm * 62;
    this.engA.frequency.setTargetAtTime(hz, t, 0.06);
    this.engB.frequency.setTargetAtTime(hz * 0.502, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(220 + s.throttle * 650 + v * 300, t, 0.08);
    const engVol = s.phase === 'ended' ? 0.05 : driving || s.phase === 'ready' ? 0.07 + s.throttle * 0.07 + v * 0.04 : 0.02;
    this.engGain.gain.setTargetAtTime(engVol, t, 0.12);

    const onGround = s.grounded && driving;
    this.rumbleGain.gain.setTargetAtTime(onGround ? Math.min(0.22, v * 0.3) : 0, t, 0.1);
    const skid = onGround ? Math.min(1, Math.max(0, (s.slip - 1.2) / 4)) : 0;
    this.skidGain.gain.setTargetAtTime(skid * 0.14, t, 0.05);
    this.skidFilter.frequency.setTargetAtTime(900 + skid * 700, t, 0.1);

    this.scheduleMusic(s);
  }

  private scheduleMusic(s: VanSound): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const want = s.phase !== 'ended';
    if (!want) {
      this.playing = false;
      return;
    }
    if (!this.playing || this.nextStepAt < t - 0.3) {
      this.playing = true;
      this.nextStepAt = t + 0.08;
    }
    // Title screen: quieter, the opening tempo. Paused (rules open): ducked.
    const duck = s.paused ? 0.35 : s.phase === 'ready' ? 0.6 : 1;
    this.musicBus.gain.setTargetAtTime(this.settings.music * 0.9 * duck, t, 0.2);
    const progress = s.phase === 'ready' ? 0 : s.progress;
    while (this.nextStepAt < t + LOOKAHEAD) {
      // Change piece only where a phrase ends, so the medley never cuts a line in half.
      const want = pieceAt(progress);
      if (this.step === 0 && want !== this.piece && this.bar % 4 === 0) {
        this.piece = want;
        this.bar = 0;
      }
      const piece = PIECES[this.piece];
      this.tempo = tempoAt(progress, this.piece);
      const stepDur = 60 / this.tempo / 2;
      const at = this.nextStepAt;
      for (const n of barNotes(this.piece, this.bar)) {
        if (n.step !== this.step) continue;
        // A hair of swing and humanising so it doesn't sound like a sequencer.
        const nudge = (this.step % 2 === 1 ? stepDur * 0.06 : 0) + ((n.midi * 7 + this.step * 13) % 5) * 0.002;
        if (n.voice === 'lead') {
          musicBox(ctx, this.musicBus, at + nudge, n.midi, n.vel);
          glock(ctx, this.musicBus, at + nudge, n.midi + 12, n.vel * 0.8);
        } else if (n.voice === 'high') musicBox(ctx, this.musicBus, at + nudge, n.midi, n.vel);
        else if (n.voice === 'pad') pad(ctx, this.musicBus, at, [n.midi], n.len * stepDur, n.vel);
        else if (n.voice === 'bass') bass(ctx, this.musicBus, at, n.midi, n.vel);
        else sleighBells(ctx, this.musicBus, this.noise, at + nudge, n.vel);
      }
      this.nextStepAt += stepDur;
      this.step++;
      if (this.step >= piece.stepsPerBar) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  /** One-shot sounds for game events. */
  onEvent(e: AppEvent): void {
    switch (e.type) {
      case 'started':
        this.note('start');
        this.reset();
        this.withCtx((ctx, t) => {
          // Engine catches: a short rev, then a cheerful two-note box "ding".
          this.engGain.gain.setTargetAtTime(0.16, t, 0.03);
          sleighBells(ctx, this.sfxBus, this.noise, t + 0.05, 0.9, 6);
        });
        break;
      case 'delivered': {
        const grandma = e.parcel.type === 'grandma';
        this.note(grandma ? 'deliver-grandma' : 'deliver');
        this.withCtx((ctx, t) => {
          const run = grandma ? [72, 76, 79, 84, 88, 91] : [79, 84, 88];
          run.forEach((m, i) => musicBox(ctx, this.sfxBus, t + i * 0.075, m, 1));
          sleighBells(ctx, this.sfxBus, this.noise, t + 0.02, 1, 6);
          if (grandma) sleighBells(ctx, this.sfxBus, this.noise, t + 0.3, 0.9, 6);
        });
        break;
      }
      case 'hit':
        this.note('hit');
        this.withCtx((ctx, t) => this.thud(ctx, t, Math.min(1, e.strength / 10)));
        break;
      case 'parapetBroken':
        this.note('crash');
        this.withCtx((ctx, t) => {
          this.thud(ctx, t, 1);
          this.crunch(ctx, t, 0.7);
        });
        break;
      case 'recovered':
        this.note('recover');
        this.withCtx((ctx, t) => this.whoosh(ctx, t));
        break;
      case 'targetChanged':
        this.note('target');
        this.withCtx((ctx, t) => musicBox(ctx, this.sfxBus, t, 91, 0.5));
        break;
      case 'shiftEnded':
      case 'allDelivered':
        this.note('end');
        this.playing = false;
        break;
      default:
        break;
    }
  }

  /** End-of-shift jingle, picked by how it went. */
  fanfare(mood: 'hero' | 'ontime' | 'missed'): void {
    this.note(`fanfare-${mood}`);
    this.withCtx((ctx, t) => {
      const lines: Record<typeof mood, number[]> = {
        hero: [72, 76, 79, 84, 79, 84, 88, 91, 96],
        ontime: [72, 76, 79, 84, 88],
        missed: [79, 76, 74, 71, 72],
      };
      const step = mood === 'missed' ? 0.22 : 0.11;
      lines[mood].forEach((m, i) => musicBox(ctx, this.sfxBus, t + 0.2 + i * step, m, 1));
      if (mood !== 'missed') {
        for (let i = 0; i < (mood === 'hero' ? 6 : 3); i++) sleighBells(ctx, this.sfxBus, this.noise, t + 0.2 + i * 0.18, 0.9, 5);
        bass(ctx, this.sfxBus, t + 0.2, 48, 1);
      }
    });
  }

  private bell(times: number): void {
    this.note(`bell-${times}`);
    this.withCtx((ctx, t) => {
      for (let i = 0; i < times; i++) churchBell(ctx, this.sfxBus, t + i * 1.6, midiToHz(55), 0.9);
    });
  }

  private withCtx(f: (ctx: AudioContext, t: number) => void): void {
    if (this.ctx && this.ctx.state === 'running') f(this.ctx, this.ctx.currentTime);
  }

  /** Body thump: a falling sine plus a dull noise burst. */
  private thud(ctx: AudioContext, t: number, k: number): void {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 + k * 0.45, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.32);
    this.noiseBurst(ctx, t, 'lowpass', 700, 0.12 + k * 0.25, 0.14);
  }

  /** Stone breaking: a few crackles over a gritty fall-off. */
  private crunch(ctx: AudioContext, t: number, k: number): void {
    this.noiseBurst(ctx, t, 'lowpass', 1800, k * 0.4, 0.5);
    for (let i = 0; i < 5; i++) this.noiseBurst(ctx, t + 0.04 + i * 0.07 + (i % 2) * 0.02, 'bandpass', 2500 - i * 300, k * 0.25, 0.05);
  }

  /** Back-on-the-road swoosh: noise swept upward. */
  private whoosh(ctx: AudioContext, t: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.6);
    musicBox(ctx, this.sfxBus, t + 0.4, 84, 0.6);
  }

  private noiseBurst(ctx: AudioContext, t: number, type: BiquadFilterType, hz: number, peak: number, decay: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, (t * 0.37) % 0.7);
    src.stop(t + decay + 0.02);
  }
}

/**
 * iPhone: Web Audio is "ambient" sound by default, so the ring/silent switch mutes it
 * (videos still play). Ask for "playback", like a video: `navigator.audioSession` on
 * iOS 17+, and on older iOS a looping silent <audio> element, which switches the page
 * to playback too. The silence is generated here (no file). Must run inside a tap.
 */
let silentEl: HTMLAudioElement | null = null;
function playThroughSilentSwitch(): void {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) {
    try {
      if (session.type !== 'playback') session.type = 'playback';
    } catch {
      // Not allowed here: fall through to the <audio> trick.
    }
  }
  if (!/iPhone|iPad|iPod/i.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return;
  if (!silentEl) {
    silentEl = document.createElement('audio');
    silentEl.setAttribute('x-webkit-airplay', 'deny');
    silentEl.preload = 'auto';
    silentEl.loop = true;
    silentEl.src = URL.createObjectURL(new Blob([silentWav()], { type: 'audio/wav' }));
  }
  if (silentEl.paused) void silentEl.play().catch(() => undefined);
}

/** Half a second of silence as a tiny 8 kHz mono WAV. */
function silentWav(): ArrayBuffer {
  const rate = 8000;
  const n = rate / 2;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, 'data');
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return buf;
}
