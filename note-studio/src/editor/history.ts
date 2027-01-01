import type { Chart } from '@shared/chart-schema.ts';

export interface History {
  past: Chart[];
  present: Chart;
  future: Chart[];
  /** Consecutive edits with the same tag collapse into one undo step. */
  tag?: string;
}

export type HistoryAction =
  | { type: 'edit'; change: (chart: Chart) => Chart; tag?: string }
  | { type: 'load'; chart: Chart }
  | { type: 'undo' }
  | { type: 'redo' };

const MAX_STEPS = 200;

export function historyReducer(h: History, action: HistoryAction): History {
  switch (action.type) {
    case 'edit': {
      const next = action.change(h.present);
      if (next === h.present) return h;
      const merge = action.tag !== undefined && action.tag === h.tag;
      return { past: merge ? h.past : [...h.past.slice(-MAX_STEPS + 1), h.present], present: next, future: [], tag: action.tag };
    }
    case 'load':
      return { past: [], present: action.chart, future: [] };
    case 'undo':
      if (!h.past.length) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
    case 'redo':
      if (!h.future.length) return h;
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
  }
}
