/**
 * When each eye is open or closed. Everything here is a pure function of the
 * chart and a time in seconds, so live preview, scrubbing and video export
 * always agree frame for frame.
 */
export const EASINGS = ['ease-in-out', 'ease-out', 'ease-in', 'sine', 'linear', 'springy'] as const;
export type Easing = (typeof EASINGS)[number];

export function ease(name: Easing, x: number): number {
  const t = Math.min(1, Math.max(0, x));
  switch (name) {
    case 'linear': return t;
    case 'ease-in': return t * t * t;
    case 'ease-out': return 1 - (1 - t) ** 3;
    case 'sine': return (1 - Math.cos(Math.PI * t)) / 2;
    case 'springy': return t === 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
    default: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  }
}

export interface BlinkSettings {
  /** Seconds the lid takes to close / open. */
  closeDuration: number;
  openDuration: number;
  /** Minimum seconds the eye stays shut, even for a tap note. */
  holdDuration: number;
  easing: Easing;
  /** 'closed-on-hit': fully shut exactly at note.time. 'start-on-hit': starts closing at note.time. */
  timing: 'closed-on-hit' | 'start-on-hit';
  /** 0–1 strength of the little widening just before a blink. */
  anticipation: number;
  anticipationDuration: number;
}

export const DEFAULT_BLINK: BlinkSettings = {
  closeDuration: 0.08,
  openDuration: 0.11,
  holdDuration: 0.07,
  easing: 'ease-in-out',
  timing: 'closed-on-hit',
  anticipation: 0.4,
  anticipationDuration: 0.14,
};

export interface BlinkSegment {
  closeStart: number;
  shut: number;
  openStart: number;
  openEnd: number;
  /** When the note itself ends (time + duration). */
  noteEnd: number;
}

/** Shortest visible gap kept between two separate notes in one lane. */
export const MIN_REOPEN_GAP = 0.04;

/** Build the blink timeline of ONE lane. */
export function buildBlinkTrack(notes: readonly { time: number; duration: number }[], s: BlinkSettings): BlinkSegment[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time);
  // Notes that truly overlap are one continuous closure.
  const spans: { start: number; end: number }[] = [];
  for (const n of sorted) {
    const last = spans[spans.length - 1];
    if (last && (n.time < last.end - 1e-6 || n.time - last.start < 1e-6)) last.end = Math.max(last.end, n.time + n.duration);
    else spans.push({ start: n.time, end: n.time + n.duration });
  }

  const delay = s.timing === 'start-on-hit' ? s.closeDuration : 0;
  const track: BlinkSegment[] = spans.map(({ start, end }) => {
    const shut = start + delay;
    const openStart = Math.max(shut + s.holdDuration, end);
    return { closeStart: shut - s.closeDuration, shut, openStart, openEnd: openStart + s.openDuration, noteEnd: end };
  });

  // Fit neighbouring blinks so the eye visibly reopens between notes.
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    if (a.openEnd <= b.closeStart) continue;
    const floor = Math.max(a.shut, Math.min(a.noteEnd, b.shut - MIN_REOPEN_GAP));
    const wanted = b.shut - (s.openDuration + s.closeDuration);
    a.openStart = Math.min(a.openStart, Math.max(floor, wanted));
    const room = Math.max(0, b.shut - a.openStart);
    const openShare = s.openDuration / (s.openDuration + s.closeDuration || 1);
    const open = Math.min(s.openDuration, room * openShare);
    a.openEnd = a.openStart + open;
    b.closeStart = b.shut - Math.min(s.closeDuration, room - open);
  }
  return track;
}

/** Index of the last item whose key is <= t, or -1. */
export function lastAtOrBefore<T>(items: readonly T[], t: number, key: (item: T) => number): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (key(items[mid]) <= t) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

export interface EyeSample {
  /** 0 = fully open, 1 = fully closed. The springy easing may dip slightly below 0 (a bounce). */
  closed: number;
  /** 0–1 widening before the blink. */
  anticipation: number;
}

export function sampleEye(track: readonly BlinkSegment[], t: number, s: BlinkSettings): EyeSample {
  const i = lastAtOrBefore(track, t + 1e-9, (seg) => seg.closeStart);
  let closed = 0;
  if (i >= 0) {
    const seg = track[i];
    if (t >= seg.shut - 1e-9 && t <= seg.openStart + 1e-9) closed = 1;
    else if (t < seg.shut) closed = ease(s.easing, (t - seg.closeStart) / (seg.shut - seg.closeStart));
    else if (t < seg.openEnd) closed = 1 - ease(s.easing, (t - seg.openStart) / (seg.openEnd - seg.openStart));
  }
  closed = Math.min(1, Math.max(-0.06, closed));
  let anticipation = 0;
  const next = track[i + 1];
  if (next && closed === 0 && s.anticipation > 0 && s.anticipationDuration > 0) {
    const from = next.closeStart - s.anticipationDuration;
    if (t > from) anticipation = Math.sin((Math.PI * (t - from)) / s.anticipationDuration) * s.anticipation;
  }
  return { closed, anticipation };
}
