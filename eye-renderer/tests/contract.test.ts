import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { parseChartText, serializeChart } from '@shared/chart-schema.ts';
import { createDemoChart } from '@shared/demo.ts';

const read = (path: string) => readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8');
const validate = new Ajv().compile(JSON.parse(read('chart.schema.json')));

describe('the shared file format', () => {
  it('documented example matches the JSON Schema and imports cleanly', () => {
    const text = read('examples/demo-chart.json');
    expect(validate(JSON.parse(text))).toBe(true);
    const result = parseChartText(text);
    expect(result.ok && result.warnings).toEqual([]);
  });

  it('everything Note Studio writes satisfies the JSON Schema', () => {
    const chart = createDemoChart();
    chart.notes[0] = { ...chart.notes[0], color: '#ff00aa', scale: 1.5, type: 'custom' };
    expect(validate(JSON.parse(serializeChart(chart)))).toBe(true);
  });

  it('the JSON Schema and the importer agree on bad files', () => {
    const good = JSON.parse(read('examples/demo-chart.json'));
    for (const bad of [{ ...good, bpm: 5 }, { ...good, version: '2.0' }, { ...good, notes: [{ ...good.notes[0], lane: 'up' }] }, { ...good, notes: [{ ...good.notes[0], time: -2 }] }]) {
      expect(validate(bad)).toBe(false);
      expect(parseChartText(JSON.stringify(bad)).ok).toBe(false);
    }
  });
});
