import { describe, expect, it } from 'vitest';
import { detectOnsets, estimateBpm } from '../src/audio/analysis.ts';

// A 100 BPM click track.
const rate = 44100;
const samples = new Float32Array(rate * 12);
const clicks = Array.from({ length: 18 }, (_, i) => 0.5 + i * 0.6);
for (const t of clicks) for (let i = 0; i < 1500; i++) samples[Math.round(t * rate) + i] = 0.8 * Math.sin(i * 0.3) * Math.exp(-i / 300);

describe('audio estimate', () => {
  it('finds each click to within one analysis frame', () => {
    const found = detectOnsets(samples, rate, 0.5);
    expect(found.length).toBe(clicks.length);
    found.forEach((t, i) => expect(Math.abs(t - clicks[i])).toBeLessThan(0.012));
  });

  it('estimates the tempo', () => {
    expect(Math.abs(estimateBpm(samples, rate) - 100)).toBeLessThanOrEqual(1);
  });
});
