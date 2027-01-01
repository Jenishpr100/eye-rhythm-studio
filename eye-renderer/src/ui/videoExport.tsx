/**
 * Video export: one hook holds the job, `ExportSettings` sits in the Export tab
 * and `ExportDock` sits under the preview, so rendering and saving happen in one place.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { chartEnd, type Chart } from '@shared/chart-schema.ts';
import { safeFileName, saveFile } from '@shared/files.ts';
import type { AudioTransport } from '@shared/transport.ts';
import { Field, formatTime, NumberInput, type Toast } from '@shared/ui.tsx';
import { secureAddress } from '../../../app/secure.ts';
import { AUDIO_BITRATE, exportVideo, findCodecs, videoBitrate, webCodecsAvailable, type Codecs, type Format, type QualityLevel } from '../export/exporter.ts';
import type { Assets } from '../render/scene.ts';
import { frameSize, RESOLUTIONS, type RenderSettings } from '../render/settings.ts';

const CODEC_NAMES: Record<string, string> = { avc: 'H.264', hevc: 'HEVC', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', aac: 'AAC', opus: 'Opus', vorbis: 'Vorbis' };

type SavePicker = (options: object) => Promise<{ name: string; createWritable: () => Promise<WritableStream> }>;
const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
const canStreamToDisk = !!picker && window.self === window.top;

interface Options {
  chart: Chart;
  settings: RenderSettings;
  assets: Assets;
  transport: AudioTransport;
  notify: (text: string, kind?: Toast['kind']) => void;
  /** Short text for the view switcher: "40%", "ready" or "". */
  onStatus: (status: string) => void;
  previewCanvas: RefObject<HTMLCanvasElement | null>;
}

