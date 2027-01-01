/** A built-in original demo song and matching chart, synthesised in code. */
import { createEmptyChart, sortNotes, type Chart, type ChartNote, type Lane } from './chart-schema.ts';

const BEAT = 0.5; // 120 BPM

export function createDemoChart(): Chart {
  const notes: ChartNote[] = [];
  const add = (beat: number, lane: Lane, beats = 0) =>
    notes.push({ id: `note-${String(notes.length + 1).padStart(3, '0')}`, time: beat * BEAT, lane, duration: beats * BEAT, type: 'candy-cane' });
  // Each pattern is one bar of 4/4. The first bar is a count-in.
  const patterns: ((b: number) => void)[] = [
    (b) => { add(b, 'left'); add(b + 1, 'right'); add(b + 2, 'left'); add(b + 3, 'right'); },
    (b) => { add(b, 'left'); add(b + 0.5, 'left'); add(b + 1.5, 'right'); add(b + 2, 'right'); add(b + 3, 'left'); add(b + 3, 'right'); },
    (b) => { add(b, 'left', 1.5); add(b + 2, 'right', 1.5); },
    (b) => { for (let i = 0; i < 6; i++) add(b + i * 0.5, i % 2 ? 'right' : 'left'); add(b + 3, 'left'); add(b + 3, 'right'); },
  ];
  for (let bar = 0; bar < 9; bar++) patterns[bar % patterns.length](4 + bar * 4);
  add(40, 'left', 2);
  add(40, 'right', 2);
  const chart = createEmptyChart('Demo – Candy Lane');
  chart.audio = { filename: 'demo-song.wav', duration: 22 };
  chart.notes = sortNotes(notes);
  return chart;
}

export function createDemoAudio(sampleRate = 44100): AudioBuffer {
  const chart = createDemoChart();
  const length = Math.round(sampleRate * 22);
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
  const out = buffer.getChannelData(0);
  const add = (at: number, seconds: number, voice: (t: number) => number) => {
    const from = Math.round(at * sampleRate);
    const count = Math.min(Math.round(seconds * sampleRate), length - from);
    for (let i = 0; i < count; i++) out[from + i] += voice(i / sampleRate);
  };
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const bass = [130.81, 130.81, 174.61, 196.0];
  for (let beat = 0; beat < 43; beat++) {
    const at = beat * BEAT;
    add(at, 0.18, (t) => 0.45 * Math.sin(2 * Math.PI * (50 * t + 2.5 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 18));
    if (beat % 2 === 1) add(at, 0.12, (t) => 0.16 * noise() * Math.exp(-t * 35));
    add(at + BEAT / 2, 0.05, (t) => 0.07 * noise() * Math.exp(-t * 90));
    const f = bass[Math.floor(beat / 4) % 4];
    add(at, 0.4, (t) => 0.13 * Math.sin(2 * Math.PI * f * t) * Math.min(1, t * 200) * Math.exp(-t * 5));
  }
  const scales: Record<Lane, number[]> = { left: [523.25, 587.33, 659.25, 783.99], right: [783.99, 880, 987.77, 1046.5] };
  chart.notes.forEach((n) => {
    const f = scales[n.lane][Math.floor(n.time / 2) % 4];
    const seconds = Math.max(0.35, n.duration);
    add(n.time, seconds, (t) => 0.2 * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.min(1, t * 600) * Math.exp((-t * 3) / seconds));
  });
  for (let i = 0; i < length; i++) out[i] = Math.tanh(out[i]);
  buffer.getChannelData(1).set(out);
  return buffer;
}
