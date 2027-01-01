import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

const PATHS = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  stop: 'M6 6h12v12H6z',
  restart: 'M5 5h2.5v14H5zM19 5v14L9 12z',
  undo: 'M9 7V3L2 9l7 6v-4h6a4 4 0 010 8h-3v3h3a7 7 0 000-14z',
  redo: 'M15 7V3l7 6-7 6v-4H9a4 4 0 000 8h3v3H9a7 7 0 010-14z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  minus: 'M5 11h14v2H5z',
  upload: 'M11 16V7.8L7.9 10.9 6.5 9.5 12 4l5.5 5.5-1.4 1.4L13 7.8V16zM5 18h14v2H5z',
  download: 'M11 4v8.2L7.9 9.1 6.500 10.500 12 16l5.500-5.500-1.400-1.400L13 12.200V4zM5 18h14v2H5z',
  trash: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z',
  close: 'M6.4 5 12 10.600 17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400L12 13.400 6.400 19 5 17.600 10.600 12 5 6.400z',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton({ icon, tip, onClick, disabled, primary }: { icon: keyof typeof PATHS; tip: string; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button type="button" className={`btn btn-icon ${primary ? 'btn-primary' : ''}`} title={tip} aria-label={tip} onClick={onClick} disabled={disabled}>
      <Icon name={icon} />
    </button>
  );
}

export function Field({ label, tip, children }: { label: string; tip?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0" title={tip}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** Number box that only commits a valid, clamped value on Enter or blur. */
export function NumberInput({ value, onCommit, min, max, step, placeholder }: { value: number | null; onCommit: (v: number) => void; min: number; max: number; step: number; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== '' && Number.isFinite(Number(draft))) onCommit(Math.min(max, Math.max(min, Number(draft))));
    setDraft(null);
  };
  return (
    <input
      className="field tabular-nums"
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      value={draft ?? (value === null ? '' : String(Math.round(value * 1000) / 1000))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

export function Slider({ label, value, min, max, step, onChange, format, tip }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string; tip?: string }) {
  return (
    <label className="block" title={tip}>
      <span className="label flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums text-slate-300">{format ? format(value) : value}</span>
      </span>
      <input className="w-full" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (text: string, kind: Toast['kind'] = 'ok') => {
      const id = ++next.current;
      setToasts((t) => [...t.slice(-3), { id, kind, text }]);
      setTimeout(() => dismiss(id), kind === 'error' ? 12000 : 5000);
    },
    [dismiss],
  );
  return { toasts, notify, dismiss };
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col items-end gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border bg-raised px-4 py-3 text-sm whitespace-pre-line shadow-2xl ${t.kind === 'error' ? 'border-rose-500/70' : t.kind === 'ok' ? 'border-emerald-500/60' : 'border-line'}`}>
          <span>{t.text}</span>
          <button type="button" className="cursor-pointer text-mute hover:text-white" title="Dismiss" onClick={() => dismiss(t.id)}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel max-h-full w-full max-w-lg overflow-auto p-5 shadow-2xl" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <IconButton icon="close" tip="Close" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}

export function Busy({ text }: { text: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="panel flex items-center gap-3 px-5 py-4 text-sm">
        <span className="size-5 animate-spin rounded-full border-2 border-line border-t-accent" />
        {text}
      </div>
    </div>
  );
}

export function FileButton({ label, accept, onFile, tip, className = '' }: { label: ReactNode; accept: string; onFile: (file: File) => void; tip: string; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={`btn ${className}`} title={tip} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
    </>
  );
}

export const formatTime = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`;
};
