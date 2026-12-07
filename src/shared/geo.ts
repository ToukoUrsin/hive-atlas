// Scoring core shared by the client (instant preview) and the server (the score that counts).
// A drawing is a list of strokes; each stroke is a list of [x, y] points.
// Drawing and target are both fitted to their bounding box, rasterised on a
// GRID x GRID mask over that box, and compared two ways: area overlap (intersection over union)
// and outline match (how much of each edge lies within 2 cells of the other's edge). The score is the mean.

export const GRID = 64;
export const CELLS = GRID * GRID;

export type Pt = [number, number];
export type Stroke = Pt[];
export type Part = { outer: Pt[]; holes: Pt[][] };
export type ShapeDef = {
  id: string;
  name: string;
  kind: string;
  tier: number;
  w: number;
  h: number;
  parts: Part[];
  source: string;
};

/** Even-odd scanline fill of closed rings into a GRID x GRID mask; ring coords in [0,1]^2. */
export function fillRings(rings: Pt[][], mask: Uint8Array = new Uint8Array(CELLS)): Uint8Array {
  const xs: number[] = [];
  for (let row = 0; row < GRID; row++) {
    const y = (row + 0.5) / GRID;
    xs.length = 0;
    for (const r of rings) {
      const n = r.length;
      if (n < 3) continue;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const a = r[i]!;
        const b = r[j]!;
        const ya = a[1];
        const yb = b[1];
        if (ya > y !== yb > y) {
          xs.push(a[0] + ((y - ya) / (yb - ya)) * (b[0] - a[0]));
        }
      }
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k]! * GRID - 0.5));
      const c1 = Math.min(GRID - 1, Math.floor(xs[k + 1]! * GRID - 0.5));
      for (let c = c0; c <= c1; c++) mask[row * GRID + c] = 1;
    }
  }
  return mask;
}

/** Mark every cell a line passes through (closed rings when close=true). */
export function markLines(paths: Pt[][], mask: Uint8Array, close = false): Uint8Array {
  for (const path of paths) {
    const n = path.length;
    for (let i = 1; i < n + (close ? 1 : 0); i++) {
      const a = path[i - 1]!;
      const b = path[i % n]!;
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * GRID * 2) + 1;
      for (let t = 0; t <= steps; t++) {
        const x = a[0] + ((b[0] - a[0]) * t) / steps;
        const y = a[1] + ((b[1] - a[1]) * t) / steps;
        const c = Math.min(GRID - 1, Math.max(0, Math.floor(x * GRID)));
        const r = Math.min(GRID - 1, Math.max(0, Math.floor(y * GRID)));
        mask[r * GRID + c] = 1;
      }
    }
  }
  return mask;
}

/** Target mask: shape coords are in [0,w]x[0,h]; stretch the box to [0,1]^2. Filled area plus its outline cells,
 *  built the same way as a drawing so that a perfect trace scores 100. */
export function shapeMask(s: ShapeDef): Uint8Array {
  const outers: Pt[][] = [];
  const rings: Pt[][] = [];
  for (const p of s.parts) {
    const o = p.outer.map(([x, y]) => [x / s.w, y / s.h] as Pt);
    outers.push(o);
    rings.push(o);
    for (const h of p.holes) rings.push(h.map(([x, y]) => [x / s.w, y / s.h] as Pt));
  }
  return markLines(outers, fillRings(rings), true);
}

function dist(a: Pt, b: Pt) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Drop dots and tiny strokes. */
export function cleanStrokes(strokes: Stroke[]): Stroke[] {
  return strokes.filter((s) => {
    if (!Array.isArray(s) || s.length < 2) return false;
    let len = 0;
    for (let i = 1; i < s.length; i++) len += dist(s[i - 1]!, s[i]!);
    return len > 0.02;
  });
}

/** How far a drawing's short side may be stretched beyond fitting its long side to the frame. */
export const MAX_STRETCH = 1.3;

/**
 * Fit the drawing to the frame: its long side fills the frame, its short side is
 * stretched at most MAX_STRETCH times as much (centred), so small proportion errors
 * are forgiven but half an outline is not blown up into a whole one.
 * Returns null if the drawing is degenerate.
 */
