import { CONTROLS, type Control, type RenderSettings, type Section } from '../render/settings.ts';
import { Field, Slider } from '@shared/ui.tsx';

function format(c: Extract<Control, { type: 'range' }>) {
  return (v: number) => {
    if (c.unit === '%') return `${Math.round(v * 100)}%`;
    if (c.unit === 'x') return `${v.toFixed(2)}×`;
    if (c.unit === 's') return `${Math.round(v * 1000)} ms`;
    if (c.unit === 'ms') return `${v > 0 ? '+' : ''}${v} ms`;
    if (c.unit === 'deg') return `${v}°`;
    return String(Math.round(v * 1000) / 1000);
  };
}

/** Builds the controls of one settings section from the CONTROLS table. */
export function Controls({ section, settings, onChange }: { section: Section; settings: RenderSettings; onChange: (section: Section, key: string, value: unknown) => void }) {
  const values = settings[section] as unknown as Record<string, any>;
  return (
    <div className="space-y-3">
      {CONTROLS.filter((c) => c.section === section).map((c) => {
        const value = values[c.key];
        const set = (v: unknown) => onChange(section, c.key, v);
        if (c.type === 'range') return <Slider key={c.key} label={c.label} tip={c.tip} value={value} min={c.min} max={c.max} step={c.step} format={format(c)} onChange={set} />;
        if (c.type === 'color')
          return (
            <label key={c.key} className="flex items-center justify-between gap-3 text-sm" title={c.tip}>
              <span>{c.label}</span>
              <input type="color" className="h-8 w-14 cursor-pointer rounded-md border border-line bg-ink" value={value} onChange={(e) => set(e.target.value)} />
            </label>
          );
        if (c.type === 'toggle')
          return (
            <label key={c.key} className="flex cursor-pointer items-center justify-between gap-3 text-sm" title={c.tip}>
              <span>{c.label}</span>
              <input type="checkbox" className="size-4" checked={value} onChange={(e) => set(e.target.checked)} />
            </label>
          );
        return (
          <Field key={c.key} label={c.label} tip={c.tip}>
            <select className="field" data-testid={`${section}-${c.key}`} value={value} onChange={(e) => set(e.target.value)}>
              {c.options.map(([v, label]) => (
                <option key={v} value={v}>{label}</option>
              ))}
            </select>
          </Field>
        );
      })}
    </div>
  );
}
