/** Everything that changes how a chart LOOKS. None of it ever modifies the chart. */
import { NOTE_TYPE_LABELS, NOTE_TYPES, type NoteType } from '@shared/chart-schema.ts';
import { DEFAULT_BLINK, EASINGS, type BlinkSettings } from '@shared/eye-timing.ts';

export const ASPECTS = ['9:16', '16:9', '1:1'] as const;
export type Aspect = (typeof ASPECTS)[number];
export const ENVIRONMENTS = ['christmas', 'futuristic', 'neon', 'black', 'custom'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];
export const TEXTURES = ['auto', 'solid', 'stripes', 'checker', 'dots', 'image'] as const;
export type TextureKind = (typeof TEXTURES)[number];

export const DEFAULT_SETTINGS = {
  aspect: '9:16' as Aspect,
  environment: 'christmas' as Environment,
  scene: { snow: 0.6, stars: true, motion: true, dim: 0.25, vignette: true },
  highway: { horizon: 0, hitLine: 0, width: 1, perspective: 60, laneGap: 0.03, leftColor: '#ff3148', rightColor: '#1fca6b', opacity: 0.6, beatLines: true },
  notes: {
    style: 'chart' as 'chart' | NoteType,
    texture: 'auto' as TextureKind,
    leftColor: '#ff2740',
    rightColor: '#12c45c',
    chartColors: true,
    size: 1,
    speed: 1,
    glow: 0.55,
    trail: 0.5,
    spin: false,
    hitEffects: true,
  },
  eyes: {
    size: 1,
    spacing: 1,
    y: 0,
    height: 0.95,
    iris: 0.54,
    pupil: 0.52,
    sclera: '#ffffff',
    leftIris: '#d93a50',
    rightIris: '#1f9e5c',
    pupilColor: '#101116',
    lid: '#f2b897',
    outline: '#24121a',
    outlineWidth: 1,
    lashes: true,
    lashCount: 7,
    lashLength: 1,
    lashColor: '#1a0c10',
    highlights: true,
  },
  animation: { ...DEFAULT_BLINK, movement: 0.6, syncOffsetMs: 0 } as BlinkSettings & { movement: number; syncOffsetMs: number },
};
export type RenderSettings = typeof DEFAULT_SETTINGS;
export type Section = 'scene' | 'highway' | 'notes' | 'eyes' | 'animation';

export type Control = { section: Section; key: string; label: string; tip?: string } & (
  | { type: 'range'; min: number; max: number; step: number; unit?: 'x' | 's' | 'ms' | '%' | 'deg' }
  | { type: 'color' }
  | { type: 'toggle' }
  | { type: 'select'; options: readonly (readonly [string, string])[] }
);

const range = (section: Section, key: string, label: string, min: number, max: number, step: number, unit?: 'x' | 's' | 'ms' | '%' | 'deg', tip?: string): Control => ({ section, key, label, type: 'range', min, max, step, unit, tip });
const color = (section: Section, key: string, label: string): Control => ({ section, key, label, type: 'color' });
const toggle = (section: Section, key: string, label: string, tip?: string): Control => ({ section, key, label, type: 'toggle', tip });
const select = (section: Section, key: string, label: string, options: readonly (readonly [string, string])[], tip?: string): Control => ({ section, key, label, type: 'select', options, tip });

