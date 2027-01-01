import { describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, CONTROLS, DEFAULT_SETTINGS, frameSize, sanitizeSettings } from '../src/render/settings.ts';

describe('rendering settings', () => {
  it('every control points at a real setting whose default is in range', () => {
    for (const c of CONTROLS) {
      const value = (DEFAULT_SETTINGS[c.section] as Record<string, unknown>)[c.key];
      expect(value, `${c.section}.${c.key}`).toBeDefined();
      if (c.type === 'range') {
        expect(value as number).toBeGreaterThanOrEqual(c.min);
        expect(value as number).toBeLessThanOrEqual(c.max);
      }
    }
  });

  it('built-in presets survive validation unchanged', () => {
    for (const p of BUILT_IN_PRESETS) expect(sanitizeSettings(p.settings)).toEqual(p.settings);
  });

  it('ignores junk and clamps out-of-range values from imported presets', () => {
    const s = sanitizeSettings({ environment: 'mars', eyes: { size: 99, lid: 'red; drop', extra: 1 }, notes: { style: 'cube' } });
    expect(s.environment).toBe('christmas');
    expect(s.eyes.size).toBe(1.4);
    expect(s.eyes.lid).toBe(DEFAULT_SETTINGS.eyes.lid);
    expect('extra' in s.eyes).toBe(false);
    expect(s.notes.style).toBe('cube');
  });

  it('produces the standard frame sizes', () => {
    expect(frameSize('9:16', 1080)).toEqual({ width: 1080, height: 1920 });
    expect(frameSize('16:9', 1440)).toEqual({ width: 2560, height: 1440 });
    expect(frameSize('16:9', 2160)).toEqual({ width: 3840, height: 2160 });
  });
});
