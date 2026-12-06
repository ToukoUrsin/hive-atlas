// Game logic on top of a small key-value interface (Devvit Redis in production,
// an in-memory map in tests).
import shapesJson from '../../shared/shapes.json';
import {
  CELLS, EMOJI_KEY, GRID, boxMask, decodeStrokes, drawingMask, emojiCompare, encodeStrokes, fromB64, hiveMask,
  normalize, ovalMask, scoreOf, shapeMask, toB64, type ShapeDef, type Stroke,
} from '../../shared/geo';
import { dayOf, labelOf, makeSchedule, msUntilNextDay, tierOf, weekdayOf } from '../../shared/days';
import type { ArchiveItem, DayState, GalleryItem, Reveal, ShapeInfo } from '../../shared/api';

export interface Store {
  get(key: string): Promise<string | undefined | null>;
  set(key: string, value: string): Promise<unknown>;
  incrBy(key: string, n: number): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined | null>;
  hSet(key: string, values: Record<string, string>): Promise<unknown>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hIncrBy(key: string, field: string, n: number): Promise<number>;
  zAdd(key: string, ...m: { member: string; score: number }[]): Promise<unknown>;
  zRange(key: string, start: number, stop: number, opts?: { by: 'rank'; reverse?: boolean }): Promise<{ member: string; score: number }[]>;
  /** add n to u16 counters at the given cell indexes */
  addCounts(key: string, cells: number[]): Promise<void>;
  /** read all CELLS u16 counters */
  getCounts(key: string): Promise<Uint16Array>;
}

export const SHAPES = (shapesJson as unknown as { shapes: ShapeDef[] }).shapes;
const byId = new Map(SHAPES.map((s) => [s.id, s]));
const scheduleId = makeSchedule(SHAPES);
export function shapeForDay(day: number): ShapeDef {
  return byId.get(scheduleId(day))!;
}

const maskCache = new Map<string, Uint8Array>();
export function targetMask(s: ShapeDef): Uint8Array {
  let m = maskCache.get(s.id);
  if (!m) maskCache.set(s.id, (m = shapeMask(s)));
  return m;
}
const OVAL = ovalMask();
const BOX = boxMask();
export function parOf(s: ShapeDef): { par: number; parKind: 'oval' | 'box'; oval: number; box: number } {
  const t = targetMask(s);
  const oval = scoreOf(OVAL, t);
  const box = scoreOf(BOX, t);
  return oval >= box ? { par: oval, parKind: 'oval', oval, box } : { par: box, parKind: 'box', oval, box };
}

function info(s: ShapeDef): ShapeInfo {
  return { id: s.id, name: s.name, kind: s.kind, tier: s.tier, aspect: s.w / s.h, parts: s.parts.length };
}

function countsToB64(c: Uint16Array): string {
  const b = new Uint8Array(CELLS * 2);
  for (let i = 0; i < CELLS; i++) { b[2 * i] = c[i]! >> 8; b[2 * i + 1] = c[i]! & 255; }
  return toB64(b);
}

export type UserRec = { streak: number; best: number; last: number; plays: number; flair?: boolean };
async function getUser(st: Store, userId: string): Promise<UserRec> {
  const raw = await st.hGet('users', userId);
  return raw ? (JSON.parse(raw) as UserRec) : { streak: 0, best: 0, last: 0, plays: 0 };
}
function liveStreak(u: UserRec, today: number) {
  return u.last >= today - 1 ? u.streak : 0;
}

/** v: the scoring version a play was scored with; rescoreAll re-scores older plays from their saved strokes.
 *  1 = area only, 2 = area + outline F1 (even-odd fill), 3 = solid fill + outline F0.5 over every drawn line */
export const SCORE_V = 3;
type PlayRec = { s: number; k: string; n: string; t: number; at: number; v?: number };

export function validDay(day: unknown, today: number): day is number {
  return typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= today;
}

/** Why cleanInput refused a drawing, in words a player understands. */
export function inputProblem(strokes: unknown): string {
  if (!Array.isArray(strokes) || strokes.length === 0) return 'Draw the shape first.';
  if (strokes.length > 80) return 'That drawing has too many lines. Clear the pad and draw it again.';
  let n = 0;
  for (const s of strokes) n += Array.isArray(s) ? s.length : 0;
  if (n > 6000) return 'That drawing has too many points. Clear the pad and draw it again.';
  return 'That drawing could not be read. Clear the pad and draw it again.';
}

