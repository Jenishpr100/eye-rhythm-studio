/**
 * Offline video export: every frame is rendered for its exact timestamp and
 * encoded with WebCodecs (through Mediabunny). This is not a screen recording,
 * so a slow computer only makes the export take longer, never drop frames.
 */
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import {
  AudioBufferSource, BufferTarget, canEncodeAudio, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output,
  Quality, StreamTarget, WebMOutputFormat, type AudioCodec, type StreamTargetChunk, type VideoCodec,
} from 'mediabunny';
import type { Chart } from '@shared/chart-schema.ts';
import { FrameRenderer } from '../render/frame.ts';
import type { Assets } from '../render/scene.ts';
import type { RenderSettings } from '../render/settings.ts';

export type Format = 'mp4' | 'webm';
export const QUALITY_LEVELS = { standard: 0.07, high: 0.11, max: 0.17 };
export type QualityLevel = keyof typeof QUALITY_LEVELS;
export const AUDIO_BITRATE = 192_000;
const SAMPLE_RATE = 48000;

export const videoBitrate = (width: number, height: number, fps: number, quality: QualityLevel) =>
  Math.round(Math.max(2_500_000, width * height * fps * QUALITY_LEVELS[quality]));

export interface Codecs {
  video: VideoCodec | null;
  audio: AudioCodec | null;
}

let aac: Promise<void> | null = null;
/** Some browsers (notably on Linux and Firefox) have no AAC encoder; load a WebAssembly one. */
const ensureAac = () =>
  (aac ??= canEncodeAudio('aac').then((native) => {
    if (!native) registerAacEncoder();
  }));

export const webCodecsAvailable = () => typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';

export async function findCodecs(format: Format, width: number, height: number, fps: number, quality: QualityLevel): Promise<Codecs> {
  if (!webCodecsAvailable()) return { video: null, audio: null };
  if (format === 'mp4') await ensureAac().catch(() => {});
  const video = await getFirstEncodableVideoCodec(format === 'mp4' ? ['avc', 'vp9', 'av1', 'hevc'] : ['vp9', 'vp8', 'av1'], {
    width,
    height,
    quality: new Quality({ bitrate: videoBitrate(width, height, fps, quality) }),
  });
  const audio = await getFirstEncodableAudioCodec(format === 'mp4' ? ['aac', 'opus'] : ['opus', 'vorbis'], {
    numberOfChannels: 2,
    sampleRate: SAMPLE_RATE,
    quality: new Quality({ bitrate: AUDIO_BITRATE }),
  });
  return { video, audio };
}

/** Cut [start, start + seconds] out of the song as 48 kHz stereo, padding with silence. */
async function sliceAudio(buffer: AudioBuffer, start: number, seconds: number) {
  const context = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * SAMPLE_RATE)), SAMPLE_RATE);
  if (start < buffer.duration) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0, start);
  }
  return context.startRendering();
}

function chunkOf(buffer: AudioBuffer, from: number, length: number) {
  const chunk = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) chunk.copyToChannel(buffer.getChannelData(c).subarray(from, from + length), c);
  return chunk;
}

/** Lets the page repaint. Unlike setTimeout this is not throttled in background tabs. */
function yielder() {
  const channel = new MessageChannel();
  return {
    next: () =>
      new Promise<void>((resolve) => {
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(null);
      }),
    close: () => channel.port1.close(),
  };
}

export interface ExportJob {
  settings: RenderSettings;
  chart: Chart;
  assets: Assets;
  audio: AudioBuffer | null;
  width: number;
  height: number;
  fps: number;
  format: Format;
  quality: QualityLevel;
  start: number;
  end: number;
  /** Write straight to disk instead of building the file in memory. */
  file: WritableStream<StreamTargetChunk> | null;
  signal: AbortSignal;
  onProgress: (framesDone: number, framesTotal: number) => void;
  /** Gets the frame that was just drawn, so the page can show it. */
  onFrame?: (frame: HTMLCanvasElement) => void;
}

export async function exportVideo(job: ExportJob): Promise<{ blob: Blob | null; codecs: Codecs; frames: number }> {
  const { width, height, fps, format, quality, start, signal } = job;
  const codecs = await findCodecs(format, width, height, fps, quality);
  if (!codecs.video) throw new Error(`This browser cannot encode ${width}×${height} ${format.toUpperCase()}. Try a lower resolution or the other format.`);
  if (job.audio && !codecs.audio) throw new Error(`This browser cannot encode audio for ${format.toUpperCase()}. Try the other format.`);
  const frames = Math.max(1, Math.round((job.end - start) * fps));
  const seconds = frames / fps;

  const canvas = document.createElement('canvas');
  const renderer = new FrameRenderer(canvas);
  const target = job.file ? new StreamTarget(job.file, { chunked: true }) : new BufferTarget();
  const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat({ fastStart: job.file ? false : 'in-memory' }) : new WebMOutputFormat(), target });
  const pause = yielder();
  try {
    renderer.configure(job.settings, job.chart, job.assets, width, height);
    const video = new CanvasSource(canvas, { codec: codecs.video, quality: new Quality({ bitrate: videoBitrate(width, height, fps, quality) }), keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: fps });
    let audio: AudioBufferSource | null = null;
    let samples: AudioBuffer | null = null;
    if (job.audio && codecs.audio) {
      samples = await sliceAudio(job.audio, start, seconds);
      audio = new AudioBufferSource({ codec: codecs.audio, quality: new Quality({ bitrate: AUDIO_BITRATE }) });
      output.addAudioTrack(audio);
    }
    await output.start();

    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      // Feed audio one second ahead of the pictures so the file stays interleaved.
      if (audio && samples && i % fps === 0) {
        const from = (i / fps) * SAMPLE_RATE;
        const length = Math.min(SAMPLE_RATE, samples.length - from);
        if (length > 0) await audio.add(chunkOf(samples, from, length));
      }
      renderer.render(start + i / fps);
      await video.add(i / fps, 1 / fps);
      if (i % 3 === 0) {
        job.onProgress(i + 1, frames);
        job.onFrame?.(canvas);
        await pause.next();
      }
    }
    signal.throwIfAborted();
    await output.finalize();
    job.onProgress(frames, frames);
    const blob = target instanceof BufferTarget ? new Blob([target.buffer!], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' }) : null;
    return { blob, codecs, frames };
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    pause.close();
    renderer.dispose();
  }
}
