import { describe, expect, it } from 'vitest';
import { barNotes, CAROL_FROM, JINGLE_FROM, noteToMidi, PIECES, pieceAt, tempoAt, type PieceId } from '../../src/audio/score';

const IDS: PieceId[] = ['deck', 'jingle', 'carol'];

describe('music: the carol medley', () => {
  it('plays Deck the Halls at 4pm, Jingle Bells from 5pm, Carol of the Bells from 5:45pm', () => {
    expect(pieceAt(0)).toBe('deck');
    expect(pieceAt(0.49)).toBe('deck');
    expect(pieceAt(0.5)).toBe('jingle'); // 5:00pm
    expect(pieceAt(0.87)).toBe('jingle');
    expect(pieceAt(0.875)).toBe('carol'); // 5:45pm
    expect(pieceAt(1)).toBe('carol');
  });

  it('every piece is 16 bars, its melody fills every bar exactly (checked when built), and has chords, bass and bells each bar', () => {
    for (const id of IDS) {
      const p = PIECES[id];
      expect(p.bars).toBe(16);
      for (let b = 0; b < p.bars; b++) {
        const voices = new Set(barNotes(id, b).map((n) => n.voice));
        for (const v of ['lead', 'pad', 'bass', 'bells']) expect(voices.has(v as never)).toBe(true);
        for (const n of barNotes(id, b)) expect(n.step).toBeLessThan(p.stepsPerBar);
      }
    }
  });

  it('has the right melodies (first notes of each tune)', () => {
    const lead = (id: PieceId, bar: number) => barNotes(id, bar).filter((n) => n.voice === 'lead').map((n) => n.midi);
    // Deck the Halls: G F E D | C D E C
    expect([...lead('deck', 0), ...lead('deck', 1)]).toEqual(['G5', 'F5', 'E5', 'D5', 'C5', 'D5', 'E5', 'C5'].map(noteToMidi));
    // Jingle Bells: E E E | E E E | E G C D | E
    expect([...lead('jingle', 0), ...lead('jingle', 1), ...lead('jingle', 2)]).toEqual(['E5', 'E5', 'E5', 'E5', 'E5', 'E5', 'E5', 'G5', 'C5', 'D5'].map(noteToMidi));
    // Carol of the Bells: the four-note figure C B C A, in 3/4.
    expect(PIECES.carol.stepsPerBar).toBe(6);
    expect(lead('carol', 7)).toEqual(['C6', 'B5', 'C6', 'A5'].map(noteToMidi));
  });

  it('gets faster through the shift, the carol racing toward 6pm', () => {
    expect(tempoAt(0)).toBe(100);
    expect(tempoAt(JINGLE_FROM)).toBe(116);
    expect(tempoAt(CAROL_FROM)).toBe(132);
    expect(tempoAt(1)).toBe(172);
    for (let i = 0; i < 20; i++) expect(tempoAt((i + 1) / 20)).toBeGreaterThanOrEqual(tempoAt(i / 20));
  });

  it('loops each piece', () => {
    expect(barNotes('jingle', 21)).toEqual(barNotes('jingle', 5));
  });

  it('reads note names', () => {
    expect(noteToMidi('A4')).toBe(69);
    expect(noteToMidi('C4')).toBe(60);
    expect(noteToMidi('F#5')).toBe(78);
  });
});
