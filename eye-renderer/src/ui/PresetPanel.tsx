import { useState } from 'react';
import { safeFileName, saveFile } from '@shared/files.ts';
import { BUILT_IN_PRESETS, DEFAULT_SETTINGS, sanitizeSettings, type RenderSettings } from '../render/settings.ts';
import { FileButton, type Toast } from '@shared/ui.tsx';

const KEY = 'eye-renderer:presets';
interface Preset {
  name: string;
  settings: RenderSettings;
}

function stored(): Preset[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((p) => typeof p?.name === 'string').map((p) => ({ name: p.name, settings: sanitizeSettings(p.settings) })) : [];
  } catch {
    return [];
  }
}

export const PRESET_MARKER = 'eyeRendererPreset';

export function PresetPanel({ settings, onApply, notify }: { settings: RenderSettings; onApply: (s: RenderSettings) => void; notify: (text: string, kind?: Toast['kind']) => void }) {
  const [presets, setPresets] = useState<Preset[]>(stored);
  const [name, setName] = useState('My look');

  const persist = (next: Preset[]) => {
    setPresets(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      notify('This browser is not letting the page store data. Use “Save as file” instead.', 'error');
    }
  };

  const importFile = async (file: File) => {
    try {
      if (file.size > 1_000_000) throw new Error('That file is too large to be a preset.');
      const data = JSON.parse(await file.text());
      if (data?.[PRESET_MARKER] !== 1) throw new Error('That is not an Eye Renderer preset file.');
      onApply(sanitizeSettings(data.settings));
      notify(`Applied preset from ${file.name}.`);
    } catch (e) {
      notify(e instanceof SyntaxError ? 'The preset file is not valid JSON.' : (e as Error).message, 'error');
    }
  };

  const exportFile = async () => {
    const text = JSON.stringify({ [PRESET_MARKER]: 1, name, settings }, null, 2);
    await saveFile(`${safeFileName(name, 'preset')}.preset.json`, new Blob([text], { type: 'application/json' })).catch((e) => notify(e.message, 'error'));
  };

  return (
    <div className="space-y-4 text-sm">
      <p className="text-mute">Presets store the look and animation settings only. They never change your chart, and uploaded images are not included.</p>
      <div>
        <p className="label">Built in</p>
        <div className="grid grid-cols-2 gap-2">
          {BUILT_IN_PRESETS.map((p) => (
            <button key={p.name} type="button" className="btn" onClick={() => onApply({ ...structuredClone(p.settings), aspect: settings.aspect })}>{p.name}</button>
          ))}
        </div>
      </div>
      <div>
        <p className="label">Saved in this browser</p>
        {!presets.length && <p className="text-mute">Nothing saved yet.</p>}
        <ul className="space-y-1">
          {presets.map((p) => (
            <li key={p.name} className="flex gap-2">
              <button type="button" className="btn min-w-0 flex-1 justify-start overflow-hidden" onClick={() => onApply(structuredClone(p.settings))} title="Apply">{p.name}</button>
              <button type="button" className="btn btn-danger" onClick={() => persist(presets.filter((x) => x.name !== p.name))} title={`Delete ${p.name}`}>Delete</button>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex gap-2">
        <input className="field" aria-label="Preset name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button
          type="button"
          className="btn btn-primary"
          disabled={!name.trim()}
          onClick={() => {
            persist([...presets.filter((p) => p.name !== name.trim()), { name: name.trim(), settings: structuredClone(settings) }]);
            notify(`Saved preset “${name.trim()}”.`);
          }}
        >
          Save
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn" onClick={exportFile}>Save as file</button>
        <FileButton label="Load from file" accept=".json" onFile={importFile} tip="Apply a preset file" />
      </div>
      <button type="button" className="btn btn-danger w-full" onClick={() => onApply(structuredClone(DEFAULT_SETTINGS))}>Reset everything to defaults</button>
    </div>
  );
}
