/**
 * Web Audio transport. The AudioContext clock is the single source of truth for
 * the playback position; nothing here relies on setTimeout/setInterval.
 */
export class AudioTransport {
  buffer: AudioBuffer | null = null;
  playing = false;
  rate = 1;
  volume = 0.8;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private anchorContextTime = 0;
  private anchorPosition = 0;
  private minDuration = 0;
  private listeners = new Set<() => void>();

  context(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      // iPhone otherwise mutes Web Audio when the ringer switch is off.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.volume;
      this.gain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private emit() {
    this.listeners.forEach((l) => l());
  }

  get duration() {
    return Math.max(this.buffer?.duration ?? 0, this.minDuration);
  }

  /** Lets the timeline run past (or without) the audio, e.g. to the last note. */
  setMinDuration(seconds: number) {
    this.minDuration = seconds;
  }

  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    try {
      return await this.context().decodeAudioData(data);
    } catch {
      throw new Error('This browser could not decode that audio file. Try an MP3 or WAV.');
    }
  }

  setBuffer(buffer: AudioBuffer | null) {
    this.pause();
    this.buffer = buffer;
    this.anchorPosition = 0;
    this.emit();
  }

  position(): number {
    if (!this.playing || !this.ctx) return this.anchorPosition;
    const elapsed = Math.max(0, this.ctx.currentTime - this.anchorContextTime) * this.rate;
    return Math.min(this.anchorPosition + elapsed, this.duration);
  }

  /** Position currently audible at the speakers (compensates output latency). Use this for drawing. */
  heardPosition(): number {
    if (!this.playing || !this.ctx) return this.anchorPosition;
    const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    return Math.max(this.anchorPosition, this.position() - latency * this.rate);
  }

  /** AudioContext time at which a song position will be scheduled. */
  contextTimeFor(position: number): number {
    return this.anchorContextTime + (position - this.anchorPosition) / this.rate;
  }

  private stopSource() {
    if (!this.source) return;
    try {
      this.source.stop();
    } catch {
      /* already stopped */
    }
    this.source.disconnect();
    this.source = null;
  }

  private startAt(position: number) {
    const ctx = this.context();
    this.stopSource();
    const when = ctx.currentTime + 0.03;
    this.anchorContextTime = when;
    this.anchorPosition = position;
    if (this.buffer && position < this.buffer.duration) {
      this.source = ctx.createBufferSource();
      this.source.buffer = this.buffer;
      this.source.playbackRate.value = this.rate;
      this.source.connect(this.gain!);
      this.source.start(when, position);
    }
  }

  async play() {
    if (this.playing || this.duration <= 0) return;
    await this.context().resume();
    if (this.playing) return;
    this.startAt(this.anchorPosition >= this.duration - 0.005 ? 0 : this.anchorPosition);
    this.playing = true;
    this.emit();
  }

  pause() {
    if (!this.playing) return;
    const at = this.heardPosition();
    this.stopSource();
    this.playing = false;
    this.anchorPosition = at;
    this.emit();
  }

  toggle() {
    if (this.playing) this.pause();
    else void this.play();
  }

  stop() {
    this.pause();
    this.anchorPosition = 0;
    this.emit();
  }

  seek(position: number) {
    const clamped = Math.min(Math.max(0, position), this.duration);
    if (this.playing) this.startAt(clamped);
    else this.anchorPosition = clamped;
    this.emit();
  }

  async restart() {
    this.seek(0);
    await this.play();
  }

  setRate(rate: number) {
    const at = this.position();
    this.rate = rate;
    if (this.playing) this.startAt(at);
    this.emit();
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.gain) this.gain.gain.value = volume;
    this.emit();
  }

  /** Call once per animation frame: stops at the end and returns the position to draw. */
  tick(): number {
    if (this.playing && this.position() >= this.duration) {
      this.stopSource();
      this.playing = false;
      this.anchorPosition = this.duration;
      this.emit();
    }
    return this.heardPosition();
  }

  /** Short synthetic click, used for the metronome and hit sounds. */
  click(when: number, frequency: number, level = 0.35) {
    const ctx = this.context();
    if (when < ctx.currentTime) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.value = frequency;
    env.gain.setValueAtTime(level * this.volume, when);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(env).connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.06);
  }

  dispose() {
    this.stopSource();
    this.playing = false;
    void this.ctx?.close();
    this.ctx = null;
    this.gain = null;
  }
}
