import { describe, expect, it } from 'vitest';
import { buildBlinkTrack, DEFAULT_BLINK, sampleEye } from '@shared/eye-timing.ts';

const at = (notes: { time: number; duration: number }[], t: number, settings = DEFAULT_BLINK) => sampleEye(buildBlinkTrack(notes, settings), t, settings).closed;

describe('eye timing', () => {
  it('is fully shut exactly when the note reaches the line, open well before and after', () => {
    const notes = [{ time: 2, duration: 0 }];
    expect(at(notes, 1.8)).toBe(0);
    expect(at(notes, 2 - DEFAULT_BLINK.closeDuration / 2)).toBeCloseTo(0.5, 5);
    expect(at(notes, 2)).toBe(1);
    expect(at(notes, 2 + DEFAULT_BLINK.holdDuration)).toBe(1);
    expect(at(notes, 2.5)).toBe(0);
  });

  it('stays shut for the whole of a sustained note', () => {
    const notes = [{ time: 1, duration: 2 }];
    for (const t of [1, 1.5, 2.2, 3]) expect(at(notes, t)).toBe(1);
    expect(at(notes, 3 + DEFAULT_BLINK.openDuration + 0.01)).toBe(0);
  });

  it('reopens between fast notes and is still shut on each hit', () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({ time: 1 + i * 0.125, duration: 0 }));
    for (const n of notes) expect(at(notes, n.time)).toBe(1);
    for (const n of notes.slice(1)) {
      const lowest = Math.min(...Array.from({ length: 100 }, (_, k) => at(notes, n.time - (0.125 * k) / 100)));
      expect(lowest).toBeLessThan(0.1);
    }
  });

  it('leaves a gap between back-to-back sustains', () => {
    const notes = [{ time: 1, duration: 0.5 }, { time: 1.5, duration: 0.5 }];
    expect(at(notes, 1.47)).toBeLessThan(1);
    expect(at(notes, 1.5)).toBe(1);
  });

  it('merges overlapping notes into one closure', () => {
    const notes = [{ time: 1, duration: 1 }, { time: 1.5, duration: 1 }];
    for (const t of [1.2, 1.49, 2, 2.5]) expect(at(notes, t)).toBe(1);
  });

  it('can start closing on the hit instead', () => {
    const settings = { ...DEFAULT_BLINK, timing: 'start-on-hit' as const };
    expect(at([{ time: 1, duration: 0 }], 1, settings)).toBe(0);
    expect(at([{ time: 1, duration: 0 }], 1 + settings.closeDuration, settings)).toBe(1);
  });

  it('stays in range, even with extreme settings', () => {
    const settings = { ...DEFAULT_BLINK, closeDuration: 0.5, openDuration: 0.5, holdDuration: 0, easing: 'springy' as const };
    const notes = [{ time: 0.1, duration: 0 }, { time: 0.11, duration: 0 }, { time: 0.3, duration: 0.2 }];
    for (let t = -1; t < 2; t += 0.003) {
      const v = at(notes, t, settings);
      expect(v).toBeGreaterThanOrEqual(-0.06);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
