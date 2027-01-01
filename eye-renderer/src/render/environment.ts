import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Bin, mod, random } from './kit.ts';
import type { RenderSettings } from './settings.ts';

export interface Stage {
  /** World distance from the camera plane to the activation line, etc. */
  cameraDistance: number;
  far: number;
  roadWidth: number;
  /** Camera height above the road. */
  eyeLevel: number;
  /** World units per second along the road. */
  speed: number;
  horizon: number;
  width: number;
  height: number;
}

export interface EnvironmentBuild {
  group: THREE.Group;
  background: THREE.Texture;
  fog: number;
  update: (t: number) => void;
}

interface Palette {
  sky: [string, string, string];
  below: string;
  fog: number;
}

const PALETTES: Record<RenderSettings['environment'], Palette> = {
  christmas: { sky: ['#030718', '#0d1d4a', '#33558c'], below: '#33558c', fog: 0x33558c },
  futuristic: { sky: ['#010208', '#060c1d', '#123056'], below: '#05080f', fog: 0x0a1a30 },
  neon: { sky: ['#0d0226', '#3b0a63', '#b5237f'], below: '#12031f', fog: 0x3a0a4a },
  black: { sky: ['#000000', '#000000', '#000000'], below: '#000000', fog: 0x000000 },
  custom: { sky: ['#05070c', '#0b0f1a', '#161d2e'], below: '#161d2e', fog: 0x05070c },
};