/** The day check, with a clear message for a malformed request. */
export function dayProblem(day: unknown, today: number): string | null {
  if (typeof day !== 'number' || !Number.isInteger(day)) return 'Bad request: send the day number and the drawing.';
  if (day < 1) return 'There is no puzzle for that day.';
  if (day > today) return 'That day is not open yet.';
  return null;
}

export function cleanInput(strokes: unknown): Stroke[] | null {
  if (!Array.isArray(strokes) || strokes.length === 0 || strokes.length > 80) return null;
  let total = 0;
  const out: Stroke[] = [];
  for (const s of strokes) {
    if (!Array.isArray(s)) return null;
    const st: Stroke = [];
    for (const p of s) {
      if (!Array.isArray(p) || p.length !== 2) return null;
      const [x, y] = p as unknown[];
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (x < -1 || x > 2 || y < -1 || y > 2) return null;
      st.push([x, y]);
    }
    total += st.length;
    if (total > 6000) return null;
    out.push(st);
  }
  return out;
}

async function reveal(st: Store, day: number, s: ShapeDef, userId: string | null, you: PlayRec | null): Promise<Reveal> {
  const [counts, histRaw, topRaw, commented] = await Promise.all([
    st.getCounts(`d:${day}:hive`),
    st.hGetAll(`d:${day}:hist`),
    st.zRange(`d:${day}:lb`, 0, 24, { by: 'rank', reverse: true }),
    userId ? st.hGet(`d:${day}:cm`, userId) : Promise.resolve(null),
  ]);
  const hist = new Array(10).fill(0) as number[];
  let players = 0, below = 0;
  for (const [k, v] of Object.entries(histRaw)) {
    const score = Number(k), n = Number(v);
    players += n;
    hist[Math.min(9, Math.floor(score / 10))]! += n;
    if (you && score < you.s) below += n;
  }
  let rank: number | null = null;
  let tied = 0;
  if (you) {
    let above = 0;
    for (const [k, v] of Object.entries(histRaw)) if (Number(k) > you.s) above += Number(v);
    rank = above + 1;
    tied = Math.max(0, Number(histRaw[String(you.s)] ?? 0) - (userId ? 1 : 0));
  }
  const names = topRaw.length ? await st.hMGet(`d:${day}:u`, topRaw.map((t) => t.member)) : [];
  // equal scores: whoever drew it first is listed first
  const top = topRaw
    .map((t, i) => {
      const rec = names[i] ? (JSON.parse(names[i]!) as PlayRec) : null;
      return { name: rec?.n ?? 'player', score: t.score, at: rec?.at ?? 0 };
    })
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, 5)
    .map(({ name, score }) => ({ name, score }));
  const hiveScore = scoreOf(hiveMask(counts, players), targetMask(s));
  return {
    outline: { w: s.w, h: s.h, parts: s.parts },
    hive: countsToB64(counts),
    hiveScore,
    players,
    hist,
    rank,
    tied,
    counted: !!userId,
    beat: you && players > 1 ? Math.round((below / (players - 1)) * 100) : null,
    top,
    commented: !!commented,
  };
}

export async function dayState(st: Store, now: number, day: number, userId: string | null, username: string | null): Promise<DayState> {
  const today = dayOf(now);
  const s = shapeForDay(day);
  const [playRaw, user, playersRaw] = await Promise.all([
    userId ? st.hGet(`d:${day}:u`, userId) : Promise.resolve(null),
    userId ? getUser(st, userId) : Promise.resolve(null),
    st.get(`d:${day}:n`),
  ]);
  const you = playRaw ? (JSON.parse(playRaw) as PlayRec) : null;
  let yesterday: DayState['yesterday'] = null;
  if (day === today && today > 1) {
    const ys = shapeForDay(today - 1);
    const yn = Number((await st.get(`d:${today - 1}:n`)) ?? 0);
    if (yn > 0) {
      const yc = await st.getCounts(`d:${today - 1}:hive`);
      yesterday = {
        day: today - 1, name: ys.name, players: yn, hive: countsToB64(yc),
        hiveScore: scoreOf(hiveMask(yc, yn), targetMask(ys)), aspect: ys.w / ys.h,
      };
    }
  }
  const p = parOf(s);
  return {
    type: 'day',
    day,
    today,
    label: labelOf(day),
    weekday: weekdayOf(day),
    tier: tierOf(day),
    shape: info(s),
    par: p.par,
    parKind: p.parKind,
    players: Number(playersRaw ?? 0),
    loggedIn: !!userId,
    username,
    streak: user ? liveStreak(user, today) : 0,
    bestStreak: user?.best ?? 0,
    flair: !!user?.flair,
    you: you ? { score: you.s, strokes: you.k, ms: you.t } : null,
    reveal: you ? await reveal(st, day, s, userId, you) : null,
    yesterday,
    msToNext: msUntilNextDay(now),
  };
}

