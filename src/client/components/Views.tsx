import { useEffect, useMemo, useRef, useState } from 'react';
import type { Outline } from '../../shared/api';
import type { Stroke } from '../../shared/geo';
import { closedPath, decodeCounts, lerpPath, majorityPath, morphPair, outlinePath, paintHive, strokesPath } from '../lib/draw';

/** Your drawing (fitted to the frame) with the true outline drawn over it. */
export function Compare({ w, h, strokes, outline, animate = true, morph = 0 }: { w: number; h: number; strokes: Stroke[]; outline: Outline; animate?: boolean; morph?: number }) {
  const pair = useMemo(() => morphPair(strokes, outline, w, h), [strokes, outline, w, h]);
  const m = pair && morph > 0 ? lerpPath(pair.a, pair.b, morph) : null;
  const others = useMemo(() => {
    const main = strokes.reduce<Stroke | null>((best, x) => (!best || x.length > best.length ? x : best), null);
    return strokes.filter((x) => x !== main);
  }, [strokes]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block overflow-visible">
      {m ? (
        <>
          {/* the other strokes (islands) stay, fading, while the main one morphs */}
          {others.length > 0 && <path d={strokesPath(others, w, h)} fill="none" stroke="#e4572e" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" opacity={1 - morph} />}
          <path d={m} fill={`rgba(242,179,61,${(0.16 + 0.2 * morph).toFixed(2)})`} stroke="#e4572e" strokeWidth={3} strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d={closedPath(strokes, w, h)} fill="rgba(228,87,46,0.16)" fillRule="evenodd" />
          <path d={strokesPath(strokes, w, h)} fill="none" stroke="#e4572e" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      <path
        d={outlinePath(outline, w, h)}
        pathLength={1}
        fill="none"
        style={{ stroke: 'var(--color-ink)', ...(animate ? { animationDelay: '0.35s' } : {}) }}
        strokeWidth={2.25}
        strokeLinejoin="round"
        className={animate ? 'draw-in' : ''}
      />
    </svg>
  );
}

/** The crowd's drawings stacked into one heat map, with the true outline on top. */
export function Hive({ w, h, hive, players, outline, showOutline }: { w: number; h: number; hive: string; players: number; outline?: Outline | null; showOutline: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const counts = useMemo(() => decodeCounts(hive), [hive]);
  useEffect(() => {
    if (ref.current) paintHive(ref.current, counts, players);
  }, [counts, players]);
  const crowd = useMemo(() => majorityPath(counts, players, w, h), [counts, players, w, h]);
  return (
    <div className="relative" style={{ width: w, height: h }}>
      <canvas ref={ref} className="absolute inset-0" style={{ width: w, height: h, filter: `blur(${Math.max(1, (w / 64) * 0.5).toFixed(1)}px)` }} />
      <svg width={w} height={h} className="absolute inset-0">
        <path d={crowd} fill="none" style={{ stroke: 'var(--color-ink)' }} strokeOpacity={0.7} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 5" />
      </svg>
      {outline && (
        <svg width={w} height={h} className={`absolute inset-0 transition-opacity duration-500 ${showOutline ? 'opacity-100' : 'opacity-0'}`}>
          <path d={outlinePath(outline, w, h)} fill="none" style={{ stroke: 'var(--color-ink)' }} strokeWidth={1.75} strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}

export function Thumb({ strokes, aspect, size = 92 }: { strokes: Stroke[]; aspect: number; size?: number }) {
  const w = aspect >= 1 ? size : Math.round(size * aspect);
  const h = aspect >= 1 ? Math.round(size / aspect) : size;
  return (
    <svg width={w} height={h} className="block overflow-visible">
      <path d={closedPath(strokes, w, h)} fill="rgba(228,87,46,0.14)" fillRule="evenodd" />
      <path d={strokesPath(strokes, w, h)} fill="none" stroke="#e4572e" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CountUp({ to, ms = 900, delay = 300 }: { to: number; ms?: number; delay?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / ms));
      setV(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delay]);
  return <>{v}</>;
}

export function Histogram({ hist, you, par }: { hist: number[]; you: number | null; par: number }) {
  const max = Math.max(1, ...hist);
  const youBucket = you === null ? -1 : Math.min(9, Math.floor(you / 10));
  return (
    <div>
      <div className="relative flex items-end gap-[3px] h-16">
        {hist.map((n, i) => (
          <div key={i} className="flex-1 flex flex-col justify-end h-full">
            <div
              className={`rounded-t-[3px] ${i === youBucket ? 'bg-coral' : 'bg-honey/70'}`}
              style={{ height: `${Math.max(n ? 8 : 2, (n / max) * 100)}%` }}
              title={`${i * 10}-${i * 10 + 9}%: ${n}`}
            />
          </div>
        ))}
        <div className="absolute top-0 bottom-0 border-l-2 border-dashed border-ink/50" style={{ left: `${par}%` }} />
      </div>
      <div className="flex justify-between text-[11px] text-muted mt-1">
        <span>0%</span>
        <span>par {par}%</span>
        <span>100%</span>
      </div>
    </div>
  );
}
