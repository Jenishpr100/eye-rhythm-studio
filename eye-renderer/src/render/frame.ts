/** Composites the 3D highway and the eyes into one finished video frame. */
import { createEmptyChart, sortNotes, type Chart, type ChartNote, type Lane } from '@shared/chart-schema.ts';
import { buildBlinkTrack, lastAtOrBefore, sampleEye, type BlinkSegment } from '@shared/eye-timing.ts';
import { drawEye, type EyePose } from './eyes.ts';
import { mod } from './kit.ts';
import { HighwayScene, type Assets } from './scene.ts';
import { resolveLayout, type RenderSettings } from './settings.ts';

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export class FrameRenderer {
  private highway = new HighwayScene();
  private g: CanvasRenderingContext2D;
  private settings: RenderSettings | null = null;
  private chart: Chart = createEmptyChart();
  private assets: Assets = { background: null, noteImage: null, version: 0 };
  private tracks: Record<Lane, BlinkSegment[]> = { left: [], right: [] };
  private lanes: Record<Lane, ChartNote[]> = { left: [], right: [] };
  private sceneKey = '';
  private chartVersion = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d', { alpha: false })!;
  }

  configure(settings: RenderSettings, chart: Chart, assets: Assets, width: number, height: number) {
    if (chart !== this.chart) this.chartVersion += 1;
    this.settings = settings;
    this.chart = chart;
    this.assets = assets;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const notes = sortNotes(chart.notes);
    for (const lane of ['left', 'right'] as const) {
      this.lanes[lane] = notes.filter((n) => n.lane === lane);
      this.tracks[lane] = buildBlinkTrack(this.lanes[lane], settings.animation);
    }
    // The 3D scene is only rebuilt when something it shows has changed.
    const key = JSON.stringify([settings.aspect, settings.environment, settings.scene, settings.highway, settings.notes, assets.version, width, height, this.chartVersion]);
    if (key !== this.sceneKey) {
      this.highway.build(settings, chart, assets, width, height);
      this.sceneKey = key;
    }
  }

  /** Eye pose at time t (seconds on the audio timeline). Pure. */
  pose(lane: Lane, t: number): EyePose {
    const animation = this.settings!.animation;
    const sample = sampleEye(this.tracks[lane], t, animation);
    const notes = this.lanes[lane];
    const i = lastAtOrBefore(notes, t, (n) => n.time);
    const next = notes[i + 1];
    // Pupils look up at a distant note and follow it down; after a hit they ease to the next one.
    const down = 0.55;
    const target = next ? down - smooth((next.time - t) / 1.4) * 1.25 : 0;
    const since = i >= 0 ? t - Math.min(t, notes[i].time + notes[i].duration) : 10;
    const gazeY = i >= 0 ? down + (target - down) * smooth(since / 0.35) : target;
    const phase = lane === 'left' ? 0 : 1.7;
    const wanderX = Math.sin(t * 0.9 + phase) * 0.18 + Math.sin(t * 2.3 + phase * 3) * 0.06;
    const wanderY = Math.sin(t * 0.7 + phase * 2) * 0.07;
    return {
      ...sample,
      gazeX: ((lane === 'left' ? 0.08 : -0.08) + wanderX) * animation.movement,
      gazeY: (gazeY + wanderY) * animation.movement,
    };
  }

  render(audioTime: number) {
    const settings = this.settings;
    if (!settings) return;
    const t = audioTime - settings.animation.syncOffsetMs / 1000;
    const { width, height } = this.canvas;
    const g = this.g;
    this.highway.render(t);
    g.drawImage(this.highway.canvas, 0, 0, width, height);

    const layout = resolveLayout(settings);
    const unit = Math.min(width, height);
    if (settings.scene.vignette) {
      const vignette = g.createRadialGradient(width / 2, height / 2, unit * 0.45, width / 2, height / 2, Math.hypot(width, height) * 0.58);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = vignette;
      g.fillRect(0, 0, width, height);
    }
    for (const lane of ['left', 'right'] as const) {
      const side = lane === 'left' ? -1 : 1;
      const pose = this.pose(lane, t);
      const bob = Math.sin(mod(t, 1000) * 2 + side) * unit * 0.003 * settings.animation.movement;
      drawEye(g, width / 2 + side * layout.eyeX * width, layout.eyeY * height + bob, layout.eyeRadius * unit, pose, settings.eyes, lane === 'left' ? settings.eyes.leftIris : settings.eyes.rightIris);
    }
  }

  dispose() {
    this.highway.dispose();
  }
}