export function normalize(strokes: Stroke[]): Stroke[] | null {
  const s = cleanStrokes(strokes);
  if (!s.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const st of s)
    for (const [x, y] of st) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 0.03 || h < 0.03) return null;
  const k = 1 / Math.max(w, h);
  const sx = Math.min(1 / w, k * MAX_STRETCH);
  const sy = Math.min(1 / h, k * MAX_STRETCH);
  const ox = (1 - w * sx) / 2;
  const oy = (1 - h * sy) / 2;
  return s.map((st) => st.map(([x, y]) => [ox + (x - x0) * sx, oy + (y - y0) * sy] as Pt));
}

/**
 * Join strokes into closed outlines: a stroke that starts (or ends) near the end
 * of the previous outline continues it, so an outline drawn in several lifts
 * still fills as one shape. Separate islands stay separate.
 */
export function joinStrokes(strokes: Stroke[], gap = 0.12): Stroke[] {
  const paths: Stroke[] = [];
  for (const st of strokes) {
    const last = paths[paths.length - 1];
    if (last) {
      const end = last[last.length - 1]!;
      const start = last[0]!;
      const closed = dist(start, end) < gap && last.length > 8;
      if (!closed) {
        if (dist(end, st[0]!) < gap) {
          last.push(...st);
          continue;
        }
        if (dist(end, st[st.length - 1]!) < gap) {
          last.push(...st.slice().reverse());
          continue;
        }
      }
    }
    paths.push(st.slice());
  }
  return paths;
}

/** Fill every cell the outside cannot reach without crossing the mask (4-connected), so lines inside an outline fill nothing extra. */
function solid(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(CELLS).fill(1);
  const stack: number[] = [];
  for (let i = 0; i < GRID; i++)
    for (const c of [i, (GRID - 1) * GRID + i, i * GRID, i * GRID + GRID - 1]) if (!mask[c] && out[c]) { out[c] = 0; stack.push(c); }
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % GRID;
    for (const d of [x > 0 ? c - 1 : -1, x < GRID - 1 ? c + 1 : -1, c - GRID, c + GRID]) {
      if (d < 0 || d >= CELLS || mask[d] || !out[d]) continue;
      out[d] = 0;
      stack.push(d);
    }
  }
  return out;
}

/** Every cell a drawing's lines pass through, kept beside its mask for the outline score. */
const INK = new WeakMap<Uint8Array, Uint8Array>();

/**
 * Drawing mask: normalise, join and close each outline, mark its lines, and fill the whole
 * region the lines enclose (solid, union of outlines). A scribble fills its frame like a box.
 */
export function drawingMask(strokes: Stroke[], fitted = false): Uint8Array | null {
  // fitted: the strokes were already fitted to the frame when the play was saved; fitting twice would stretch twice
  const n = fitted ? strokes : normalize(strokes);
  if (!n) return null;
  const joined = joinStrokes(n);
  // the line itself (and the closing segment) counts, so thin shapes count, as in the target mask
  const ink = markLines(joined, new Uint8Array(CELLS), true);
  const mask = solid(ink);
  INK.set(mask, ink);
  return mask;
}

/** Share of its own frame a drawing fills once its lines are closed, as the scorer sees it. A bare line fills almost none. */
export const MIN_FILL = 0.12;
export function fillOf(strokes: Stroke[]): number {
  const m = drawingMask(strokes);
  if (!m) return 0;
  let n = 0;
  for (let i = 0; i < CELLS; i++) n += m[i]!;
  return n / CELLS;
}

export function iou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0, uni = 0;
  for (let i = 0; i < CELLS; i++) {
    const p = a[i]!, q = b[i]!;
    if (p && q) inter++;
    if (p || q) uni++;
  }
  return uni ? inter / uni : 0;
}

/** Edge cells of a mask: set cells with an unset 4-neighbour or on the grid border. */
export function edgeOf(m: Uint8Array): Uint8Array {
  const e = new Uint8Array(CELLS);
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (!m[i]) continue;
      if (x === 0 || y === 0 || x === GRID - 1 || y === GRID - 1 || !m[i - 1] || !m[i + 1] || !m[i - GRID] || !m[i + GRID]) e[i] = 1;
    }
  return e;
}

