import { useEffect, useRef } from 'react';
import { newNoteId, sortNotes, type Chart, type ChartNote, type Lane, type NoteType } from '@shared/chart-schema.ts';
import type { AudioTransport } from '@shared/transport.ts';
import { PEAKS_PER_SECOND } from '../audio/analysis.ts';
import { gridStep, hasNoteAt, moveNotes, resizeNotes, snapTime, type Grid } from './ops.ts';

export type Tool = 'draw' | 'select' | 'pan';
export interface View {
  scroll: number;
  pps: number;
}
export const MIN_PPS = 20;
export const MAX_PPS = 1200;

const GUTTER = 46;
const RULER = 34;
const WAVE = 72;
const LANE = 76;
const HEIGHT = RULER + WAVE + LANE * 2;
const COLORS: Record<Lane, string> = { left: '#ff4d63', right: '#32d585' };
const LONG_PRESS_MS = 500;
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** What was right-clicked (or long-pressed). */
export interface MenuTarget {
  /** Window coordinates, for placing the menu. */
  x: number;
  y: number;
  time: number;
  /** Null on the ruler and waveform. */
  lane: Lane | null;
  noteId: string | null;
}

interface Props {
  chart: Chart;
  peaks: Float32Array | null;
  selection: ReadonlySet<string>;
  onSelect: (ids: Set<string>) => void;
  tool: Tool;
  grid: Grid;
  snap: boolean;
  noteType: NoteType;
  view: View;
  onView: (view: View) => void;
  follow: boolean;
  transport: AudioTransport;
  onNotes: (notes: ChartNote[]) => void;
  onMenu: (target: MenuTarget) => void;
}

type Drag =
  | { kind: 'scrub' }
  | { kind: 'pan'; x: number; scroll: number }
  | { kind: 'move'; x: number; y: number; grabbed: ChartNote; ids: Set<string>; draft: ChartNote[] | null }
  | { kind: 'resize'; x: number; grabbed: ChartNote; ids: Set<string>; draft: ChartNote[] | null }
  | { kind: 'create'; x: number; note: ChartNote }
  | { kind: 'marquee'; x: number; y: number; x2: number; y2: number; base: Set<string> };

const laneTop = (lane: Lane) => RULER + WAVE + (lane === 'left' ? 0 : LANE);

