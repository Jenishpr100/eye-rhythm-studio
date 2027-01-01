import { useMemo, useState } from 'react';
import { newNoteId, type ChartNote, type Lane, type NoteType } from '@shared/chart-schema.ts';
import { Field, Modal, Slider } from '@shared/ui.tsx';
import { detectOnsets, estimateBpm } from './analysis.ts';

interface Props {
  buffer: AudioBuffer;
  noteType: NoteType;
  onClose: () => void;
  onAdd: (notes: ChartNote[], replace: boolean) => void;
  onBpm: (bpm: number) => void;
}

function monoMix(buffer: AudioBuffer) {
  const out = Float32Array.from(buffer.getChannelData(0));
  if (buffer.numberOfChannels > 1) {
    const right = buffer.getChannelData(1);
    for (let i = 0; i < out.length; i++) out[i] = (out[i] + right[i]) / 2;
  }
  return out;
}

/** Share of a hit's energy below ~200 Hz. */
function lowShare(samples: Float32Array, rate: number, time: number) {
  const a = Math.exp((-2 * Math.PI * 200) / rate);
  let low = 0;
  let lowEnergy = 0;
  let total = 0;
  const from = Math.floor(time * rate);
  for (let i = from; i < Math.min(samples.length, from + rate * 0.08); i++) {
    low = (1 - a) * samples[i] + a * low;
    lowEnergy += low * low;
    total += samples[i] * samples[i];
  }
  return total ? lowEnergy / total : 0;
}

export function EstimateDialog({ buffer, noteType, onClose, onAdd, onBpm }: Props) {
  const samples = useMemo(() => monoMix(buffer), [buffer]);
  const bpm = useMemo(() => estimateBpm(samples, buffer.sampleRate), [samples, buffer]);
  const [sensitivity, setSensitivity] = useState(0.5);
  const [lanes, setLanes] = useState<'alternate' | 'bands'>('alternate');
  const [replace, setReplace] = useState(false);
  const onsets = useMemo(() => detectOnsets(samples, buffer.sampleRate, sensitivity), [samples, buffer, sensitivity]);

  const add = () => {
    const notes = onsets.map((time, i): ChartNote => {
      const lane: Lane = lanes === 'alternate' ? (i % 2 ? 'right' : 'left') : lowShare(samples, buffer.sampleRate, time) > 0.4 ? 'left' : 'right';
      return { id: newNoteId(), time, lane, duration: 0, type: noteType };
    });
    onAdd(notes, replace);
  };

  return (
    <Modal title="Suggest notes (estimate)" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
          This guesses hits from sudden changes in loudness. It is an estimate, not a finished chart: expect missed and extra notes, and correct them by ear.
        </p>
        <Slider label="Sensitivity" value={sensitivity} min={0} max={1} step={0.05} onChange={setSensitivity} format={(v) => `${Math.round(v * 100)}%`} />
        <Field label="Lane assignment">
          <select className="field" value={lanes} onChange={(e) => setLanes(e.target.value as 'alternate' | 'bands')}>
            <option value="alternate">Alternate left and right</option>
            <option value="bands">Bass-heavy hits left, others right</option>
          </select>
        </Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace existing notes</label>
        <div className="flex items-center justify-between gap-2">
          <span>Estimated tempo: about {bpm} BPM</span>
          <button type="button" className="btn" onClick={() => onBpm(bpm)}>Use this BPM</button>
        </div>
        <div className="flex justify-end border-t border-line pt-3">
          <button type="button" className="btn btn-primary" disabled={!onsets.length} onClick={add}>Add {onsets.length} estimated notes</button>
        </div>
      </div>
    </Modal>
  );
}
