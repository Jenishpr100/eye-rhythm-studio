import { newNoteId, sortNotes, type ChartNote, type Lane, type NoteType } from '@shared/chart-schema.ts';
import type { MidiNote } from './parseMidi.ts';

export type LaneChoice = Lane | 'skip';

export interface MidiMapping {
  mode: 'split' | 'pitches' | 'tracks' | 'channels' | 'alternate';
  splitPitch: number;
  leftPitches: number[];
  rightPitches: number[];
  trackLanes: Record<number, LaneChoice>;
  channelLanes: Record<number, LaneChoice>;
  includedTracks: ReadonlySet<number>;
  /** Notes shorter than this (seconds) become tap notes. */
  sustainThreshold: number;
  timeShift: number;
}

export function mapMidi(source: MidiNote[], m: MidiMapping, type: NoteType): ChartNote[] {
  const out: ChartNote[] = [];
  const latest: Partial<Record<Lane, ChartNote>> = {};
  let turn = 0;
  let turnTime = -1;
  let turnLane: Lane = 'right';
  for (const n of source) {
    if (!m.includedTracks.has(n.track)) continue;
    let lane: LaneChoice;
    if (m.mode === 'split') lane = n.pitch < m.splitPitch ? 'left' : 'right';
    else if (m.mode === 'pitches') lane = m.leftPitches.includes(n.pitch) ? 'left' : m.rightPitches.includes(n.pitch) ? 'right' : 'skip';
    else if (m.mode === 'tracks') lane = m.trackLanes[n.track] ?? 'skip';
    else if (m.mode === 'channels') lane = m.channelLanes[n.channel] ?? 'skip';
    else {
      // Alternate, treating notes that start together (a chord) as one hit.
      if (n.time - turnTime > 0.01) {
        turnLane = turn++ % 2 ? 'right' : 'left';
        turnTime = n.time;
      }
      lane = turnLane;
    }
    const time = n.time + m.timeShift;
    if (lane === 'skip' || time < 0) continue;
    const duration = n.duration >= m.sustainThreshold ? n.duration : 0;
    const previous = latest[lane];
    if (previous && time - previous.time < 0.01) {
      previous.duration = Math.max(previous.duration, duration);
      continue;
    }
    const note: ChartNote = { id: newNoteId(), time, lane, duration, type };
    latest[lane] = note;
    out.push(note);
  }
  return sortNotes(out);
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const pitchName = (p: number) => `${NAMES[p % 12]}${Math.floor(p / 12) - 1}`;

/** "60, C#4 67" → [60, 61, 67] */
export function parsePitches(text: string): number[] {
  return text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((token) => {
      if (/^\d+$/.test(token)) return Number(token);
      const match = /^([a-g]#?)(-?\d)$/i.exec(token);
      if (!match) return NaN;
      const index = NAMES.indexOf(match[1].toUpperCase());
      return index < 0 ? NaN : index + (Number(match[2]) + 1) * 12;
    })
    .filter((p) => p >= 0 && p <= 127);
}
