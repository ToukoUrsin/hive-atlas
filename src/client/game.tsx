import '@fontsource-variable/fraunces/opsz.css';
import './index.css';

import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { showToast } from '@devvit/web/client';
import type { ArchiveResponse, DayState, FlairResponse, GalleryResponse, ShareResponse, StartResponse, SubmitResponse, VoteResponse } from '../shared/api';
import { NO_START } from '../shared/api';
import { NEAR_PAR, TIER_NAMES, TIME_LIMIT_MS, tierOf, weekdayOf } from '../shared/days';
import { MIN_FILL, drawingMask, fillOf, normalize, scoreParts, shapeMask, type Pt, type ShapeDef, type Stroke } from '../shared/geo';
import { getJSON, postJSON } from './lib/api';
import { REDDIT_GAME_URL } from '../shared/links';
import { strokesFromB64 } from './lib/draw';
import { DrawPad } from './components/DrawPad';
import { useFit } from './components/useFit';
import { Compare, CountUp, Hive, Histogram, Thumb } from './components/Views';
import { useCountdown } from './components/useCountdown';

const TIME_LIMIT = TIME_LIMIT_MS;
/** least enclosed area (share of the frame) that counts as an outline */

type Phase = 'loading' | 'draw' | 'result' | 'archive' | 'error';

type Pad = { start: number | null; strokes: Stroke[] };
const padKey = (day: number) => `hive-atlas:pad:${day}`;
function loadPad(day: number): Pad | null {
  try {
    const raw = localStorage.getItem(padKey(day));
    return raw ? (JSON.parse(raw) as Pad) : null;
  } catch {
    return null;
  }
}
function savePad(day: number, start: number | null, strokes: Stroke[]) {
  try {
    if (start === null && !strokes.length) localStorage.removeItem(padKey(day));
    else localStorage.setItem(padKey(day), JSON.stringify({ start, strokes }));
  } catch {
    /* storage blocked: the clock just lives in memory */
  }
}
function dropPad(day: number) {
  try {
    localStorage.removeItem(padKey(day));
  } catch {
    /* ignore */
  }
}