/** outline tolerance: 2 cells of 64, about 3% of the frame */
const NEAR: [number, number][] = [];
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 4) NEAR.push([dx, dy]);

/** share of the edge cells of `a` that lie near some edge cell of `b` */
function nearShare(a: Uint8Array, b: Uint8Array): number {
  let n = 0, k = 0;
  for (let i = 0; i < CELLS; i++) {
    if (!a[i]) continue;
    n++;
    const x = i % GRID, y = (i / GRID) | 0;
    for (const [dx, dy] of NEAR) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < GRID && Y < GRID && b[Y * GRID + X]) {
        k++;
        break;
      }
    }
  }
  return n ? k / n : 0;
}

/**
 * Outline match 0-1: F1 of precision (share of the drawing's lines near the real edge; for a drawing
 * every line drawn counts, so lines inside the outline count against it) and recall (share of the
 * real edge near the drawing's outer edge), each within 2 cells.
 */
export function outlineMatch(a: Uint8Array, b: Uint8Array): number {
  const ea = edgeOf(a), eb = edgeOf(b);
  const ink = INK.get(a);
  let lines = ea;
  if (ink) {
    lines = ea.slice();
    for (let i = 0; i < CELLS; i++) if (ink[i]) lines[i] = 1;
  }
  const p = nearShare(lines, eb), r = nearShare(eb, ea);
  // F0.5: precision weighs more, so covering the frame in lines does not buy outline points
  return p + r ? (1.25 * p * r) / (0.25 * p + r) : 0;
}

/** The score parts, each 0-100: area overlap, outline match, and the score (their mean). */
export function scoreParts(a: Uint8Array, target: Uint8Array): { area: number; outline: number; score: number } {
  const ar = iou(a, target), ol = outlineMatch(a, target);
  return { area: Math.round(ar * 100), outline: Math.round(ol * 100), score: Math.round((ar + ol) * 50) };
}

function simplify(p: Pt[], e: number): Pt[] {
  if (p.length < 3) return p;
  const a = p[0]!, b = p[p.length - 1]!;
  let mi = 0, md = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const q = p[i]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = Math.hypot(dx, dy);
    const d = L < 1e-9 ? Math.hypot(q[0] - a[0], q[1] - a[1]) : Math.abs(dy * q[0] - dx * q[1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > md) { md = d; mi = i; }
  }
  return md > e ? simplify(p.slice(0, mi + 1), e).slice(0, -1).concat(simplify(p.slice(mi), e)) : [a, b];
}
/** Corners of a drawing: the points left after straightening every line to within 5% of the frame. A triangle has 3, a box 4; a perfect trace of every place in the game has at least 6. */
export function corners(strokes: Stroke[]): number {
  const n = normalize(strokes);
  if (!n) return 0;
  let c = 0;
  for (const s of n) {
    const d0 = (q: Pt) => Math.hypot(q[0] - s[0]![0], q[1] - s[0]![1]);
    const closed = d0(s[s.length - 1]!) < 0.08;
    let far = 0;
    for (let i = 1; i < s.length; i++) if (d0(s[i]!) > d0(s[far]!)) far = i;
    const k = closed ? simplify(s.slice(0, far + 1), 0.05).slice(0, -1).concat(simplify(s.slice(far), 0.05)) : simplify(s, 0.05);
    c += closed ? k.length - 1 : k.length;
  }
  return c;
}

/** 0-100 integer match score: mean of area overlap and outline match. */
export function scoreOf(a: Uint8Array | null, target: Uint8Array): number {
  return a ? scoreParts(a, target).score : 0;
}

/** Naive baselines: an oval inscribed in the frame, and the whole frame. */
/** The par baselines go through the same path as a player's drawing, so a plain oval drawn on the pad scores exactly par. */
export const OVAL_STROKE: Stroke = Array.from({ length: 91 }, (_, i) => {
  const t = -Math.PI / 2 + (2 * Math.PI * i) / 90;
  return [0.5 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t)] as Pt;
});
export const BOX_STROKE: Stroke = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
export function ovalMask(): Uint8Array {
  return drawingMask([OVAL_STROKE])!;
}
export function boxMask(): Uint8Array {
  return drawingMask([BOX_STROKE])!;
}

