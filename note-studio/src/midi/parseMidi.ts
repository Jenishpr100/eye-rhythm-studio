/** Minimal Standard MIDI File reader: note on/off, tempo, time signature, track names. */
export interface MidiNote {
  time: number;
  duration: number;
  pitch: number;
  velocity: number;
  channel: number;
  track: number;
}

export interface MidiFile {
  notes: MidiNote[];
  tracks: { index: number; name: string; noteCount: number }[];
  bpm: number;
  tempoChanges: number;
  timeSignature: { numerator: number; denominator: number };
}

export function parseMidi(data: ArrayBuffer): MidiFile {
  const bytes = new Uint8Array(data);
  let pos = 0;
  const fail = (why: string): never => {
    throw new Error(`This MIDI file could not be read: ${why}.`);
  };
  const u8 = () => (pos < bytes.length ? bytes[pos++] : fail('it ends unexpectedly'));
  const u16 = () => (u8() << 8) | u8();
  const u32 = () => u16() * 65536 + u16();
  const tag = () => String.fromCharCode(u8(), u8(), u8(), u8());
  const varLen = () => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = u8();
      value = value * 128 + (b & 0x7f);
      if (!(b & 0x80)) return value;
    }
    return fail('a length field is corrupt');
  };

  if (bytes.length < 14 || tag() !== 'MThd') fail('it is not a Standard MIDI File');
  const headerLength = u32();
  u16(); // format
  const trackCount = u16();
  const division = u16();
  pos = 8 + headerLength;
  if (division === 0) fail('its time division is zero');

  interface Raw { tick: number; endTick: number; pitch: number; velocity: number; channel: number; track: number }
  const raw: Raw[] = [];
  const tempos: { tick: number; usPerQuarter: number }[] = [];
  const names: string[] = [];
  let timeSignature = { numerator: 4, denominator: 4 };
  let sawSignature = false;
  let track = 0;

  while (pos + 8 <= bytes.length && track < trackCount) {
    const id = tag();
    const length = u32();
    const end = Math.min(bytes.length, pos + length);
    if (id !== 'MTrk') {
      pos = end;
      continue;
    }
    let tick = 0;
    let status = 0;
    const open = new Map<number, Raw[]>();
    while (pos < end) {
      tick += varLen();
      let first = u8();
      if (first === 0xff) {
        const type = u8();
        const size = varLen();
        const body = bytes.subarray(pos, pos + size);
        pos += size;
        if (type === 0x51 && size === 3) tempos.push({ tick, usPerQuarter: (body[0] << 16) | (body[1] << 8) | body[2] });
        if (type === 0x58 && size >= 2 && !sawSignature) {
          timeSignature = { numerator: body[0], denominator: 2 ** body[1] };
          sawSignature = true;
        }
        if (type === 0x03 && !names[track]) names[track] = new TextDecoder().decode(body).trim();
        if (type === 0x2f) break;
        continue;
      }
      if (first === 0xf0 || first === 0xf7) {
        pos += varLen();
        continue;
      }
      if (first & 0x80) {
        status = first;
        first = u8();
      } else if (!status) {
        fail('an event has no status byte');
      }
      const kind = status & 0xf0;
      const channel = status & 0x0f;
      if (kind === 0xc0 || kind === 0xd0) continue;
      const second = u8();
      if (kind !== 0x90 && kind !== 0x80) continue;
      const key = channel * 128 + first;
      if (kind === 0x90 && second > 0) {
        const note = { tick, endTick: -1, pitch: first, velocity: second, channel, track };
        raw.push(note);
        const stack = open.get(key);
        if (stack) stack.push(note);
        else open.set(key, [note]);
      } else {
        const note = open.get(key)?.shift();
        if (note) note.endTick = tick;
      }
    }
    open.forEach((stack) => stack.forEach((n) => (n.endTick = tick)));
    pos = end;
    track += 1;
  }

  tempos.sort((a, b) => a.tick - b.tick);
  let toSeconds: (tick: number) => number;
  if (division & 0x8000) {
    // SMPTE timing: frames per second and ticks per frame.
    const fps = 256 - (division >> 8);
    const perSecond = (fps === 29 ? 29.97 : fps) * (division & 0xff);
    toSeconds = (tick) => tick / perSecond;
  } else {
    const map = [{ tick: 0, seconds: 0, usPerQuarter: 500000 }];
    for (const t of tempos) {
      const last = map[map.length - 1];
      map.push({ tick: t.tick, seconds: last.seconds + ((t.tick - last.tick) * last.usPerQuarter) / division / 1e6, usPerQuarter: t.usPerQuarter });
    }
    toSeconds = (tick) => {
      let i = map.length - 1;
      while (map[i].tick > tick) i--;
      return map[i].seconds + ((tick - map[i].tick) * map[i].usPerQuarter) / division / 1e6;
    };
  }

  const notes = raw
    .map((n) => ({ time: toSeconds(n.tick), duration: toSeconds(Math.max(n.endTick, n.tick)) - toSeconds(n.tick), pitch: n.pitch, velocity: n.velocity, channel: n.channel, track: n.track }))
    .sort((a, b) => a.time - b.time);
  if (!notes.length) fail('it contains no notes');

  return {
    notes,
    tracks: Array.from({ length: track }, (_, index) => ({ index, name: names[index] || `Track ${index + 1}`, noteCount: notes.filter((n) => n.track === index).length })),
    bpm: tempos.length ? Math.round((60e6 / tempos[0].usPerQuarter) * 1000) / 1000 : 120,
    tempoChanges: new Set(tempos.map((t) => t.usPerQuarter)).size,
    timeSignature,
  };
}
