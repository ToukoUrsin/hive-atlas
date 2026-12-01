import { CELLS, GRID, decodeStrokes, fromB64, type Stroke } from '../../shared/geo';
import type { Outline } from '../../shared/api';

export function strokesPath(strokes: Stroke[], w: number, h: number): string {
  return strokes
    .map((s) => s.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`).join(''))
    .join('');
}

/** Closed version of the strokes, for the filled look. */
export function closedPath(strokes: Stroke[], w: number, h: number): string {
  return strokes.map((s) => (s.length > 2 ? strokesPath([s], w, h) + 'Z' : '')).join('');
}

export function outlinePath(o: Outline, w: number, h: number): string {
  const ring = (r: [number, number][]) =>
    r.map(([x, y], i) => `${i ? 'L' : 'M'}${((x / o.w) * w).toFixed(1)} ${((y / o.h) * h).toFixed(1)}`).join('') + 'Z';
  return o.parts.map((p) => ring(p.outer) + p.holes.map(ring).join('')).join('');
}

export function decodeCounts(b64: string): Uint16Array {
  const b = fromB64(b64);
  const out = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS && 2 * i + 1 < b.length; i++) out[i] = (b[2 * i]! << 8) | b[2 * i + 1]!;
  return out;
}

export function strokesFromB64(b64: string): Stroke[] {
  return decodeStrokes(fromB64(b64));
}

/** Paint crowd counts into a GRID x GRID canvas (scaled up smoothly by CSS). */
export function paintHive(canvas: HTMLCanvasElement, counts: Uint16Array, players: number) {
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(GRID, GRID);
  const max = Math.max(1, players);
  for (let i = 0; i < CELLS; i++) {
    const v = Math.min(1, counts[i]! / max);
    if (v <= 0) continue;
    // honey (low agreement) -> ember (everyone agrees)
    const t = Math.min(1, v * 1.15);
    const r = Math.round(242 + (194 - 242) * t);
    const g = Math.round(179 + (65 - 179) * t);
    const b = Math.round(61 + (12 - 61) * t);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = Math.round(60 + 150 * v);
  }
  ctx.putImageData(img, 0, 0);
}
