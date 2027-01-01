import { NOTE_TYPE_LABELS, NOTE_TYPES, type ChartNote, type Lane, type NoteType } from '@shared/chart-schema.ts';
import { Field, NumberInput } from '@shared/ui.tsx';

interface Props {
  selected: ChartNote[];
  onPatch: (patch: Partial<Omit<ChartNote, 'id'>>, tag?: string) => void;
  onNudge: (ms: number) => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

export function Inspector({ selected, onPatch, onNudge, onDuplicate, onCopy, onDelete }: Props) {
  if (!selected.length) {
    return <p className="text-sm text-mute">Select a note to edit its timing, lane, length and look. Shift-click to select several.</p>;
  }
  const first = selected[0];
  const shared = <K extends keyof ChartNote>(key: K): ChartNote[K] | undefined => (selected.every((n) => n[key] === first[key]) ? first[key] : undefined);
  const single = selected.length === 1;
  return (
    <div className="space-y-3" data-testid="inspector">
      <p className="text-sm font-medium">{single ? '1 note selected' : `${selected.length} notes selected`}</p>
      <div className="grid grid-cols-2 gap-2">
        {single && (
          <Field label="Time (s)" tip="When the note reaches the activation line">
            <NumberInput key={first.id} value={first.time} min={0} max={7200} step={0.001} onCommit={(time) => onPatch({ time })} />
          </Field>
        )}
        <Field label="Duration (s)" tip="0 = short note; more than 0 = sustained">
          <NumberInput key={`d${first.id}`} value={shared('duration') ?? null} placeholder="mixed" min={0} max={600} step={0.01} onCommit={(duration) => onPatch({ duration })} />
        </Field>
        <Field label="Lane (eye)">
          <select className="field" data-testid="lane-select" value={shared('lane') ?? ''} onChange={(e) => onPatch({ lane: e.target.value as Lane })}>
            {shared('lane') === undefined && <option value="">mixed</option>}
            <option value="left">Left (red)</option>
            <option value="right">Right (green)</option>
          </select>
        </Field>
        <Field label="Note type">
          <select className="field" value={shared('type') ?? ''} onChange={(e) => onPatch({ type: e.target.value as NoteType })}>
            {shared('type') === undefined && <option value="">mixed</option>}
            {NOTE_TYPES.map((t) => (
              <option key={t} value={t}>{NOTE_TYPE_LABELS[t]}</option>
            ))}
          </select>
        </Field>
        <Field label="Size ×" tip="Size multiplier for this note">
          <NumberInput key={`s${first.id}`} value={selected.every((n) => (n.scale ?? 1) === (first.scale ?? 1)) ? (first.scale ?? 1) : null} placeholder="mixed" min={0.25} max={4} step={0.05} onCommit={(scale) => onPatch({ scale })} />
        </Field>
        <Field label="Colour override">
          <div className="flex gap-1">
            <input type="color" className="h-9 w-full cursor-pointer rounded-lg border border-line bg-ink" value={first.color ?? (first.lane === 'left' ? '#ff4d63' : '#32d585')} onChange={(e) => onPatch({ color: e.target.value }, 'color')} />
            <button type="button" className="btn" title="Use the lane colour again" disabled={!selected.some((n) => n.color)} onClick={() => onPatch({ color: undefined })}>Reset</button>
          </div>
        </Field>
      </div>
      <div>
        <span className="label">Nudge timing</span>
        <div className="grid grid-cols-4 gap-1">
          {[-10, -1, 1, 10].map((ms) => (
            <button key={ms} type="button" className="btn px-1" onClick={() => onNudge(ms)} title={`Move ${Math.abs(ms)} ms ${ms < 0 ? 'earlier' : 'later'}`}>
              {ms > 0 ? '+' : ''}{ms} ms
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1">
        <button type="button" className="btn" onClick={onDuplicate} title="Repeat after the selection (Ctrl+D)">Duplicate</button>
        <button type="button" className="btn" onClick={onCopy} title="Copy (Ctrl+C)">Copy</button>
        <button type="button" className="btn btn-danger" onClick={onDelete} title="Delete (Del)">Delete</button>
      </div>
    </div>
  );
}
