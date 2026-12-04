/**
 * The shift's music, as notes: a music box tune over a broken-chord accompaniment,
 * soft bass and sleigh bells. Pure (no Web Audio), seeded by the daily seed so the
 * whole town hears the same tune that day, and unit-tested.
 *
 * 4/4, eight steps (eighth notes) per bar, in C major. A 16-bar song in four phrases,
 * A A' B A'', so the melody comes back and sticks. Layers come in as the shift goes on
 * and the tempo rises toward 6pm (SPEC §7: adaptive music that speeds up as 6pm nears).
 */
import { createRng, type Rng } from '../core/rng';

export type Voice = 'box' | 'arp' | 'bass' | 'bells';

export type Note = {
  /** Eighth-note step within the bar, 0..7. */
  step: number;
  /** MIDI note number (bells: 0). */
  midi: number;
  /** 0..1 */
  vel: number;
  voice: Voice;
};

export const STEPS_PER_BAR = 8;
export const BARS = 16;

/** C major scale degrees as semitones above C. */
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const C5 = 72;

/** Chords as scale-degree roots (0 = I). Two progressions, A and B sections. */
const PROG_A = [0, 5, 3, 4, 0, 2, 3, 4];
const PROG_B = [3, 4, 2, 5, 1, 4, 0, 0];

/** Rhythms for one bar of melody: 1 = a note starts on that eighth. */
const RHYTHMS = [
  [1, 0, 1, 1, 1, 0, 1, 0],
  [1, 0, 0, 1, 1, 0, 1, 0],
  [1, 1, 1, 0, 1, 0, 0, 0],
  [1, 0, 1, 0, 1, 1, 1, 0],
  [1, 0, 0, 0, 1, 0, 1, 1],
];
/** Phrase endings: a long note to breathe on. */
const CADENCE = [1, 0, 1, 0, 1, 0, 0, 0];

/** Pitch of a scale degree (may be negative or past 6) above C5. */
export function degreeToMidi(deg: number, base = C5): number {
  const oct = Math.floor(deg / 7);
  const d = ((deg % 7) + 7) % 7;
  return base + oct * 12 + SCALE[d]!;
}

function chordTones(root: number): number[] {
  return [root, root + 2, root + 4];
}

export function chordOf(bar: number): number {
  const b = ((bar % BARS) + BARS) % BARS;
  return b < 8 ? PROG_A[b]! : PROG_B[b - 8]!;
}

/** One bar of melody as scale degrees per step (null = no new note). */
function melodyBar(rng: Rng, root: number, rhythm: number[], start: number, end: boolean): (number | null)[] {
  const out: (number | null)[] = [];
  let deg = start;
  const tones = chordTones(root);
  for (let s = 0; s < STEPS_PER_BAR; s++) {
    if (!rhythm[s]) {
      out.push(null);
      continue;
    }
    const strong = s % 4 === 0;
    if (strong || (end && s === 4)) {
      // Land on the chord tone nearest the line (any octave).
      let best = deg;
      let bestD = Infinity;
      for (const t of tones) for (const o of [-7, 0, 7]) {
        const c = t + o;
        const d = Math.abs(c - deg) + rng.next() * 0.9;
        if (d < bestD) [best, bestD] = [c, d];
      }
      deg = best;
    } else {
      deg += rng.pick([-2, -1, -1, 1, 1, 2]);
    }
    // Keep the tune in the music box's sweet spot (about G4..E6).
    while (deg < -3) deg += 2;
    while (deg > 9) deg -= 2;
    out.push(deg);
  }
  return out;
}

export type Song = { melody: (number | null)[][] };

/** The day's tune: 16 bars of melody (scale degrees), phrases A A' B A''. */
export function composeSong(seed: string): Song {
  const rng = createRng(`music:${seed}`);
  const phrase = (bars: number[], startDeg: number, variant: Rng): (number | null)[][] => {
    const out: (number | null)[][] = [];
    let deg = startDeg;
    for (let i = 0; i < 4; i++) {
      const end = i === 3;
      const rhythm = end ? CADENCE : RHYTHMS[variant.int(0, RHYTHMS.length - 1)]!;
      const bar = melodyBar(variant, chordOf(bars[i]!), rhythm, deg, end);
      out.push(bar);
      const last = [...bar].reverse().find((d) => d !== null);
      if (last !== undefined && last !== null) deg = last;
    }
    return out;
  };
  const seedA = `${rng.next()}`;
  const a = phrase([0, 1, 2, 3], 4, createRng(seedA));
  // A': same opening two bars, a new answer.
  const a2 = [...a.slice(0, 2), ...phrase([4, 5, 6, 7], a[1]!.filter((d) => d !== null).pop() ?? 2, createRng(`${seedA}:answer`)).slice(2)];
  const b = phrase([8, 9, 10, 11], 5, createRng(`${rng.next()}`));
  // A'': the opening again, resolving home on the last bar.
  const a3 = [...a.slice(0, 2), ...phrase([12, 13, 14, 15], 2, createRng(`${seedA}:home`)).slice(2)];
  const lastBar = a3[3]!;
  lastBar[0] = 0;
  lastBar[4] = 0;
  return { melody: [...a, ...a2, ...b, ...a3] };
}

/** Beats per minute: 96 at 4pm, 128 at 6pm, rising faster near the end. */
export function tempoAt(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return 96 + 32 * Math.pow(p, 1.6);
}

/** Which layers play at this point of the shift. */
export function layersAt(progress: number): { bells: 'none' | 'offbeat' | 'eighths'; bass: boolean } {
  return {
    bells: progress < 0.25 ? 'none' : progress < 0.65 ? 'offbeat' : 'eighths',
    bass: progress >= 0.4,
  };
}

/** All notes of one bar (bar counts up forever; the song loops every 16 bars). */
export function barNotes(song: Song, bar: number, progress: number): Note[] {
  const b = ((bar % BARS) + BARS) % BARS;
  const root = chordOf(b);
  const notes: Note[] = [];
  const mel = song.melody[b]!;
  mel.forEach((d, step) => {
    if (d !== null) notes.push({ step, midi: degreeToMidi(d), vel: step % 4 === 0 ? 0.9 : 0.7, voice: 'box' });
  });
  // Broken chord an octave down: root, fifth, tenth, fifth.
  const [r, t, f] = chordTones(root);
  const arp = [r, f, t! + 7, f];
  for (let s = 0; s < STEPS_PER_BAR; s++) {
    notes.push({ step: s, midi: degreeToMidi(arp[s % 4]!, C5 - 12), vel: s % 2 === 0 ? 0.42 : 0.3, voice: 'arp' });
  }
  const layers = layersAt(progress);
  if (layers.bass) {
    notes.push({ step: 0, midi: degreeToMidi(r!, C5 - 36), vel: 0.8, voice: 'bass' });
    notes.push({ step: 4, midi: degreeToMidi(f!, C5 - 36), vel: 0.6, voice: 'bass' });
  }
  if (layers.bells === 'offbeat') {
    for (const s of [2, 6]) notes.push({ step: s, midi: 0, vel: 0.7, voice: 'bells' });
  } else if (layers.bells === 'eighths') {
    for (let s = 0; s < STEPS_PER_BAR; s++) notes.push({ step: s, midi: 0, vel: s % 2 === 0 ? 0.75 : 0.4, voice: 'bells' });
  }
  return notes;
}

export const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
