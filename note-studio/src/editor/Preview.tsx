import { useEffect, useMemo, useRef } from 'react';
import type { ChartNote, Lane } from '@shared/chart-schema.ts';
import { buildBlinkTrack, DEFAULT_BLINK, sampleEye } from '@shared/eye-timing.ts';
import type { AudioTransport } from '@shared/transport.ts';

const LOOKAHEAD = 2;
const COLORS: Record<Lane, string> = { left: '#ff4d63', right: '#32d585' };

/** Simplified play-test view: notes approaching the activation line, eyes closing. */
export function Preview({ notes, transport }: { notes: ChartNote[]; transport: AudioTransport }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tracks = useMemo(
    () => ({ left: buildBlinkTrack(notes.filter((n) => n.lane === 'left'), DEFAULT_BLINK), right: buildBlinkTrack(notes.filter((n) => n.lane === 'right'), DEFAULT_BLINK) }),
    [notes],
  );
  const data = useRef({ notes, tracks });
  data.current = { notes, tracks };

  useEffect(() => {
    const el = canvas.current!;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const W = 360;
      const H = 420;
      const dpr = window.devicePixelRatio || 1;
      const bw = Math.round(el.clientWidth * dpr);
      if (el.width !== bw) {
        el.width = bw;
        el.height = Math.round((bw * H) / W);
      }
      const g = el.getContext('2d')!;
      g.setTransform(el.width / W, 0, 0, el.height / H, 0, 0);
      const t = transport.heardPosition();
      const horizon = 40;
      const line = 288;
      // depth 0 = activation line, 1 = far end of the road
      const project = (depth: number, side: number) => {
        const s = 1 / (1 + depth * 5);
        return { x: W / 2 + side * 135 * s, y: horizon + (line - horizon) * s, s };
      };
      const quad = (near: number, far: number, a: number, b: number) => {
        g.beginPath();
        for (const [d, side] of [[near, a], [near, b], [far, b], [far, a]] as const) {
          const p = project(d, side);
          g.lineTo(p.x, p.y);
        }
        g.closePath();
      };
      g.fillStyle = '#0b0e16';
      g.fillRect(0, 0, W, H);
      for (const [lane, a, b] of [['left', -1, -0.02], ['right', 0.02, 1]] as const) {
        quad(-0.05, 1.4, a, b);
        g.fillStyle = COLORS[lane];
        g.globalAlpha = 0.18;
        g.fill();
        g.globalAlpha = 0.9;
        g.strokeStyle = COLORS[lane];
        g.lineWidth = 1.5;
        g.stroke();
        g.globalAlpha = 1;
      }
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(project(0, -1).x, line);
      g.lineTo(project(0, 1).x, line);
      g.stroke();

      for (let i = data.current.notes.length - 1; i >= 0; i--) {
        const n = data.current.notes[i];
        const head = (n.time - t) / LOOKAHEAD;
        const tail = (n.time + n.duration - t) / LOOKAHEAD;
        if (head > 1.2 || tail < -0.08) continue;
        const side = n.lane === 'left' ? -0.5 : 0.5;
        g.fillStyle = n.color ?? COLORS[n.lane];
        if (n.duration > 0) {
          quad(Math.max(0, head), Math.min(1.2, Math.max(0, tail)), side - 0.14, side + 0.14);
          g.globalAlpha = 0.55;
          g.fill();
          g.globalAlpha = 1;
        }
        const p = project(Math.max(n.duration > 0 ? 0 : -0.08, head), side);
        g.beginPath();
        g.ellipse(p.x, p.y, 34 * p.s, 15 * p.s, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#fff';
        g.lineWidth = 2 * p.s;
        g.stroke();
      }

      for (const [lane, cx] of [['left', 112], ['right', 248]] as const) {
        const { closed } = sampleEye(data.current.tracks[lane], t, DEFAULT_BLINK);
        const cy = 350;
        g.save();
        g.beginPath();
        g.ellipse(cx, cy, 48, 40, 0, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
        g.clip();
        g.fillStyle = COLORS[lane];
        g.beginPath();
        g.arc(cx, cy + 2, 21, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#111';
        g.beginPath();
        g.arc(cx, cy + 2, 11, 0, Math.PI * 2);
        g.fill();
        const lid = cy - 40 + closed * 58;
        g.fillStyle = '#e7a98c';
        g.beginPath();
        g.moveTo(cx - 60, cy - 60);
        g.lineTo(cx + 60, cy - 60);
        g.lineTo(cx + 60, lid - 14);
        g.quadraticCurveTo(cx, lid + 16, cx - 60, lid - 14);
        g.fill();
        if (closed > 0.98) {
          g.fillRect(cx - 60, cy, 120, 60);
          g.strokeStyle = '#3a1d18';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(cx - 48, lid - 12);
          g.quadraticCurveTo(cx, lid + 14, cx + 48, lid - 12);
          g.stroke();
        }
        g.restore();
        g.beginPath();
        g.ellipse(cx, cy, 48, 40, 0, 0, Math.PI * 2);
        g.strokeStyle = '#05060a';
        g.lineWidth = 4;
        g.stroke();
        g.font = '700 12px ui-sans-serif, system-ui';
        g.textAlign = 'center';
        g.fillStyle = closed > 0.5 ? COLORS[lane] : '#6b7388';
        g.fillText(`${lane.toUpperCase()} ${closed > 0.5 ? 'CLOSED' : 'open'}`, cx, 410);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [transport]);

  return <canvas ref={canvas} data-testid="preview" className="mx-auto block w-full max-w-sm rounded-lg" style={{ aspectRatio: '360 / 420' }} />;
}