function sky(bin: Bin, settings: RenderSettings, stage: Stage, image: ImageBitmap | null) {
  const scale = Math.min(1, 1920 / Math.max(stage.width, stage.height));
  const w = Math.max(2, Math.round(stage.width * scale));
  const h = Math.max(2, Math.round(stage.height * scale));
  const env = settings.environment;
  const palette = PALETTES[env];
  return bin.texture(w, h, (g) => {
    const horizon = stage.horizon * h;
    if (env === 'custom' && image) {
      const cover = Math.max(w / image.width, h / image.height);
      g.drawImage(image, (w - image.width * cover) / 2, (h - image.height * cover) / 2, image.width * cover, image.height * cover);
      g.fillStyle = `rgba(0,0,0,${settings.scene.dim})`;
      g.fillRect(0, 0, w, h);
      return;
    }
    const gradient = g.createLinearGradient(0, 0, 0, horizon);
    gradient.addColorStop(0, palette.sky[0]);
    gradient.addColorStop(0.6, palette.sky[1]);
    gradient.addColorStop(1, palette.sky[2]);
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, horizon);
    g.fillStyle = palette.below;
    g.fillRect(0, horizon, w, h - horizon);

    const unit = Math.min(w, h) / 1080;
    if (settings.scene.stars && env !== 'black') {
      const r = random(11);
      for (let i = 0; i < 320; i++) {
        const x = r() * w;
        const y = r() * horizon * 0.95;
        g.globalAlpha = 0.25 + r() * 0.75;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(x, y, (0.6 + r() * r() * 2.4) * unit, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    if (env === 'christmas') {
      const x = w * 0.79;
      const y = horizon * 0.34;
      const radius = 52 * unit;
      const halo = g.createRadialGradient(x, y, radius * 0.8, x, y, radius * 4);
      halo.addColorStop(0, 'rgba(200,220,255,0.45)');
      halo.addColorStop(1, 'rgba(200,220,255,0)');
      g.fillStyle = halo;
      g.fillRect(x - radius * 4, y - radius * 4, radius * 8, radius * 8);
      g.fillStyle = '#f4f7ff';
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(160,180,215,0.45)';
      for (const [dx, dy, s] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.3], [-0.1, 0.45, 0.14]]) {
        g.beginPath();
        g.arc(x + dx * radius, y + dy * radius, s * radius, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (env === 'neon') {
      // Striped synthwave sun sitting on the horizon.
      const radius = Math.min(w, horizon) * 0.34;
      g.save();
      g.beginPath();
      g.rect(0, 0, w, horizon);
      g.clip();
      const sun = g.createLinearGradient(0, horizon - radius * 1.5, 0, horizon);
      sun.addColorStop(0, '#ffe66d');
      sun.addColorStop(1, '#ff2e88');
      g.fillStyle = sun;
      g.beginPath();
      g.arc(w / 2, horizon - radius * 0.35, radius, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = palette.sky[2];
      for (let i = 0; i < 6; i++) g.fillRect(0, horizon - radius * 0.62 + i * radius * 0.11, w, (i + 1) * radius * 0.011);
      g.restore();
    }
  });
}

/** A decorated evergreen, about 4.4 units tall, standing on y = 0. Parts are merged to keep drawing fast. */
function makeTree(bin: Bin, seed: number, dot: THREE.Texture) {
  const r = random(seed);
  const lit: THREE.BufferGeometry[] = [];
  const glowing: THREE.BufferGeometry[] = [];
  /** Bake position and colour into a piece so many pieces can share one draw call. */
  const piece = (list: THREE.BufferGeometry[], source: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number) => {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    geometry.translate(x, y, z);
    const c = new THREE.Color(color);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    list.push(geometry);
  };
  const green = new THREE.Color().setHSL(0.39 + r() * 0.03, 0.55, 0.2 + r() * 0.05);
  piece(lit, new THREE.CylinderGeometry(0.16, 0.22, 0.7, 8), 0x4a2f1d, 0, 0.35, 0);
  const ornaments = [0xff3048, 0xffc933, 0x3aa8ff, 0xff7ad0];
  const tiers = [
    { y: 1.25, radius: 1.35, height: 1.5 },
    { y: 2.05, radius: 1.1, height: 1.35 },
    { y: 2.8, radius: 0.85, height: 1.2 },
    { y: 3.45, radius: 0.6, height: 1.0 },
  ];
  for (const tier of tiers) {
    piece(lit, new THREE.ConeGeometry(tier.radius, tier.height, 11), green, 0, tier.y, 0);
    piece(lit, new THREE.ConeGeometry(tier.radius * 0.5, tier.height * 0.48, 11), 0xf4faff, 0, tier.y + tier.height * 0.27, 0);
    for (let i = 0; i < 6; i++) {
      // Ornaments sit on the cone surface, mostly on the side facing the viewer.
      const angle = -0.2 + r() * (Math.PI + 0.4);
      const along = 0.08 + r() * 0.35;
      const radius = tier.radius * (1 - along) * 1.02;
      piece(glowing, new THREE.SphereGeometry(0.085, 8, 6), ornaments[Math.floor(r() * ornaments.length)], Math.cos(angle) * radius, tier.y - tier.height / 2 + along * tier.height, Math.sin(angle) * radius);
    }
  }
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const radius = i % 2 ? 0.13 : 0.3;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  piece(glowing, new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false }), 0xffdd55, 0, 4.15, 0);

  const tree = new THREE.Group();
  const merge = (list: THREE.BufferGeometry[], material: THREE.Material) => {
    tree.add(new THREE.Mesh(bin.add(mergeGeometries(list)), material));
    list.forEach((g) => g.dispose());
  };
  merge(lit, bin.lambert({ vertexColors: true, flatShading: true, emissive: 0x08101f }));
  merge(glowing, bin.basic({ vertexColors: true }));

  const points = (positions: number[], color: number, size: number, opacity: number) => {
    const geometry = bin.add(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    tree.add(new THREE.Points(geometry, bin.add(new THREE.PointsMaterial({ map: dot, color, size, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))));
  };
  const lights: number[] = [];
  for (let i = 0; i < 46; i++) {
    const k = i / 46;
    const radius = 1.3 * (1 - k) + 0.12;
    const angle = k * Math.PI * 9;
    lights.push(Math.cos(angle) * radius, 0.75 + k * 3.0, Math.sin(angle) * radius);
  }
  points(lights, 0xffe39a, 0.24, 1);
  points([0, 4.15, 0.1], 0xffd766, 1.3, 0.8);
  return tree;
}

/** Objects placed along the road that glide toward the camera and wrap around. */
function scroller(stage: Stage, moving: boolean) {
  const items: { object: THREE.Object3D; z: number }[] = [];
  const length = stage.far * 1.25 + stage.cameraDistance;
  return {
    add(object: THREE.Object3D, z: number) {
      items.push({ object, z });
    },
    length,
    update(t: number) {
      const travel = moving ? t * stage.speed : 0;
      for (const item of items) item.object.position.z = mod(item.z + travel, length) - stage.far * 1.25;
    },
  };
}

function floorGrid(bin: Bin, stage: Stage, color: number, opacity: number) {
  const material = bin.basic({ color, transparent: true, opacity, depthWrite: false });
  const group = new THREE.Group();
  const length = stage.far * 1.6;
  const lengthwise = bin.add(new THREE.PlaneGeometry(0.05, length));
  for (let x = stage.roadWidth / 2 + 1.2; x < 60; x += 2.4) {
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(lengthwise, material);
      line.rotation.x = -Math.PI / 2;
      line.position.set(side * x, -0.02, -length / 2 + stage.cameraDistance);
      group.add(line);
    }
  }
  return { group, material };
}

export function buildEnvironment(bin: Bin, settings: RenderSettings, stage: Stage, image: ImageBitmap | null): EnvironmentBuild {
  const env = settings.environment;
  const group = new THREE.Group();
  const updates: ((t: number) => void)[] = [];
  const dot = bin.dot();
  const r = random(5);
  const motion = scroller(stage, settings.scene.motion);
  updates.push(motion.update);
  const edge = stage.roadWidth / 2;
  const ground = (color: number, emissive: number, map?: THREE.Texture) => {
    const mesh = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(600, stage.far * 8)), bin.lambert({ color, emissive, map }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, -0.06, -stage.far * 3.2);
    group.add(mesh);
  };

  if (env === 'christmas') {
    const snowMap = bin.texture(256, 256, (g) => {
      g.fillStyle = '#e8f1ff';
      g.fillRect(0, 0, 256, 256);
      const n = random(3);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = n() > 0.5 ? 'rgba(255,255,255,0.7)' : 'rgba(150,175,220,0.28)';
        g.fillRect(n() * 256, n() * 256, 1 + n() * 2, 1 + n() * 2);
      }
    });
    snowMap.wrapS = snowMap.wrapT = THREE.RepeatWrapping;
    snowMap.repeat.set(120, (stage.far * 8) / 5);
    ground(0xb9cdee, 0x1c2b4d, snowMap);
    if (settings.scene.motion) updates.push((t) => (snowMap.offset.y = mod((t * stage.speed) / 5, 1)));

    const prototypes = [21, 34, 55, 89].map((seed) => makeTree(bin, seed, dot));
    const rows = 20;
    for (const side of [-1, 1]) {
      for (let i = 0; i < rows; i++) {
        const spacing = motion.length / rows;
        for (const [offset, spread, jitter] of [[1.9, 1.4, 0], [6.5, 9, 0.5]]) {
          const tree = prototypes[Math.floor(r() * prototypes.length)].clone();
          tree.scale.setScalar(0.75 + r() * 0.65);
          tree.position.x = side * (edge + offset + r() * spread);
          group.add(tree);
          motion.add(tree, (i + jitter + r() * 0.3) * spacing);
        }
      }
    }
    const drift = bin.add(new THREE.SphereGeometry(1, 16, 8));
    const driftMaterial = bin.lambert({ color: 0xdfeaff, emissive: 0x1d2c50 });
    for (let i = 0; i < 46; i++) {
      const bank = new THREE.Mesh(drift, driftMaterial);
      bank.scale.set(0.5 + r() * 1.1, 0.14 + r() * 0.2, 0.6 + r() * 1.4);
      bank.position.set((i % 2 ? 1 : -1) * (edge + 0.9 + r() * 2.5), -0.05, 0);
      group.add(bank);
      motion.add(bank, r() * motion.length);
    }
    // Distant forest silhouette that hides the horizon seam.
    const cones: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 170; i++) {
      const x = (r() - 0.5) * stage.far * 2.4;
      const height = stage.far * (0.02 + r() * 0.045) * (0.45 + Math.min(1, Math.abs(x) / (stage.far * 0.25)));
      const cone = new THREE.ConeGeometry(height * 0.3, height, 7);
      cone.translate(x, height / 2 - 0.5, -stage.far * (1.35 + r() * 0.15));
      cones.push(cone);
    }
    group.add(new THREE.Mesh(bin.add(mergeGeometries(cones)), bin.basic({ color: 0x14284d, fog: false })));
    cones.forEach((c) => c.dispose());
  } else if (env === 'futuristic') {
    ground(0x070b14, 0x02040a);
    const grid = floorGrid(bin, stage, 0x2d8cff, 0.35);
    group.add(grid.group);
    const cross = bin.add(new THREE.PlaneGeometry(120, 0.06));
    for (let i = 0; i < 40; i++) {
      const line = new THREE.Mesh(cross, grid.material);
      line.rotation.x = -Math.PI / 2;
      line.position.y = -0.03;
      group.add(line);
      motion.add(line, (i / 40) * motion.length);
    }
    const box = bin.add(new THREE.BoxGeometry(1, 1, 1));
    const body = bin.lambert({ color: 0x0d1424, emissive: 0x060b16 });
    const strips = [0x19e3ff, 0x6d5bff].map((c) => bin.basic({ color: c }));
    for (let i = 0; i < 70; i++) {
      const tower = new THREE.Group();
      const side = i % 2 ? 1 : -1;
      const height = 2 + r() * r() * 14;
      const width = 0.8 + r() * 1.8;
      const block = new THREE.Mesh(box, body);
      block.scale.set(width, height, width);
      block.position.y = height / 2;
      tower.add(block);
      for (const dx of [-0.5, 0.5]) {
        const strip = new THREE.Mesh(box, strips[i % 3 ? 0 : 1]);
        strip.scale.set(0.05, height, 0.05);
        strip.position.set(dx * width, height / 2, width / 2);
        tower.add(strip);
      }
      tower.position.x = side * (edge + 3 + r() * 14);
      group.add(tower);
      motion.add(tower, r() * motion.length);
    }
  } else if (env === 'neon') {
    ground(0x0a0214, 0x0c0218);
    const grid = floorGrid(bin, stage, 0xff2fb3, 0.6);
    group.add(grid.group);
    const cross = bin.add(new THREE.PlaneGeometry(120, 0.08));
    for (let i = 0; i < 46; i++) {
      const line = new THREE.Mesh(cross, grid.material);
      line.rotation.x = -Math.PI / 2;
      line.position.y = -0.03;
      group.add(line);
      motion.add(line, (i / 46) * motion.length);
    }
    // Arches must clear the camera, or they would sweep across the picture.
    const arch = bin.add(new THREE.TorusGeometry(Math.max(edge + 3, stage.eyeLevel + 3.5), 0.06, 8, 90, Math.PI));
    const tubes = [0x1ee6ff, 0xff2fd0].map((c) => bin.basic({ color: c }));
    for (let i = 0; i < 9; i++) {
      const ring = new THREE.Mesh(arch, tubes[i % 2]);
      group.add(ring);
      motion.add(ring, (i / 9) * motion.length);
    }
  }

  if (settings.scene.snow > 0 && env !== 'black') {
    const count = Math.round(settings.scene.snow * 1800);
    const seeds = new Float32Array(count * 4);
    const s = random(99);
    for (let i = 0; i < count * 4; i++) seeds[i] = s();
    const positions = new Float32Array(count * 3);
    const geometry = bin.add(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const flakes = new THREE.Points(geometry, bin.add(new THREE.PointsMaterial({ map: dot, size: 0.28, transparent: true, depthWrite: false, opacity: 0.9, fog: false })));
    flakes.frustumCulled = false;
    group.add(flakes);
    const depth = stage.cameraDistance + 40;
    updates.push((t) => {
      for (let i = 0; i < count; i++) {
        const [a, b, c, d] = [seeds[i * 4], seeds[i * 4 + 1], seeds[i * 4 + 2], seeds[i * 4 + 3]];
        positions[i * 3] = (a - 0.5) * 46 + Math.sin(t * (0.6 + d) + d * 20) * 0.45;
        positions[i * 3 + 1] = mod(b * 18 - t * (0.9 + d * 1.2), 18);
        // Keep flakes out of the camera lens.
        positions[i * 3 + 2] = stage.cameraDistance - 3 - c * depth;
      }
      geometry.attributes.position.needsUpdate = true;
    });
  }

  return { group, background: sky(bin, settings, stage, image), fog: PALETTES[env].fog, update: (t) => updates.forEach((u) => u(t)) };
}
