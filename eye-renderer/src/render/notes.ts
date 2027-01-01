import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { NoteType } from '@shared/chart-schema.ts';
import type { Bin } from './kit.ts';
import type { TextureKind } from './settings.ts';

function paint(bin: Bin, kind: Exclude<TextureKind, 'auto' | 'image'>, color: string) {
  const texture = bin.texture(256, 128, (g, w, h) => {
    g.fillStyle = kind === 'solid' ? color : '#ffffff';
    g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    if (kind === 'stripes') {
      for (let x = -h; x < w + h; x += 64) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 34, 0);
        g.lineTo(x + 34 + h / 2, h);
        g.lineTo(x + h / 2, h);
        g.fill();
      }
    } else if (kind === 'checker') {
      for (let x = 0; x < 8; x++) for (let y = 0; y < 4; y++) if ((x + y) % 2) g.fillRect(x * 32, y * 32, 32, 32);
    } else if (kind === 'dots') {
      for (let x = 0; x < 8; x++)
        for (let y = 0; y < 4; y++) {
          g.beginPath();
          g.arc(x * 32 + 16 + (y % 2) * 16, y * 32 + 16, 11, 0, Math.PI * 2);
          g.fill();
        }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function arrowGeometry() {
  // Points down, toward the activation line.
  const shape = new THREE.Shape();
  const points = [[0, -0.55], [0.58, 0.02], [0.25, 0.02], [0.25, 0.55], [-0.25, 0.55], [-0.25, 0.02], [-0.58, 0.02]];
  points.forEach(([x, y], i) => shape[i ? 'lineTo' : 'moveTo'](x, y));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 });
  geometry.translate(0, 0, -0.09);
  return geometry;
}

/**
 * Builds note bodies (about 1 unit wide, resting on y = 0). Geometry and
 * materials are shared between all notes of the same look.
 */
export function createNoteFactory(bin: Bin, texture: TextureKind, image: ImageBitmap | null) {
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const prototypes = new Map<string, THREE.Group>();
  let imageTexture: THREE.Texture | null = null;
  if (image) {
    imageTexture = bin.texture(image.width, image.height, (g) => g.drawImage(image, 0, 0));
  }

  const material = (color: string, kind: TextureKind) => {
    const key = `${color}:${kind}`;
    let found = materials.get(key);
    if (!found) {
      const map = kind === 'image' && imageTexture ? imageTexture : paint(bin, kind === 'auto' || kind === 'image' ? 'solid' : kind, color);
      found = bin.add(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.3, metalness: 0.05 }));
      materials.set(key, found);
    }
    return found;
  };

  const geometries = new Map<string, THREE.BufferGeometry>();
  const geometry = (key: string, make: () => THREE.BufferGeometry) => {
    let found = geometries.get(key);
    if (!found) geometries.set(key, (found = bin.add(make())));
    return found;
  };

  const build = (type: NoteType, color: string) => {
    const group = new THREE.Group();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    };
    if (type === 'candy-cane') {
      const curve = new THREE.CatmullRomCurve3(
        [[-0.25, 0.08], [-0.25, 0.55], [-0.25, 1.0], [-0.18, 1.3], [0.06, 1.44], [0.3, 1.34], [0.38, 1.05]].map(([x, y]) => new THREE.Vector3(x, y, 0)),
      );
      const stripes = material(color, texture === 'auto' ? 'stripes' : texture);
      const wrapped = bin.add(stripes.clone());
      const map = bin.add(stripes.map!.clone());
      map.repeat.set(3, 1);
      wrapped.map = wrapped.emissiveMap = map;
      add(geometry('cane', () => new THREE.TubeGeometry(curve, 48, 0.15, 14)), wrapped);
      const cap = geometry('cap', () => new THREE.SphereGeometry(0.15, 14, 10));
      const tip = material(color, 'solid');
      add(cap, tip, -0.25, 0.08);
      add(cap, tip, 0.38, 1.05);
    } else if (type === 'sphere') {
      add(geometry('sphere', () => new THREE.SphereGeometry(0.46, 32, 20)), material(color, texture), 0, 0.47);
    } else if (type === 'cube') {
      add(geometry('cube', () => new RoundedBoxGeometry(0.76, 0.76, 0.76, 3, 0.11)), material(color, texture), 0, 0.4).rotation.y = 0.5;
    } else if (type === 'cylinder') {
      add(geometry('cylinder', () => new THREE.CylinderGeometry(0.24, 0.24, 1.25, 28)), material(color, texture), 0, 0.26).rotation.z = Math.PI / 2;
    } else if (type === 'arrow') {
      add(geometry('arrow', arrowGeometry), material(color, texture), 0, 0.62);
    } else if (imageTexture && image) {
      const ratio = image.height / image.width;
      const flat = bin.basic({ map: imageTexture, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide });
      const width = ratio > 1 ? 1.25 / ratio : 1.25;
      add(geometry('custom', () => new THREE.PlaneGeometry(width, width * ratio)), flat, 0, (width * ratio) / 2);
    } else {
      // No image uploaded yet: show a clearly generic gem.
      add(geometry('gem', () => new THREE.OctahedronGeometry(0.55)), material(color, texture), 0, 0.55);
    }
    return group;
  };

  return (type: NoteType, color: string) => {
    const key = `${type}:${color}`;
    let prototype = prototypes.get(key);
    if (!prototype) prototypes.set(key, (prototype = build(type, color)));
    return prototype.clone();
  };
}
