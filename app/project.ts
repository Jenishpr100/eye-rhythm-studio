/**
 * The one project both views work on: the chart (with undo history), the song
 * and the audio clock. Switching views never needs an export or import.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { createEmptyChart, LIMITS, parseChartText, serializeChart, type Chart } from '@shared/chart-schema.ts';
import { createDemoAudio, createDemoChart } from '@shared/demo.ts';
import { assertFileSize } from '@shared/files.ts';
import { AudioTransport } from '@shared/transport.ts';
import { historyReducer } from '../note-studio/src/editor/history.ts';

const AUTOSAVE_KEY = 'note-studio:autosave';
const DEMO_AUDIO = 'demo-song.wav';

function savedChart(): Chart {
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const result = parseChartText(saved);
      if (result.ok) return result.chart;
    }
  } catch {
    /* storage unavailable */
  }
  return createEmptyChart();
}

export function useProject() {
  const [history, dispatch] = useReducer(historyReducer, undefined, () => ({ past: [], present: savedChart(), future: [] }));
  const chart = history.present;
  const [transport] = useState(() => new AudioTransport());
  const [, setTransportVersion] = useState(0);
  const [audioName, setAudioName] = useState<string | null>(null);
  const loadedName = useRef<string | null>(null);
  const [imported, setImported] = useState<{ chart: Chart; warnings: string[] } | null>(null);

  useEffect(() => transport.subscribe(() => setTransportVersion((v) => v + 1)), [transport]);
  useEffect(() => () => transport.dispose(), [transport]);

  useEffect(() => {
    const save = () => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, serializeChart(chart));
      } catch {
        /* storage unavailable or full */
      }
    };
    const timer = setTimeout(save, 400);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [chart]);

  const edit = useCallback((change: (c: Chart) => Chart, tag?: string) => dispatch({ type: 'edit', change, tag }), []);

  const setAudio = useCallback(
    (buffer: AudioBuffer | null, name: string | null) => {
      transport.setBuffer(buffer);
      loadedName.current = buffer ? name : null;
      setAudioName(loadedName.current);
    },
    [transport],
  );

  const decodeAudio = useCallback(
    async (file: File) => {
      assertFileSize(file, LIMITS.maxAudioBytes, 'audio files');
      return transport.decode(await file.arrayBuffer());
    },
    [transport],
  );

  /** Replaces the chart with one read from a JSON file. Undo brings the old one back. */
  const importChart = useCallback(
    (text: string, fileName: string) => {
      const result = parseChartText(text);
      if (!result.ok) throw new Error(`Could not open ${fileName}:\n• ${result.errors.join('\n• ')}`);
      transport.stop();
      // Never play another chart against the demo song.
      if (loadedName.current === DEMO_AUDIO && result.chart.audio?.filename !== DEMO_AUDIO) setAudio(null, null);
      edit(() => result.chart);
      setImported({ chart: result.chart, warnings: result.warnings });
      return result;
    },
    [transport, edit, setAudio],
  );

  const loadDemo = useCallback(() => {
    transport.stop();
    const demo = createDemoChart();
    edit(() => demo);
    setAudio(createDemoAudio(), DEMO_AUDIO);
  }, [transport, edit, setAudio]);

  const reset = useCallback(() => {
    transport.stop();
    setAudio(null, null);
    edit(() => createEmptyChart());
  }, [transport, edit, setAudio]);

  return {
    history, dispatch, chart, edit, transport, audioName, setAudio, decodeAudio, importChart, loadDemo, reset,
    /** Notes about the last import, until the chart is edited. */
    warnings: imported?.chart === chart ? imported.warnings : [],
  };
}

export type Project = ReturnType<typeof useProject>;
