import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DENOMINATORS, LIMITS, newNoteId, NOTE_TYPE_LABELS, NOTE_TYPES, parseChartText, serializeChart, sortNotes,
  type ChartNote, type Lane, type NoteType,
} from '@shared/chart-schema.ts';
import { assertFileSize, safeFileName, saveFile } from '@shared/files.ts';
import type { AudioTransport } from '@shared/transport.ts';
import type { Project } from '../../app/project.ts';
import { computePeaks } from './audio/analysis.ts';
import { EstimateDialog } from './audio/EstimateDialog.tsx';
import { ContextMenu, type MenuEntry } from './editor/ContextMenu.tsx';
import { Inspector } from './editor/Inspector.tsx';
import { duplicateNotes, gridStep, hasNoteAt, moveNotes, pasteNotes, quantizeNotes, removeNotes, snapTime, updateNotes, type Grid } from './editor/ops.ts';
import { Preview } from './editor/Preview.tsx';
import { MAX_PPS, MIN_PPS, Timeline, type MenuTarget, type Tool, type View } from './editor/Timeline.tsx';
import { MidiDialog } from './midi/MidiDialog.tsx';
import { parseMidi, type MidiFile } from './midi/parseMidi.ts';
import { Busy, Field, FileButton, formatTime, Icon, IconButton, NumberInput, type Toast } from '@shared/ui.tsx';

const SWATCHES = [['#ffd166', 'Gold'], ['#4cc9f0', 'Blue'], ['#c77dff', 'Purple'], ['#ff8fab', 'Pink'], ['#ffffff', 'White']] as const;
const DIVISIONS = [[1, 'Whole'], [2, 'Half'], [4, 'Quarter'], [8, 'Eighth'], [16, '16th'], [32, '32nd']] as const;
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

const unsupported = [
  !window.AudioContext && 'Web Audio',
  !window.PointerEvent && 'Pointer Events',
  !CanvasRenderingContext2D.prototype.roundRect && 'Canvas roundRect',
].filter(Boolean);

function TimeReadout({ transport }: { transport: AudioTransport }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = requestAnimationFrame(update);
      const text = `${formatTime(transport.heardPosition())} / ${formatTime(transport.duration)}`;
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text;
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [transport]);
  return <span ref={ref} data-testid="time" className="min-w-40 text-center font-mono text-sm tabular-nums" />;
}

