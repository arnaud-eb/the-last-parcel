/**
 * The shift's music as notes: a medley of three public-domain carols on music box,
 * glockenspiel, strings, soft bass and sleigh bells. Pure (no Web Audio), unit-tested.
 *
 *  4:00pm  Deck the Halls       (Welsh traditional)
 *  5:00pm  Jingle Bells         (J. L. Pierpont, 1857)
 *  5:45pm  Carol of the Bells   (the Shchedryk ostinato, M. Leontovych, 1916), speeding up
 *          toward 6pm like a clock ticking.
 *
 * Only the old melodies are used, arranged here (not any modern arrangement).
 * One step = one eighth note. Pieces change at the end of a 4-bar phrase.
 */

export type Voice = 'lead' | 'high' | 'bass' | 'pad' | 'bells';

export type Note = {
  /** Eighth-note step within the bar. */
  step: number;
  /** MIDI note number (bells: 0). */
  midi: number;
  /** 0..1 */
  vel: number;
  voice: Voice;
  /** Length in steps (pad chords). */
  len: number;
};

export type PieceId = 'deck' | 'jingle' | 'carol';

type PieceDef = {
  stepsPerBar: number;
  tracks: { voice: 'lead' | 'high'; notes: string }[];
  /** One chord per bar. */
  chords: string;
  bells: 'offbeat' | 'eighths' | 'beats';
};

const rep = (s: string, n: number) => Array(n).fill(s).join(' | ');

const DEFS: Record<PieceId, PieceDef> = {
  deck: {
    stepsPerBar: 8,
    bells: 'offbeat',
    tracks: [
      {
        voice: 'lead',
        notes: `G5:3 F5:1 E5:2 D5:2 | C5:2 D5:2 E5:2 C5:2 | D5:1 E5:1 F5:1 D5:1 E5:3 D5:1 | C5:2 B4:2 C5:4 |
          G5:3 F5:1 E5:2 D5:2 | C5:2 D5:2 E5:2 C5:2 | D5:1 E5:1 F5:1 D5:1 E5:3 D5:1 | C5:2 B4:2 C5:4 |
          D5:3 E5:1 F5:2 D5:2 | E5:3 F5:1 G5:2 D5:2 | E5:1 F#5:1 G5:2 A5:1 B5:1 C6:2 | B5:2 A5:2 G5:4 |
          G5:3 F5:1 E5:2 D5:2 | C5:2 D5:2 E5:2 C5:2 | D5:1 E5:1 F5:1 D5:1 E5:3 D5:1 | C5:2 B4:2 C5:4`,
      },
    ],
    chords: 'C F/C G7 C C F/C G7 C G C G D7 C F/C G7 C',
  },
  jingle: {
    stepsPerBar: 8,
    bells: 'eighths',
    tracks: [
      {
        voice: 'lead',
        notes: `E5:2 E5:2 E5:4 | E5:2 E5:2 E5:4 | E5:2 G5:2 C5:3 D5:1 | E5:8 | F5:2 F5:2 F5:3 F5:1 | F5:2 E5:2 E5:2 E5:1 E5:1 | E5:2 D5:2 D5:2 E5:2 | D5:4 G5:4 |
          E5:2 E5:2 E5:4 | E5:2 E5:2 E5:4 | E5:2 G5:2 C5:3 D5:1 | E5:8 | F5:2 F5:2 F5:3 F5:1 | F5:2 E5:2 E5:2 E5:1 E5:1 | G5:2 G5:2 F5:2 D5:2 | C5:8`,
      },
    ],
    chords: 'C C C C F C D7 G7 C C C C F C G7 C',
  },
  carol: {
    stepsPerBar: 6,
    bells: 'beats',
    tracks: [
      { voice: 'lead', notes: rep('C6:2 B5:1 C6:1 A5:2', 16) },
      {
        voice: 'high',
        notes: `${rep('r:6', 4)} | ${rep('E6:2 D6:1 E6:1 C6:2', 4)} | ${rep('A6:2 G6:1 A6:1 E6:2', 4)} |
          E6:1 E6:1 D6:1 C6:1 B5:2 | E6:1 E6:1 D6:1 C6:1 B5:2 | E6:1 E6:1 D6:1 C6:1 B5:2 | A5:6`,
      },
    ],
    chords: 'Am Am/G F E Am Am/G F E Am Am/G F E Am Am/G F E',
  },
};