/** Drives both the settings panels and preset validation. */
export const CONTROLS: Control[] = [
  range('scene', 'snow', 'Falling snow', 0, 1, 0.05, '%'),
  toggle('scene', 'stars', 'Stars'),
  toggle('scene', 'motion', 'Scenery moves past'),
  range('scene', 'dim', 'Darken custom background', 0, 0.8, 0.05, '%'),
  toggle('scene', 'vignette', 'Vignette'),

  range('highway', 'horizon', 'Horizon height', -0.1, 0.12, 0.005, undefined, 'Moves the vanishing point'),
  range('highway', 'hitLine', 'Activation line height', -0.1, 0.06, 0.005),
  range('highway', 'width', 'Road width', 0.6, 1.25, 0.01, 'x'),
  range('highway', 'perspective', 'Perspective strength', 35, 80, 1, 'deg', 'Camera field of view'),
  range('highway', 'laneGap', 'Lane spacing', 0, 0.2, 0.005),
  range('highway', 'opacity', 'Lane opacity', 0.15, 1, 0.05, '%'),
  toggle('highway', 'beatLines', 'Beat lines (from BPM)'),
  color('highway', 'leftColor', 'Left lane'),
  color('highway', 'rightColor', 'Right lane'),

  select('notes', 'style', 'Note shape', [['chart', 'As set in the chart'], ...NOTE_TYPES.map((t) => [t, NOTE_TYPE_LABELS[t]] as const)]),
  select('notes', 'texture', 'Texture', [['auto', 'Automatic'], ['solid', 'Solid'], ['stripes', 'Candy stripes'], ['checker', 'Checker'], ['dots', 'Dots'], ['image', 'Uploaded image']]),
  color('notes', 'leftColor', 'Left notes'),
  color('notes', 'rightColor', 'Right notes'),
  toggle('notes', 'chartColors', 'Use per-note colours from the chart'),
  range('notes', 'size', 'Note size', 0.5, 1.8, 0.05, 'x'),
  range('notes', 'speed', 'Travel speed', 0.5, 2.5, 0.05, 'x', 'Faster also spreads notes further apart. Hit times never change.'),
  range('notes', 'glow', 'Glow', 0, 1, 0.05, '%'),
  range('notes', 'trail', 'Trails', 0, 1, 0.05, '%'),
  toggle('notes', 'spin', 'Spin notes'),
  toggle('notes', 'hitEffects', 'Hit flashes and sparks'),

  range('eyes', 'size', 'Eye size', 0.5, 1.4, 0.01, 'x'),
  range('eyes', 'spacing', 'Eye spacing', 0.6, 1.6, 0.01, 'x'),
  range('eyes', 'y', 'Vertical position', -0.14, 0.08, 0.005),
  range('eyes', 'height', 'Eye height', 0.65, 1.2, 0.01, 'x'),
  range('eyes', 'iris', 'Iris size', 0.3, 0.75, 0.01),
  range('eyes', 'pupil', 'Pupil size', 0.2, 0.8, 0.01),
  color('eyes', 'leftIris', 'Left iris'),
  color('eyes', 'rightIris', 'Right iris'),
  color('eyes', 'sclera', 'Eye white'),
  color('eyes', 'pupilColor', 'Pupil'),
  color('eyes', 'lid', 'Eyelid'),
  color('eyes', 'outline', 'Outline'),
  range('eyes', 'outlineWidth', 'Outline thickness', 0, 2.5, 0.1, 'x'),
  toggle('eyes', 'lashes', 'Eyelashes'),
  range('eyes', 'lashCount', 'Lash count', 3, 16, 1),
  range('eyes', 'lashLength', 'Lash length', 0.4, 2, 0.05, 'x'),
  color('eyes', 'lashColor', 'Lash colour'),
  toggle('eyes', 'highlights', 'Eye shine'),

  range('animation', 'closeDuration', 'Closing duration', 0.02, 0.35, 0.005, 's', 'Lower = faster blink'),
  range('animation', 'openDuration', 'Opening duration', 0.02, 0.4, 0.005, 's'),
  range('animation', 'holdDuration', 'Hold closed (minimum)', 0, 0.4, 0.005, 's', 'Sustained notes hold for their own length'),
  select('animation', 'easing', 'Easing', EASINGS.map((e) => [e, e] as const)),
  select('animation', 'timing', 'On the beat the eye is…', [['closed-on-hit', 'fully closed'], ['start-on-hit', 'just starting to close']]),
  range('animation', 'movement', 'Eye movement', 0, 1, 0.05, '%', 'Pupils follow approaching notes'),
  range('animation', 'anticipation', 'Anticipation', 0, 1, 0.05, '%', 'Eye widens just before blinking'),
  range('animation', 'anticipationDuration', 'Anticipation length', 0.05, 0.5, 0.01, 's'),
  range('animation', 'syncOffsetMs', 'Visual sync offset', -250, 250, 5, 'ms', 'Positive = visuals later than the audio'),
];

