/** Pure chart-editing operations (no React), so they can be unit tested. */
import { LIMITS, newNoteId, sortNotes, type ChartNote, type Lane } from '@shared/chart-schema.ts';

export interface Grid {
  bpm: number;
  offset: number;
  /** Note value: 1 = whole, 4 = quarter, 16 = sixteenth … */
  division: number;
  triplet: boolean;
}

/** Seconds between grid lines. BPM counts quarter notes. */
export const gridStep = (g: Grid) => (60 / g.bpm) * (4 / g.division) * (g.triplet ? 2 / 3 : 1);

export function snapTime(time: number, g: Grid): number {
  const step = gridStep(g);
  let snapped = g.offset + Math.round((time - g.offset) / step) * step;
  if (snapped < 0) snapped += Math.ceil(-snapped / step) * step;
  return snapped;
}

const clampTime = (t: number) => Math.min(LIMITS.maxTime, Math.max(0, t));
const clampDuration = (d: number) => Math.min(LIMITS.maxDuration, Math.max(0, d));

export function moveNotes(notes: ChartNote[], ids: ReadonlySet<string>, seconds: number, laneShift = 0): ChartNote[] {
  const earliest = Math.min(...notes.filter((n) => ids.has(n.id)).map((n) => n.time));
  if (!Number.isFinite(earliest)) return notes;
  const delta = Math.max(seconds, -earliest); // keeps the selection's internal rhythm intact at 0
  return sortNotes(
    notes.map((n) => {
      if (!ids.has(n.id)) return n;
      const lane: Lane = laneShift > 0 ? 'right' : laneShift < 0 ? 'left' : n.lane;
      return { ...n, lane, time: clampTime(n.time + delta) };
    }),
  );
}

export function resizeNotes(notes: ChartNote[], ids: ReadonlySet<string>, seconds: number): ChartNote[] {
  return notes.map((n) => (ids.has(n.id) ? { ...n, duration: clampDuration(n.duration + seconds) } : n));
}

export function updateNotes(notes: ChartNote[], ids: ReadonlySet<string>, patch: Partial<Omit<ChartNote, 'id'>>): ChartNote[] {
  return sortNotes(
    notes.map((n) => {
      if (!ids.has(n.id)) return n;
      const next = { ...n, ...patch };
      if ('color' in patch && patch.color === undefined) delete next.color;
      if (next.scale === 1) delete next.scale;
      return next;
    }),
  );
}

export const removeNotes = (notes: ChartNote[], ids: ReadonlySet<string>) => notes.filter((n) => !ids.has(n.id));

/** Paste copies so the earliest lands at `at`. */
export function pasteNotes(notes: ChartNote[], clipboard: ChartNote[], at: number) {
  if (!clipboard.length) return { notes, ids: new Set<string>() };
  const first = Math.min(...clipboard.map((n) => n.time));
  const copies = clipboard.map((n) => ({ ...n, id: newNoteId(), time: clampTime(at + n.time - first) }));
  return { notes: sortNotes([...notes, ...copies]), ids: new Set(copies.map((n) => n.id)) };
}

/** Repeat the selection directly after itself, aligned to the grid. */
export function duplicateNotes(notes: ChartNote[], ids: ReadonlySet<string>, g: Grid) {
  const picked = notes.filter((n) => ids.has(n.id));
  if (!picked.length) return { notes, ids: new Set<string>() };
  const first = Math.min(...picked.map((n) => n.time));
  const span = Math.max(...picked.map((n) => n.time + n.duration)) - first;
  const step = gridStep(g);
  const shift = (Math.floor(span / step + 1e-6) + 1) * step;
  return pasteNotes(notes, picked, first + shift);
}

export function quantizeNotes(notes: ChartNote[], ids: ReadonlySet<string>, g: Grid, durations: boolean): ChartNote[] {
  const step = gridStep(g);
  return sortNotes(
    notes.map((n) => {
      if (!ids.has(n.id)) return n;
      const time = snapTime(n.time, g);
      const duration = durations && n.duration > 0 ? Math.max(1, Math.round(n.duration / step)) * step : n.duration;
      return { ...n, time, duration };
    }),
  );
}

/** True if the lane already has a note within 1 ms of this time. */
export const hasNoteAt = (notes: ChartNote[], lane: Lane, time: number) => notes.some((n) => n.lane === lane && Math.abs(n.time - time) < 0.001);
