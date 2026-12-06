import './index.css';

import { StrictMode, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import type { DayState } from '../shared/api';
import { TIER_NAMES } from '../shared/days';
import { closedPath, decodeCounts, paintHive, strokesFromB64, strokesPath } from './lib/draw';

/** art box for the feed card: as large as the card allows, in the shape's proportions */
function artSize(aspect: number): [number, number] {
  const maxH = Math.max(96, Math.min(220, innerHeight * 0.42));
  const maxW = Math.max(120, Math.min(260, innerWidth * 0.36));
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
  return <canvas ref={ref} style={{ width: w, height: h, filter: 'blur(1px)' }} />;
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
    <div className="rounded-lg paper-grid ring-1 ring-line flex items-center justify-center" style={{ width: w, height: h }}>
      <span className="font-display text-[44px] text-muted/60">?</span>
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
    <div className="h-full flex flex-col justify-between px-5 py-4 bg-paper select-none">
      <div className="text-[11px] tracking-[0.2em] uppercase text-muted font-semibold">
        Hive Atlas{s ? ` · #${s.day} · ${s.label} · ${TIER_NAMES[s.tier as 1 | 2 | 3]}` : ''}
      </div>
      <div className="flex-1 min-h-0 flex items-center gap-5 py-3">
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-[28px] leading-[1.1] font-semibold">
            {s ? (
              <>
                Draw <span className="underline decoration-honey decoration-4 underline-offset-4">{s.shape.name}</span> from memory.
              </>
            ) : err ? (
              'Draw the world from memory.'
            ) : (
              <span className="pulse-soft">Today's shape…</span>
            )}
          </h1>
          <p className="text-[13px] text-muted mt-2">
            {s
              ? s.you
                ? `You matched ${s.you.score}%. See how everyone else drew it.`
                : `30 seconds, one try. Then see how all of Reddit drew it. Par is ${s.par}%.`
              : 'One shape a day. 30 seconds. Then see how everyone drew it.'}
          </p>
        </div>
        <div className="shrink-0 flex flex-col items-center gap-1">
          {s?.yesterday ? (
            <>
              <MiniHive hive={s.yesterday.hive} players={s.yesterday.players} aspect={s.yesterday.aspect} />
              <div className="text-[11px] text-muted text-center leading-tight max-w-[220px]">
                Yesterday {s.yesterday.players} drew {s.yesterday.name}
              </div>
            </>
          ) : s?.you ? (
            <Mine b64={s.you.strokes} aspect={s.shape.aspect} />
          ) : s ? (
            <Teaser aspect={s.shape.aspect} />
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="text-[12px] text-muted leading-snug">
          {s ? (
            <>
              <span className="whitespace-nowrap">
                <b className="text-ink">{s.players}</b> {s.players === 1 ? 'player' : 'players'} today
              </span>
              {s.streak > 0 && (
                <span className="whitespace-nowrap">
                  {' '}
                  · streak <b className="text-ink">{s.streak}</b>
                </span>
              )}
            </>
          ) : null}
        </div>
        <button className="h-11 px-6 rounded-full bg-ink text-paper text-[15px] font-semibold shrink-0" onClick={open}>
          {s?.you ? 'See the hive' : 'Start drawing'}
        </button>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
