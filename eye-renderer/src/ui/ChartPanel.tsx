import { useEffect, useState } from 'react';
import { chartEnd, NOTE_TYPE_LABELS, type Chart } from '@shared/chart-schema.ts';
import { lastAtOrBefore } from '@shared/eye-timing.ts';
import type { AudioTransport } from '@shared/transport.ts';
import { formatTime } from '@shared/ui.tsx';

export function ChartPanel({ chart, audioName, warnings, transport }: { chart: Chart; audioName: string | null; warnings: string[]; transport: AudioTransport }) {
  const [current, setCurrent] = useState(-1);
  useEffect(() => {
    const timer = setInterval(() => setCurrent(lastAtOrBefore(chart.notes, transport.heardPosition(), (n) => n.time)), 100);
    return () => clearInterval(timer);
  }, [chart, transport]);

  const left = chart.notes.filter((n) => n.lane === 'left').length;
  // Long charts: list only the neighbourhood of the playhead.
  const from = Math.max(0, Math.min(current - 40, chart.notes.length - 200));
  const wanted = chart.audio?.filename;

  return (
    <div className="space-y-3 text-sm">
      <div>
        <p className="text-base font-semibold" data-testid="chart-name">{chart.projectName}</p>
        <p className="text-mute" data-testid="chart-summary">
          {chart.notes.length} notes ({left} left, {chart.notes.length - left} right) · {chart.bpm} BPM · {chart.timeSignature.numerator}/{chart.timeSignature.denominator} · ends {formatTime(chartEnd(chart))}
        </p>
      </div>
      <p className={audioName ? 'text-slate-300' : 'text-amber-200'}>
        {audioName ? `Audio: ${audioName}` : wanted ? `This chart expects “${wanted}”. Use Import audio to add it.` : 'No audio loaded. Use Import audio.'}
        {audioName && wanted && audioName !== wanted && <span className="block text-amber-200">The chart was made for “{wanted}”. Check that the timing matches.</span>}
      </p>
      {warnings.map((w) => (
        <p key={w} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200">{w}</p>
      ))}
      <div className="max-h-[52vh] overflow-auto rounded-lg border border-line">
        <table className="w-full text-left tabular-nums">
          <thead className="sticky top-0 bg-raised text-xs text-mute">
            <tr><th className="px-2 py-1.5">Time</th><th>Eye</th><th>Length</th><th>Type</th></tr>
          </thead>
          <tbody>
            {chart.notes.slice(from, from + 200).map((n, i) => (
              <tr
                key={n.id}
                tabIndex={0}
                title="Jump to this note"
                className={`cursor-pointer border-t border-line/60 hover:bg-raised ${from + i === current ? 'bg-accent/15' : ''}`}
                onClick={() => transport.seek(n.time)}
                onKeyDown={(e) => e.key === 'Enter' && transport.seek(n.time)}
              >
                <td className="px-2 py-1">{formatTime(n.time)}</td>
                <td className={n.lane === 'left' ? 'text-lane-left' : 'text-lane-right'}>{n.lane}</td>
                <td>{n.duration ? `${n.duration.toFixed(2)} s` : 'tap'}</td>
                <td className="pr-2">{NOTE_TYPE_LABELS[n.type]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!chart.notes.length && <p className="p-3 text-mute">This chart has no notes yet.</p>}
      </div>
    </div>
  );
}