const OUTLINE_KEY = 'hive-atlas:outline';
function readOutlinePick(): boolean | null {
  try {
    const v = localStorage.getItem(OUTLINE_KEY);
    return v === null ? null : v === '1';
  } catch {
    return null;
  }
}
function saveOutlinePick(v: boolean) {
  try {
    localStorage.setItem(OUTLINE_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/** Views live in the browser history, so Back moves between them instead of leaving the game. */
type View = { v: 'day'; day: number | null } | { v: 'archive' };

function toast(text: string) {
  try {
    showToast(text);
  } catch {
    console.log(text);
  }
}

function Header({ s, right }: { s: DayState; right?: ReactNode }) {
  return (
    <header className="flex items-center justify-between px-4 pt-3 pb-2 shrink-0">
      <div className="leading-tight">
        <div className="text-[11px] tracking-[0.18em] uppercase text-muted font-semibold">
          Hive Atlas · #{s.day} · {s.label}
        </div>
        <div className="font-display text-[22px] font-semibold">
          {s.shape.name} <span className="text-[13px] font-sans font-medium text-muted align-middle">· {TIER_NAMES[s.tier as 1 | 2 | 3]}</span>
        </div>
      </div>
      {right}
    </header>
  );
}

function DrawScreen({ s, onDone, busy }: { s: DayState; onDone: (strokes: Stroke[], ms: number) => void; busy: boolean }) {
  // The pad and the clock survive a reload: one try really is one try.
  const saved = useState(() => loadPad(s.day))[0];
  const [strokes, setStrokes] = useState<Stroke[]>(saved?.strokes ?? []);
  // the server keeps the clock too: with the browser's storage cleared, a reload resumes it from there
  const [started, setStarted] = useState<number | null>(() => saved?.start ?? (s.startedAgo !== null && s.startedAgo !== undefined ? Date.now() - s.startedAgo : null));
  const onFirstTouch = useCallback(() => {
    setStarted((t) => {
      if (t !== null) return t;
      if (s.loggedIn) {
        postJSON<StartResponse>('/api/start', { day: s.day }).then(
          (r) => {
            if (r.startedAgo > 0) setStarted(Date.now() - r.startedAgo);
          },
          () => {}
        );
      }
      return Date.now();
    });
  }, [s.day, s.loggedIn]);
  useEffect(() => {
    savePad(s.day, started, strokes);
  }, [s.day, started, strokes]);
  const [now, setNow] = useState(() => Date.now());
  const [fitRef, fit] = useFit<HTMLDivElement>(s.shape.aspect, 640, 9999, true);
  // On a phone the pad leans toward the screen's shape, so it is not always in the place's
  // proportions. Before scoring, points go back to the place's own frame, so a drawing with
  // the right proportions on screen keeps them.
  const toFrame = useCallback(
    (st: Stroke[]): Stroke[] => {
      const sx = fit.w / s.shape.aspect;
      const sy = fit.h;
      const m = Math.max(sx, sy);
      if (!m || Math.abs(sx - sy) < 0.5) return st;
      return st.map((k) => k.map(([x, y]) => [(x * sx) / m, (y * sy) / m] as Pt));
    },
    [fit.w, fit.h, s.shape.aspect]
  );
  const framed = useMemo(() => toFrame(strokes), [toFrame, strokes]);
  // the place's own frame inside the pad, dashed, when the pad is a different shape
  const gw = Math.min(fit.w, fit.h * s.shape.aspect);
  const gh = gw / s.shape.aspect;
  const guide = fit.w > 0 && (fit.w - gw > 6 || fit.h - gh > 6);
  const fill = useMemo(() => fillOf(framed), [framed]);
  const valid = !!normalize(framed) && fill >= MIN_FILL;
  // a drawing far smaller than the frame gets its own hint, not "close your outline"
  const span = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of framed)
      for (const [x, y] of k) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    return x1 >= x0 ? Math.max(x1 - x0, y1 - y0) : 0;
  }, [framed]);
  const tooSmall = !valid && strokes.length > 0 && span < 0.4;
  const sent = useRef(false);
  useEffect(() => {
    if (!busy) sent.current = false;
  }, [busy]);

  const finish = useCallback(() => {
    if (sent.current || !valid) return;
    sent.current = true;
    onDone(framed, started ? Math.min(TIME_LIMIT, Date.now() - started) : 0);
  }, [framed, started, onDone, valid]);

  // Undo and Clear never stop the clock once it has started.
  const setPad = useCallback((next: Stroke[]) => setStrokes(next), []);
  const expire = useRef<() => void>(() => {});
  const live = useRef<Stroke | null>(null);
  const onLive = useCallback((st: Stroke | null) => {
    live.current = st;
  }, []);
  useLayoutEffect(() => {
    expire.current = () => {
      if (sent.current) return;
      // a stroke still under the finger when time runs out is part of the drawing
      const cur = live.current;
      const all = cur && cur.length > 1 ? [...strokes, cur.slice()] : strokes;
      const allFramed = toFrame(all);
      const ok = !!normalize(allFramed) && fillOf(allFramed) >= MIN_FILL;
      if (ok) {
        live.current = null;
        // time is up: whatever is on the pad is the try (an open line is closed with a straight edge)
        if (all !== strokes) toast("Time's up. Your drawing was scored as it is.");
        sent.current = true;
        if (all !== strokes) setStrokes(all);
        onDone(allFramed, TIME_LIMIT);
      } else {
        // nothing scorable drawn, so nothing was revealed: the clock starts again at the next touch
        live.current = null;
        setStrokes([]);
        setStarted(null);
        toast(
          all.length
            ? "Time's up, but the drawing was too small or thin to score. Draw the outline bigger, filling the frame. The clock restarts when you draw."
            : "Time's up with nothing on the pad. The clock restarts when you draw."
        );
      }
    };
  });

  useEffect(() => {
    if (!started) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t - started >= TIME_LIMIT) expire.current();
    }, 100);
    return () => clearInterval(id);
  }, [started]);

  // now can lag the first touch by one tick: never show more than the limit
  const left = started ? Math.min(TIME_LIMIT, Math.max(0, TIME_LIMIT - (now - started))) : TIME_LIMIT;

  return (
    <div className="flex flex-col h-full">
      <Header
        s={s}
        right={
          <div className="text-right">
            <div className={`font-display text-[26px] tabular-nums leading-none ${left < 8000 && started ? 'text-coral' : ''}`}>
              {Math.ceil(left / 1000)}
            </div>
            <div className="text-[11px] text-muted">seconds</div>
          </div>
        }
      />
      <div className="mx-4 h-1 rounded-full bg-line overflow-hidden shrink-0">
        <div className="h-full bg-coral transition-[width] duration-100 ease-linear" style={{ width: `${(left / TIME_LIMIT) * 100}%` }} />
      </div>
      <div ref={fitRef} className="flex-1 min-h-0 flex items-center justify-center px-4 py-3">
        <div className="relative rounded-xl paper-grid shadow-[0_1px_0_var(--color-line),0_8px_24px_rgba(29,36,51,0.08)] ring-1 ring-line" style={{ width: fit.w, height: fit.h }}>
          {guide && (
            <div
              className="absolute pointer-events-none rounded-md border-2 border-dashed border-honey"
              style={{ width: gw - 8, height: gh - 8, left: (fit.w - gw) / 2 + 4, top: (fit.h - gh) / 2 + 4 }}
            />
          )}
          {!strokes.length && !started && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
              <div className="flex flex-col items-center rounded-xl bg-card/90 px-4 py-3">
              <div className="font-display text-[20px] leading-snug">
                Draw the outline of <b>{s.shape.name}</b>
              </div>
              <div className="text-[13px] text-muted mt-2 max-w-[260px]">
                Any size, anywhere{guide ? ' in the dashed frame' : ''}. {s.shape.parts > 1 ? 'Islands count.' : 'Skip the islands.'}
                <br />
                The 30 s start at your first touch.
              </div>
              </div>
            </div>
          )}
          <DrawPad w={fit.w} h={fit.h} strokes={strokes} onStrokes={setPad} onStart={onFirstTouch} disabled={busy} onLive={onLive} />
        </div>
      </div>
      {strokes.length > 0 && !valid && !busy && (
        <div className={`px-4 pb-2 text-center text-[13px] shrink-0 ${tooSmall ? 'text-coral' : 'text-muted'}`}>
          {tooSmall
            ? `Too small to score. Draw it bigger${guide ? ', filling the dashed frame' : ''}.`
            : 'Close your outline to finish early. At 0 s the pad is scored as it is, open or not.'}
        </div>
      )}
      <div className="flex gap-2 px-4 pb-4 shrink-0">
        <button
          className="h-12 px-4 rounded-full border border-line bg-card text-[15px] disabled:opacity-40"
          disabled={!strokes.length || busy}
          onClick={() => setPad(strokes.slice(0, -1))}
        >
          Undo
        </button>
        <button
          className="h-12 px-4 rounded-full border border-line bg-card text-[15px] disabled:opacity-40"
          disabled={!strokes.length || busy}
          onClick={() => setPad([])}
        >
          Clear
        </button>
        <button
          className="flex-1 h-12 rounded-full bg-ink text-paper text-[16px] font-semibold disabled:opacity-35 transition-opacity"
          disabled={!valid || busy}
          onClick={finish}
        >
          {busy ? 'Scoring…' : 'Done'}
        </button>
      </div>
    </div>
  );
}