/** Accept only known, well-typed, in-range values from an imported or stored preset. */
export function sanitizeSettings(input: unknown): RenderSettings {
  const out = structuredClone(DEFAULT_SETTINGS);
  if (typeof input !== 'object' || input === null) return out;
  const source = input as Record<string, any>;
  if (ASPECTS.includes(source.aspect)) out.aspect = source.aspect;
  if (ENVIRONMENTS.includes(source.environment)) out.environment = source.environment;
  for (const c of CONTROLS) {
    const value = source[c.section]?.[c.key];
    const target = out[c.section] as Record<string, unknown>;
    if (c.type === 'range' && typeof value === 'number' && Number.isFinite(value)) target[c.key] = Math.min(c.max, Math.max(c.min, value));
    else if (c.type === 'color' && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) target[c.key] = value;
    else if (c.type === 'toggle' && typeof value === 'boolean') target[c.key] = value;
    else if (c.type === 'select' && c.options.some(([v]) => v === value)) target[c.key] = value;
  }
  return out;
}

export const BUILT_IN_PRESETS: { name: string; settings: RenderSettings }[] = (() => {
  const make = (patch: (s: RenderSettings) => void) => {
    const s = structuredClone(DEFAULT_SETTINGS);
    patch(s);
    return s;
  };
  return [
    { name: 'Christmas forest', settings: make(() => {}) },
    { name: 'Neon night', settings: make((s) => { s.environment = 'neon'; s.notes.style = 'cylinder'; s.notes.glow = 0.9; s.notes.trail = 0.8; s.highway.leftColor = '#ff2bd1'; s.highway.rightColor = '#1ee6ff'; s.notes.leftColor = '#ff4fd8'; s.notes.rightColor = '#3cf0ff'; s.eyes.leftIris = '#e23cc0'; s.eyes.rightIris = '#17b9d6'; s.eyes.lid = '#8f6bd1'; s.scene.snow = 0; }) },
    { name: 'Dark future', settings: make((s) => { s.environment = 'futuristic'; s.notes.style = 'cube'; s.scene.snow = 0; s.eyes.lid = '#7f8ba3'; s.eyes.outline = '#0b0f18'; }) },
    { name: 'Minimal black', settings: make((s) => { s.environment = 'black'; s.notes.style = 'sphere'; s.notes.trail = 0.3; s.scene.snow = 0; s.scene.vignette = false; s.highway.opacity = 0.4; }) },
  ];
})();

const LAYOUTS: Record<Aspect, { horizon: number; hit: number; road: number; eyeY: number; eyeRadius: number }> = {
  '9:16': { horizon: 0.3, hit: 0.69, road: 0.9, eyeY: 0.845, eyeRadius: 0.17 },
  '16:9': { horizon: 0.27, hit: 0.655, road: 0.52, eyeY: 0.832, eyeRadius: 0.14 },
  '1:1': { horizon: 0.25, hit: 0.65, road: 0.76, eyeY: 0.83, eyeRadius: 0.135 },
};

/** Screen positions as fractions, so preview and every export size look identical. */
export function resolveLayout(s: RenderSettings) {
  const base = LAYOUTS[s.aspect];
  const road = base.road * s.highway.width;
  return {
    horizon: base.horizon + s.highway.horizon,
    hit: base.hit + s.highway.hitLine,
    road,
    eyeY: base.eyeY + s.eyes.y,
    /** Relative to the shorter side of the frame. */
    eyeRadius: base.eyeRadius * s.eyes.size,
    /** Eye centre distance from the middle, as a fraction of frame width. */
    eyeX: (base.road / 4) * s.eyes.spacing,
  };
}

export const RESOLUTIONS = [720, 1080, 1440, 2160] as const;

export function frameSize(aspect: Aspect, p: number) {
  if (aspect === '9:16') return { width: p, height: Math.round((p * 16) / 9 / 2) * 2 };
  if (aspect === '16:9') return { width: Math.round((p * 16) / 9 / 2) * 2, height: p };
  return { width: p, height: p };
}
