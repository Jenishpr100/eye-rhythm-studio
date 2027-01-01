import { describe, expect, it } from 'vitest';
import { mapMidi, parsePitches, type MidiMapping } from '../src/midi/mapMidi.ts';
import { parseMidi } from '../src/midi/parseMidi.ts';

const chunk = (id: string, body: number[]) => [...id].map((c) => c.charCodeAt(0)).concat([0, 0, 0, body.length], body);
// 480 ticks per quarter, 120 BPM then 60 BPM; uses running status and velocity-0 note-offs.
const file = () =>
  new Uint8Array([
    ...chunk('MThd', [0, 1, 0, 2, 1, 0xe0]),
    ...chunk('MTrk', [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0x87, 0x40, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0xff, 0x2f, 0]),
    ...chunk('MTrk', [
      0, 0x90, 60, 100, 0x83, 0x60, 60, 0, // C4 at beat 0, one beat long
      0x00, 72, 100, 0x81, 0x70, 72, 0, // C5 at beat 1, half a beat
      0x82, 0x50, 60, 100, 0x81, 0x70, 0x80, 60, 0, // C4 after the tempo change
      0, 0xff, 0x2f, 0,
    ]),
  ]).buffer;

const mapping: MidiMapping = { mode: 'split', splitPitch: 66, leftPitches: [], rightPitches: [], trackLanes: {}, channelLanes: {}, includedTracks: new Set([1]), sustainThreshold: 0.4, timeShift: 0 };

describe('MIDI import', () => {
  it('reads times, durations and tempo changes', () => {
    const midi = parseMidi(file());
    expect(midi.bpm).toBe(120);
    expect(midi.notes.map((n) => [n.pitch, +n.time.toFixed(4), +n.duration.toFixed(4)])).toEqual([
      [60, 0, 0.5],
      [72, 0.5, 0.25],
      // tick 1056 = 2 beats at 120 BPM (1.0 s) + 0.2 beats at 60 BPM
      [60, 1.2, 0.5],
    ]);
  });

  it('maps pitches to lanes and turns short notes into taps', () => {
    const notes = mapMidi(parseMidi(file()).notes, mapping, 'sphere');
    expect(notes.map((n) => n.lane)).toEqual(['left', 'right', 'left']);
    expect(notes.map((n) => n.duration > 0)).toEqual([true, false, true]);
    expect(mapMidi(parseMidi(file()).notes, { ...mapping, mode: 'alternate' }, 'sphere').map((n) => n.lane)).toEqual(['left', 'right', 'left']);
  });

  it('rejects other files with a readable error', () => {
    expect(() => parseMidi(new TextEncoder().encode('definitely not midi').buffer as ArrayBuffer)).toThrow(/not a Standard MIDI File/);
  });

  it('parses pitch lists', () => {
    expect(parsePitches('60, C#4 g3 zz 200')).toEqual([60, 61, 55]);
  });
});