/** Chord tones for the strings (around middle C) and the bass root. */
const CHORDS: Record<string, { pad: number[]; root: number }> = {
  C: { pad: [60, 64, 67], root: 36 },
  F: { pad: [65, 69, 72], root: 41 },
  'F/C': { pad: [60, 65, 69], root: 36 },
  G: { pad: [67, 71, 74], root: 43 },
  G7: { pad: [67, 71, 77], root: 43 },
  D7: { pad: [62, 66, 72], root: 38 },
  Am: { pad: [69, 72, 76], root: 45 },
  'Am/G': { pad: [67, 69, 76], root: 43 },
  E: { pad: [64, 68, 71], root: 40 },
};

const NOTE_NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function noteToMidi(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + NOTE_NAMES[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export type Piece = { id: PieceId; stepsPerBar: number; bars: number; notes: Note[][] };

function build(id: PieceId): Piece {
  const d = DEFS[id];
  const chords = d.chords.split(' ');
  const bars = chords.length;
  const notes: Note[][] = Array.from({ length: bars }, () => []);
  for (const tr of d.tracks) {
    let s = 0;
    for (const tok of tr.notes.split(/[\s|]+/).filter(Boolean)) {
      const [n, len] = tok.split(':');
      const bar = Math.floor(s / d.stepsPerBar);
      if (n !== 'r' && bar < bars) {
        const step = s % d.stepsPerBar;
        notes[bar]!.push({ step, midi: noteToMidi(n!), vel: tr.voice === 'lead' ? (step === 0 ? 1 : 0.85) : 0.7, voice: tr.voice, len: Number(len) });
      }
      s += Number(len);
    }
    if (s !== bars * d.stepsPerBar) throw new Error(`${id}: track is ${s} steps, expected ${bars * d.stepsPerBar}`);
  }
  chords.forEach((c, bar) => {
    const ch = CHORDS[c];
    if (!ch) throw new Error(`${id}: unknown chord ${c}`);
    const list = notes[bar]!;
    for (const m of ch.pad) list.push({ step: 0, midi: m, vel: 0.9, voice: 'pad', len: d.stepsPerBar });
    list.push({ step: 0, midi: ch.root, vel: 0.85, voice: 'bass', len: 2 });
    if (d.stepsPerBar === 8) list.push({ step: 4, midi: ch.root + 7, vel: 0.6, voice: 'bass', len: 2 });
    for (let k = 0; k < d.stepsPerBar; k++) {
      const on = d.bells === 'eighths' || (d.bells === 'offbeat' && k % 4 === 2) || (d.bells === 'beats' && k % 2 === 0);
      if (on) list.push({ step: k, midi: 0, vel: k % 2 === 0 ? 0.75 : 0.45, voice: 'bells', len: 1 });
    }
  });
  for (const list of notes) list.sort((a, b) => a.step - b.step);
  return { id, stepsPerBar: d.stepsPerBar, bars, notes };
}

export const PIECES: Record<PieceId, Piece> = { deck: build('deck'), jingle: build('jingle'), carol: build('carol') };

/** Shift progress (0 = 4pm, 1 = 6pm) where each piece takes over. */
export const JINGLE_FROM = 0.5; // 5:00pm
export const CAROL_FROM = 0.875; // 5:45pm

export function pieceAt(progress: number): PieceId {
  return progress < JINGLE_FROM ? 'deck' : progress < CAROL_FROM ? 'jingle' : 'carol';
}

/** Quarter-note tempo for a piece at this point of the shift; the carol races toward 6pm. */
export function tempoAt(progress: number, piece: PieceId = pieceAt(progress)): number {
  const p = Math.min(1, Math.max(0, progress));
  if (piece === 'deck') return 100 + 8 * Math.min(1, p / JINGLE_FROM);
  if (piece === 'jingle') return 116 + 8 * Math.min(1, Math.max(0, (p - JINGLE_FROM) / (CAROL_FROM - JINGLE_FROM)));
  return 132 + 40 * Math.pow(Math.min(1, Math.max(0, (p - CAROL_FROM) / (1 - CAROL_FROM))), 1.2);
}

/** Notes of one bar of a piece (bars loop). */
export function barNotes(piece: PieceId, bar: number): Note[] {
  const p = PIECES[piece];
  return p.notes[((bar % p.bars) + p.bars) % p.bars]!;
}

export const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
