import { CELLS, GRID, drawingMask, iou, ovalMask, boxMask, type Pt } from '../src/shared/geo';
import { SHAPES, targetMask } from '../src/server/core/game';
const DISC: [number, number][] = []; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx*dx+dy*dy <= 4) DISC.push([dx, dy]);
function edgeOf(m: Uint8Array) { const e = new Uint8Array(CELLS); for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) { const i = y*GRID+x; if (!m[i]) continue; if (x===0||y===0||x===GRID-1||y===GRID-1||!m[i-1]||!m[i+1]||!m[i-GRID]||!m[i+GRID]) e[i]=1; } return e; }
function hit(e: Uint8Array, a: Uint8Array) { let n = 0, k = 0; for (let i = 0; i < CELLS; i++) { if (!a[i]) continue; n++; const x = i%GRID, y = (i/GRID)|0; for (const [dx,dy] of DISC) { const X=x+dx, Y=y+dy; if (X>=0&&Y>=0&&X<GRID&&Y<GRID&&e[Y*GRID+X]) { k++; break; } } } return n ? k/n : 0; }
function om(a: Uint8Array, b: Uint8Array) { const ea = edgeOf(a), eb = edgeOf(b); const P = hit(eb, ea), R = hit(ea, eb); return P+R ? 2*P*R/(P+R) : 0; }
const sc = (a: Uint8Array, t: Uint8Array) => ({ iou: Math.round(iou(a,t)*100), om: Math.round(om(a,t)*100), mix: Math.round((iou(a,t)+om(a,t))*50) });
function rdp(pts: Pt[], eps: number): Pt[] { if (pts.length < 3) return pts; const a = pts[0]!, b = pts[pts.length-1]!; let idx=-1, best=0; const dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy); for (let i=1;i<pts.length-1;i++){const p=pts[i]!; const d=len<1e-6?Math.hypot(p[0]-a[0],p[1]-a[1]):Math.abs(dy*p[0]-dx*p[1]+b[0]*a[1]-b[1]*a[0])/len; if(d>best){best=d;idx=i;}} if(best<=eps) return [a,b]; return [...rdp(pts.slice(0,idx+1),eps).slice(0,-1),...rdp(pts.slice(idx),eps)]; }
let seed = 11; const rnd = () => ((seed = (seed*16807)%2147483647)/2147483647);
// human-ish: simplify, warp with a smooth low-frequency field, wobble
function human(path: Pt[], eps: number, warp: number, amp: number): Pt[] {
  const p = rdp(path, eps); const a1 = rnd()*6.28, a2 = rnd()*6.28, k = warp;
  const dense: Pt[] = []; for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i+1)%p.length]!; for (let t = 0; t < 6; t++) dense.push([a[0]+(b[0]-a[0])*t/6, a[1]+(b[1]-a[1])*t/6]); }
  let nx = 0, ny = 0;
  return dense.map(([x, y]) => { nx = 0.9*nx + 0.1*(rnd()-0.5)*amp*8; ny = 0.9*ny + 0.1*(rnd()-0.5)*amp*8; return [x + k*Math.sin(3*y+a1) + nx, y + k*Math.sin(3*x+a2) + ny] as Pt; });
}
const O = ovalMask(), B = boxMask();
const rows = SHAPES.map((s) => { const t = targetMask(s); const outers = s.parts.map((p) => p.outer.map(([x,y]) => [x/s.w,y/s.h] as Pt)); const main = outers.slice().sort((a,b)=>b.length-a.length)[0]!;
  const oval = sc(O,t), box = sc(B,t);
  const lvl = (eps: number, warp: number, amp: number) => { const r = [0,1,2].map(() => sc(drawingMask([human(main, eps, warp, amp)])!, t)); return { iou: Math.round(r.reduce((a,b)=>a+b.iou,0)/3), om: Math.round(r.reduce((a,b)=>a+b.om,0)/3), mix: Math.round(r.reduce((a,b)=>a+b.mix,0)/3) }; };
  const bad = lvl(0.1, 0.06, 0.03), mid = lvl(0.05, 0.035, 0.02), good = lvl(0.02, 0.015, 0.01);
  const perfect = sc(drawingMask(outers)!, t);
  return { id: s.id, oval, box, bad, mid, good, perfect };
});
const med = (f: (r: typeof rows[0]) => number) => { const v = rows.map(f).sort((a,b)=>a-b); return v[v.length>>1]; };
const keys = ['oval','box','bad','mid','good','perfect'] as const;
const out: Record<string, unknown> = {};
for (const m of ['iou','om','mix'] as const) out[m] = Object.fromEntries(keys.map(k => [k, med(r => (r[k] as {iou:number;om:number;mix:number})[m])]));
out.parMix = med(r => Math.max(r.oval.mix, r.box.mix)); out.parIou = med(r => Math.max(r.oval.iou, r.box.iou)); out.parOm = med(r => Math.max(r.oval.om, r.box.om));
out.minPerfectMix = Math.min(...rows.map(r => r.perfect.mix));
out.sample = rows.filter(r => ['canada','italy','germany','japan','florida','poland'].includes(r.id));
console.log(JSON.stringify(out));