/** Majority vote of the crowd: cells drawn by at least half the players. */
export function hiveMask(counts: ArrayLike<number>, players: number): Uint8Array {
  const m = new Uint8Array(CELLS);
  if (!players) return m;
  const need = players / 2;
  for (let i = 0; i < CELLS; i++) if ((counts[i] ?? 0) >= need && (counts[i] ?? 0) > 0) m[i] = 1;
  return m;
}

// ---- compact stroke encoding (for storage and the gallery) ----

function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0]!, pts[pts.length - 1]!];
  let idx = -1, best = 0;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    // Closed loops (a == b): measure from the point itself.
    const d = len < 1e-6 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > best) { best = d; idx = i; }
  }
  if (best <= eps) return [a, b];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}

/** Normalised strokes -> bytes: [n, (x,y)*n]* with n<=255 and coords quantised to 0..255. */
export function encodeStrokes(strokes: Stroke[]): Uint8Array {
  const out: number[] = [];
  for (const st of strokes) {
    let s = rdp(st, 0.004);
    while (s.length) {
      const chunk = s.slice(0, 255);
      out.push(chunk.length);
      for (const [x, y] of chunk) out.push(Math.round(Math.min(1, Math.max(0, x)) * 255), Math.round(Math.min(1, Math.max(0, y)) * 255));
      s = s.length > 255 ? s.slice(254) : [];
    }
  }
  return Uint8Array.from(out.slice(0, 6000));
}
export function decodeStrokes(bytes: Uint8Array): Stroke[] {
  const res: Stroke[] = [];
  let i = 0;
  while (i < bytes.length) {
    const n = bytes[i++]!;
    const st: Stroke = [];
    for (let k = 0; k < n && i + 1 < bytes.length; k++, i += 2) st.push([bytes[i]! / 255, bytes[i + 1]! / 255]);
    if (st.length) res.push(st);
  }
  return res;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    s += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    s += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    s += c === undefined ? '=' : B64[c & 63]!;
  }
  return s;
}
export function fromB64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out: number[] = [];
  let buf = 0, bits = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return Uint8Array.from(out);
}

/**
 * Two masks as an emoji picture: 🟩 both, 🟧 only in `a` (drawn where there is no land),
 * 🟥 only in `b` (land that was missed), ⬜ neither.
 */
export function emojiCompare(a: Uint8Array, b: Uint8Array, cols = 10, aspect = 1): string {
  const rows = Math.max(3, Math.min(12, Math.round(cols / Math.max(0.2, aspect))));
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      let na = 0, nb = 0, tot = 0;
      for (let y = Math.floor((r * GRID) / rows); y < Math.floor(((r + 1) * GRID) / rows); y++)
        for (let x = Math.floor((c * GRID) / cols); x < Math.floor(((c + 1) * GRID) / cols); x++) {
          tot++;
          na += a[y * GRID + x]!;
          nb += b[y * GRID + x]!;
        }
      const ia = na / Math.max(1, tot) >= 0.4, ib = nb / Math.max(1, tot) >= 0.4;
      line += ia && ib ? '🟩' : ia ? '🟧' : ib ? '🟥' : '⬜';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export const EMOJI_KEY = '🟩 matched · 🟧 drawn off the map · 🟥 missed';

/** Single-mask emoji picture (kept for tools). */
export function emojiGrid(mask: Uint8Array, cols = 8, aspect = 1): string {
  const rows = Math.max(3, Math.min(10, Math.round(cols / Math.max(0.2, aspect))));
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      let on = 0, tot = 0;
      for (let y = Math.floor((r * GRID) / rows); y < Math.floor(((r + 1) * GRID) / rows); y++)
        for (let x = Math.floor((c * GRID) / cols); x < Math.floor(((c + 1) * GRID) / cols); x++) { tot++; on += mask[y * GRID + x]!; }
      line += on / Math.max(1, tot) >= 0.4 ? '🟧' : '⬛';
    }
    lines.push(line);
  }
  return lines.join('\n');
}
