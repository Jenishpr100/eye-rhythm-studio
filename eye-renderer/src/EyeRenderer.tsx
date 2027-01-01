import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LIMITS } from '@shared/chart-schema.ts';
import { assertFileSize } from '@shared/files.ts';
import type { AudioTransport } from '@shared/transport.ts';
import type { Project } from '../../app/project.ts';
import { FrameRenderer } from './render/frame.ts';
import type { Assets } from './render/scene.ts';
import { ASPECTS, ENVIRONMENTS, frameSize, sanitizeSettings, type Aspect, type Environment, type RenderSettings, type Section } from './render/settings.ts';
import { ChartPanel } from './ui/ChartPanel.tsx';
import { Controls } from './ui/Controls.tsx';
import { ExportDock, ExportSettings, useVideoExport } from './ui/videoExport.tsx';
import { PRESET_MARKER, PresetPanel } from './ui/PresetPanel.tsx';
import { Scrubber } from './ui/Scrubber.tsx';
import { Busy, Field, FileButton, formatTime, IconButton, type Toast } from '@shared/ui.tsx';

const SETTINGS_KEY = 'eye-renderer:settings';
const TABS = ['Chart', 'Scene', 'Eyes', 'Blink', 'Notes', 'Presets', 'Export'] as const;
const ENVIRONMENT_NAMES: Record<Environment, string> = { christmas: 'Christmas forest', futuristic: 'Dark future', neon: 'Neon', black: 'Minimal black', custom: 'Custom image' };
const ASPECT_NAMES: Record<Aspect, string> = { '9:16': '9:16 vertical', '16:9': '16:9 landscape', '1:1': '1:1 square' };
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

function storedSettings() {
  try {
    return sanitizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'));
  } catch {
    return sanitizeSettings(null);
  }
}

function TimeReadout({ transport }: { transport: AudioTransport }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = requestAnimationFrame(update);
      const text = `${formatTime(transport.heardPosition())} / ${formatTime(transport.duration)}`;
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text;
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [transport]);
  return <span ref={ref} data-testid="time" className="font-mono text-sm tabular-nums" />;
}

interface Props {
  project: Project;
  notify: (text: string, kind?: Toast['kind']) => void;
  switcher: ReactNode;
  onExportStatus: (status: string) => void;
}

