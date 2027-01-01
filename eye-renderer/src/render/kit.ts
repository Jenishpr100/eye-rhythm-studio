import * as THREE from 'three';

/** Seeded random numbers: scenery is identical in preview and export. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Tracks GPU resources so a whole scene can be released at once. */
export class Bin {
  private items = new Set<{ dispose(): void }>();
  add<T extends { dispose(): void }>(item: T): T {
    this.items.add(item);
    return item;
  }
  dispose() {
    this.items.forEach((i) => i.dispose());
    this.items.clear();
  }
  texture(width: number, height: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d')!, width, height);
    const texture = this.add(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  basic(params: THREE.MeshBasicMaterialParameters) {
    return this.add(new THREE.MeshBasicMaterial(params));
  }
  lambert(params: THREE.MeshLambertMaterialParameters) {
    return this.add(new THREE.MeshLambertMaterial(params));
  }
  /** Soft round dot, used for glows, snow and sparks. */
  dot(core = 0.15) {
    return this.texture(128, 128, (g) => {
      const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(core, 'rgba(255,255,255,0.85)');
      gradient.addColorStop(0.5, 'rgba(255,255,255,0.22)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 128, 128);
    });
  }
}