const NEAR = NEAR_PAR;

function verdict(score: number, par: number): string {
  if (score >= 85) return 'Cartographer grade.';
  if (score >= 70) return 'Anyone would recognise it.';
  if (score - par >= 10) return 'Clearly better than a blob.';
  if (score - par > NEAR) return 'Better than a blob.';
  if (score > par) return 'Just past par. Beat it by ' + (NEAR + 1) + ' to join the hive.';
  if (score >= par - NEAR) return 'No better than a plain shape. The coastline is where the points are.';
  return 'A tough one. Tomorrow is a new place.';
}

function ResultScreen({ s, onArchive, onToday, onState }: { s: DayState; onArchive: () => void; onToday: () => void; onState: (s: DayState) => void }) {
  const r = s.reveal!;
  const you = s.you!;
  const strokes = useMemo(() => strokesFromB64(you.strokes), [you.strokes]);
  const [fitRef, fit] = useFit<HTMLDivElement>(s.shape.aspect, 340, 300);
  const [hiveRef, hiveFit] = useFit<HTMLDivElement>(s.shape.aspect, 300, 260);
  const [showOutline, setShowOutlineRaw] = useState(false);
  const [outlineReady, setOutlineReady] = useState(false);
  const outlinePick = useRef<boolean | null>(readOutlinePick());
  const setShowOutline = useCallback((f: (v: boolean) => boolean) => {
    setShowOutlineRaw((v) => {
      const n = f(v);
      outlinePick.current = n;
      saveOutlinePick(n);
      return n;
    });
  }, []);
  const [morph, setMorph] = useState(0);
  const morphing = useRef(false);
  const playMorph = useCallback(() => {
    if (morphing.current) return;
    morphing.current = true;
    const t0 = performance.now();
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
    const step = (now: number) => {
      const e = now - t0;
      const v = e < 900 ? ease(e / 900) : e < 1900 ? 1 : e < 2800 ? ease(1 - (e - 1900) / 900) : 0;
      setMorph(v);
      if (e < 2800) requestAnimationFrame(step);
      else morphing.current = false;
    };
    requestAnimationFrame(step);
  }, []);
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const galleryRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (gallery) galleryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [gallery]);
  const [busy, setBusy] = useState<string | null>(null);
  const countdown = useCountdown(s.msToNext);
  const delta = you.score - s.par;
  // the two halves of the score, recomputed here from the same shared code the server scores with
  const parts = useMemo(() => {
    const m = drawingMask(strokes, true);
    return m ? scoreParts(m, shapeMask({ ...r.outline, id: '', name: '', kind: '', tier: 1, source: '' } as ShapeDef)) : null;
  }, [strokes, r.outline]);
  const isToday = s.day === s.today;

  useEffect(() => {
    // the outline fades in once, unless you chose to hide it before
    const t = setTimeout(() => {
      setShowOutlineRaw(outlinePick.current ?? true);
      setOutlineReady(true);
    }, 2600);
    return () => clearTimeout(t);
  }, []);

  const share = async () => {
    if (busy) return;
    setBusy('share');
    try {
      const res = await postJSON<ShareResponse>('/api/share', { day: s.day });
      toast(res.message);
      if (res.ok) onState({ ...s, reveal: { ...r, commented: true } });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const flair = async () => {
    if (busy) return;
    setBusy('flair');
    try {
      const res = await postJSON<FlairResponse>('/api/flair', { on: !s.flair });
      toast(res.message);
      onState({ ...s, flair: res.on });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const loadGallery = async () => {
    if (busy) return;
    setBusy('gallery');
    try {
      setGallery(await getJSON<GalleryResponse>(`/api/gallery?day=${s.day}`));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <Header
        s={s}
        right={
          <button className="text-[13px] font-medium underline underline-offset-4 decoration-line" onClick={onArchive}>
            Past puzzles
          </button>
        }
      />
      <section className="mx-4 rounded-2xl bg-card ring-1 ring-line p-4">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="font-display text-[54px] leading-none tabular-nums">
              <CountUp to={you.score} />
              <span className="text-[28px]">%</span>
            </div>
            <div className="text-[13px] text-muted mt-1" title={parts ? `area ${parts.area}% · outline ${parts.outline}%` : undefined}>
              match with the real shape
            </div>
            <div className="font-display text-[15px] mt-1 rise" style={{ animationDelay: '1.6s' }}>{verdict(you.score, s.par)}</div>
          </div>
          <div className="text-right rise" style={{ animationDelay: '1.4s' }}>
            <div className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-semibold ${delta > NEAR ? 'bg-ink text-paper' : 'bg-line text-ink'}`}>
              {delta > NEAR ? `beat par by ${delta}` : delta >= -NEAR ? 'on par' : `${-delta} short of par`}
            </div>
            <div className="text-[12px] text-muted mt-1">par {s.par}% = a plain {s.parKind}</div>
          </div>
        </div>
        <div ref={fitRef} className="mt-4 h-[300px] flex items-center justify-center">
          <Compare w={fit.w} h={fit.h} strokes={strokes} outline={r.outline} morph={morph} />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[12px] text-muted mt-2">
          <span><span className="inline-block w-3 h-[3px] bg-coral align-middle mr-1" />you</span>
          <span><span className="inline-block w-3 h-[2px] bg-ink align-middle mr-1" />{s.shape.name}</span>
          <button className="ml-1 rounded-full bg-honey/40 ring-1 ring-honey px-3 py-1 text-ink font-semibold" onClick={playMorph}>
            Morph yours into {s.shape.name}
          </button>
        </div>
      </section>

      <section className="mx-4 mt-3 rounded-2xl bg-card ring-1 ring-line p-4 rise" style={{ animationDelay: '0.9s' }}>
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[20px] font-semibold">The hive</h2>
          <div className="text-[13px] text-muted text-right">
            {r.hivePlayers === r.players ? `${r.players} ${r.players === 1 ? 'drawing' : 'drawings'}` : `${r.hivePlayers} of ${r.players} drawings`}
          </div>
        </div>
        <p className="text-[13px] text-muted mt-1">
          Every drawing that beat par by {NEAR + 1}+, stacked into one map. Darker = more people drew there.
        </p>
        {!r.inHive && (
          <p className="text-[13px] mt-2 rounded-lg bg-line/60 px-3 py-2">
            {r.hiveBlock === 'simple'
              ? `Yours is scored but not in the hive: it has fewer than 5 corners, and a triangle or a box does not shape the map.`
              : `Yours is scored but not in the hive: beat par by ${NEAR + 1} or more to get in.`}
          </p>
        )}
        {r.hivePlayers === 0 && (
          <p className="text-[14px] mt-3">No drawing of {s.shape.name} has beaten par yet, so the hive is empty.</p>
        )}
        <div ref={hiveRef} className={`mt-3 h-[260px] flex items-center justify-center ${r.hivePlayers === 0 ? 'hidden' : ''}`}>
          <Hive w={hiveFit.w} h={hiveFit.h} hive={r.hive} players={r.hivePlayers} outline={r.outline} showOutline={showOutline} />
        </div>
        <div className={`flex items-center justify-between mt-3 ${r.hivePlayers === 0 ? 'hidden' : ''}`}>
          <button
            className={`text-[13px] font-medium underline underline-offset-4 decoration-line transition-opacity ${outlineReady ? '' : 'opacity-0 pointer-events-none'}`}
            onClick={() => setShowOutline((v) => !v)}
          >
            {showOutline ? 'Hide' : 'Show'} the real outline
          </button>
          <div className="text-[13px]">
            Hive drawing: <b>{r.hiveScore}%</b>
          </div>
        </div>
        {r.players > 1 && (
          <div className="mt-4">
            <div className="text-[13px] mb-2">
              {r.rank !== null && (
                <>
                  {r.counted ? 'Rank' : 'You would rank'} <b>{r.rank}</b> of {r.counted ? r.players : r.players + 1}                </>
              )}
              {r.tied > 0 && <span className="text-muted"> · tied with {r.tied} {r.tied === 1 ? 'other' : 'others'}</span>}
              {r.beat !== null && r.players >= 10 && <span className="text-muted"> · better than {r.beat}% of players</span>}
            </div>
            <Histogram hist={r.hist} you={you.score} par={s.par} />
          </div>
        )}
        {r.top.length > 0 && (
          <ol className="mt-4 text-[13px] divide-y divide-line">
            {r.top.map((t, i) => (
              <li key={i} className="flex justify-between py-1.5">
                <span>
                  <span className="text-muted tabular-nums mr-2">{i + 1}</span>u/{t.name}
                </span>
                <b className="tabular-nums">{t.score}%</b>
              </li>
            ))}
          </ol>
        )}
      </section>

      {s.loggedIn && (
        <section className="mx-4 mt-3 grid grid-cols-2 gap-2 rise" style={{ animationDelay: '1.2s' }}>
          <button
            className="h-12 rounded-full bg-ink text-paper text-[14px] font-semibold disabled:opacity-50"
            disabled={!!busy || r.commented}
            onClick={share}
          >
            {r.commented ? 'Shared in comments' : busy === 'share' ? 'Posting…' : 'Share in comments'}
          </button>
          <button className="h-12 rounded-full border border-line bg-card text-[14px] disabled:opacity-50" disabled={!!busy} onClick={loadGallery}>
            {busy === 'gallery' ? 'Loading…' : "Others' drawings"}
          </button>
        </section>
      )}
      {!s.loggedIn && (
        <p className="mx-4 mt-3 text-[13px] text-muted text-center">
          {import.meta.env.VITE_PREVIEW === '1'
            ? 'Your drawing is scored but not saved: this web preview adds at most 10 drawings of a puzzle a day from one network address to the hive, so this one has no streak, sharing or gallery.'
            : 'Log in to Reddit to add your drawing to the hive and keep a streak.'}
        </p>
      )}

      {isToday && s.vote && <VoteCard s={s} onState={onState} />}

      {gallery && (
        <section ref={galleryRef} className="mx-4 mt-3 rounded-2xl bg-card ring-1 ring-line p-4 scroll-mt-3">
          <h2 className="font-display text-[18px] font-semibold">Others in the hive</h2>
          {gallery.items.length === 0 ? (
            <p className="text-[13px] text-muted mt-2">No one else is in the hive yet. Check back later today.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 mt-3">
              {gallery.items.map((g, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="h-[96px] flex items-center">
                    <Thumb strokes={strokesFromB64(g.strokes)} aspect={s.shape.aspect} />
                  </div>
                  <div className="text-[11px] text-muted truncate max-w-full">u/{g.name}</div>
                  <div className="text-[12px] font-semibold">{g.score}%</div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="mx-4 mt-3 mb-6 rounded-2xl bg-card ring-1 ring-line p-4 flex items-center justify-between gap-3">
        <div>
          {isToday && !s.loggedIn ? (
            <div className="text-[13px] text-muted">
              Streaks count for saved plays. Next shape in {countdown} · {weekdayOf(s.today + 1)}, {TIER_NAMES[tierOf(s.today + 1)].toLowerCase()}
            </div>
          ) : isToday ? (
            <>
              <div className="text-[15px]">
                <b>{s.streak}</b>-day streak{s.bestStreak > s.streak ? <span className="text-muted"> · best {s.bestStreak}</span> : null}
              </div>
              <div className="text-[13px] text-muted">
                Next shape in {countdown} · {weekdayOf(s.today + 1)}, {TIER_NAMES[tierOf(s.today + 1)].toLowerCase()}
              </div>
            </>
          ) : (
            <div className="text-[13px] text-muted">Past puzzle. Only today's counts for your streak.</div>
          )}
        </div>
        {!isToday && (
          <button className="h-10 px-4 rounded-full border border-line text-[13px] shrink-0" onClick={onToday}>
            Today's puzzle
          </button>
        )}
        {s.loggedIn && isToday && (
          <button className="h-10 px-4 rounded-full border border-line text-[13px] shrink-0 disabled:opacity-50" disabled={!!busy} onClick={flair}>
            {s.flair ? 'Streak flair: on' : 'Show streak as flair'}
          </button>
        )}
      </section>
    </div>
  );
}

function VoteCard({ s, onState }: { s: DayState; onState: (s: DayState) => void }) {
  const v = s.vote!;
  const [busy, setBusy] = useState<string | null>(null);
  const voted = !!v.yours;
  const cast = async (id: string) => {
    if (busy || voted) return;
    setBusy(id);
    try {
      const res = await postJSON<VoteResponse>('/api/vote', { shape: id });
      // the ring and the percentages already show a counted vote; a toast would cover the hive row
      if (res.vote.yours !== id) toast(res.message);
      onState({ ...s, vote: res.vote });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const lead = Math.max(...v.options.map((o) => o.votes));
  return (
    <section className="mx-4 mt-3 rounded-2xl bg-card ring-1 ring-line p-4 rise" style={{ animationDelay: '1.4s' }}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-[20px] font-semibold">Pick tomorrow's place</h2>
        {voted && (
          <div className="text-[13px] text-muted shrink-0">
            {v.total} {v.total === 1 ? 'vote' : 'votes'}
          </div>
        )}
      </div>
      <p className="text-[13px] text-muted mt-1">
        {v.weekday} is {TIER_NAMES[v.tier as 1 | 2 | 3].toLowerCase()}. At midnight UTC the app posts the place with the most votes.
      </p>
      <div className="mt-3 grid gap-2">
        {v.options.map((o) => {
          const pct = v.total ? Math.round((o.votes / v.total) * 100) : 0;
          const mine = v.yours === o.id;
          return (
            <button
              key={o.id}
              disabled={voted || !s.loggedIn || !!busy}
              onClick={() => cast(o.id)}
              className={`relative h-12 rounded-xl overflow-hidden px-4 flex items-center justify-between text-left ring-1 ${mine ? 'ring-coral ring-2' : 'ring-line'} ${voted || !s.loggedIn ? 'cursor-default' : 'active:scale-[0.99]'}`}
            >
              {voted && <span className="absolute inset-y-0 left-0 bg-honey/30" style={{ width: `${pct}%` }} />}
              <span className="relative text-[15px] font-medium">
                {o.name}
                <span className="text-[12px] text-muted font-normal ml-2">{o.kind}</span>
              </span>
              <span className="relative text-[13px] tabular-nums">
                {voted ? (
                  <>
                    {o.votes > 0 && o.votes === lead && <span className="text-muted mr-2">leading</span>}
                    <b>{pct}%</b>
                  </>
                ) : busy === o.id ? (
                  'Voting…'
                ) : s.loggedIn ? (
                  <span className="rounded-full bg-ink text-paper px-3 py-1 text-[12px] font-semibold">Vote</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[12px] text-muted mt-2">
        {voted
          ? `Your pick: ${v.options.find((o) => o.id === v.yours)?.name ?? '?'}. One vote a day; a tie goes to the place listed first.`
          : s.loggedIn
            ? 'One vote a day. You see the count after you vote.'
            : import.meta.env.VITE_PREVIEW === '1'
              ? 'Saved drawings can vote.'
              : 'Log in to Reddit to vote.'}
      </p>
    </section>
  );
}

function ArchiveScreen({ onPick, onBack }: { onPick: (day: number) => void; onBack: () => void }) {
  const [data, setData] = useState<ArchiveResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    getJSON<ArchiveResponse>('/api/archive').then(setData, (e: Error) => setErr(e.message));
  }, []);
  return (
    <div className="h-full overflow-y-auto">
      <header className="flex items-center justify-between px-4 pt-3 pb-2">
        <h1 className="font-display text-[22px] font-semibold">Past puzzles</h1>
        <button className="text-[13px] font-medium underline underline-offset-4 decoration-line" onClick={onBack}>
          Back
        </button>
      </header>
      {err && <p className="px-4 text-coral text-[14px]">{err}</p>}
      {!data && !err && <p className="px-4 text-muted text-[14px] pulse-soft">Loading…</p>}
      <ul className="mx-4 mb-6 rounded-2xl bg-card ring-1 ring-line divide-y divide-line">
        {data && data.items.filter((it) => it.day !== data.today).length === 0 && (
          <li className="px-4 py-3 text-[14px] text-muted">No past puzzles yet. Today's is #{data.today}.</li>
        )}
        {data?.items.filter((it) => it.day !== data.today).map((it) => (
          <li key={it.day}>
            <button className="w-full flex items-center justify-between px-4 py-3 text-left" onClick={() => onPick(it.day)}>
              <div>
                <div className="text-[11px] tracking-[0.14em] uppercase text-muted">
                  #{it.day} · {it.label} · {TIER_NAMES[it.tier as 1 | 2 | 3]}
                </div>
                <div className="font-display text-[17px]">{it.name}</div>
              </div>
              <div className="text-right">
                <div className="text-[15px] font-semibold tabular-nums">{it.yourScore === null ? 'Play' : `${it.yourScore}%`}</div>
                <div className="text-[11px] text-muted">{it.players} played</div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const App = () => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [state, setState] = useState<DayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stateRef = useRef<DayState | null>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const load = useCallback(async (day?: number) => {
    setPhase('loading');
    try {
      const s = await getJSON<DayState>(day ? `/api/state?day=${day}` : '/api/state');
      setState(s);
      setPhase(s.you ? 'result' : 'draw');
    } catch (e) {
      setError((e as Error).message);
      setPhase('error');
    }
  }, []);

  const show = useCallback(
    (view: View) => {
      if (view.v === 'archive') return setPhase('archive');
      const cur = stateRef.current;
      if (cur && (view.day ?? cur.today) === cur.day) setPhase(cur.you ? 'result' : 'draw');
      else void load(view.day ?? undefined);
    },
    [load]
  );
  const go = useCallback(
    (view: View) => {
      try {
        history.pushState(view, '');
      } catch {
        /* history blocked: still switch views */
      }
      show(view);
    },
    [show]
  );
  useEffect(() => {
    try {
      history.replaceState({ v: 'day', day: null } satisfies View, '');
    } catch {
      /* ignore */
    }
    const onPop = (e: PopStateEvent) => show((e.state as View | null) ?? { v: 'day', day: null });
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, [show]);

  useEffect(() => {
    getJSON<DayState>('/api/state').then(
      (s) => {
        setState(s);
        setPhase(s.you ? 'result' : 'draw');
      },
      (e: Error) => {
        setError(e.message);
        setPhase('error');
      }
    );
  }, []);

  const submit = useCallback(
    async (strokes: Stroke[], ms: number) => {
      if (!state || busy) return;
      setBusy(true);
      try {
        const url = state.loggedIn ? '/api/submit' : '/api/try';
        const send = () => postJSON<SubmitResponse>(url, { day: state.day, strokes, ms });
        // if the start call never reached the server, it starts the clock on this send: send once more
        const res = await send().catch((e: Error) => (e.message === NO_START ? send() : Promise.reject(e)));
        dropPad(state.day);
        setState(res.state);
        setPhase('result');
      } catch (e) {
        toast((e as Error).message);
        setPhase('draw');
        setState({ ...state });
      } finally {
        setBusy(false);
      }
    },
    [state, busy]
  );

  const preview = import.meta.env.VITE_PREVIEW === '1';
  return (
    <div className={`h-full max-w-[640px] mx-auto ${preview ? 'flex flex-col' : ''}`}>
      <div className={preview ? 'flex-1 min-h-0' : 'h-full'}>
      {phase === 'loading' && (
        <div className="h-full flex items-center justify-center">
          <div className="font-display text-[20px] text-muted pulse-soft">Unrolling the map…</div>
        </div>
      )}
      {phase === 'error' && (
        <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="font-display text-[20px]">The map would not load.</div>
          <div className="text-[13px] text-muted">{error}</div>
          <button className="h-11 px-5 rounded-full bg-ink text-paper" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {phase === 'draw' && state && <DrawScreen key={state.day} s={state} onDone={submit} busy={busy} />}
      {phase === 'result' && state && (
        <ResultScreen key={state.day} s={state} onState={setState} onArchive={() => go({ v: 'archive' })} onToday={() => go({ v: 'day', day: null })} />
      )}
      {phase === 'archive' && (
        <ArchiveScreen
          onPick={(d) => go({ v: 'day', day: d })}
          onBack={() => ((history.state as View | null)?.v === 'archive' ? history.back() : show({ v: 'day', day: state?.day ?? null }))}
        />
      )}
      </div>
      {preview && (
        <a href={REDDIT_GAME_URL} className="block shrink-0 text-center text-[12px] py-1.5 px-3" style={{ background: '#1d2433', color: '#fff8ec' }}>
          Web preview. The real game is on Reddit, a new post every day: play it in r/HiveAtlas →
        </a>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
