import './index.css';

import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { showToast } from '@devvit/web/client';
import type { ArchiveResponse, DayState, FlairResponse, GalleryResponse, ShareResponse, SubmitResponse } from '../shared/api';
import { TIER_NAMES, tierOf, weekdayOf } from '../shared/days';
import { joinStrokes, normalize, type Stroke } from '../shared/geo';
import { getJSON, postJSON } from './lib/api';
import { REDDIT_GAME_URL } from '../shared/links';
import { strokesFromB64 } from './lib/draw';
import { DrawPad } from './components/DrawPad';
import { useFit } from './components/useFit';
import { Compare, CountUp, Hive, Histogram, Thumb } from './components/Views';
import { useCountdown } from './components/useCountdown';

const TIME_LIMIT = 30_000;
/** least enclosed area (share of the frame) that counts as an outline */
const MIN_AREA = 0.02;

function enclosedArea(strokes: Stroke[]): number {
  let total = 0;
  for (const p of joinStrokes(strokes)) {
    let a = 0;
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i]!;
      const [x2, y2] = p[(i + 1) % p.length]!;
      a += x1 * y2 - x2 * y1;
    }
    total += Math.abs(a) / 2;
  }
  return total;
}

type Phase = 'loading' | 'draw' | 'result' | 'archive' | 'error';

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
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [fitRef, fit] = useFit<HTMLDivElement>(s.shape.aspect, 640);
  const valid = !!normalize(strokes) && enclosedArea(strokes) >= MIN_AREA;
  const sent = useRef(false);
  useEffect(() => {
    if (!busy) sent.current = false;
  }, [busy]);

  const finish = useCallback(() => {
    if (sent.current || !normalize(strokes) || enclosedArea(strokes) < MIN_AREA) return;
    sent.current = true;
    onDone(strokes, started ? Date.now() - started : 0);
  }, [strokes, started, onDone]);

  // Undo/Clear back to an empty pad also resets the clock: it starts again at the next touch.
  const setPad = useCallback((next: Stroke[]) => {
    setStrokes(next);
    if (!next.length) setStarted(null);
  }, []);
  const expire = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    expire.current = () => {
      if (valid) finish();
      else {
        // nothing scoreable when the clock ran out: nothing was revealed, so start over
        setStrokes([]);
        setStarted(null);
        toast("Time's up and there was no outline to score. Try again.");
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

  const left = started ? Math.max(0, TIME_LIMIT - (now - started)) : TIME_LIMIT;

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
          {!strokes.length && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
              <div className="font-display text-[20px] leading-snug">
                Draw the outline of <b>{s.shape.name}</b>
              </div>
              <div className="text-[13px] text-muted mt-2 max-w-[260px]">
                Fill the frame. Lift your finger anytime and keep going. {s.shape.parts > 1 ? 'Islands count.' : 'Mainland only, skip the islands.'} The clock starts when you touch.
              </div>
            </div>
          )}
          <DrawPad w={fit.w} h={fit.h} strokes={strokes} onStrokes={setPad} onStart={() => setStarted((t) => t ?? Date.now())} disabled={busy} />
        </div>
      </div>
      {strokes.length > 0 && !valid && !busy && (
        <div className="px-4 pb-2 text-center text-[13px] text-muted shrink-0">Draw a closed outline to finish.</div>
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

function verdict(score: number, par: number): string {
  if (score >= 85) return 'Cartographer grade.';
  if (score >= 70) return 'Anyone would recognise it.';
  if (score - par >= 10) return 'Clearly better than a blob.';
  if (score > par) return 'Just beat the blob.';
  if (score === par) return 'Tied with the blob.';
  if (score >= 25) return 'Abstract, but brave.';
  return 'Bold new borders.';
}

function ResultScreen({ s, onArchive, onState }: { s: DayState; onArchive: () => void; onState: (s: DayState) => void }) {
  const r = s.reveal!;
  const you = s.you!;
  const strokes = strokesFromB64(you.strokes);
  const [fitRef, fit] = useFit<HTMLDivElement>(s.shape.aspect, 340, 300);
  const [hiveRef, hiveFit] = useFit<HTMLDivElement>(s.shape.aspect, 300, 260);
  const [showOutline, setShowOutline] = useState(false);
  const [gallery, setGallery] = useState<GalleryResponse | null>(null);
  const galleryRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (gallery) galleryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [gallery]);
  const [busy, setBusy] = useState<string | null>(null);
  const countdown = useCountdown(s.msToNext);
  const delta = you.score - s.par;
  const isToday = s.day === s.today;

  useEffect(() => {
    const t = setTimeout(() => setShowOutline(true), 2600);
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
            <div className="text-[13px] text-muted mt-1">match with the real outline</div>
            <div className="font-display text-[15px] mt-1 rise" style={{ animationDelay: '1.6s' }}>{verdict(you.score, s.par)}</div>
          </div>
          <div className="text-right rise" style={{ animationDelay: '1.4s' }}>
            <div className={`inline-block rounded-full px-3 py-1 text-[13px] font-semibold ${delta >= 0 ? 'bg-ink text-paper' : 'bg-line text-ink'}`}>
              {delta > 0 ? `beat par by ${delta}` : delta === 0 ? 'on par' : `${-delta} short of par`}
            </div>
            <div className="text-[12px] text-muted mt-1">par {s.par}% = a plain {s.parKind}</div>
          </div>
        </div>
        <div ref={fitRef} className="mt-4 h-[300px] flex items-center justify-center">
          <Compare w={fit.w} h={fit.h} strokes={strokes} outline={r.outline} />
        </div>
        <div className="flex justify-center gap-4 text-[12px] text-muted mt-2">
          <span><span className="inline-block w-3 h-[3px] bg-coral align-middle mr-1" />you</span>
          <span><span className="inline-block w-3 h-[2px] bg-ink align-middle mr-1" />{s.shape.name}</span>
        </div>
      </section>

      <section className="mx-4 mt-3 rounded-2xl bg-card ring-1 ring-line p-4 rise" style={{ animationDelay: '0.9s' }}>
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[20px] font-semibold">The hive</h2>
          <div className="text-[13px] text-muted">
            {r.players} {r.players === 1 ? 'player' : 'players'} so far
          </div>
        </div>
        <p className="text-[13px] text-muted mt-1">
          Every drawing of {s.shape.name} stacked into one map. Darker = more people drew there; the dashed line is where most players agree.
        </p>
        <div ref={hiveRef} className="mt-3 h-[260px] flex items-center justify-center">
          <Hive w={hiveFit.w} h={hiveFit.h} hive={r.hive} players={r.players} outline={r.outline} showOutline={showOutline} />
        </div>
        <div className="flex items-center justify-between mt-3">
          <button className="text-[13px] font-medium underline underline-offset-4 decoration-line" onClick={() => setShowOutline((v) => !v)}>
            {showOutline ? 'Hide' : 'Show'} the real outline
          </button>
          <div className="text-[13px]">
            Hive drawing: <b>{r.hiveScore}%</b>
          </div>
        </div>
        {r.players > 1 && (
          <div className="mt-4">
            <div className="text-[13px] mb-2">
              {r.beat !== null && (
                <>
                  You beat <b>{r.beat}%</b> of players
                </>
              )}
              {r.rank !== null && <span className="text-muted"> · rank {r.rank} of {r.players}</span>}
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
        <p className="mx-4 mt-3 text-[13px] text-muted text-center">Log in to Reddit to add your drawing to the hive and keep a streak.</p>
      )}

      {gallery && (
        <section ref={galleryRef} className="mx-4 mt-3 rounded-2xl bg-card ring-1 ring-line p-4 scroll-mt-3">
          <h2 className="font-display text-[18px] font-semibold">How others drew {s.shape.name}</h2>
          {gallery.items.length === 0 ? (
            <p className="text-[13px] text-muted mt-2">Nobody else yet. Check back later today.</p>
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
          {isToday ? (
            <>
              <div className="text-[15px]">
                <b>{s.streak}</b>-day streak{s.bestStreak > s.streak ? <span className="text-muted"> · best {s.bestStreak}</span> : null}
              </div>
              <div className="text-[13px] text-muted">
                Next shape in {countdown} · {weekdayOf(s.today + 1)}, {TIER_NAMES[tierOf(s.today + 1)].toLowerCase()}
              </div>
            </>
          ) : (
            <div className="text-[13px] text-muted">Past puzzle · today's is waiting</div>
          )}
        </div>
        {s.loggedIn && isToday && (
          <button className="h-10 px-4 rounded-full border border-line text-[13px] shrink-0 disabled:opacity-50" disabled={!!busy} onClick={flair}>
            {s.flair ? 'Streak flair: on' : 'Show streak as flair'}
          </button>
        )}
      </section>
    </div>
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
        {data?.items.map((it) => (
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
        const res = await postJSON<SubmitResponse>(state.loggedIn ? '/api/submit' : '/api/try', { day: state.day, strokes, ms });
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
      {preview && (
        <a href={REDDIT_GAME_URL} className="block shrink-0 text-center text-[12px] bg-ink text-paper py-1.5 px-3">
          Web preview of a daily Reddit game. The real one, with the Reddit crowd, runs on Reddit →
        </a>
      )}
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
      {phase === 'result' && state && <ResultScreen key={state.day} s={state} onState={setState} onArchive={() => setPhase('archive')} />}
      {phase === 'archive' && <ArchiveScreen onPick={(d) => void load(d)} onBack={() => (state ? setPhase(state.you ? 'result' : 'draw') : void load())} />}
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