export function EyeRenderer({ project, notify, switcher, onExportStatus }: Props) {
  const { chart, transport, audioName, warnings } = project;
  const [settings, setSettings] = useState<RenderSettings>(storedSettings);
  const [assets, setAssets] = useState<Assets>({ background: null, noteImage: null, version: 0 });
  const [tab, setTab] = useState<(typeof TABS)[number]>('Chart');
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState({ cssWidth: 320, cssHeight: 568, width: 540, height: 960 });
  const [failure, setFailure] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const renderer = useRef<FrameRenderer | null>(null);
  const dirty = useRef(true);
  const job = useVideoExport({ chart, settings, assets, transport, notify, onStatus: onExportStatus, previewCanvas: canvas });
  const exporting = job.running;
  const watching = !!job.result && job.watching && !exporting;
  const rendering = useRef(exporting);
  rendering.current = exporting;

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable */
    }
  }, [settings]);

  // Fit the preview into the column while keeping the chosen aspect ratio.
  useEffect(() => {
    const fit = () => {
      const [a, b] = settings.aspect.split(':').map(Number);
      const ratio = a / b;
      const maxWidth = stage.current!.clientWidth;
      const maxHeight = Math.max(320, window.innerHeight - 310);
      const cssWidth = Math.floor(Math.min(maxWidth, maxHeight * ratio));
      const cssHeight = Math.round(cssWidth / ratio);
      const scale = Math.min(window.devicePixelRatio || 1, 2, 1600 / Math.max(cssWidth, cssHeight));
      const next = { cssWidth, cssHeight, width: Math.round((cssWidth * scale) / 2) * 2, height: Math.round((cssHeight * scale) / 2) * 2 };
      setPreview((p) => (p.width === next.width && p.height === next.height && p.cssWidth === next.cssWidth ? p : next));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage.current!);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [settings.aspect]);

  useEffect(() => {
    try {
      renderer.current = new FrameRenderer(canvas.current!);
    } catch (e) {
      setFailure(`The 3D renderer could not start (${(e as Error).message}). Check that WebGL is enabled in this browser.`);
    }
    let frame = 0;
    let last = NaN;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const t = transport.tick();
      // While exporting, the preview shows the frames being rendered instead.
      if (rendering.current) return void (dirty.current = true);
      if (!renderer.current || (t === last && !dirty.current)) return;
      renderer.current.render(t);
      last = t;
      dirty.current = false;
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [transport]);

  useEffect(() => {
    try {
      renderer.current?.configure(settings, chart, assets, preview.width, preview.height);
      dirty.current = true;
    } catch (e) {
      setFailure(`The scene could not be drawn: ${(e as Error).message}`);
    }
  }, [settings, chart, assets, preview.width, preview.height]);

  const change = useCallback((section: Section, key: string, value: unknown) => {
    setSettings((s) => ({ ...s, [section]: { ...s[section], [key]: value } }));
  }, []);

  const load = async (text: string, run: () => Promise<void>) => {
    setBusy(text);
    try {
      await new Promise((r) => setTimeout(r, 30));
      await run();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const openChart = (file: File) =>
    load('Reading chart…', async () => {
      assertFileSize(file, LIMITS.maxChartBytes, 'chart files');
      const text = await file.text();
      let preset: unknown;
      try {
        const data = JSON.parse(text);
        if (data?.[PRESET_MARKER] === 1) preset = data.settings;
      } catch {
        /* importChart below reports what is wrong */
      }
      if (preset) {
        setSettings(sanitizeSettings(preset));
        notify(`Applied preset from ${file.name}.`);
        return;
      }
      const result = project.importChart(text, file.name);
      job.setWatching(false);
      setTab('Chart');
      notify(`Imported “${result.chart.projectName}” with ${result.chart.notes.length} notes.`);
    });

  const openAudio = (file: File) =>
    load('Decoding audio…', async () => {
      project.setAudio(await project.decodeAudio(file), file.name);
      dirty.current = true;
      notify(`Loaded ${file.name}.`);
    });

  const openImage = (kind: 'background' | 'noteImage', file: File) =>
    load('Loading image…', async () => {
      assertFileSize(file, LIMITS.maxImageBytes, 'images');
      const limit = kind === 'background' ? 4096 : 512;
      let image: ImageBitmap;
      try {
        image = await createImageBitmap(file);
      } catch {
        throw new Error('That image could not be read. Use PNG, JPG or WebP.');
      }
      const scale = limit / Math.max(image.width, image.height);
      if (scale < 1) image = await createImageBitmap(image, { resizeWidth: Math.round(image.width * scale), resizeHeight: Math.round(image.height * scale), resizeQuality: 'high' });
      setAssets((a) => ({ ...a, [kind]: image, version: a.version + 1 }));
      setSettings((s) => (kind === 'background' ? { ...s, environment: 'custom' } : { ...s, notes: { ...s.notes, style: 'custom' } }));
    });

  const clearImage = (kind: 'background' | 'noteImage') => setAssets((a) => ({ ...a, [kind]: null, version: a.version + 1 }));

  const loadDemo = () =>
    load('Building the demo…', async () => {
      project.loadDemo();
      job.setWatching(false);
    });

  const openAny = (file: File) => {
    if (/\.json$/i.test(file.name)) void openChart(file);
    else if (file.type.startsWith('image/')) void openImage('background', file);
    else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name)) void openAudio(file);
    else notify(`${file.name} is not a supported file. Use a chart JSON, audio or an image.`, 'error');
  };

  useEffect(() => {
    const typing = (e: KeyboardEvent) => /^(INPUT|SELECT|TEXTAREA|VIDEO)$/.test((e.target as HTMLElement).tagName);
    const onDown = (e: KeyboardEvent) => {
      if (exporting || watching || typing(e) || e.ctrlKey || e.metaKey) return;
      if (e.key === ' ') {
        if (!e.repeat) transport.toggle();
      } else if (e.key === 'Home') transport.seek(0);
      else return;
      e.preventDefault();
    };
    // A focused button would otherwise also "click" when Space is released.
    const onUp = (e: KeyboardEvent) => e.key === ' ' && !typing(e) && e.preventDefault();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [transport, exporting, watching]);

  return (
    <div
      className="mx-auto flex max-w-[1500px] flex-col gap-3 p-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!exporting) [...e.dataTransfer.files].forEach(openAny);
      }}
    >
      <header className="panel flex flex-wrap items-center gap-2 p-2.5">
        {switcher}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={loadDemo} disabled={exporting} title="Load the built-in song and chart">Demo</button>
          <FileButton label="Import chart" accept=".json,application/json" onFile={openChart} tip="A JSON file exported by Note Studio" />
          <FileButton label="Import audio" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac" onFile={openAudio} tip="MP3, WAV or other audio" />
          <button type="button" className="btn btn-primary" onClick={() => setTab('Export')} title="Open the export settings">Export video</button>
        </div>
      </header>
      {failure && <p role="alert" className="rounded-lg border border-rose-500 p-3 text-sm">{failure}</p>}

      <main className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_390px]">
        <section className="panel min-w-0 space-y-2.5 p-2.5 lg:sticky lg:top-3">
          {/* The finished video covers the preview and its controls, so the buttons below never move. */}
          <div className="relative space-y-2.5">
            <div ref={stage} className="flex w-full justify-center">
              <canvas ref={canvas} data-testid="stage" className={`rounded-lg bg-black ${watching ? 'invisible' : ''}`} style={{ width: preview.cssWidth, height: preview.cssHeight }} />
            </div>
            <div className={`space-y-2.5 ${watching || exporting ? 'invisible' : ''}`}>
              <Scrubber chart={chart} transport={transport} />
              <div className="flex flex-wrap items-center gap-2">
                <IconButton icon="restart" tip="Restart" onClick={() => void transport.restart()} />
                <IconButton icon={transport.playing ? 'pause' : 'play'} tip="Play / pause (Space)" onClick={() => transport.toggle()} primary />
                <IconButton icon="stop" tip="Stop" onClick={() => transport.stop()} />
                <TimeReadout transport={transport} />
                <div className="ml-auto flex items-center gap-2">
                  <select className="field w-20" title="Playback speed (preview only; changes pitch)" aria-label="Playback speed" value={transport.rate} onChange={(e) => transport.setRate(Number(e.target.value))}>
                    {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
                  </select>
                  <input type="range" className="w-24" aria-label="Volume" title="Preview volume" min={0} max={1} step={0.01} value={transport.volume} onChange={(e) => transport.setVolume(Number(e.target.value))} />
                </div>
              </div>
            </div>
            {watching && <video data-testid="result-video" src={job.result!.url} controls playsInline className="absolute inset-0 !mt-0 h-full w-full rounded-lg bg-black object-contain" />}
          </div>
          {!chart.notes.length && !watching && (
            <p className="flex flex-wrap items-center justify-center gap-2 text-sm text-mute">
              No notes yet. Make some in Note Studio, import a chart, or
              <button type="button" className="btn h-8" onClick={loadDemo} disabled={exporting}>load the demo</button>
            </p>
          )}
          {/* On narrow screens the dock sticks to the bottom, so Render and Save need no scrolling. */}
          <div className="max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:-mx-2.5 max-lg:-mb-2.5 max-lg:rounded-b-xl max-lg:bg-panel max-lg:p-2.5">
            <ExportDock job={job} hasAudio={!!transport.buffer} onSettings={() => setTab('Export')} />
          </div>
        </section>

        <section className="panel min-w-0">
          <div role="tablist" className="flex flex-wrap gap-1 border-b border-line p-2">
            {TABS.map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} className={`btn h-8 px-2.5 ${tab === name ? 'btn-on' : 'border-transparent bg-transparent'}`} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="p-4 lg:max-h-[calc(100vh-150px)] lg:overflow-auto">
            {tab === 'Chart' && <ChartPanel chart={chart} audioName={audioName} warnings={warnings} transport={transport} />}
            {tab === 'Scene' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {ENVIRONMENTS.map((env) => (
                    <button key={env} type="button" aria-pressed={settings.environment === env} className={`btn h-11 ${settings.environment === env ? 'btn-on' : ''}`} onClick={() => setSettings((s) => ({ ...s, environment: env }))}>
                      {ENVIRONMENT_NAMES[env]}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <FileButton className="flex-1" label="Upload background image" accept="image/*" onFile={(f) => openImage('background', f)} tip="Used by the Custom image scene" />
                  {assets.background && <button type="button" className="btn btn-danger" onClick={() => clearImage('background')}>Remove</button>}
                </div>
                <Field label="Frame shape">
                  <select className="field" data-testid="aspect" value={settings.aspect} onChange={(e) => setSettings((s) => ({ ...s, aspect: e.target.value as Aspect }))}>
                    {ASPECTS.map((a) => <option key={a} value={a}>{ASPECT_NAMES[a]} ({frameSize(a, 1080).width}×{frameSize(a, 1080).height})</option>)}
                  </select>
                </Field>
                <Controls section="scene" settings={settings} onChange={change} />
                <h2 className="panel-title border-t border-line pt-3">Highway and perspective</h2>
                <Controls section="highway" settings={settings} onChange={change} />
              </div>
            )}
            {tab === 'Eyes' && <Controls section="eyes" settings={settings} onChange={change} />}
            {tab === 'Blink' && <Controls section="animation" settings={settings} onChange={change} />}
            {tab === 'Notes' && (
              <div className="space-y-4">
                <div className="flex gap-2">
                  <FileButton className="flex-1" label="Upload note image / texture" accept="image/*" onFile={(f) => openImage('noteImage', f)} tip="Shape “Custom image” shows it as-is; Texture “Uploaded image” wraps it on other shapes" />
                  {assets.noteImage && <button type="button" className="btn btn-danger" onClick={() => clearImage('noteImage')}>Remove</button>}
                </div>
                <Controls section="notes" settings={settings} onChange={change} />
              </div>
            )}
            {tab === 'Presets' && <PresetPanel settings={settings} onApply={setSettings} notify={notify} />}
            {tab === 'Export' && <ExportSettings job={job} />}
          </div>
        </section>
      </main>
      {busy && <Busy text={busy} />}
    </div>
  );
}
