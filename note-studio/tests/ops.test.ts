import { describe, expect, it } from 'vitest';
import { createEmptyChart, type ChartNote } from '@shared/chart-schema.ts';
import { historyReducer } from '../src/editor/history.ts';
import { duplicateNotes, gridStep, moveNotes, pasteNotes, quantizeNotes, snapTime } from '../src/editor/ops.ts';

const grid = { bpm: 120, offset: 0, division: 8, triplet: false };
const note = (id: string, time: number, lane: 'left' | 'right' = 'left'): ChartNote => ({ id, time, lane, duration: 0, type: 'sphere' });

describe('editing operations', () => {
  it('computes grid steps for every division', () => {
    expect([1, 2, 4, 8, 16, 32].map((division) => gridStep({ ...grid, division }))).toEqual([2, 1, 0.5, 0.25, 0.125, 0.0625]);
    expect(snapTime(0.37, grid)).toBe(0.25);
    expect(snapTime(0.0, { ...grid, offset: 0.1 })).toBeCloseTo(0.1);
  });

  it('moves a selection without breaking its spacing at zero', () => {
    const moved = moveNotes([note('a', 0.1), note('b', 0.6)], new Set(['a', 'b']), -1, 1);
    expect(moved.map((n) => [n.time, n.lane])).toEqual([[0, 'right'], [0.5, 'right']]);
  });

  it('duplicates after the selection and pastes at a position', () => {
    const notes = [note('a', 1), note('b', 1.5)];
    const dup = duplicateNotes(notes, new Set(['a', 'b']), grid);
    expect(dup.notes.map((n) => n.time)).toEqual([1, 1.5, 1.75, 2.25]);
    expect(pasteNotes(notes, notes, 4).notes.map((n) => n.time)).toEqual([1, 1.5, 4, 4.5]);
  });

  it('quantizes', () => {
    expect(quantizeNotes([note('a', 1.13)], new Set(['a']), grid, true)[0].time).toBe(1.25);
  });

  it('undoes and redoes, merging tagged edits', () => {
    let h = { past: [], present: createEmptyChart(), future: [] } as Parameters<typeof historyReducer>[0];
    for (const name of ['a', 'ab', 'abc']) h = historyReducer(h, { type: 'edit', change: (c) => ({ ...c, projectName: name }), tag: 'name' });
    expect(h.past.length).toBe(1);
    h = historyReducer(h, { type: 'undo' });
    expect(h.present.projectName).toBe('My Eye Animation');
    h = historyReducer(h, { type: 'redo' });
    expect(h.present.projectName).toBe('abc');
  });
});
