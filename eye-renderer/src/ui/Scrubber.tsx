import { useEffect, useRef } from 'react';
import type { Chart } from '@shared/chart-schema.ts';
import type { AudioTransport } from '@shared/transport.ts';

/** Timeline: red notes on top, green below. Drag to seek. */
export function Scrubber({ chart, transport }: { chart: Chart; transport: AudioTransport }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = useRef(chart);
  data.current = chart;
  const dragging = useRef(false);

  useEffect(() => {
    const el = canvas.current!;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const width = el.clientWidth;
      const height = el.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(width * dpr)) {
        el.width = Math.round(width * dpr);
        el.height = Math.round(height * dpr);
      }
      const g = el.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#0a0c11';
      g.fillRect(0, 0, width, height);
      const duration = transport.duration || 1;
      for (const n of data.current.notes) {
        g.fillStyle = n.lane === 'left' ? '#ff4d63' : '#32d585';
        g.fillRect((n.time / duration) * width, n.lane === 'left' ? 5 : height / 2 + 2, Math.max(2, (n.duration / duration) * width), height / 2 - 7);
      }
      const x = (transport.heardPosition() / duration) * width;
      g.fillStyle = 'rgba(138,166,255,0.16)';
      g.fillRect(0, 0, x, height);
      g.fillStyle = '#ffd34d';
      g.fillRect(x - 1, 0, 2, height);
      el.setAttribute('aria-valuenow', transport.heardPosition().toFixed(2));
      el.setAttribute('aria-valuemax', duration.toFixed(2));
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [transport]);

  const seek = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    transport.seek(((e.clientX - r.left) / r.width) * transport.duration);
  };

  return (
    <canvas
      ref={canvas}
      data-testid="scrubber"
      role="slider"
      aria-label="Timeline"
      aria-valuemin={0}
      tabIndex={0}
      title="Drag to scrub. Arrow keys step one frame (Shift: one second)."
      className="block h-11 w-full cursor-pointer touch-none rounded-lg border border-line"
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        seek(e);
      }}
      onPointerMove={(e) => dragging.current && seek(e)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        transport.seek(transport.position() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 60));
      }}
    />
  );
}
