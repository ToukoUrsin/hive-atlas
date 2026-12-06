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
    // light honey (low agreement) -> deep amber (everyone agrees)
    const t = Math.min(1, v * 1.15);
    const r = Math.round(246 + (214 - 246) * t);
    const g = Math.round(196 + (112 - 196) * t);
    const b = Math.round(92 + (10 - 92) * t);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = Math.round(60 + 150 * v);
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * The hive's own outline: the line around where at least half of the players
 * drew (marching squares on the lightly smoothed 64x64 counts), as closed paths.
 */
export function majorityPath(counts: Uint16Array, players: number, w: number, h: number): string {
  if (!players) return '';
  const N = GRID + 2; // padded with empty cells so outlines close at the frame edge
  // share of players per cell, padded, then a 3x3 smoothing pass so the line is not a staircase
  const raw = new Float32Array(N * N);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) raw[(y + 1) * N + x + 1] = counts[y * GRID + x]! / players;
  const sm = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
          const wgt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          s += raw[yy * N + xx]! * wgt;
          n += wgt;
        }
      sm[y * N + x] = s / n - 0.5;
    }
  const v = (i: number, j: number) => sm[j * N + i]!;
  const px = (i: number) => ((i - 1 + 0.5) / GRID) * w;
  const py = (j: number) => ((j - 1 + 0.5) / GRID) * h;
  const key = (p: [number, number]) => p[0].toFixed(2) + ',' + p[1].toFixed(2);
  const segs: [[number, number], [number, number]][] = [];
  for (let j = 0; j < N - 1; j++)
    for (let i = 0; i < N - 1; i++) {
      const a = v(i, j), b = v(i + 1, j), c = v(i + 1, j + 1), d = v(i, j + 1);
      const pts: [number, number][] = [];
      const cut = (p: number, q: number) => p / (p - q);
      if (a > 0 !== b > 0) pts.push([px(i + cut(a, b)), py(j)]);
      if (b > 0 !== c > 0) pts.push([px(i + 1), py(j + cut(b, c))]);
      if (d > 0 !== c > 0) pts.push([px(i + cut(d, c)), py(j + 1)]);
      if (a > 0 !== d > 0) pts.push([px(i), py(j + cut(a, d))]);
      for (let k = 0; k + 1 < pts.length; k += 2) segs.push([pts[k]!, pts[k + 1]!]);
    }
  // chain the little segments into long paths so a dash pattern runs along them
  const ends = new Map<string, number[]>();
  segs.forEach((s, idx) => {
    for (const p of s) {
      const k = key(p);
      const l = ends.get(k);
      if (l) l.push(idx);
      else ends.set(k, [idx]);
    }
  });
  const used = new Uint8Array(segs.length);
  const out: string[] = [];
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const line: [number, number][] = [segs[s0]![0], segs[s0]![1]];
    for (;;) {
      const tip = line[line.length - 1]!;
      const next = (ends.get(key(tip)) ?? []).find((i) => !used[i]);
      if (next === undefined) break;
      used[next] = 1;
      const [p, q] = segs[next]!;
      line.push(key(p) === key(tip) ? q : p);
    }
    out.push('M' + line.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'));
  }
  return out.join('');
}
