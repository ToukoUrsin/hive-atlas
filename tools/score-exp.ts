import { CELLS, GRID, drawingMask, iou, markLines, ovalMask, joinStrokes, normalize, type Stroke, type Pt } from '../src/shared/geo';
import { SHAPES, targetMask } from '../src/server/core/game';

function outlineCells(paths: Pt[][]): Uint8Array { return markLines(paths, new Uint8Array(CELLS), true); }
function dist(m: Uint8Array): Float32Array {
  // brute-force distance transform (cells), fine for 64x64
  const pts: number[] = []; for (let i = 0; i < CELLS; i++) if (m[i]) pts.push(i);
  const d = new Float32Array(CELLS);
  for (let i = 0; i < CELLS; i++) { const x = i % GRID, y = (i / GRID) | 0; let b = 1e9; for (const p of pts) { const dx = p % GRID - x, dy = ((p / GRID) | 0) - y; const v = dx*dx+dy*dy; if (v < b) b = v; } d[i] = Math.sqrt(b); }
  return d;
}
function bf(a: Uint8Array, b: Uint8Array, tol: number) {
  const da = dist(a), db = dist(b); let pa = 0, na = 0, pb = 0, nb = 0;
  for (let i = 0; i < CELLS; i++) { if (a[i]) { na++; if (db[i] <= tol) pa++; } if (b[i]) { nb++; if (da[i] <= tol) pb++; } }
  const P = pa / Math.max(1, na), R = pb / Math.max(1, nb); return P + R ? (2 * P * R) / (P + R) : 0;
}
function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts; const a = pts[0]!, b = pts[pts.length - 1]!; let idx = -1, best = 0;
  const dx = b[0]-a[0], dy = b[1]-a[1], len = Math.hypot(dx, dy);
  for (let i = 1; i < pts.length - 1; i++) { const p = pts[i]!; const d = len < 1e-6 ? Math.hypot(p[0]-a[0], p[1]-a[1]) : Math.abs(dy*p[0]-dx*p[1]+b[0]*a[1]-b[1]*a[0])/len; if (d > best) { best = d; idx = i; } }
  if (best <= eps) return [a, b]; return [...rdp(pts.slice(0, idx+1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function wobble(path: Pt[], amp: number): Pt[] { // dense resample + smooth noise
  const out: Pt[] = []; for (let i = 0; i < path.length; i++) { const a = path[i]!, b = path[(i+1)%path.length]!; for (let t = 0; t < 4; t++) out.push([a[0]+(b[0]-a[0])*t/4, a[1]+(b[1]-a[1])*t/4]); }
  let nx = 0, ny = 0; return out.map(([x, y]) => { nx = 0.85*nx + 0.15*(rnd()-0.5)*amp*6; ny = 0.85*ny + 0.15*(rnd()-0.5)*amp*6; return [x+nx, y+ny] as Pt; });
}
const ovalPath: Pt[] = Array.from({ length: 64 }, (_, i) => [0.5 + 0.5*Math.cos(i/64*2*Math.PI), 0.5 + 0.5*Math.sin(i/64*2*Math.PI)] as Pt);
const rows: Record<string, number|string>[] = [];
for (const s of SHAPES) {
  const t = targetMask(s);
  const outers = s.parts.map((p) => p.outer.map(([x, y]) => [x/s.w, y/s.h] as Pt));
  const tOut = outlineCells([...outers, ...s.parts.flatMap(p => p.holes.map(h => h.map(([x,y]) => [x/s.w,y/s.h] as Pt)))]);
  const main = outers.slice().sort((a, b) => b.length - a.length)[0]!;
  const score = (strokes: Stroke[]) => { const n = normalize(strokes)!; const m = drawingMask(strokes)!; const o = outlineCells(joinStrokes(n)); return { iou: Math.round(iou(m, t)*100), bf2: Math.round(bf(o, tOut, 2)*100), bf3: Math.round(bf(o, tOut, 3)*100) }; };
  const oval = score([ovalPath]);
  const crude = score([rdp(main, 0.08)]);
  const ok = score([wobble(rdp(main, 0.03), 0.02)]);
  const good = score([wobble(rdp(main, 0.012), 0.01)]);
  rows.push({ id: s.id, tier: s.tier, oI: oval.iou, cI: crude.iou, kI: ok.iou, gI: good.iou, oB: oval.bf2, cB: crude.bf2, kB: ok.bf2, gB: good.bf2, oB3: oval.bf3, cB3: crude.bf3, kB3: ok.bf3, gB3: good.bf3 });
}
const med = (k: string) => { const v = rows.map(r => r[k] as number).sort((a,b)=>a-b); return v[v.length>>1]; };
console.log(JSON.stringify({ medians: Object.fromEntries(['oI','cI','kI','gI','oB','cB','kB','gB','oB3','cB3','kB3','gB3'].map(k => [k, med(k)])), rows: rows.slice(0, 49) }));
