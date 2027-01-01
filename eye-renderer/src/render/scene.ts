/** The 3D highway. `render(t)` draws one exact moment; it keeps no animation state of its own. */
import * as THREE from 'three';
import { sortNotes, type Chart, type ChartNote, type Lane } from '@shared/chart-schema.ts';
import { lastAtOrBefore } from '@shared/eye-timing.ts';
import { buildEnvironment, type EnvironmentBuild, type Stage } from './environment.ts';
import { Bin, mod, random } from './kit.ts';
import { createNoteFactory } from './notes.ts';
import { resolveLayout, type RenderSettings } from './settings.ts';

export interface Assets {
  background: ImageBitmap | null;
  noteImage: ImageBitmap | null;
  /** Bumped whenever an image changes. */
  version: number;
}

const ROAD = 8;
const PASS_FADE = 0.2;

interface LiveNote {
  group: THREE.Group;
  body: THREE.Group;
  glow: THREE.Sprite | null;
  trail: THREE.Mesh | null;
  ribbon: THREE.Group | null;
}

interface Receptor {
  ring: THREE.Mesh;
  pad: THREE.MeshBasicMaterial;
  burst: THREE.Mesh;
  burstMaterial: THREE.MeshBasicMaterial;
  sparks: THREE.Sprite[];
  notes: ChartNote[];
  x: number;
}