export type SubmitResult = { ok: true; state: DayState; fresh: boolean } | { ok: false; status: number; message: string };

type Body = { day?: unknown; strokes?: unknown; ms?: unknown };
/** a request body that is not a JSON object (null, a number, a list) reads as an empty one */
const asBody = (b: unknown): Body => (b && typeof b === 'object' && !Array.isArray(b) ? (b as Body) : {});

export async function submit(st: Store, now: number, userId: string | null, username: string | null, raw: unknown): Promise<SubmitResult> {
  const body = asBody(raw);
  const today = dayOf(now);
  if (!userId) return { ok: false, status: 401, message: 'Log in to add your drawing to the hive.' };
  const dp = dayProblem(body.day, today);
  if (dp || !validDay(body.day, today)) return { ok: false, status: 400, message: dp ?? 'That day is not open yet.' };
  const day = body.day;
  const strokes = cleanInput(body.strokes);
  if (!strokes) return { ok: false, status: 400, message: inputProblem(body.strokes) };
  const norm = normalize(strokes);
  const mask = drawingMask(strokes);
  if (!norm || !mask) return { ok: false, status: 400, message: 'That drawing is too small. Fill the frame.' };
  const s = shapeForDay(day);
  const score = scoreOf(mask, targetMask(s));
  const ms = typeof body.ms === 'number' && Number.isFinite(body.ms) ? Math.max(0, Math.min(600_000, Math.round(body.ms))) : 0;
  const rec: PlayRec = { s: score, k: toB64(encodeStrokes(norm)), n: username ?? 'player', t: ms, at: now, v: SCORE_V };
  // One play per user per day: the first write wins, a double submit returns the stored play.
  const fresh = (await st.hSetNX(`d:${day}:u`, userId, JSON.stringify(rec))) === 1;
  if (fresh) {
    const cells: number[] = [];
    for (let i = 0; i < CELLS; i++) if (mask[i]) cells.push(i);
    await Promise.all([
      st.incrBy(`d:${day}:n`, 1),
      st.hIncrBy(`d:${day}:hist`, String(score), 1),
      st.zAdd(`d:${day}:lb`, { member: userId, score }),
      st.zAdd(`d:${day}:recent`, { member: userId, score: now }),
      st.addCounts(`d:${day}:hive`, cells),
    ]);
    const u = await getUser(st, userId);
    u.plays += 1;
    if (day === today) {
      if (u.last === today - 1) u.streak += 1;
      else if (u.last !== today) u.streak = 1;
      u.last = today;
      u.best = Math.max(u.best, u.streak);
    }
    await st.hSet('users', { [userId]: JSON.stringify(u) });
  }
  return { ok: true, state: await dayState(st, now, day, userId, username), fresh };
}

/** Score a drawing without saving it (logged-out players). */
export async function tryOnly(st: Store, now: number, raw: unknown): Promise<SubmitResult> {
  const body = asBody(raw);
  const today = dayOf(now);
  const dp = dayProblem(body.day, today);
  if (dp || !validDay(body.day, today)) return { ok: false, status: 400, message: dp ?? 'That day is not open yet.' };
  const day = body.day;
  const strokes = cleanInput(body.strokes);
  if (!strokes) return { ok: false, status: 400, message: inputProblem(body.strokes) };
  const norm = normalize(strokes);
  const mask = drawingMask(strokes);
  if (!norm || !mask) return { ok: false, status: 400, message: 'That drawing is too small. Fill the frame.' };
  const s = shapeForDay(day);
  const rec: PlayRec = { s: scoreOf(mask, targetMask(s)), k: toB64(encodeStrokes(norm)), n: 'you', t: 0, at: now };
  const state = await dayState(st, now, day, null, null);
  state.you = { score: rec.s, strokes: rec.k, ms: 0 };
  state.reveal = await reveal(st, day, s, null, rec);
  return { ok: true, state, fresh: false };
}

export async function gallery(st: Store, day: number, userId: string | null): Promise<GalleryItem[]> {
  const recent = await st.zRange(`d:${day}:recent`, 0, 15, { by: 'rank', reverse: true });
  const ids = recent.map((r) => r.member).filter((m) => m !== userId).slice(0, 12);
  if (!ids.length) return [];
  const recs = await st.hMGet(`d:${day}:u`, ids);
  return recs.filter((r): r is string => !!r).map((r) => {
    const p = JSON.parse(r) as PlayRec;
    return { name: p.n, score: p.s, strokes: p.k };
  });
}

