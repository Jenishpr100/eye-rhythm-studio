/** Cartoon eyes with real moving eyelids, drawn with Canvas 2D paths. */
import type { RenderSettings } from './settings.ts';

export interface EyePose {
  /** 0 open … 1 closed (slightly negative = bounce wider). */
  closed: number;
  anticipation: number;
  /** Gaze direction, roughly -1 … 1. */
  gazeX: number;
  gazeY: number;
}

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const to = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A lid edge: quadratic from (-w, end) to (w, end) passing through (0, mid). */
function lidCurve(w: number, end: number, mid: number) {
  const control = 2 * mid - end;
  return {
    control,
    point: (u: number) => ({ x: -w + 2 * w * u, y: (1 - u) * (1 - u) * end + 2 * u * (1 - u) * control + u * u * end }),
  };
}

export function drawEye(g: CanvasRenderingContext2D, cx: number, cy: number, radius: number, pose: EyePose, s: RenderSettings['eyes'], iris: string) {
  const closed = pose.closed;
  const rx = radius * (1 + 0.02 * Math.max(0, closed));
  const ry = radius * s.height * (1 + 0.075 * pose.anticipation - 0.035 * Math.max(0, closed));
  const line = radius * 0.062 * s.outlineWidth;
  g.save();
  g.translate(cx, cy);

  const shadow = g.createRadialGradient(0, ry * 0.18, rx * 0.6, 0, ry * 0.18, rx * 1.4);
  shadow.addColorStop(0, 'rgba(0,0,0,0.5)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = shadow;
  g.fillRect(-rx * 1.5, -ry * 1.3, rx * 3, ry * 2.9);

  const oval = () => {
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  };

  g.save();
  oval();
  g.clip();

  // Eyeball
  const white = g.createRadialGradient(-rx * 0.2, -ry * 0.25, rx * 0.2, 0, 0, rx * 1.15);
  white.addColorStop(0, s.sclera);
  white.addColorStop(0.65, s.sclera);
  white.addColorStop(1, shade(s.sclera, -0.24));
  g.fillStyle = white;
  g.fillRect(-rx, -ry, rx * 2, ry * 2);

  const ir = rx * s.iris * (1 - 0.04 * pose.anticipation);
  const ix = pose.gazeX * (rx - ir) * 0.45;
  const iy = ry * 0.08 + pose.gazeY * (ry - ir) * 0.5;
  const colour = g.createRadialGradient(ix, iy + ir * 0.45, ir * 0.1, ix, iy, ir);
  colour.addColorStop(0, shade(iris, 0.45));
  colour.addColorStop(0.6, iris);
  colour.addColorStop(1, shade(iris, -0.55));
  g.fillStyle = colour;
  g.beginPath();
  g.arc(ix, iy, ir, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = s.pupilColor;
  g.beginPath();
  g.arc(ix, iy, ir * s.pupil, 0, Math.PI * 2);
  g.fill();
  if (s.highlights) {
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.ellipse(ix - ir * 0.36, iy - ir * 0.36, ir * 0.24, ir * 0.3, 0.6, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(ix + ir * 0.36, iy + ir * 0.34, ir * 0.11, 0, Math.PI * 2);
    g.fill();
  }

  // Lids. Endpoints/midpoints are interpolated between open and shut poses.
  const w = rx * 1.12;
  const shutEnd = ry * 0.1;
  const shutMid = ry * 0.46;
  const upperEnd = lerp(-ry * 0.4, shutEnd, closed);
  const upperMid = lerp(-ry * 0.8, shutMid, closed);
  const lowerEnd = lerp(ry * 0.56, shutEnd, closed);
  const lowerMid = lerp(ry * 0.93, shutMid, closed);
  const upper = lidCurve(w, upperEnd, upperMid);
  const lower = lidCurve(w, lowerEnd, lowerMid);

  const skin = g.createLinearGradient(0, -ry, 0, ry);
  skin.addColorStop(0, shade(s.lid, -0.16));
  skin.addColorStop(0.55, shade(s.lid, 0.14));
  skin.addColorStop(1, shade(s.lid, -0.2));

  // Soft shadow the upper lid casts on the eyeball.
  if (closed < 0.97) {
    g.strokeStyle = 'rgba(30,10,20,0.2)';
    g.lineWidth = ry * 0.14;
    g.beginPath();
    g.moveTo(-w, upperEnd + ry * 0.06);
    g.quadraticCurveTo(0, upper.control + ry * 0.06, w, upperEnd + ry * 0.06);
    g.stroke();
  }
  const lid = (curve: ReturnType<typeof lidCurve>, end: number, edge: number) => {
    g.beginPath();
    g.moveTo(-w, edge);
    g.lineTo(w, edge);
    g.lineTo(w, end);
    g.quadraticCurveTo(0, curve.control, -w, end);
    g.closePath();
    g.fillStyle = skin;
    g.fill();
    g.beginPath();
    g.moveTo(-w, end);
    g.quadraticCurveTo(0, curve.control, w, end);
    g.strokeStyle = s.outline;
    g.lineWidth = line * 0.8;
    g.stroke();
  };
  lid(lower, lowerEnd, ry * 1.6);
  lid(upper, upperEnd, -ry * 1.6);

  if (closed > 0.35) {
    // Eyelid crease
    g.globalAlpha = Math.min(1, (closed - 0.35) * 2) * 0.45;
    g.strokeStyle = shade(s.lid, -0.45);
    g.lineWidth = line * 0.55;
    g.beginPath();
    g.moveTo(-rx * 0.62, -ry * 0.3);
    g.quadraticCurveTo(0, -ry * 0.62, rx * 0.62, -ry * 0.3);
    g.stroke();
    g.globalAlpha = 1;
  }
  g.restore();

  if (line > 0) {
    oval();
    g.strokeStyle = s.outline;
    g.lineWidth = line;
    g.stroke();
  }

  // The lash line, thick once the eye is shut.
  const inside = (p: { x: number; y: number }) => (p.x / rx) ** 2 + (p.y / ry) ** 2 <= 1.02;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = s.lashColor;
  g.lineWidth = radius * (0.05 + 0.04 * Math.max(0, closed));
  g.beginPath();
  let drawing = false;
  const visible: number[] = [];
  for (let i = 0; i <= 60; i++) {
    const p = upper.point(i / 60);
    if (!inside(p)) {
      drawing = false;
      continue;
    }
    visible.push(i / 60);
    g[drawing ? 'lineTo' : 'moveTo'](p.x, p.y);
    drawing = true;
  }
  g.stroke();

  if (s.lashes && visible.length > 1) {
    const from = visible[0];
    const to = visible[visible.length - 1];
    g.fillStyle = s.lashColor;
    for (let i = 0; i < s.lashCount; i++) {
      const u = lerp(from, to, (i + 0.5) / s.lashCount);
      const p = upper.point(u);
      const side = p.x / rx;
      // Lashes point up and out when open, sweeping down as the lid closes.
      let dx = side * 0.9;
      let dy = lerp(-1, 1, Math.min(1, Math.max(0, closed)));
      const length = Math.hypot(dx, dy) || 1;
      dx /= length;
      dy /= length;
      const reach = ry * 0.27 * s.lashLength * (1 - 0.25 * Math.abs(side));
      const half = radius * 0.028;
      const tipX = p.x + dx * reach + side * reach * 0.35;
      const tipY = p.y + dy * reach;
      const bendX = p.x + dx * reach * 0.65;
      const bendY = p.y + dy * reach * 0.65;
      g.beginPath();
      g.moveTo(p.x - half, p.y);
      g.quadraticCurveTo(bendX - half * 0.5, bendY, tipX, tipY);
      g.quadraticCurveTo(bendX + half * 0.5, bendY, p.x + half, p.y);
      g.fill();
    }
  }
  g.restore();
}
