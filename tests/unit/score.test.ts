import { describe, expect, it } from 'vitest';
import { BARS, barNotes, composeSong, degreeToMidi, layersAt, STEPS_PER_BAR, tempoAt } from '../../src/audio/score';

const C_MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);

describe('music score', () => {
  it('is the same tune for the same day, a different one another day', () => {
    expect(composeSong('2026-12-24')).toEqual(composeSong('2026-12-24'));
    expect(composeSong('2026-12-24')).not.toEqual(composeSong('2026-12-25'));
  });

  it('has 16 bars of eighth-note steps, every melody note in C major and in the music box range', () => {
    for (const seed of ['a', 'b', 'c', '2026-12-03']) {
      const song = composeSong(seed);
      expect(song.melody).toHaveLength(BARS);
      for (const bar of song.melody) {
        expect(bar).toHaveLength(STEPS_PER_BAR);
        for (const d of bar) {
          if (d === null) continue;
          const m = degreeToMidi(d);
          expect(C_MAJOR.has(m % 12)).toBe(true);
          expect(m).toBeGreaterThanOrEqual(64);
          expect(m).toBeLessThanOrEqual(89);
        }
      }
    }
  });

  it('brings the opening back (A A\' B A\'\') and ends on the home note', () => {
    const song = composeSong('2026-12-24');
    expect(song.melody[4]).toEqual(song.melody[0]);
    expect(song.melody[13]).toEqual(song.melody[1]);
    expect(degreeToMidi(song.melody[15]![0]!) % 12).toBe(0);
  });

  it('every bar starts with a melody note on the downbeat', () => {
    const song = composeSong('x');
    for (const bar of song.melody) expect(bar[0]).not.toBeNull();
  });

  it('speeds up toward 6pm', () => {
    expect(tempoAt(0)).toBe(96);
    expect(tempoAt(1)).toBe(128);
    for (let i = 0; i < 10; i++) expect(tempoAt((i + 1) / 10)).toBeGreaterThan(tempoAt(i / 10));
  });

  it('adds sleigh bells, then bass, as the shift goes on', () => {
    expect(layersAt(0)).toEqual({ bells: 'none', bass: false });
    expect(layersAt(0.5)).toEqual({ bells: 'offbeat', bass: true });
    expect(layersAt(0.9).bells).toBe('eighths');
    const song = composeSong('x');
    const voices = (p: number) => new Set(barNotes(song, 3, p).map((n) => n.voice));
    expect(voices(0)).toEqual(new Set(['box', 'arp']));
    expect(voices(0.9)).toEqual(new Set(['box', 'arp', 'bass', 'bells']));
  });

  it('loops every 16 bars', () => {
    const song = composeSong('x');
    expect(barNotes(song, 21, 0.5)).toEqual(barNotes(song, 5, 0.5));
  });
});