export async function archive(st: Store, now: number, userId: string | null): Promise<ArchiveItem[]> {
  const today = dayOf(now);
  const days = Array.from({ length: today }, (_, i) => today - i);
  const items = await Promise.all(days.map(async (day) => {
    const [n, mine] = await Promise.all([st.get(`d:${day}:n`), userId ? st.hGet(`d:${day}:u`, userId) : Promise.resolve(null)]);
    const s = shapeForDay(day);
    return { day, label: labelOf(day), tier: tierOf(day), name: s.name, players: Number(n ?? 0), yourScore: mine ? (JSON.parse(mine) as PlayRec).s : null };
  }));
  return items;
}

export function shareText(day: number, state: DayState): string {
  const s = shapeForDay(day);
  const you = state.you!;
  const mask = drawingMask(decodeStrokes(fromB64(you.strokes)), true) ?? new Uint8Array(CELLS);
  const streak = state.streak > 1 && day === state.today ? ` · ${state.streak}-day streak` : '';
  return [
    `Hive Atlas #${day}: I drew ${s.name} from memory`,
    '',
    ...emojiCompare(mask, targetMask(s), 10, s.w / s.h).split('\n').map((l) => l + '  '),
    '',
    EMOJI_KEY,
    '',
    `Match ${you.score}% · par ${state.par}%${streak}`,
  ].join('\n');
}

/** The app's comment on a new day's post: how the crowd drew yesterday's shape. */
export async function recapText(st: Store, day: number): Promise<string | null> {
  const prev = day - 1;
  if (prev < 1) return null;
  const n = Number((await st.get(`d:${prev}:n`)) ?? 0);
  if (!n) return null;
  const s = shapeForDay(prev);
  const [counts, topRaw] = await Promise.all([
    st.getCounts(`d:${prev}:hive`),
    st.zRange(`d:${prev}:lb`, 0, 2, { by: 'rank', reverse: true }),
  ]);
  const names = topRaw.length ? await st.hMGet(`d:${prev}:u`, topRaw.map((t) => t.member)) : [];
  const mask = hiveMask(counts, n);
  const hs = scoreOf(mask, targetMask(s));
  const p = parOf(s);
  // names without the u/ prefix, so the recap does not ping anyone
  const top = topRaw.map((t, i) => {
    const rec = names[i] ? (JSON.parse(names[i]!) as PlayRec) : null;
    return `${i + 1}. ${rec?.n ?? 'player'}: ${t.score}%`;
  });
  return [
    `Yesterday's hive (#${prev}): ${n} ${n === 1 ? 'player' : 'players'} drew ${s.name} from memory. Where at least half of them drew:`,
    '',
    ...emojiCompare(mask, targetMask(s), 10, s.w / s.h).split('\n').map((l) => l + '  '),
    '',
    EMOJI_KEY,
    '',
    `The hive's drawing matches the real outline ${hs}% (par ${p.par}%).`,
    '',
    ...(top.length ? ['Best drawings:', '', ...top.map((t) => t + '  '), ''] : []),
    "Today's shape is in the post above: 30 seconds, one try.",
  ].join('\n');
}

/** Re-score plays stored before the current scoring (v1: area only) from their saved strokes. Idempotent. */
export async function rescoreAll(st: Store, now: number): Promise<number> {
  const today = dayOf(now);
  let n = 0;
  for (let day = 1; day <= today; day++) {
    const all = await st.hGetAll(`d:${day}:u`);
    const t = targetMask(shapeForDay(day));
    for (const [uid, raw] of Object.entries(all)) {
      const rec = JSON.parse(raw) as PlayRec;
      if (rec.v === SCORE_V) continue;
      const score = scoreOf(drawingMask(decodeStrokes(fromB64(rec.k)), true), t);
      await Promise.all([
        st.hIncrBy(`d:${day}:hist`, String(rec.s), -1),
        st.hIncrBy(`d:${day}:hist`, String(score), 1),
        st.zAdd(`d:${day}:lb`, { member: uid, score }),
      ]);
      rec.s = score;
      rec.v = SCORE_V;
      await st.hSet(`d:${day}:u`, { [uid]: JSON.stringify(rec) });
      n++;
    }
  }
  return n;
}

export { GRID };
