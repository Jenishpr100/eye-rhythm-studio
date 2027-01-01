import { useMemo, useState } from 'react';
import { type ChartNote, type NoteType } from '@shared/chart-schema.ts';
import { Field, Modal, NumberInput } from '@shared/ui.tsx';
import { mapMidi, parsePitches, pitchName, type LaneChoice, type MidiMapping } from './mapMidi.ts';
import type { MidiFile } from './parseMidi.ts';

interface Props {
  midi: MidiFile;
  fileName: string;
  noteType: NoteType;
  onClose: () => void;
  onImport: (notes: ChartNote[], options: { replace: boolean; useTempo: boolean }) => void;
}

export function MidiDialog({ midi, fileName, noteType, onClose, onImport }: Props) {
  const pitches = useMemo(() => midi.notes.map((n) => n.pitch).sort((a, b) => a - b), [midi]);
  const distinct = useMemo(() => [...new Set(pitches)], [pitches]);
  const channels = useMemo(() => [...new Set(midi.notes.map((n) => n.channel))].sort((a, b) => a - b), [midi]);
  const withNotes = midi.tracks.filter((t) => t.noteCount > 0);
  const median = pitches[Math.floor(pitches.length / 2)];

  const [mode, setMode] = useState<MidiMapping['mode']>('split');
  const [splitPitch, setSplit] = useState(median === pitches[0] ? median + 1 : median);
  const [leftText, setLeft] = useState(() => distinct.filter((_, i) => i % 2 === 0).join(' '));
  const [rightText, setRight] = useState(() => distinct.filter((_, i) => i % 2 === 1).join(' '));
  const [included, setIncluded] = useState(() => new Set(withNotes.map((t) => t.index)));
  const [trackLanes, setTrackLanes] = useState<Record<number, LaneChoice>>(() => Object.fromEntries(withNotes.map((t, i) => [t.index, i === 0 ? 'left' : i === 1 ? 'right' : 'skip'])));
  const [channelLanes, setChannelLanes] = useState<Record<number, LaneChoice>>(() => Object.fromEntries(channels.map((c, i) => [c, i === 0 ? 'left' : i === 1 ? 'right' : 'skip'])));
  const [sustain, setSustain] = useState(0.4);
  const [shift, setShift] = useState(0);
  const [replace, setReplace] = useState(true);
  const [useTempo, setUseTempo] = useState(true);

  const notes = useMemo(
    () => mapMidi(midi.notes, { mode, splitPitch, leftPitches: parsePitches(leftText), rightPitches: parsePitches(rightText), trackLanes, channelLanes, includedTracks: included, sustainThreshold: sustain, timeShift: shift }, noteType),
    [midi, mode, splitPitch, leftText, rightText, trackLanes, channelLanes, included, sustain, shift, noteType],
  );
  const lefts = notes.filter((n) => n.lane === 'left').length;

  const laneSelect = (value: LaneChoice, onChange: (v: LaneChoice) => void) => (
    <select className="field w-32" value={value} onChange={(e) => onChange(e.target.value as LaneChoice)}>
      <option value="left">Left (red)</option>
      <option value="right">Right (green)</option>
      <option value="skip">Skip</option>
    </select>
  );

  return (
    <Modal title="Import MIDI" onClose={onClose}>
      <div className="space-y-4 text-sm" data-testid="midi-dialog">
        <p className="text-mute">
          {fileName}: {midi.notes.length} notes, {Math.round(midi.bpm * 10) / 10} BPM, {midi.timeSignature.numerator}/{midi.timeSignature.denominator}
          {midi.tempoChanges > 1 && '. Tempo changes are kept in note timing; the grid uses the first tempo.'}
        </p>
        <Field label="How to assign lanes">
          <select className="field" value={mode} onChange={(e) => setMode(e.target.value as MidiMapping['mode'])}>
            <option value="split">Split by pitch (low → left, high → right)</option>
            <option value="pitches">Choose exact pitches per lane</option>
            <option value="tracks">By MIDI track</option>
            <option value="channels">By MIDI channel</option>
            <option value="alternate">Alternate left and right</option>
          </select>
        </Field>
        {mode === 'split' && (
          <label className="block">
            <span className="label">Right lane starts at {pitchName(splitPitch)} ({splitPitch})</span>
            <input type="range" className="w-full" min={pitches[0]} max={pitches[pitches.length - 1] + 1} value={splitPitch} onChange={(e) => setSplit(Number(e.target.value))} />
          </label>
        )}
        {mode === 'pitches' && (
          <div className="space-y-2">
            <p className="text-xs text-mute">Pitches in this file: {distinct.map((p) => `${pitchName(p)}=${p}`).join(', ')}</p>
            <Field label="Left lane pitches (numbers or names)"><input className="field" value={leftText} onChange={(e) => setLeft(e.target.value)} /></Field>
            <Field label="Right lane pitches"><input className="field" value={rightText} onChange={(e) => setRight(e.target.value)} /></Field>
          </div>
        )}
        {mode === 'channels' &&
          channels.map((c) => (
            <div key={c} className="flex items-center justify-between gap-2">
              <span>Channel {c + 1}</span>
              {laneSelect(channelLanes[c], (v) => setChannelLanes({ ...channelLanes, [c]: v }))}
            </div>
          ))}
        <div>
          <span className="label">{mode === 'tracks' ? 'Lane for each track' : 'Tracks to include'}</span>
          <div className="max-h-40 space-y-1 overflow-auto">
            {withNotes.map((t) => (
              <div key={t.index} className="flex items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={included.has(t.index)}
                    onChange={() => {
                      const next = new Set(included);
                      if (!next.delete(t.index)) next.add(t.index);
                      setIncluded(next);
                    }}
                  />
                  <span className="truncate">{t.name} ({t.noteCount} notes)</span>
                </label>
                {mode === 'tracks' && laneSelect(trackLanes[t.index], (v) => setTrackLanes({ ...trackLanes, [t.index]: v }))}
              </div>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Sustain if longer than (s)"><NumberInput value={sustain} min={0} max={10} step={0.05} onCommit={setSustain} /></Field>
          <Field label="Shift all notes (s)" tip="Positive = later"><NumberInput value={shift} min={-600} max={600} step={0.01} onCommit={setShift} /></Field>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace existing notes</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={useTempo} onChange={(e) => setUseTempo(e.target.checked)} /> Use the MIDI tempo and time signature for the grid</label>
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
          <span><span className="text-lane-left">{lefts} left</span> · <span className="text-lane-right">{notes.length - lefts} right</span></span>
          <button type="button" className="btn btn-primary" disabled={!notes.length} onClick={() => onImport(notes, { replace, useTempo })}>
            Import {notes.length} notes
          </button>
        </div>
      </div>
    </Modal>
  );
}
