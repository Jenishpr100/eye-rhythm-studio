/** Waveform peaks and a rough (clearly-labelled) onset / tempo estimate. */
export const PEAKS_PER_SECOND = 1000;

export function computePeaks(buffer: AudioBuffer): Float32Array {
  const size = buffer.sampleRate / PEAKS_PER_SECOND;
  const peaks = new Float32Array(Math.ceil(buffer.duration * PEAKS_PER_SECOND));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const bucket = (i / size) | 0;
      const v = Math.abs(data[i]);
      if (v > peaks[bucket]) peaks[bucket] = v;
    }
  }
  return peaks;
}

const HOP = 512;

/** Rise in loudness per 512-sample frame. */
export function noveltyCurve(samples: Float32Array): Float32Array {
  const frames = Math.floor(samples.length / HOP);
  const out = new Float32Array(frames);
  let previous = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    let diff = 0;
    for (let i = f * HOP; i < (f + 1) * HOP; i++) {
      sum += samples[i] * samples[i];
      const d = samples[i] - (samples[i - 1] ?? 0);
      diff += d * d;
    }
    // Mix overall and high-frequency energy so both drums and notes register.
    const level = Math.log1p(100 * Math.sqrt((sum + 2 * diff) / HOP));
    out[f] = Math.max(0, level - previous);
    previous = level;
  }
  return out;
}

/** Estimated onset times in seconds. `sensitivity` is 0–1. */
export function detectOnsets(samples: Float32Array, sampleRate: number, sensitivity: number): number[] {
  const curve = noveltyCurve(samples);
  const window = Math.round((0.4 * sampleRate) / HOP);
  const floor = 0.05 + (1 - sensitivity) * 0.6;
  const onsets: number[] = [];
  let last = -1;
  for (let i = 0; i < curve.length; i++) {
    const v = curve[i];
    if (v < floor || v < (curve[i - 1] ?? 0) || v <= (curve[i + 1] ?? 0)) continue;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - window); j < Math.min(curve.length, i + window); j++, count++) sum += curve[j];
    if (v < (sum / count) * (1.2 + (1 - sensitivity) * 2)) continue;
    const time = (i * HOP) / sampleRate;
    if (time - last >= 0.12) {
      onsets.push(time);
      last = time;
    }
  }
  return onsets;
}

/** Autocorrelation tempo estimate in the 70–180 BPM range. */
export function estimateBpm(samples: Float32Array, sampleRate: number): number {
  const curve = noveltyCurve(samples);
  const rate = sampleRate / HOP;
  const score = (lag: number) => {
    let sum = 0;
    for (let i = 0; i + lag + 1 < curve.length; i++) {
      const frac = lag % 1;
      const j = i + Math.floor(lag);
      sum += curve[i] * (curve[j] * (1 - frac) + curve[j + 1] * frac);
    }
    return sum / Math.max(1, curve.length - lag);
  };
  let best = 120;
  let bestScore = -1;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * rate;
    const s = (score(lag) + 0.5 * score(lag * 2)) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.8) ** 2);
    if (s > bestScore) {
      bestScore = s;
      best = bpm;
    }
  }
  return best;
}