export function useVideoExport({ chart, settings, assets, transport, notify, onStatus, previewCanvas }: Options) {
  const [resolution, setResolution] = useState(1080);
  const [fps, setFps] = useState(60);
  const [format, setFormat] = useState<Format>('mp4');
  const [quality, setQuality] = useState<QualityLevel>('high');
  const [wholeSong, setWholeSong] = useState(true);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(10);
  const [toDisk, setToDisk] = useState(false);
  const [codecs, setCodecs] = useState<Codecs | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; started: number } | null>(null);
  const [result, setResult] = useState<{ url: string; blob: Blob; name: string; info: string } | null>(null);
  const [watching, setWatching] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const { width, height } = frameSize(settings.aspect, resolution);
  const fullLength = Math.max(transport.buffer?.duration ?? 0, chartEnd(chart) + 1);
  const from = wholeSong ? 0 : Math.min(start, fullLength);
  const to = wholeSong ? fullLength : Math.min(Math.max(end, from + 0.1), fullLength);
  const megabytes = ((videoBitrate(width, height, fps, quality) + AUDIO_BITRATE) * (to - from)) / 8 / 1048576;

  useEffect(() => {
    let live = true;
    setCodecs(null);
    findCodecs(format, width, height, fps, quality)
      .then((c) => live && setCodecs(c))
      .catch(() => live && setCodecs({ video: null, audio: null }));
    return () => {
      live = false;
    };
  }, [format, width, height, fps, quality]);

  const discard = () => {
    setResult((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
    setWatching(false);
    onStatus('');
  };

  const run = async () => {
    const name = `${safeFileName(chart.projectName, 'eye-animation')}-${width}x${height}-${fps}fps.${format}`;
    let file: WritableStream | null = null;
    let savedAs = name;
    if (toDisk && canStreamToDisk) {
      try {
        const handle = await picker!({ suggestedName: name, types: [{ accept: { [`video/${format}`]: [`.${format}`] } }] });
        savedAs = handle.name;
        file = await handle.createWritable();
      } catch (e) {
        if ((e as Error).name !== 'AbortError') notify(`Could not open a file for writing: ${(e as Error).message}`, 'error');
        return;
      }
    }
    transport.pause();
    discard();
    const controller = (abort.current = new AbortController());
    const started = performance.now();
    let painted = 0;
    setProgress({ done: 0, total: 1, started });
    onStatus('0%');
    let finished = '';
    let lock: { release: () => Promise<void> } | undefined;
    try {
      lock = await (navigator as any).wakeLock?.request('screen').catch(() => undefined);
      const output = await exportVideo({
        settings: structuredClone(settings), chart, assets, audio: transport.buffer, width, height, fps, format, quality,
        start: from, end: to, file, signal: controller.signal,
        onProgress: (done, total) => {
          setProgress({ done, total, started });
          onStatus(`${Math.floor((done / total) * 100)}%`);
        },
        onFrame: (frame) => {
          const target = previewCanvas.current;
          if (!target || performance.now() - painted < 100) return;
          painted = performance.now();
          target.getContext('2d')?.drawImage(frame, 0, 0, target.width, target.height);
        },
      });
      const took = ((performance.now() - started) / 1000).toFixed(1);
      const info = `${width}×${height}, ${fps} fps, ${CODEC_NAMES[output.codecs.video!]}${transport.buffer ? ` + ${CODEC_NAMES[output.codecs.audio!]}` : ', no audio'}, ${output.frames} frames in ${took} s`;
      if (output.blob) {
        setResult({ url: URL.createObjectURL(output.blob), blob: output.blob, name, info });
        setWatching(true);
        finished = 'ready';
      }
      notify(output.blob ? 'Video ready. Press Save video.' : `Video written to ${savedAs}.`);
    } catch (e) {
      if (controller.signal.aborted) notify('Export cancelled.', 'info');
      else notify(`Export failed: ${(e as Error).message}`, 'error');
    } finally {
      void lock?.release().catch(() => {});
      abort.current = null;
      setProgress(null);
      onStatus(finished);
    }
  };

  const save = async () => {
    try {
      await saveFile(result!.name, result!.blob);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  return {
    resolution, setResolution, fps, setFps, format, setFormat, quality, setQuality, wholeSong, setWholeSong, start, setStart, end, setEnd,
    toDisk, setToDisk, codecs, progress, result, watching, setWatching, width, height, from, to, megabytes, run, save,
    cancel: () => abort.current?.abort(),
    running: progress !== null,
  };
}

export type VideoExport = ReturnType<typeof useVideoExport>;

const size = (megabytes: number) => `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;

export function ExportSettings({ job }: { job: VideoExport }) {
  const { codecs, format } = job;
  return (
    <div className="space-y-3 text-sm">
      <fieldset disabled={job.running} className="space-y-3 disabled:opacity-60">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Resolution">
            <select className="field" data-testid="resolution" value={job.resolution} onChange={(e) => job.setResolution(Number(e.target.value))}>
              {RESOLUTIONS.map((p) => <option key={p} value={p}>{p === 2160 ? '4K' : `${p}p`}</option>)}
            </select>
          </Field>
          <Field label="Frame rate">
            <select className="field" data-testid="fps" value={job.fps} onChange={(e) => job.setFps(Number(e.target.value))}>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </Field>
          <Field label="Format">
            <select className="field" data-testid="format" value={format} onChange={(e) => job.setFormat(e.target.value as Format)}>
              <option value="mp4">MP4</option>
              <option value="webm">WebM</option>
            </select>
          </Field>
          <Field label="Quality">
            <select className="field" value={job.quality} onChange={(e) => job.setQuality(e.target.value as QualityLevel)}>
              <option value="standard">Standard</option>
              <option value="high">High</option>
              <option value="max">Maximum</option>
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={job.wholeSong} onChange={(e) => job.setWholeSong(e.target.checked)} /> Export the whole song</label>
        {!job.wholeSong && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="From (s)"><NumberInput value={job.start} min={0} max={7200} step={0.1} onCommit={job.setStart} /></Field>
            <Field label="To (s)"><NumberInput value={job.end} min={0.1} max={7200} step={0.1} onCommit={job.setEnd} /></Field>
          </div>
        )}
        {canStreamToDisk && (
          <label className="flex items-center gap-2" title="Best for long or 4K videos: uses little memory">
            <input type="checkbox" checked={job.toDisk} onChange={(e) => job.setToDisk(e.target.checked)} /> Write straight to a file on disk
          </label>
        )}
      </fieldset>

      <div className="rounded-lg border border-line bg-ink p-3 text-xs text-mute" data-testid="export-info">
        <p>{job.width}×{job.height} · {formatTime(job.to - job.from)} · about {size(job.megabytes)}</p>
        {!codecs ? (
          <p>Checking what this browser can encode…</p>
        ) : codecs.video ? (
          <p>Video: {CODEC_NAMES[codecs.video]} · Audio: {codecs.audio ? CODEC_NAMES[codecs.audio] : 'not supported'}</p>
        ) : null}
        {format === 'mp4' && codecs?.video && codecs.video !== 'avc' && <p className="text-amber-200">H.264 is not available at this size, so the MP4 uses {CODEC_NAMES[codecs.video]}. Some players and apps may not open it.</p>}
        {format === 'mp4' && codecs?.audio === 'opus' && <p className="text-amber-200">AAC is not available; MP4 with Opus audio may be silent in some players.</p>}
        {job.megabytes > 1200 && !(job.toDisk && canStreamToDisk) && <p className="text-amber-200">This is a large file to hold in memory. Lower the quality or export a shorter range if it fails.</p>}
      </div>
      <p className="text-xs text-mute">Press <b>Render video</b> under the preview. Progress and the Save button appear there.</p>
    </div>
  );
}

export function ExportDock({ job, hasAudio, onSettings }: { job: VideoExport; hasAudio: boolean; onSettings: () => void }) {
  const { codecs, progress, result } = job;

  if (!webCodecsAvailable()) {
    const address = secureAddress();
    return (
      <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200" data-testid="export-dock">
        {address ? (
          <>Video export needs the secure address. <a className="font-semibold underline" href={address}>Open it</a> and accept the certificate warning once.</>
        ) : window.isSecureContext ? (
          'This browser cannot export video. Use a current Chrome or Edge (recommended), Firefox 130+ or Safari 26+. Preview still works.'
        ) : (
          'Video export works on localhost or over https.'
        )}
      </p>
    );
  }

  if (progress) {
    const percent = (progress.done / progress.total) * 100;
    const eta = progress.done > 5 ? (((performance.now() - progress.started) / progress.done) * (progress.total - progress.done)) / 1000 : null;
    return (
      <div className="space-y-2 text-sm" data-testid="export-dock">
        <div className="space-y-2" data-testid="progress">
          <div className="h-2.5 overflow-hidden rounded-full bg-ink" role="progressbar" aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="flex justify-between gap-2 tabular-nums">
            <span>Rendering frame {progress.done} of {progress.total}</span>
            <span>{Math.floor(percent)}%{eta !== null && ` · ${formatTime(eta).split('.')[0]} left`}</span>
          </p>
        </div>
        <button type="button" className="btn btn-danger w-full" onClick={job.cancel}>Cancel export</button>
        <p className="text-xs text-mute">Keep this page open until it finishes.</p>
      </div>
    );
  }

  if (result && job.watching) {
    return (
      <div className="space-y-2" data-testid="export-dock">
        <button type="button" className="btn btn-primary w-full" data-testid="save-button" onClick={job.save}>Save video ({size(result.blob.size / 1048576)})</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn" onClick={() => job.setWatching(false)}>Back to live preview</button>
          <button type="button" className="btn" onClick={job.run} title="Render again with the current settings">Render again</button>
        </div>
        <p className="text-xs text-mute" data-testid="result-info">{result.info}</p>
      </div>
    );
  }

  const blocked = !!codecs && (!codecs.video || (hasAudio && !codecs.audio));
  return (
    <div className="space-y-2" data-testid="export-dock">
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary flex-1" data-testid="render-button" disabled={!codecs || blocked} onClick={job.run}>Render video</button>
        <button type="button" className="btn" onClick={onSettings} title="Change size, frame rate and format">
          {job.resolution === 2160 ? '4K' : `${job.resolution}p`} · {job.fps} · {job.format.toUpperCase()}
        </button>
        {result && <button type="button" className="btn" onClick={() => job.setWatching(true)} title="Show the last rendered video again">Last video</button>}
      </div>
      {blocked && <p className="text-xs text-rose-300">This browser cannot encode this size as {job.format.toUpperCase()}. Lower the resolution or switch format.</p>}
    </div>
  );
}