export class HighwayScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  private bin = new Bin();
  private stage!: Stage;
  private environment!: EnvironmentBuild;
  private settings!: RenderSettings;
  private chart!: Chart;
  private notes: ChartNote[] = [];
  private longest = 0;
  private live = new Map<string, LiveNote>();
  private makeBody!: ReturnType<typeof createNoteFactory>;
  private beatLines: THREE.Mesh[] = [];
  private receptors!: Record<Lane, Receptor>;
  private glowMap!: THREE.Texture;
  private trailMap!: THREE.Texture;
  private unitPlane!: THREE.PlaneGeometry;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
  }

  get canvas() {
    return this.renderer.domElement;
  }

  build(settings: RenderSettings, chart: Chart, assets: Assets, width: number, height: number) {
    this.clear();
    this.settings = settings;
    this.chart = chart;
    this.notes = sortNotes(chart.notes);
    this.longest = this.notes.reduce((m, n) => Math.max(m, n.duration), 0);
    this.renderer.setSize(width, height, false);

    const layout = resolveLayout(settings);
    const fov = settings.highway.perspective;
    const focal = height / 2 / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const distance = (focal * ROAD) / (layout.road * width);
    const eyeLevel = (((layout.hit - layout.horizon) * height) * distance) / focal;
    const far = distance * 8;
    // At speed 1 a note is on the road for 3 seconds.
    const speed = (far / 3) * settings.notes.speed;
    this.stage = { cameraDistance: distance, eyeLevel, far, roadWidth: ROAD, speed, horizon: layout.horizon, width, height };

    this.camera.fov = fov;
    this.camera.aspect = width / height;
    this.camera.near = 0.1;
    this.camera.far = far * 10;
    this.camera.position.set(0, eyeLevel, distance);
    // Lens shift places the vanishing point without tilting the camera.
    this.camera.setViewOffset(width, height, 0, (0.5 - layout.horizon) * height, width, height);
    this.camera.updateProjectionMatrix();

    this.environment = buildEnvironment(this.bin, settings, this.stage, assets.background);
    this.scene.add(this.environment.group);
    this.scene.background = this.environment.background;
    this.scene.fog = new THREE.Fog(this.environment.fog, distance + far * 0.45, distance + far * 1.6);
    this.scene.add(new THREE.HemisphereLight(0xdde8ff, 0x2a2140, 2.0));
    const sun = new THREE.DirectionalLight(0xffffff, 1.3);
    sun.position.set(4, 9, 7);
    this.scene.add(sun);

    this.glowMap = this.bin.dot(0.1);
    this.trailMap = this.bin.texture(64, 128, (g) => {
      const gradient = g.createLinearGradient(0, 128, 0, 0);
      gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gradient;
      g.beginPath();
      g.moveTo(8, 128);
      g.lineTo(56, 128);
      g.lineTo(36, 0);
      g.lineTo(28, 0);
      g.fill();
    });
    // A unit square lying flat, spanning z = -1 … 0.
    this.unitPlane = this.bin.add(new THREE.PlaneGeometry(1, 1));
    this.unitPlane.rotateX(-Math.PI / 2);
    this.unitPlane.translate(0, 0, -0.5);

    this.makeBody = createNoteFactory(this.bin, settings.notes.texture, assets.noteImage);
    this.buildRoad();
  }

  private get laneWidth() {
    return (ROAD * (1 - this.settings.highway.laneGap)) / 2;
  }

  private laneX(lane: Lane) {
    const x = (ROAD * this.settings.highway.laneGap) / 2 + this.laneWidth / 2;
    return lane === 'left' ? -x : x;
  }

  private strip(width: number, z0: number, z1: number, x: number, y: number, material: THREE.Material) {
    const mesh = new THREE.Mesh(this.unitPlane, material);
    mesh.scale.set(width, 1, z0 - z1);
    mesh.position.set(x, y, z0);
    this.scene.add(mesh);
    return mesh;
  }

  private buildRoad() {
    const { highway } = this.settings;
    const near = this.stage.cameraDistance * 0.9;
    const far = -this.stage.far * 1.3;
    const laneWidth = this.laneWidth;
    const surface = (color: string) =>
      this.bin.texture(256, 4, (g) => {
        // Brighter at the edges, like lit glass.
        const gradient = g.createLinearGradient(0, 0, 256, 0);
        gradient.addColorStop(0, `${color}ff`);
        gradient.addColorStop(0.16, `${color}a0`);
        gradient.addColorStop(0.5, `${color}78`);
        gradient.addColorStop(0.84, `${color}a0`);
        gradient.addColorStop(1, `${color}ff`);
        g.fillStyle = gradient;
        g.fillRect(0, 0, 256, 4);
      });
    for (const lane of ['left', 'right'] as const) {
      const color = lane === 'left' ? highway.leftColor : highway.rightColor;
      const x = this.laneX(lane);
      this.strip(laneWidth, near, far, x, 0, this.bin.basic({ color: 0x05070d, transparent: true, opacity: highway.opacity * 0.7, depthWrite: false }));
      this.strip(laneWidth, near, far, x, 0.004, this.bin.basic({ map: surface(color), transparent: true, opacity: highway.opacity, depthWrite: false }));
      const edge = this.bin.basic({ color });
      const core = this.bin.basic({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.65) });
      for (const side of [-1, 1]) {
        this.strip(0.13, near, far, x + (side * laneWidth) / 2, 0.012, edge);
        this.strip(0.035, near, far, x + (side * laneWidth) / 2, 0.016, core);
      }
    }

    const beatMaterial = this.bin.basic({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
    this.beatLines = highway.beatLines ? Array.from({ length: 64 }, () => this.strip(ROAD, 0.04, -0.04, 0, 0.02, beatMaterial)) : [];

    this.strip(ROAD + 0.5, 0.11, -0.11, 0, 0.03, this.bin.basic({ color: 0xffffff }));
    this.strip(ROAD + 0.5, 0.45, -0.45, 0, 0.025, this.bin.basic({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }));

    const ringShape = this.bin.add(new THREE.RingGeometry(0.72, 0.94, 48));
    const disc = this.bin.add(new THREE.CircleGeometry(0.72, 48));
    const receptor = (lane: Lane): Receptor => {
      const color = lane === 'left' ? highway.leftColor : highway.rightColor;
      const x = this.laneX(lane);
      const size = Math.min(1.5, laneWidth * 0.42);
      const flat = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, 0);
        mesh.scale.setScalar(size);
        this.scene.add(mesh);
        return mesh;
      };
      const ring = flat(ringShape, this.bin.basic({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), 0.045);
      const pad = this.bin.basic({ color, transparent: true, opacity: 0.45, depthWrite: false });
      flat(disc, pad, 0.04);
      const burstMaterial = this.bin.basic({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const burst = flat(ringShape, burstMaterial, 0.05);
      const sparks = Array.from({ length: 16 }, () => {
        const sprite = new THREE.Sprite(this.bin.add(new THREE.SpriteMaterial({ map: this.glowMap, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
        sprite.visible = false;
        this.scene.add(sprite);
        return sprite;
      });
      return { ring, pad, burst, burstMaterial, sparks, notes: this.notes.filter((n) => n.lane === lane), x };
    };
    this.receptors = { left: receptor('left'), right: receptor('right') };
  }

  private colorOf(n: ChartNote) {
    const s = this.settings.notes;
    return (s.chartColors && n.color) || (n.lane === 'left' ? s.leftColor : s.rightColor);
  }

  private createNote(n: ChartNote): LiveNote {
    const s = this.settings.notes;
    const color = this.colorOf(n);
    const group = new THREE.Group();
    const body = this.makeBody(s.style === 'chart' ? n.type : s.style, color);
    group.add(body);
    let glow: THREE.Sprite | null = null;
    if (s.glow > 0) {
      glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: s.glow }));
      glow.position.set(0, 0.6, -0.25);
      group.add(glow);
    }
    let trail: THREE.Mesh | null = null;
    if (s.trail > 0) {
      trail = new THREE.Mesh(this.unitPlane, new THREE.MeshBasicMaterial({ map: this.trailMap, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
      trail.position.y = 0.035;
      group.add(trail);
    }
    let ribbon: THREE.Group | null = null;
    if (n.duration > 0) {
      ribbon = new THREE.Group();
      const fill = new THREE.Mesh(this.unitPlane, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false }));
      const core = new THREE.Mesh(this.unitPlane, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
      core.scale.x = 0.2;
      core.position.y = 0.004;
      ribbon.add(fill, core);
      this.scene.add(ribbon);
    }
    this.scene.add(group);
    return { group, body, glow, trail, ribbon };
  }

  private removeNote(live: LiveNote) {
    this.scene.remove(live.group);
    (live.glow?.material as THREE.Material | undefined)?.dispose();
    (live.trail?.material as THREE.Material | undefined)?.dispose();
    if (live.ribbon) {
      this.scene.remove(live.ribbon);
      live.ribbon.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
    }
  }

  private updateNotes(t: number) {
    const { speed, far, cameraDistance } = this.stage;
    const s = this.settings.notes;
    const horizonTime = (far * 1.1) / speed;
    const seen = new Set<string>();
    let i = lastAtOrBefore(this.notes, t - this.longest - PASS_FADE - 0.01, (n) => n.time) + 1;
    for (; i < this.notes.length && this.notes[i].time - t <= horizonTime; i++) {
      const n = this.notes[i];
      const end = n.time + n.duration;
      if (t > end + PASS_FADE) continue;
      seen.add(n.id);
      let live = this.live.get(n.id);
      if (!live) this.live.set(n.id, (live = this.createNote(n)));

      // Head position: exactly on the line (z = 0) from n.time until the note ends.
      const z = t < n.time ? -(n.time - t) * speed : t <= end ? 0 : Math.min((t - end) * speed, cameraDistance * 0.3);
      const fade = t <= end ? 1 : 1 - (t - end) / PASS_FADE;
      const appear = THREE.MathUtils.clamp((far * 1.1 + z) / (far * 0.25), 0, 1);
      const held = n.duration > 0 && t >= n.time && t <= end;
      const pulse = held ? 1 + 0.08 * Math.sin((t - n.time) * 28) : 1;
      const size = this.laneWidth * 0.46 * s.size * (n.scale ?? 1);
      live.group.position.set(this.laneX(n.lane), 0, z);
      live.body.scale.setScalar(size * fade * appear * pulse);
      live.body.rotation.y = s.spin ? (t - n.time) * 3 : 0;
      if (live.glow) live.glow.scale.setScalar(size * 2.8 * fade * appear * pulse);
      if (live.trail) {
        const length = Math.min(s.trail * speed * 0.3, far * 0.5);
        live.trail.visible = n.duration === 0 && t <= end;
        live.trail.scale.set(size * 0.9, 1, length * appear);
      }
      if (live.ribbon) {
        const head = Math.min(0, -(n.time - t) * speed);
        const tail = Math.max(-far * 1.2, Math.min(0, -(end - t) * speed));
        live.ribbon.visible = head - tail > 0.01;
        live.ribbon.position.set(this.laneX(n.lane), 0.032, head);
        live.ribbon.scale.set(this.laneWidth * 0.34 * s.size, 1, head - tail);
      }
    }
    for (const [id, live] of this.live) {
      if (!seen.has(id)) {
        this.removeNote(live);
        this.live.delete(id);
      }
    }
  }

  private updateHits(t: number, receptor: Receptor) {
    const index = lastAtOrBefore(receptor.notes, t + 1e-9, (n) => n.time);
    let burst = 1;
    let held = false;
    let age = 10;
    if (index >= 0 && this.settings.notes.hitEffects) {
      const n = receptor.notes[index];
      age = Math.max(0, t - n.time);
      burst = Math.min(1, age / 0.32);
      held = n.duration > 0 && t <= n.time + n.duration;
    }
    const size = Math.min(1.5, this.laneWidth * 0.42);
    receptor.burst.scale.setScalar(size * (1 + burst * 1.3));
    receptor.burstMaterial.opacity = (1 - burst) * 0.95;
    const flash = Math.max(held ? 0.75 : 0, 1 - age / 0.2);
    receptor.pad.opacity = 0.4 + 0.55 * Math.max(0, flash);
    receptor.ring.scale.setScalar(size * (1 + 0.08 * Math.max(0, flash)));
    const r = random(index + 2 + (receptor.x > 0 ? 100000 : 0));
    receptor.sparks.forEach((spark, k) => {
      const angle = r() * Math.PI * 2;
      const reach = 0.8 + r() * 1.6;
      const size = 0.2 + r() * 0.35;
      // While a sustain is held, sparks keep looping.
      const life = held ? mod(age + k / receptor.sparks.length * 0.4, 0.4) / 0.4 : age / 0.45;
      spark.visible = life < 1;
      if (!spark.visible) return;
      spark.position.set(receptor.x + Math.cos(angle) * reach * life * 1.3, 0.2 + reach * life * (1 - life) * 3.2, Math.sin(angle) * reach * life * 0.6);
      spark.scale.setScalar(size * (1 - life * 0.6));
      spark.material.opacity = 1 - life;
    });
  }

  private updateBeats(t: number) {
    if (!this.beatLines.length) return;
    const beat = (60 / this.chart.bpm) * (4 / this.chart.timeSignature.denominator);
    const first = Math.ceil((t - this.chart.offset - this.stage.cameraDistance / this.stage.speed / 2) / beat);
    this.beatLines.forEach((line, k) => {
      const z = -(this.chart.offset + (first + k) * beat - t) * this.stage.speed;
      line.visible = z > -this.stage.far * 1.2 && z < this.stage.cameraDistance * 0.5;
      line.position.z = z + 0.04;
    });
  }

  render(t: number) {
    this.environment.update(t);
    this.updateBeats(t);
    this.updateNotes(t);
    this.updateHits(t, this.receptors.left);
    this.updateHits(t, this.receptors.right);
    this.renderer.render(this.scene, this.camera);
  }

  private clear() {
    this.live.forEach((l) => this.removeNote(l));
    this.live.clear();
    this.scene.clear();
    this.scene.background = null;
    this.bin.dispose();
    this.beatLines = [];
  }

  dispose() {
    this.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
