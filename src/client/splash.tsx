import '@fontsource-variable/fraunces/opsz.css';
import './index.css';

import { StrictMode, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import type { DayState } from '../shared/api';
import { TIER_NAMES } from '../shared/days';
import { closedPath, decodeCounts, majorityPath, paintHive, strokesFromB64, strokesPath } from './lib/draw';

/** art box for the feed card: as large as the card allows, in the shape's proportions */
function artSize(aspect: number): [number, number] {
  const maxH = Math.max(110, Math.min(340, innerHeight * 0.46));
  const maxW = Math.max(140, Math.min(520, innerWidth * 0.82));
  let w = maxH * aspect, h = maxH;
  if (w > maxW) { w = maxW; h = w / aspect; }
  return [Math.round(w), Math.round(h)];
}

function MiniHive({ hive, players, aspect }: { hive: string; players: number; aspect: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ref.current) paintHive(ref.current, decodeCounts(hive), players);
  }, [hive, players]);
  const [w, h] = artSize(aspect);
  // the grid is coarse: blur it in proportion to its size (as the in-game hive does) and draw where most players agree
  const crowd = majorityPath(decodeCounts(hive), players, w, h);
  return (
    <div className="relative" style={{ width: w, height: h }}>
      <canvas ref={ref} className="absolute inset-0" style={{ width: w, height: h, filter: `blur(${Math.max(1, (w / 64) * 0.5).toFixed(1)}px)` }} />
      <svg width={w} height={h} className="absolute inset-0">
        <path d={crowd} fill="none" style={{ stroke: 'var(--color-ink)' }} strokeOpacity={0.7} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 5" />
      </svg>
    </div>
  );
}

function Mine({ b64, aspect }: { b64: string; aspect: number }) {
  const [w, h] = artSize(aspect);
  const hh = h;
  const st = strokesFromB64(b64);
  return (
    <svg width={w} height={hh} className="overflow-visible">
      <path d={closedPath(st, w, hh)} fill="rgba(228,87,46,0.16)" fillRule="evenodd" />
      <path d={strokesPath(st, w, hh)} fill="none" stroke="#e4572e" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Teaser({ aspect }: { aspect: number }) {
  // The empty frame of today's shape: its proportions are the only hint.
  const [w, h] = artSize(aspect);
  return (
    <div className="relative rounded-xl paper-grid ring-2 ring-honey/70 shadow-[0_10px_40px_-12px_rgba(194,65,12,0.35)] flex items-center justify-center" style={{ width: w, height: h }}>
      <span className="font-display font-semibold text-[clamp(44px,12vh,84px)] text-honey">?</span>
      <span className="absolute -top-3 right-3 rounded-full bg-coral text-white text-[12px] font-bold px-2.5 py-0.5 tabular-nums">30 s</span>
    </div>
  );
}

export const Splash = () => {
  const [s, setS] = useState<DayState | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setS, () => setErr(true));
  }, []);

  const open = (e: MouseEvent) => requestExpandedMode(e.nativeEvent, 'game');

  return (
    <div className="h-full flex flex-col bg-paper honeycomb select-none">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div className="text-[11px] tracking-[0.2em] uppercase text-muted font-semibold truncate">
          Hive Atlas{s ? ` · #${s.day}` : ''}
          {s && <span className="max-[440px]:hidden">{` · ${s.label}`}</span>}
          {s ? ` · ${TIER_NAMES[s.tier as 1 | 2 | 3]}` : ''}
        </div>
        {s && (
          <div className="shrink-0 rounded-full bg-card ring-1 ring-line px-3 py-1 text-[12px] text-muted whitespace-nowrap">
            <b className="text-ink">{s.players}</b> {s.players === 1 ? 'player' : 'players'} today
            {s.streak > 0 && (
              <>
                {' '}· streak <b className="text-ink">{s.streak}</b>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 px-5 py-2">
        {/* yesterday's hive only once a few drawings stack up: one drawing on a coarse grid reads as a blob */}
        {s?.yesterday && s.yesterday.players >= 3 ? (
          <>
            <MiniHive hive={s.yesterday.hive} players={s.yesterday.players} aspect={s.yesterday.aspect} />
            <div className="text-[12px] text-muted text-center leading-tight">
              Yesterday's hive: {s.yesterday.players} {s.yesterday.players === 1 ? 'player' : 'players'} drew {s.yesterday.name}
            </div>
          </>
        ) : s?.you ? (
          <Mine b64={s.you.strokes} aspect={s.shape.aspect} />
        ) : s ? (
          <Teaser aspect={s.shape.aspect} />
        ) : null}
      </div>
      <div className="w-full max-w-[760px] mx-auto px-5 pb-4 bg-gradient-to-t from-paper via-paper/95 to-paper/0 pt-3">
        <h1 className="font-display text-[clamp(26px,5.2vw,40px)] leading-[1.05] font-semibold tracking-[-0.01em]">
          {s ? (
            <>
              Draw <span className="text-coral">{s.shape.name}</span> from memory.
            </>
          ) : err ? (
            'Draw the world from memory.'
          ) : (
            <span className="pulse-soft">Today's shape…</span>
          )}
        </h1>
        <div className="flex items-end justify-between gap-3 mt-2">
          <p className="text-[13px] text-muted leading-snug">
            {s
              ? s.you
                ? `You matched ${s.you.score}%. ${s.vote && !s.vote.yours ? "See how everyone drew it, then pick tomorrow's place." : 'See how everyone else drew it.'}`
                : `30 seconds, one try. Then see how all of Reddit drew it. Par is ${s.par}%.`
              : 'One shape a day. 30 seconds. Then see how everyone drew it.'}
          </p>
          <button className="h-11 px-6 rounded-full bg-coral text-white text-[15px] font-semibold shrink-0 shadow-[0_6px_18px_-6px_rgba(228,87,46,0.7)]" onClick={open}>
            {s?.you ? 'See the hive' : 'Start drawing'}
          </button>
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
