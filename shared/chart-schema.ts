/**
 * Eye Rhythm chart format v1.0 — the ONLY contract between Note Studio and
 * Eye Renderer. Both apps import this file. See docs/chart-schema.md.
 */
export const SCHEMA_VERSION = '1.0';

export const NOTE_TYPES = ['candy-cane', 'sphere', 'cube', 'cylinder', 'arrow', 'custom'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

export const NOTE_TYPE_LABELS: Record<NoteType, string> = {
  'candy-cane': 'Candy cane',
  sphere: 'Sphere',
  cube: 'Cube',
  cylinder: 'Cylinder',
  arrow: 'Arrow',
  custom: 'Custom image',
};

export const LANES = ['left', 'right'] as const;
export type Lane = (typeof LANES)[number];

export const DENOMINATORS = [1, 2, 4, 8, 16] as const;

export const LIMITS = {
  maxChartBytes: 10 * 1024 * 1024,
  maxAudioBytes: 200 * 1024 * 1024,
  maxMidiBytes: 5 * 1024 * 1024,
  maxImageBytes: 20 * 1024 * 1024,
  maxNotes: 20000,
  maxTime: 7200,
  maxDuration: 600,
  minBpm: 20,
  maxBpm: 400,
};

export interface ChartNote {
  id: string;
  /** Seconds from the start of the audio at which the note reaches the activation line. */
  time: number;
  lane: Lane;
  /** Seconds the note is held. 0 means a short (tap) note. */
  duration: number;
  type: NoteType;
  /** Optional per-note colour, "#rrggbb". */
  color?: string;
  /** Optional per-note size multiplier, 0.25 – 4. */
  scale?: number;
}

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface Chart {
  version: string;
  projectName: string;
  bpm: number;
  timeSignature: TimeSignature;
  /** Seconds at which beat 1 of bar 1 occurs. */
  offset: number;
  audio?: { filename: string; duration?: number };
  notes: ChartNote[];
}

export type ParseResult =
  | { ok: true; chart: Chart; warnings: string[] }
  | { ok: false; errors: string[] };

let idCounter = 0;
export function newNoteId(): string {
  idCounter += 1;
  return `note-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function sortNotes(notes: ChartNote[]): ChartNote[] {
  return [...notes].sort((a, b) => a.time - b.time || a.lane.localeCompare(b.lane));
}

export function chartEnd(chart: Chart): number {
  return chart.notes.reduce((end, n) => Math.max(end, n.time + n.duration), 0);
}

export function createEmptyChart(projectName = 'My Eye Animation'): Chart {
  return {
    version: SCHEMA_VERSION,
    projectName,
    bpm: 120,
    timeSignature: { numerator: 4, denominator: 4 },
    offset: 0,
    notes: [],
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNumberIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

const show = (v: unknown): string => (v === undefined ? 'nothing' : (JSON.stringify(v) ?? String(v)).slice(0, 40));

export function parseChartText(text: string): ParseResult {
  if (text.length > LIMITS.maxChartBytes) {
    return { ok: false, errors: ['The file is larger than the 10 MB limit for chart files.'] };
  }
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    const hint = /[\u201C\u201D]/.test(text)
      ? ' It contains curly quotes (“ ”); JSON needs straight quotes (").'
      : '';
    return { ok: false, errors: [`This is not valid JSON.${hint} (${(e as Error).message})`] };
  }
  return validateChart(data);
}

export function validateChart(data: unknown): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(data)) return { ok: false, errors: ['The file must contain a JSON object, like { "version": "1.0", … }.'] };

  if (typeof data.version !== 'string') {
    errors.push('"version" is missing. Is this a Note Studio chart?');
  } else if (data.version.split('.')[0] !== '1') {
    errors.push(`Chart version ${show(data.version)} is not supported. This app reads version 1.x.`);
  }

  const projectName = typeof data.projectName === 'string' && data.projectName.trim() ? data.projectName.slice(0, 120) : 'Untitled';

  if (!isNumberIn(data.bpm, LIMITS.minBpm, LIMITS.maxBpm)) {
    errors.push(`"bpm" must be a number from ${LIMITS.minBpm} to ${LIMITS.maxBpm} (got ${show(data.bpm)}).`);
  }

  let timeSignature: TimeSignature = { numerator: 4, denominator: 4 };
  if (data.timeSignature !== undefined) {
    const ts = data.timeSignature;
    if (isObject(ts) && isNumberIn(ts.numerator, 1, 32) && Number.isInteger(ts.numerator) && DENOMINATORS.includes(ts.denominator as 4)) {
      timeSignature = { numerator: ts.numerator, denominator: ts.denominator as number };
    } else {
      errors.push('"timeSignature" must look like { "numerator": 4, "denominator": 4 }.');
    }
  }

  let offset = 0;
  if (data.offset !== undefined) {
    if (isNumberIn(data.offset, -LIMITS.maxTime, LIMITS.maxTime)) offset = data.offset;
    else errors.push(`"offset" must be a number of seconds (got ${show(data.offset)}).`);
  }

  let audio: Chart['audio'];
  if (data.audio !== undefined && data.audio !== null) {
    if (isObject(data.audio) && typeof data.audio.filename === 'string') {
      audio = { filename: data.audio.filename.slice(0, 260) };
      if (isNumberIn(data.audio.duration, 0, LIMITS.maxTime)) audio.duration = data.audio.duration;
    } else {
      errors.push('"audio" must be an object with a "filename" string.');
    }
  }

  const notes: ChartNote[] = [];
  if (!Array.isArray(data.notes)) {
    errors.push('"notes" must be a list.');
  } else if (data.notes.length > LIMITS.maxNotes) {
    errors.push(`Too many notes (${data.notes.length}). The limit is ${LIMITS.maxNotes}.`);
  } else {
    const seen = new Set<string>();
    let defaultedType = 0;
    let renamed = 0;
    data.notes.forEach((raw: unknown, i: number) => {
      const where = `Note ${i + 1}`;
      if (!isObject(raw)) return void errors.push(`${where} is not an object.`);
      const before = errors.length;
      if (!isNumberIn(raw.time, 0, LIMITS.maxTime)) errors.push(`${where}: "time" must be a number of seconds, 0 or more (got ${show(raw.time)}).`);
      if (raw.lane !== 'left' && raw.lane !== 'right') errors.push(`${where}: "lane" must be "left" or "right" (got ${show(raw.lane)}).`);
      if (raw.duration !== undefined && !isNumberIn(raw.duration, 0, LIMITS.maxDuration)) errors.push(`${where}: "duration" must be from 0 to ${LIMITS.maxDuration} seconds (got ${show(raw.duration)}).`);
      if (raw.type !== undefined && !NOTE_TYPES.includes(raw.type as NoteType)) errors.push(`${where}: unknown "type" ${show(raw.type)}. Use one of: ${NOTE_TYPES.join(', ')}.`);
      if (raw.color !== undefined && !(typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color))) errors.push(`${where}: "color" must look like "#ff3355".`);
      if (raw.scale !== undefined && !isNumberIn(raw.scale, 0.25, 4)) errors.push(`${where}: "scale" must be from 0.25 to 4.`);
      if (errors.length > before) return;

      let id = typeof raw.id === 'string' && raw.id ? raw.id : '';
      if (!id || seen.has(id)) {
        renamed += 1;
        id = newNoteId();
      }
      seen.add(id);
      if (raw.type === undefined) defaultedType += 1;
      const note: ChartNote = {
        id,
        time: raw.time as number,
        lane: raw.lane as Lane,
        duration: (raw.duration as number | undefined) ?? 0,
        type: (raw.type as NoteType | undefined) ?? 'candy-cane',
      };
      if (raw.color !== undefined) note.color = raw.color as string;
      if (raw.scale !== undefined) note.scale = raw.scale as number;
      notes.push(note);
    });
    if (renamed) warnings.push(`${renamed} note(s) had a missing or duplicate id; new ids were assigned.`);
    if (defaultedType) warnings.push(`${defaultedType} note(s) had no type; "candy-cane" was used.`);
  }

  if (errors.length) {
    const shown = errors.slice(0, 8);
    if (errors.length > 8) shown.push(`…and ${errors.length - 8} more problem(s).`);
    return { ok: false, errors: shown };
  }
  return {
    ok: true,
    warnings,
    chart: { version: SCHEMA_VERSION, projectName, bpm: data.bpm as number, timeSignature, offset, ...(audio ? { audio } : {}), notes: sortNotes(notes) },
  };
}

const round = (v: number) => Math.round(v * 10000) / 10000;

/** Canonical export: notes sorted by time, times rounded to 0.1 ms. */
export function serializeChart(chart: Chart): string {
  return JSON.stringify(
    {
      version: SCHEMA_VERSION,
      projectName: chart.projectName,
      bpm: chart.bpm,
      timeSignature: chart.timeSignature,
      offset: round(chart.offset),
      ...(chart.audio ? { audio: chart.audio } : {}),
      notes: sortNotes(chart.notes).map((n) => ({
        id: n.id,
        time: round(n.time),
        lane: n.lane,
        duration: round(n.duration),
        type: n.type,
        ...(n.color ? { color: n.color } : {}),
        ...(n.scale !== undefined && n.scale !== 1 ? { scale: n.scale } : {}),
      })),
    },
    null,
    2,
  );
}
