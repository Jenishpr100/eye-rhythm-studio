import { describe, expect, it } from 'vitest';
import { parseChartText, serializeChart } from '@shared/chart-schema.ts';
import { createDemoChart } from '@shared/demo.ts';

const minimal = {
  version: '1.0',
  projectName: 'My Eye Animation',
  bpm: 120,
  audio: { filename: 'music.mp3' },
  notes: [
    { id: 'note-002', time: 1.75, lane: 'right', duration: 0.3, type: 'candy-cane' },
    { id: 'note-001', time: 1.25, lane: 'left', duration: 0.2, type: 'candy-cane' },
  ],
};

describe('chart schema', () => {
  it('accepts the example from the brief and sorts notes', () => {
    const result = parseChartText(JSON.stringify(minimal));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.chart.notes.map((n) => n.id)).toEqual(['note-001', 'note-002']);
  });

  it('round-trips without loss', () => {
    const chart = createDemoChart();
    const result = parseChartText(serializeChart(chart));
    expect(result.ok && serializeChart(result.chart)).toBe(serializeChart(chart));
  });

  it.each([
    ['not json', '{ nope', /not valid JSON/],
    ['curly quotes', '{ “version”: “1.0” }', /curly quotes/],
    ['wrong version', JSON.stringify({ ...minimal, version: '2.0' }), /not supported/],
    ['bad bpm', JSON.stringify({ ...minimal, bpm: 0 }), /bpm/],
    ['bad lane', JSON.stringify({ ...minimal, notes: [{ time: 1, lane: 'middle' }] }), /Note 1: "lane"/],
    ['negative time', JSON.stringify({ ...minimal, notes: [{ time: -1, lane: 'left' }] }), /"time"/],
    ['notes missing', JSON.stringify({ version: '1.0', bpm: 120 }), /"notes" must be a list/],
    ['array root', '[]', /JSON object/],
  ])('rejects %s with a readable message', (_name, text, message) => {
    const result = parseChartText(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(message);
  });

  it('repairs duplicate ids and warns', () => {
    const note = { id: 'a', time: 1, lane: 'left' };
    const result = parseChartText(JSON.stringify({ ...minimal, notes: [note, note] }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(new Set(result.chart.notes.map((n) => n.id)).size).toBe(2);
      expect(result.warnings.length).toBeGreaterThan(0);
    }
  });
});