export function NoteStudio({ project, notify, switcher }: { project: Project; notify: (text: string, kind?: Toast['kind']) => void; switcher: ReactNode }) {
  const { history, dispatch, chart, edit, transport, audioName } = project;
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [tool, setTool] = useState<Tool>('draw');
  const [noteType, setNoteType] = useState<NoteType>('candy-cane');
  const [snap, setSnap] = useState(true);
  const [division, setDivision] = useState(8);
  const [triplet, setTriplet] = useState(false);
  const [view, setView] = useState<View>({ scroll: 0, pps: 120 });
  const [follow, setFollow] = useState(true);
  const [metronome, setMetronome] = useState(false);
  const [hitSounds, setHitSounds] = useState(true);
  const peaks = useMemo(() => (transport.buffer ? computePeaks(transport.buffer) : null), [transport.buffer]);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [midi, setMidi] = useState<{ file: MidiFile; name: string } | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [busy, setBusy] = useState('');
  const [timelineWidth, setTimelineWidth] = useState(900);
  const clipboard = useRef<ChartNote[]>([]);
  const held = useRef<Partial<Record<Lane, number>>>({});
  const timelineBox = useRef<HTMLDivElement>(null);

  const grid: Grid = useMemo(() => ({ bpm: chart.bpm, offset: chart.offset, division, triplet }), [chart.bpm, chart.offset, division, triplet]);
  const selected = useMemo(() => chart.notes.filter((n) => selection.has(n.id)), [chart.notes, selection]);

  // Undo or an import elsewhere can remove notes that were selected.
  useEffect(() => {
    setSelection((current) => {
      const ids = new Set(chart.notes.map((n) => n.id));
      const kept = [...current].filter((id) => ids.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [chart]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setTimelineWidth(entry.contentRect.width));
    observer.observe(timelineBox.current!);
    return () => observer.disconnect();
  }, []);

  // Metronome and hit sounds, scheduled ahead on the audio clock.
  const clicks = useRef({ chart, metronome, hitSounds });
  clicks.current = { chart, metronome, hitSounds };
  useEffect(() => {
    let frame = 0;
    let done = 0;
    const reset = () => (done = transport.position());
    const unsubscribe = transport.subscribe(reset);
    const schedule = () => {
      frame = requestAnimationFrame(schedule);
      if (!transport.playing) return;
      const { chart, metronome, hitSounds } = clicks.current;
      const until = transport.position() + 0.15 * transport.rate;
      if (until <= done) return;
      if (metronome) {
        const beat = (60 / chart.bpm) * (4 / chart.timeSignature.denominator);
        for (let i = Math.ceil((done - chart.offset) / beat - 1e-6); chart.offset + i * beat < until; i++) {
          const accent = ((i % chart.timeSignature.numerator) + chart.timeSignature.numerator) % chart.timeSignature.numerator === 0;
          transport.click(transport.contextTimeFor(chart.offset + i * beat), accent ? 1800 : 1200, 0.25);
        }
      }
      if (hitSounds) {
        for (const n of chart.notes) {
          if (n.time >= done && n.time < until) transport.click(transport.contextTimeFor(n.time), n.lane === 'left' ? 520 : 780);
        }
      }
      done = until;
    };
    frame = requestAnimationFrame(schedule);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [transport]);

  const setNotes = useCallback((notes: ChartNote[], tag?: string) => edit((c) => ({ ...c, notes }), tag), [edit]);

  const addTap = useCallback(
    (lane: Lane) => {
      let time = transport.heardPosition();
      if (snap) time = snapTime(time, grid);
      if (hasNoteAt(chart.notes, lane, time)) return;
      const note: ChartNote = { id: newNoteId(), time, lane, duration: 0, type: noteType };
      held.current[lane] = transport.playing ? transport.heardPosition() : undefined;
      setNotes(sortNotes([...chart.notes, note]));
      setSelection(new Set([note.id]));
    },
    [transport, snap, grid, chart.notes, noteType, setNotes],
  );

  /** Holding the record key longer than 0.3 s turns the note into a sustain. */
  const endTap = useCallback(
    (lane: Lane) => {
      const start = held.current[lane];
      held.current[lane] = undefined;
      if (start === undefined || !transport.playing) return;
      const length = transport.heardPosition() - start;
      if (length < 0.3) return;
      edit((c) => {
        const note = [...c.notes].reverse().find((n) => n.lane === lane && n.time <= start + gridStep(grid));
        if (!note) return c;
        let end = note.time + length;
        if (snap) end = snapTime(end, grid);
        return { ...c, notes: updateNotes(c.notes, new Set([note.id]), { duration: Math.max(0, end - note.time) }) };
      });
    },
    [transport, edit, grid, snap],
  );

  const actions = useMemo(
    () => ({
      remove() {
        if (!selection.size) return;
        setNotes(removeNotes(chart.notes, selection));
        setSelection(new Set());
      },
      duplicate() {
        const result = duplicateNotes(chart.notes, selection, grid);
        if (!result.ids.size) return;
        setNotes(result.notes);
        setSelection(result.ids);
      },
      copy() {
        if (!selected.length) return;
        clipboard.current = selected.map((n) => ({ ...n }));
        notify(`Copied ${selected.length} note(s).`, 'info');
      },
      cut() {
        if (!selected.length) return;
        clipboard.current = selected.map((n) => ({ ...n }));
        this.remove();
      },
      paste() {
        if (!clipboard.current.length) return notify('Nothing to paste yet. Select notes and copy them first.', 'info');
        let at = transport.heardPosition();
        if (snap) at = snapTime(at, grid);
        const result = pasteNotes(chart.notes, clipboard.current, at);
        setNotes(result.notes);
        setSelection(result.ids);
      },
      selectAll() {
        setSelection(new Set(chart.notes.map((n) => n.id)));
      },
      quantize() {
        if (!chart.notes.length) return notify('There are no notes to quantize.', 'info');
        const ids = selection.size ? selection : new Set(chart.notes.map((n) => n.id));
        setNotes(quantizeNotes(chart.notes, ids, grid, true));
        notify(`Snapped ${ids.size} note(s) to the grid.`);
      },
      nudge(ms: number) {
        if (selection.size) setNotes(moveNotes(chart.notes, selection, ms / 1000), `nudge:${[...selection].join()}`);
      },
      lane(shift: number) {
        if (selection.size) setNotes(moveNotes(chart.notes, selection, 0, shift));
      },
      zoom(factor: number) {
        setView((v) => {
          const pps = Math.min(MAX_PPS, Math.max(MIN_PPS, v.pps * factor));
          const center = v.scroll + timelineWidth / 2 / v.pps;
          return { pps, scroll: Math.max(0, center - timelineWidth / 2 / pps) };
        });
      },
    }),
    [chart.notes, selection, selected, grid, snap, transport, setNotes, notify, timelineWidth],
  );

  // Shortcuts are off while a dialog or the menu has the keyboard.
  const modalOpen = !!midi || estimating || !!menu;
  useEffect(() => {
    if (modalOpen) return;
    const onDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (mod && key === 'z') dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      else if (mod && key === 'y') dispatch({ type: 'redo' });
      else if (mod && key === 'c') actions.copy();
      else if (mod && key === 'x') actions.cut();
      else if (mod && key === 'v') actions.paste();
      else if (mod && key === 'd') actions.duplicate();
      else if (mod && key === 'a') actions.selectAll();
      else if (mod) handled = false;
      else if (e.key === ' ') {
        if (!e.repeat) transport.toggle();
      } else if (e.key === 'Home') transport.seek(0);
      else if (e.key === 'Delete' || e.key === 'Backspace') actions.remove();
      else if (e.key === 'Escape') setSelection(new Set());
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        if (selection.size) actions.nudge(dir * (e.altKey ? gridStep(grid) * 1000 : e.shiftKey ? 10 : 1));
        else transport.seek(transport.position() + dir * gridStep(grid));
      } else if (e.key === 'ArrowUp') actions.lane(-1);
      else if (e.key === 'ArrowDown') actions.lane(1);
      else if (key === 'd') setTool('draw');
      else if (key === 'v') setTool('select');
      else if (key === 'h') setTool('pan');
      else if (key === 'q') actions.quantize();
      else if (key === '+' || key === '=') actions.zoom(1.3);
      else if (key === '-') actions.zoom(1 / 1.3);
      else if (key === 'f' || key === 'j') {
        if (!e.repeat) addTap(key === 'f' ? 'left' : 'right');
      } else handled = false;
      if (handled) e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'f' || key === 'j') endTap(key === 'f' ? 'left' : 'right');
      // A focused button would otherwise "click" on Space release.
      if (e.key === ' ' && !/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) e.preventDefault();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [actions, addTap, endTap, grid, modalOpen, selection, transport]);

  const load = async (text: string, run: () => Promise<void>) => {
    setBusy(text);
    try {
      await new Promise((r) => setTimeout(r, 30)); // let the spinner paint
      await run();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const showStart = () => {
    setSelection(new Set());
    setView((v) => ({ ...v, scroll: 0 }));
  };

  const openChart = (file: File) =>
    load('Reading chart…', async () => {
      assertFileSize(file, LIMITS.maxChartBytes, 'chart files');
      const result = project.importChart(await file.text(), file.name);
      showStart();
      notify([`Opened “${result.chart.projectName}” with ${result.chart.notes.length} notes.`, ...result.warnings].join('\n'));
    });

  const openAudio = (file: File) =>
    load('Decoding audio…', async () => {
      const buffer = await project.decodeAudio(file);
      project.setAudio(buffer, file.name);
      edit((c) => ({ ...c, audio: { filename: file.name, duration: Math.round(buffer.duration * 1000) / 1000 } }), 'audio');
      notify(`Loaded ${file.name} (${formatTime(buffer.duration)}).`);
    });

  const openMidi = (file: File) =>
    load('Reading MIDI…', async () => {
      assertFileSize(file, LIMITS.maxMidiBytes, 'MIDI files');
      setMidi({ file: parseMidi(await file.arrayBuffer()), name: file.name });
    });

  const openAny = (file: File) => {
    if (/\.json$/i.test(file.name)) void openChart(file);
    else if (/\.midi?$/i.test(file.name)) void openMidi(file);
    else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name)) void openAudio(file);
    else notify(`${file.name} is not a supported file. Use JSON, MIDI, MP3 or WAV.`, 'error');
  };

  const loadDemo = () =>
    load('Building the demo song…', async () => {
      project.loadDemo();
      showStart();
      notify('Demo loaded. Press play (Space) to test it.');
    });

  const newProject = () => {
    project.reset();
    showStart();
    notify('Started a new project. Undo brings the previous notes back.', 'info');
  };

  const exportChart = () =>
    load('Exporting…', async () => {
      const text = serializeChart(chart);
      const check = parseChartText(text);
      if (!check.ok) throw new Error(`The chart cannot be exported yet:\n• ${check.errors.join('\n• ')}`);
      const name = `${safeFileName(chart.projectName)}.json`;
      if (await saveFile(name, new Blob([text], { type: 'application/json' }))) {
        notify(`Exported ${name}. Share it along with the audio file.`);
      }
    });

  // ---- Right-click / long-press menu ----
  const playFrom = (time: number) => {
    transport.seek(time);
    void transport.play();
  };
  const patch = (change: Partial<Omit<ChartNote, 'id'>>) => setNotes(updateNotes(chart.notes, selection, change));
  const addAt = (lane: Lane, time: number, duration: number) => {
    const note: ChartNote = { id: newNoteId(), time, lane, duration, type: noteType };
    setNotes(sortNotes([...chart.notes, note]));
    setSelection(new Set([note.id]));
  };
  /** Copies from one lane can be pasted into either; a two-lane copy keeps its lanes. */
  const pasteAt = (time: number, lane: Lane | null) => {
    const copied = clipboard.current;
    const oneLane = copied.every((n) => n.lane === copied[0]?.lane);
    const result = pasteNotes(chart.notes, lane && oneLane ? copied.map((n) => ({ ...n, lane })) : copied, time);
    setNotes(result.notes);
    setSelection(result.ids);
  };

  const menuContent = (target: MenuTarget): { title: string; entries: MenuEntry[] } => {
    const item = (label: string, onSelect: () => void, extra: { hint?: string; disabled?: boolean; danger?: boolean; checked?: boolean } = {}): MenuEntry => ({ kind: 'item', label, onSelect, ...extra });
    const line: MenuEntry = { kind: 'separator' };
    const { lane, time } = target;
    const laneName = lane === 'left' ? 'Left eye' : 'Right eye';
    const paste = item('Paste here', () => pasteAt(time, lane), { hint: 'Ctrl+V', disabled: !clipboard.current.length });
    const here = [
      item('Play from here', () => playFrom(time)),
      item('Move playhead here', () => transport.seek(time)),
      item('Set beat 1 here', () => edit((c) => ({ ...c, offset: Math.round(time * 1000) / 1000 }))),
    ];
    const selectLane = lane && item(`Select all in ${lane} lane`, () => setSelection(new Set(chart.notes.filter((n) => n.lane === lane).map((n) => n.id))));
    const undoRedo = [
      item('Undo', () => dispatch({ type: 'undo' }), { hint: 'Ctrl+Z', disabled: !history.past.length }),
      item('Redo', () => dispatch({ type: 'redo' }), { hint: 'Ctrl+Shift+Z', disabled: !history.future.length }),
    ];

    if (target.noteId && selected.length) {
      const first = selected[0];
      const all = <T,>(read: (n: ChartNote) => T, value: T) => selected.every((n) => read(n) === value);
      const beat = 60 / chart.bpm;
      return {
        title: selected.length > 1 ? `${selected.length} notes selected` : `${first.lane === 'left' ? 'Left' : 'Right'} eye note at ${formatTime(first.time)}`,
        entries: [
          item('Delete', actions.remove, { hint: 'Del', danger: true }),
          item('Cut', () => actions.cut(), { hint: 'Ctrl+X' }),
          item('Copy', actions.copy, { hint: 'Ctrl+C' }),
          paste,
          item('Duplicate', actions.duplicate, { hint: 'Ctrl+D' }),
          line,
          ...(all((n) => n.lane, 'left') ? [] : [item('Move to left eye', () => actions.lane(-1), { hint: '↑' })]),
          ...(all((n) => n.lane, 'right') ? [] : [item('Move to right eye', () => actions.lane(1), { hint: '↓' })]),
          item('Swap eyes', () => setNotes(sortNotes(chart.notes.map((n) => (selection.has(n.id) ? { ...n, lane: n.lane === 'left' ? 'right' : 'left' } : n))))),
          ...(selected.some((n) => n.duration === 0) ? [item('Make sustained (1 beat)', () => setNotes(chart.notes.map((n) => (selection.has(n.id) && n.duration === 0 ? { ...n, duration: beat } : n))))] : []),
          ...(selected.some((n) => n.duration > 0) ? [item('Make short', () => patch({ duration: 0 }))] : []),
          item('Snap to grid', actions.quantize, { hint: 'Q' }),
          line,
          { kind: 'choices', label: 'Note type', choices: NOTE_TYPES.map((t) => ({ label: NOTE_TYPE_LABELS[t], title: NOTE_TYPE_LABELS[t], active: all((n) => n.type, t), onSelect: () => patch({ type: t }) })) },
          {
            kind: 'choices',
            label: 'Colour',
            choices: [
              { label: 'Lane colour', title: 'Lane colour', active: all((n) => n.color, undefined), onSelect: () => patch({ color: undefined }) },
              ...SWATCHES.map(([color, name]) => ({ label: name, title: name, swatch: color, active: all((n) => n.color, color), onSelect: () => patch({ color }) })),
            ],
          },
          line,
          item('Play from here', () => playFrom(first.time)),
          ...(selectLane ? [selectLane] : []),
        ],
      };
    }

    if (lane) {
      const taken = hasNoteAt(chart.notes, lane, time);
      return {
        title: `${laneName} at ${formatTime(time)}`,
        entries: [
          item('Add note here', () => addAt(lane, time, 0), { disabled: taken }),
          item('Add sustained note here', () => addAt(lane, time, 60 / chart.bpm), { disabled: taken }),
          paste,
          line,
          ...here,
          line,
          item('Select all', actions.selectAll, { hint: 'Ctrl+A', disabled: !chart.notes.length }),
          selectLane!,
          ...(selected.length ? [item(`Delete ${selected.length} selected`, actions.remove, { hint: 'Del', danger: true })] : []),
          line,
          ...undoRedo,
        ],
      };
    }

    return {
      title: `Timeline at ${formatTime(time)}`,
      entries: [
        ...here,
        paste,
        line,
        item('Snap to grid', () => setSnap(!snap), { checked: snap }),
        item('Zoom in', () => actions.zoom(1.4), { hint: '+' }),
        item('Zoom out', () => actions.zoom(1 / 1.4), { hint: '-' }),
        item('Select all', actions.selectAll, { hint: 'Ctrl+A', disabled: !chart.notes.length }),
        line,
        ...undoRedo,
      ],
    };
  };

  const span = transport.duration;
  const visible = (timelineWidth - 46) / view.pps;
  const audioMissing = chart.audio && !transport.buffer;
  const audioMismatch = chart.audio && transport.buffer && audioName !== chart.audio.filename;

  return (
    <div
      className="mx-auto flex max-w-[1600px] flex-col gap-3 p-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) openAny(file);
      }}
    >
      {unsupported.length > 0 && (
        <p role="alert" className="rounded-lg border border-rose-500 p-3 text-sm">This browser is missing: {unsupported.join(', ')}. Use a current Chrome, Edge, Firefox or Safari.</p>
      )}
      <header className="panel flex flex-wrap items-center gap-2 p-2.5">
        {switcher}
        <input className="field max-w-60" aria-label="Project name" title="Project name" value={chart.projectName} maxLength={120} onChange={(e) => edit((c) => ({ ...c, projectName: e.target.value }), 'name')} />
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={newProject} title="Start an empty project">New</button>
          <button type="button" className="btn" onClick={loadDemo} title="Load a built-in song and chart to try things out">Demo</button>
          <FileButton label="Open JSON" accept=".json,application/json" onFile={openChart} tip="Open a previously exported chart" />
          <FileButton label="Import audio" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac" onFile={openAudio} tip="MP3, WAV or other audio" />
          <FileButton label="Import MIDI" accept=".mid,.midi,audio/midi" onFile={openMidi} tip="Turn MIDI notes into chart notes" />
          <button type="button" className="btn" disabled={!transport.buffer} onClick={() => { transport.pause(); setEstimating(true); }} title={transport.buffer ? 'Guess note positions from the audio (needs correction)' : 'Import audio first'}>Suggest (estimate)</button>
          <button type="button" className="btn btn-primary" onClick={exportChart} title="Download the chart as JSON for Eye Renderer">
            <Icon name="download" /> Export JSON
          </button>
        </div>
      </header>

      {audioMissing && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          This project uses “{chart.audio!.filename}”. Audio is not stored inside the chart, so import that file again to hear it.
        </p>
      )}

      {audioMismatch && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          This chart was made for “{chart.audio!.filename}”, but “{audioName}” is loaded. Import the matching audio, or check the timing before exporting.
        </p>
      )}

      <section className="panel flex flex-wrap items-center gap-2 p-2.5">
        <IconButton icon="restart" tip="Restart from the beginning" onClick={() => void transport.restart()} />
        <IconButton icon={transport.playing ? 'pause' : 'play'} tip="Play / pause (Space)" onClick={() => transport.toggle()} primary />
        <IconButton icon="stop" tip="Stop" onClick={() => transport.stop()} />
        <TimeReadout transport={transport} />
        <select className="field w-20" title="Playback speed (changes pitch)" aria-label="Playback speed" value={transport.rate} onChange={(e) => transport.setRate(Number(e.target.value))}>
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-mute" title="Volume">
          Vol
          <input type="range" className="w-24" min={0} max={1} step={0.01} value={transport.volume} onChange={(e) => transport.setVolume(Number(e.target.value))} />
        </label>
        <button type="button" className={`btn ${metronome ? 'btn-on' : ''}`} aria-pressed={metronome} onClick={() => setMetronome(!metronome)} title="Click on every beat">Metronome</button>
        <button type="button" className={`btn ${hitSounds ? 'btn-on' : ''}`} aria-pressed={hitSounds} onClick={() => setHitSounds(!hitSounds)} title="Beep when a note reaches the line, to check timing">Hit sounds</button>
        <div className="ml-auto flex gap-2">
          <IconButton icon="undo" tip="Undo (Ctrl+Z)" onClick={() => dispatch({ type: 'undo' })} disabled={!history.past.length} />
          <IconButton icon="redo" tip="Redo (Ctrl+Shift+Z)" onClick={() => dispatch({ type: 'redo' })} disabled={!history.future.length} />
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-2.5">
          {([['draw', 'Draw', 'Click to add a note, drag for a sustained note (D)'], ['select', 'Select', 'Drag a box to select several notes (V)'], ['pan', 'Pan', 'Drag to scroll the timeline (H)']] as const).map(([id, label, tip]) => (
            <button key={id} type="button" className={`btn ${tool === id ? 'btn-on' : ''}`} aria-pressed={tool === id} title={tip} onClick={() => setTool(id)}>{label}</button>
          ))}
          <select className="field w-36" aria-label="Type for new notes" title="Type for new notes" value={noteType} onChange={(e) => setNoteType(e.target.value as NoteType)}>
            {NOTE_TYPES.map((t) => <option key={t} value={t}>{NOTE_TYPE_LABELS[t]}</option>)}
          </select>
          <button type="button" className="btn" onClick={actions.paste} title="Paste at the playhead (Ctrl+V)">Paste</button>
          <button type="button" className="btn" onClick={actions.selectAll} title="Select all notes (Ctrl+A)">Select all</button>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className={`btn ${follow ? 'btn-on' : ''}`} aria-pressed={follow} title="Scroll with the playhead" onClick={() => setFollow(!follow)}>Follow</button>
            <IconButton icon="minus" tip="Zoom out (-)" onClick={() => actions.zoom(1 / 1.4)} />
            <input type="range" className="w-28" aria-label="Timeline zoom" title="Timeline zoom (Ctrl + mouse wheel)" min={Math.log(MIN_PPS)} max={Math.log(MAX_PPS)} step={0.01} value={Math.log(view.pps)} onChange={(e) => setView({ ...view, pps: Math.exp(Number(e.target.value)) })} />
            <IconButton icon="plus" tip="Zoom in (+)" onClick={() => actions.zoom(1.4)} />
          </div>
        </div>
        <div ref={timelineBox}>
          <Timeline chart={chart} peaks={peaks} selection={selection} onSelect={setSelection} tool={tool} grid={grid} snap={snap} noteType={noteType} view={view} onView={setView} follow={follow} transport={transport} onNotes={setNotes} onMenu={setMenu} />
        </div>
        <input
          type="range"
          className="block w-full px-3"
          aria-label="Scroll the timeline"
          title="Scroll the timeline"
          min={0}
          max={Math.max(0.01, span - visible * 0.8)}
          step={0.01}
          value={view.scroll}
          onChange={(e) => setView({ ...view, scroll: Number(e.target.value) })}
        />
      </section>

      <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)_340px]">
        <section className="panel space-y-3 p-4">
          <h2 className="panel-title">Timing</h2>
          <div className="grid grid-cols-2 gap-2">
            <Field label="BPM" tip="Quarter notes per minute">
              <NumberInput value={chart.bpm} min={LIMITS.minBpm} max={LIMITS.maxBpm} step={0.1} onCommit={(bpm) => edit((c) => ({ ...c, bpm }))} />
            </Field>
            <Field label="Beat 1 at (s)" tip="Offset of the grid from the start of the audio">
              <NumberInput value={chart.offset} min={-600} max={600} step={0.001} onCommit={(offset) => edit((c) => ({ ...c, offset }))} />
            </Field>
            <Field label="Beats per bar">
              <NumberInput value={chart.timeSignature.numerator} min={1} max={32} step={1} onCommit={(v) => edit((c) => ({ ...c, timeSignature: { ...c.timeSignature, numerator: Math.round(v) } }))} />
            </Field>
            <Field label="Beat value">
              <select className="field" value={chart.timeSignature.denominator} onChange={(e) => edit((c) => ({ ...c, timeSignature: { ...c.timeSignature, denominator: Number(e.target.value) } }))}>
                {DENOMINATORS.map((d) => <option key={d} value={d}>1/{d}</option>)}
              </select>
            </Field>
          </div>
          <button type="button" className="btn w-full" onClick={() => edit((c) => ({ ...c, offset: Math.round(transport.heardPosition() * 1000) / 1000 }))} title="Make the current playhead position beat 1">Set beat 1 at playhead</button>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Grid division">
              <select className="field" data-testid="division" value={division} onChange={(e) => setDivision(Number(e.target.value))}>
                {DIVISIONS.map(([d, label]) => <option key={d} value={d}>{label} (1/{d})</option>)}
              </select>
            </Field>
            <div className="flex flex-col justify-end gap-1 pb-1 text-sm">
              <label className="flex items-center gap-2" title="Hold Alt while dragging to bypass"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap to grid</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={triplet} onChange={(e) => setTriplet(e.target.checked)} /> Triplets</label>
            </div>
          </div>
          <button type="button" className="btn w-full" onClick={actions.quantize} title="Snap selected notes (or all) to the grid (Q)">Quantize {selection.size ? 'selection' : 'all notes'}</button>
        </section>

        <section className="panel space-y-3 p-4">
          <h2 className="panel-title">Play-test preview</h2>
          <Preview notes={chart.notes} transport={transport} />
          <div className="mx-auto grid max-w-sm grid-cols-2 gap-2">
            {(['left', 'right'] as const).map((lane) => (
              <button
                key={lane}
                type="button"
                className={`btn h-14 touch-none text-base ${lane === 'left' ? 'border-lane-left/60 text-lane-left' : 'border-lane-right/60 text-lane-right'}`}
                title={`Tap to add a ${lane} note at the playhead; hold for a sustain (${lane === 'left' ? 'F' : 'J'})`}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); addTap(lane); }}
                onPointerUp={() => endTap(lane)}
                onPointerCancel={() => endTap(lane)}
                onClick={(e) => { if (e.detail === 0) addTap(lane); }}
              >
                Tap {lane} ({lane === 'left' ? 'F' : 'J'})
              </button>
            ))}
          </div>
        </section>

        <section className="panel p-4">
          <h2 className="panel-title">Note inspector</h2>
          <Inspector
            selected={selected}
            onPatch={(patch, tag) => setNotes(updateNotes(chart.notes, selection, patch), tag)}
            onNudge={actions.nudge}
            onDuplicate={actions.duplicate}
            onCopy={actions.copy}
            onDelete={actions.remove}
          />
          <p className="mt-4 border-t border-line pt-3 text-xs text-mute" data-testid="stats">
            {chart.notes.length} notes · {chart.notes.filter((n) => n.lane === 'left').length} left · {chart.notes.filter((n) => n.lane === 'right').length} right · right-click or long-press the timeline for options
          </p>
        </section>
      </div>

      {midi && (
        <MidiDialog
          midi={midi.file}
          fileName={midi.name}
          noteType={noteType}
          onClose={() => setMidi(null)}
          onImport={(notes, { replace, useTempo }) => {
            edit((c) => ({
              ...c,
              ...(useTempo ? { bpm: Math.min(LIMITS.maxBpm, Math.max(LIMITS.minBpm, midi.file.bpm)), offset: 0, timeSignature: DENOMINATORS.includes(midi.file.timeSignature.denominator as 4) ? midi.file.timeSignature : c.timeSignature } : {}),
              notes: sortNotes(replace ? notes : [...c.notes, ...notes]),
            }));
            setSelection(new Set());
            setMidi(null);
            notify(`Imported ${notes.length} notes from MIDI.`);
          }}
        />
      )}
      {estimating && transport.buffer && (
        <EstimateDialog
          buffer={transport.buffer}
          noteType={noteType}
          onClose={() => setEstimating(false)}
          onBpm={(bpm) => { edit((c) => ({ ...c, bpm })); notify(`BPM set to ${bpm} (estimate). Check it with the metronome.`, 'info'); }}
          onAdd={(notes, replace) => {
            setNotes(sortNotes(replace ? notes : [...chart.notes, ...notes.filter((n) => !hasNoteAt(chart.notes, n.lane, n.time))]));
            setSelection(new Set(notes.map((n) => n.id)));
            setEstimating(false);
            notify(`Added ${notes.length} estimated notes. Play them back and correct by ear.`, 'info');
          }}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} {...menuContent(menu)} onClose={() => { setMenu(null); }} />}
      {busy && <Busy text={busy} />}
    </div>
  );
}