export function Timeline(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const drag = useRef<Drag | null>(null);
  const touch = useRef(false);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const longPressed = useRef(false);

  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);

  useEffect(() => {
    const el = canvas.current!;
    let frame = 0;

    const draw = () => {
      frame = requestAnimationFrame(draw);
      const { chart, peaks, selection, grid, view, transport, follow, onView } = latest.current;
      const width = el.clientWidth;
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(width * dpr) || el.height !== Math.round(HEIGHT * dpr)) {
        el.width = Math.round(width * dpr);
        el.height = Math.round(HEIGHT * dpr);
      }
      const g = el.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const playhead = transport.tick();
      const x = (t: number) => GUTTER + (t - view.scroll) * view.pps;
      const visibleEnd = view.scroll + (width - GUTTER) / view.pps;
      if (transport.playing && follow && !drag.current && (playhead > visibleEnd - 40 / view.pps || playhead < view.scroll)) {
        onView({ ...view, scroll: Math.max(0, playhead - 40 / view.pps) });
      }

      g.fillStyle = '#0e1118';
      g.fillRect(0, 0, width, HEIGHT);
      g.fillStyle = '#151a25';
      g.fillRect(0, 0, width, RULER);
      g.fillStyle = 'rgba(255,77,99,0.07)';
      g.fillRect(0, laneTop('left'), width, LANE);
      g.fillStyle = 'rgba(50,213,133,0.07)';
      g.fillRect(0, laneTop('right'), width, LANE);

      g.save();
      g.beginPath();
      g.rect(GUTTER, 0, width - GUTTER, HEIGHT);
      g.clip();

      // Musical grid
      const step = gridStep(grid);
      const beat = (60 / grid.bpm) * (4 / chart.timeSignature.denominator);
      const bar = beat * chart.timeSignature.numerator;
      const lines = (every: number, color: string, top: number) => {
        if (every * view.pps < 7) return;
        g.fillStyle = color;
        for (let i = Math.ceil((view.scroll - grid.offset) / every); grid.offset + i * every <= visibleEnd; i++) {
          g.fillRect(Math.round(x(grid.offset + i * every)), top, 1, HEIGHT - top);
        }
      };
      lines(step, 'rgba(255,255,255,0.06)', RULER + WAVE);
      lines(beat, 'rgba(255,255,255,0.13)', RULER);
      lines(bar, 'rgba(255,255,255,0.38)', 18);

      // Ruler: seconds on top, bar numbers below
      g.font = '10px ui-sans-serif, system-ui, sans-serif';
      g.textBaseline = 'middle';
      const interval = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * view.pps >= 56) ?? 300;
      for (let i = Math.floor(view.scroll / interval); i * interval <= visibleEnd; i++) {
        const t = i * interval;
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.fillRect(Math.round(x(t)), 0, 1, 6);
        g.fillStyle = '#c3c9d8';
        g.fillText(`${Math.floor(t / 60)}:${(t % 60).toFixed(interval < 1 ? 2 : 0).padStart(interval < 1 ? 5 : 2, '0')}`, x(t) + 3, 8);
      }
      const barEvery = Math.max(1, Math.ceil(30 / (bar * view.pps)));
      g.fillStyle = '#8aa6ff';
      for (let i = Math.max(0, Math.ceil((view.scroll - grid.offset) / bar)); grid.offset + i * bar <= visibleEnd; i++) {
        if (i % barEvery === 0) g.fillText(`${i + 1}`, x(grid.offset + i * bar) + 3, 25);
      }

      // Waveform
      const mid = RULER + WAVE / 2;
      if (peaks) {
        g.fillStyle = '#5f78c4';
        for (let px = GUTTER; px < width; px++) {
          const a = Math.floor((view.scroll + (px - GUTTER) / view.pps) * PEAKS_PER_SECOND);
          const b = Math.ceil((view.scroll + (px - GUTTER + 1) / view.pps) * PEAKS_PER_SECOND);
          if (a >= peaks.length) break;
          let v = 0;
          for (let i = a; i < b && i < peaks.length; i++) v = Math.max(v, peaks[i]);
          const h = Math.max(1, v * (WAVE - 8));
          g.fillRect(px, mid - h / 2, 1, h);
        }
      } else {
        g.fillStyle = '#6b7388';
        g.fillText('No audio loaded. Import an MP3 or WAV to see its waveform.', GUTTER + 10, mid);
      }

      // Notes
      const d = drag.current;
      let notes = chart.notes;
      if (d && (d.kind === 'move' || d.kind === 'resize') && d.draft) notes = d.draft;
      if (d?.kind === 'create') notes = [...notes, d.note];
      for (const n of notes) {
        if (n.time > visibleEnd + 1 || n.time + n.duration < view.scroll - 1) continue;
        const left = x(n.time) - 6;
        const right = x(n.time + n.duration) + 6;
        const top = laneTop(n.lane) + 16;
        const color = n.color ?? COLORS[n.lane];
        const selected = selection.has(n.id) || (d?.kind === 'create' && d.note === n);
        g.beginPath();
        g.roundRect(left, top, Math.max(12, right - left), LANE - 32, 6);
        g.fillStyle = color;
        g.globalAlpha = n.duration > 0 ? 0.55 : 0.9;
        g.fill();
        g.globalAlpha = 1;
        g.lineWidth = selected ? 2.5 : 1;
        g.strokeStyle = selected ? '#ffffff' : color;
        g.stroke();
        g.fillStyle = '#ffffff';
        g.fillRect(x(n.time) - 1, top + 4, 2, LANE - 40);
        if (n.duration > 0) g.fillRect(right - 5, top + 14, 2, LANE - 60);
      }

      if (d?.kind === 'marquee') {
        g.fillStyle = 'rgba(138,166,255,0.15)';
        g.strokeStyle = '#8aa6ff';
        g.lineWidth = 1;
        g.fillRect(d.x, d.y, d.x2 - d.x, d.y2 - d.y);
        g.strokeRect(d.x, d.y, d.x2 - d.x, d.y2 - d.y);
      }

      // Playhead
      const px = x(playhead);
      g.fillStyle = '#ffd34d';
      g.fillRect(px - 1, 0, 2, HEIGHT);
      g.beginPath();
      g.moveTo(px - 6, 0);
      g.lineTo(px + 6, 0);
      g.lineTo(px, 9);
      g.fill();
      g.restore();

      // Gutter labels
      g.fillStyle = '#151a25';
      g.fillRect(0, 0, GUTTER, HEIGHT);
      g.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#939bb0';
      g.fillText('time', GUTTER / 2, 9);
      g.fillText('bar', GUTTER / 2, 25);
      g.fillText('audio', GUTTER / 2, mid);
      for (const lane of ['left', 'right'] as const) {
        g.fillStyle = COLORS[lane];
        g.fillText(lane === 'left' ? 'LEFT' : 'RIGHT', GUTTER / 2, laneTop(lane) + LANE / 2 - 7);
        g.fillText('eye', GUTTER / 2, laneTop(lane) + LANE / 2 + 7);
      }
      g.textAlign = 'left';
      g.fillStyle = 'rgba(255,255,255,0.1)';
      for (const y of [RULER, RULER + WAVE, RULER + WAVE + LANE]) g.fillRect(0, y, width, 1);
    };
    frame = requestAnimationFrame(draw);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view, onView } = latest.current;
      if (e.ctrlKey || e.metaKey) {
        const cursor = e.clientX - el.getBoundingClientRect().left - GUTTER;
        const pps = Math.min(MAX_PPS, Math.max(MIN_PPS, view.pps * Math.exp(-e.deltaY * 0.0025)));
        const at = view.scroll + cursor / view.pps;
        onView({ pps, scroll: Math.max(0, at - cursor / pps) });
      } else {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        onView({ ...view, scroll: Math.max(0, view.scroll + delta / view.pps) });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  const local = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const timeAt = (x: number) => Math.max(0, latest.current.view.scroll + (x - GUTTER) / latest.current.view.pps);
  const laneAt = (y: number): Lane | null => (y < RULER + WAVE || y > HEIGHT ? null : y < RULER + WAVE + LANE ? 'left' : 'right');

  const hit = (x: number, y: number, slop: number) => {
    const { chart, view } = latest.current;
    const lane = laneAt(y);
    if (!lane) return null;
    for (let i = chart.notes.length - 1; i >= 0; i--) {
      const n = chart.notes[i];
      if (n.lane !== lane) continue;
      const head = GUTTER + (n.time - view.scroll) * view.pps;
      const right = head + n.duration * view.pps + 6;
      if (x >= head - 6 - slop && x <= right + 6 + slop) return { note: n, resize: x >= right - 4 };
    }
    return null;
  };

  const openMenu = (clientX: number, clientY: number) => {
    const { selection, onSelect, onMenu, snap, grid } = latest.current;
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.max(GUTTER, clientX - r.left);
    const y = clientY - r.top;
    const found = clientX - r.left >= GUTTER ? hit(x, y, touch.current ? 8 : 2) : null;
    if (found && !selection.has(found.note.id)) onSelect(new Set([found.note.id]));
    const raw = timeAt(x);
    onMenu({ x: clientX + 2, y: clientY + 2, time: snap && laneAt(y) ? snapTime(raw, grid) : raw, lane: laneAt(y), noteId: found?.note.id ?? null });
  };

  const longPress = (clientX: number, clientY: number) => {
    if (longPressed.current) return;
    longPressed.current = true;
    cancelPress();
    drag.current = null; // a long press never draws or moves
    openMenu(clientX, clientY);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { tool, view, selection, onSelect, chart, transport, grid, snap, noteType } = latest.current;
    const { x, y } = local(e);
    touch.current = e.pointerType === 'touch';
    longPressed.current = false;
    cancelPress();
    // Right-click (Ctrl-click on a Mac) opens the menu; see onContextMenu.
    if (e.button === 2 || (isMac && e.ctrlKey)) return;
    if (touch.current) {
      const { clientX, clientY } = e;
      press.current = {
        x: clientX,
        y: clientY,
        timer: window.setTimeout(() => longPress(clientX, clientY), LONG_PRESS_MS),
      };
    }
    if (x < GUTTER) return;
    canvas.current!.setPointerCapture(e.pointerId);
    if (e.button === 1 || tool === 'pan') {
      drag.current = { kind: 'pan', x, scroll: view.scroll };
      return;
    }
    if (y < RULER + WAVE) {
      drag.current = { kind: 'scrub' };
      transport.seek(timeAt(x));
      return;
    }
    const lane = laneAt(y);
    if (!lane) return;
    const found = hit(x, y, e.pointerType === 'touch' ? 8 : 2);
    if (found) {
      const extend = e.shiftKey || e.ctrlKey || e.metaKey;
      let ids = new Set(selection);
      if (extend) {
        if (ids.has(found.note.id)) ids.delete(found.note.id);
        else ids.add(found.note.id);
        onSelect(ids);
        return;
      }
      if (!ids.has(found.note.id)) {
        ids = new Set([found.note.id]);
        onSelect(ids);
      }
      drag.current = found.resize
        ? { kind: 'resize', x, grabbed: found.note, ids, draft: null }
        : { kind: 'move', x, y, grabbed: found.note, ids, draft: null };
    } else if (tool === 'select' || e.shiftKey) {
      const base = e.shiftKey ? new Set(selection) : new Set<string>();
      drag.current = { kind: 'marquee', x, y, x2: x, y2: y, base };
      onSelect(base);
    } else {
      let time = timeAt(x);
      if (snap && !e.altKey) time = snapTime(time, grid);
      if (hasNoteAt(chart.notes, lane, time)) return;
      drag.current = { kind: 'create', x, note: { id: newNoteId(), time, lane, duration: 0, type: noteType } };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) cancelPress();
    const d = drag.current;
    const { x, y } = local(e);
    const { view, grid, snap, chart, transport, onView, onSelect } = latest.current;
    if (!d) {
      const found = hit(x, y, 2);
      canvas.current!.style.cursor = latest.current.tool === 'pan' ? 'grab' : found ? (found.resize ? 'ew-resize' : 'move') : y < RULER + WAVE ? 'text' : latest.current.tool === 'draw' ? 'crosshair' : 'default';
      return;
    }
    const snapping = snap && !e.altKey;
    if (d.kind === 'scrub') transport.seek(timeAt(x));
    else if (d.kind === 'pan') onView({ ...view, scroll: Math.max(0, d.scroll - (x - d.x) / view.pps) });
    else if (d.kind === 'move') {
      if (!d.draft && Math.hypot(x - d.x, y - d.y) < 4) return;
      let target = d.grabbed.time + (x - d.x) / view.pps;
      if (snapping) target = snapTime(target, grid);
      const lane = laneAt(y);
      const shift = lane && lane !== d.grabbed.lane ? (lane === 'right' ? 1 : -1) : 0;
      d.draft = moveNotes(chart.notes, d.ids, target - d.grabbed.time, shift);
    } else if (d.kind === 'resize') {
      if (!d.draft && Math.abs(x - d.x) < 4) return;
      const original = d.grabbed.time + d.grabbed.duration;
      let end = original + (x - d.x) / view.pps;
      if (snapping) end = snapTime(end, grid);
      const duration = Math.max(0, end - d.grabbed.time);
      d.draft = resizeNotes(chart.notes, d.ids, duration - d.grabbed.duration);
    } else if (d.kind === 'create') {
      if (Math.abs(x - d.x) < 8) d.note.duration = 0;
      else {
        let end = timeAt(x);
        if (snapping) end = snapTime(end, grid);
        d.note.duration = Math.max(0, end - d.note.time);
      }
    } else {
      d.x2 = x;
      d.y2 = y;
      const [a, b] = [timeAt(Math.min(d.x, x)), timeAt(Math.max(d.x, x))];
      const [top, bottom] = [Math.min(d.y, y), Math.max(d.y, y)];
      const pad = 6 / view.pps;
      const ids = new Set(d.base);
      for (const n of chart.notes) {
        const laneY = laneTop(n.lane) + 16;
        if (n.time - pad <= b && n.time + n.duration + pad >= a && laneY <= bottom && laneY + LANE - 32 >= top) ids.add(n.id);
      }
      onSelect(ids);
    }
  };

  const finish = (commit: boolean) => {
    cancelPress();
    const d = drag.current;
    drag.current = null;
    if (!d || !commit) return;
    const { chart, onNotes, onSelect } = latest.current;
    if ((d.kind === 'move' || d.kind === 'resize') && d.draft) onNotes(d.draft);
    else if (d.kind === 'create') {
      onNotes(sortNotes([...chart.notes, d.note]));
      onSelect(new Set([d.note.id]));
    }
  };

  return (
    <canvas
      ref={canvas}
      data-testid="timeline"
      className="block w-full touch-none select-none"
      style={{ height: HEIGHT, WebkitTouchCallout: 'none' }}
      tabIndex={0}
      aria-label="Timeline. Right-click, long-press or press the menu key for note options."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        // Some phones report their own long-press here; iPhones rely on the timer.
        if (touch.current) return longPress(e.clientX, e.clientY);
        // The menu key reports no useful position: use the middle of the timeline.
        const r = e.currentTarget.getBoundingClientRect();
        const keyboard = e.button !== 2 && !e.ctrlKey;
        openMenu(keyboard ? r.left + r.width / 2 : e.clientX, keyboard ? r.top + RULER + WAVE + 20 : e.clientY);
      }}
    />
  );
}
