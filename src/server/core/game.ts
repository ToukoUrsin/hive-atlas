// Game logic on top of a small key-value interface (Devvit Redis in production,
// an in-memory map in tests).
import shapesJson from '../../shared/shapes.json';
import {
  CELLS, EMOJI_KEY, GRID, boxMask, decodeStrokes, drawingMask, emojiCompare, encodeStrokes, fromB64, hiveMask,
  corners, normalize, ovalMask, scoreOf, shapeMask, toB64, type ShapeDef, type Stroke,
} from '../../shared/geo';
import { NEAR_PAR, TIME_LIMIT_MS, dayOf, labelOf, makeBallot, makeSchedule, msUntilNextDay, tierOf, weekdayOf } from '../../shared/days';
import type { ArchiveItem, DayState, GalleryItem, Reveal, ShapeInfo, VoteState } from '../../shared/api';
import { NO_START } from '../../shared/api';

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
/** The fixed schedule's shape for a day (with no votes, the first place on that day's ballot). */
export function shapeForDay(day: number): ShapeDef {
  return byId.get(scheduleId(day))!;
}

/** From this day on, players pick the place: on the day before, everyone who played votes among three places. */
export const VOTE_FROM = 8;
/** a place is not on the ballot again within this many days */
const RECENT = 21;
const ballotOf = makeBallot(SHAPES);

export type Places = {
  /** the place of a day up to today */
  of(day: number): ShapeDef;
  /** the ballot for a day, from the places of the days before it */
  ballot(day: number): ShapeDef[];
};

/** The places of every day up to today. Days before VOTE_FROM follow the fixed schedule. A later day is locked once,
 *  the first time it is needed on that day: the place on its ballot with the most votes, the first one on a tie or with no votes. */
export async function places(st: Store, today: number): Promise<Places> {
  const locked = new Map<number, string>();
  const used = (day: number) => {
    const u = new Set<string>();
    for (let d = Math.max(1, day - RECENT); d < day; d++) u.add(d < VOTE_FROM ? scheduleId(d) : (locked.get(d) ?? scheduleId(d)));
    return u;
  };
  const ballot = (day: number) => ballotOf(day, used(day));
  if (today >= VOTE_FROM) {
    for (const [k, v] of Object.entries(await st.hGetAll('place'))) if (byId.has(v)) locked.set(Number(k), v);
    for (let d = VOTE_FROM; d <= today; d++) {
      if (locked.has(d)) continue;
      const options = ballot(d);
      const votes = await st.hGetAll(`v:${d}:n`);
      let best = options[0]!;
      for (const o of options) if (Number(votes[o] ?? 0) > Number(votes[best] ?? 0)) best = o;
      await st.hSetNX('place', String(d), best);
      const got = await st.hGet('place', String(d));
      locked.set(d, got && byId.has(got) ? got : best);
    }
  }
  return {
    of: (day) => byId.get(day < VOTE_FROM ? scheduleId(day) : (locked.get(day) ?? scheduleId(day)))!,
    ballot: (day) => ballot(day).map((id) => byId.get(id)!),
  };
}

/** Tomorrow's ballot with its votes so far. */
export async function voteState(st: Store, today: number, pl: Places, userId: string | null): Promise<VoteState | null> {
  const day = today + 1;
  if (day < VOTE_FROM) return null;
  const options = pl.ballot(day);
  const [votes, yours] = await Promise.all([
    st.hGetAll(`v:${day}:n`),
    userId ? st.hGet(`v:${day}:u`, userId) : Promise.resolve(null),
  ]);
  const opts = options.map((s) => ({ id: s.id, name: s.name, kind: s.kind, votes: Number(votes[s.id] ?? 0) }));
  return { day, weekday: weekdayOf(day), tier: tierOf(day), options: opts, yours: yours ?? null, total: opts.reduce((a, o) => a + o.votes, 0) };
}

export type VoteResult = { ok: true; vote: VoteState; message: string } | { ok: false; status: number; message: string };
/** One vote per player per day, for tomorrow's place, after playing today's. */
export async function vote(st: Store, now: number, userId: string | null, raw: unknown): Promise<VoteResult> {
  const today = dayOf(now);
  if (!userId) return { ok: false, status: 401, message: 'Log in to vote.' };
  if (today + 1 < VOTE_FROM) return { ok: false, status: 400, message: 'Voting has not started yet.' };
  if (!(await st.hGet(`d:${today}:u`, userId))) return { ok: false, status: 403, message: "Draw today's place first, then pick tomorrow's." };
  const pick = asBody(raw).shape;
  const pl = await places(st, today);
  const day = today + 1;
  const hit = pl.ballot(day).find((s) => s.id === pick);
  if (!hit) return { ok: false, status: 400, message: "That place is not on tomorrow's ballot." };
  const fresh = (await st.hSetNX(`v:${day}:u`, userId, hit.id)) === 1;
  if (fresh) await st.hIncrBy(`v:${day}:n`, hit.id, 1);
  const vs = (await voteState(st, today, pl, userId))!;
  const mine = vs.options.find((o) => o.id === vs.yours);
  return { ok: true, vote: vs, message: fresh ? `You voted for ${hit.name}.` : `You already voted for ${mine?.name ?? 'a place'}.` };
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
  const [counts, histRaw, topRaw, commented, outRaw] = await Promise.all([
    st.getCounts(`d:${day}:hive`),
    st.hGetAll(`d:${day}:hist`),
    st.zRange(`d:${day}:lb`, 0, 24, { by: 'rank', reverse: true }),
    userId ? st.hGet(`d:${day}:cm`, userId) : Promise.resolve(null),
    st.get(`d:${day}:out`),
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
  const hivePlayers = Math.max(0, players - Number(outRaw ?? 0));
  const hiveScore = scoreOf(hiveMask(counts, hivePlayers), targetMask(s));
  return {
    outline: { w: s.w, h: s.h, parts: s.parts },
    hive: countsToB64(counts),
    hiveScore,
    players,
    hivePlayers,
    inHive: !!you && inHive(you.s, s, decodeStrokes(fromB64(you.k))),
    hiveBlock: you ? hiveBlock(you.s, s, decodeStrokes(fromB64(you.k))) : null,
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
  const pl = await places(st, today);
  const s = pl.of(day);
  const [playRaw, user, playersRaw] = await Promise.all([
    userId ? st.hGet(`d:${day}:u`, userId) : Promise.resolve(null),
    userId ? getUser(st, userId) : Promise.resolve(null),
    st.get(`d:${day}:n`),
  ]);
  const you = playRaw ? (JSON.parse(playRaw) as PlayRec) : null;
  let yesterday: DayState['yesterday'] = null;
  if (day === today && today > 1) {
    const ys = pl.of(today - 1);
    const yn = await hiveCount(st, today - 1);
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
    vote: day === today ? await voteState(st, today, pl, userId) : null,
    startedAgo: userId && !you ? await openStart(st, now, day, userId) : null,
  };
}

/** Seconds after the first touch that a drawing may still arrive (network, the auto-submit at 30 s). */
const START_GRACE_MS = 8000;
const startKey = (day: number) => `d:${day}:st`;

/** ms since this player's clock started on the server, while that try is still open; null when there is none */
async function openStart(st: Store, now: number, day: number, userId: string): Promise<number | null> {
  const raw = await st.hGet(startKey(day), userId);
  if (!raw) return null;
  const ago = now - Number(raw);
  return ago >= 0 && ago < TIME_LIMIT_MS ? ago : null;
}

export type StartResult = { ok: true; startedAgo: number } | { ok: false; status: number; message: string };

/** The first touch on the pad starts the clock on the server too, so clearing the browser's storage does not reset it. */
export async function start(st: Store, now: number, userId: string | null, raw: unknown): Promise<StartResult> {
  const body = asBody(raw);
  if (!userId) return { ok: false, status: 401, message: 'Log in to play.' };
  if (!validDay(body.day, dayOf(now))) return { ok: false, status: 400, message: 'That day is not open.' };
  const day = body.day;
  if (await st.hGet(`d:${day}:u`, userId)) return { ok: false, status: 409, message: 'You already drew this one.' };
  const ago = await openStart(st, now, day, userId);
  if (ago !== null) return { ok: true, startedAgo: ago };
  // no open try (never started, or it ran out with nothing sent): this touch starts a fresh 30 s
  await st.hSet(startKey(day), { [userId]: String(now) });
  return { ok: true, startedAgo: 0 };
}

export type SubmitResult = { ok: true; state: DayState; fresh: boolean } | { ok: false; status: number; message: string };

type Body = { day?: unknown; strokes?: unknown; ms?: unknown; shape?: unknown };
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
  const s = (await places(st, today)).of(day);
  const score = scoreOf(mask, targetMask(s));
  // the server's clock wins: a drawing sent long after the first touch is refused, and the time kept is the server's
  const startRaw = await st.hGet(startKey(day), userId);
  const played = startRaw ? now - Number(startRaw) : null;
  if (played !== null && played > TIME_LIMIT_MS + START_GRACE_MS && !(await st.hGet(`d:${day}:u`, userId))) {
    return { ok: false, status: 409, message: 'Time ran out on this try: it is more than 30 seconds since your first touch.' };
  }
  // no start on record (the start call never arrived): start the clock now; the client sends the drawing once more
  if (played === null && !(await st.hGet(`d:${day}:u`, userId))) {
    await st.hSet(startKey(day), { [userId]: String(now) });
    return { ok: false, status: 409, message: NO_START };
  }
  const ms = played !== null && played >= 0 ? Math.min(TIME_LIMIT_MS, played) : TIME_LIMIT_MS;
  const rec: PlayRec = { s: score, k: toB64(encodeStrokes(norm)), n: username ?? 'player', t: ms, at: now, v: SCORE_V };
  // One play per user per day: the first write wins, a double submit returns the stored play.
  const fresh = (await st.hSetNX(`d:${day}:u`, userId, JSON.stringify(rec))) === 1;
  if (fresh) {
    const cells: number[] = [];
    for (let i = 0; i < CELLS; i++) if (mask[i]) cells.push(i);
    const hive = inHive(score, s, norm);
    await Promise.all([
      st.incrBy(`d:${day}:n`, 1),
      st.hIncrBy(`d:${day}:hist`, String(score), 1),
      st.zAdd(`d:${day}:lb`, { member: userId, score }),
      st.zAdd(`d:${day}:recent`, { member: userId, score: now }),
      hive ? st.addCounts(`d:${day}:hive`, cells) : st.incrBy(`d:${day}:out`, 1),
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
  const s = (await places(st, today)).of(day);
  const rec: PlayRec = { s: scoreOf(mask, targetMask(s)), k: toB64(encodeStrokes(norm)), n: 'you', t: 0, at: now };
  const state = await dayState(st, now, day, null, null);
  state.you = { score: rec.s, strokes: rec.k, ms: 0 };
  state.reveal = await reveal(st, day, s, null, rec);
  return { ok: true, state, fresh: false };
}

/** Others' drawings: the latest ones that made the hive (at-par blobs and junk are not shown off). */
export async function gallery(st: Store, day: number, userId: string | null, now = Date.now()): Promise<GalleryItem[]> {
  const recent = await st.zRange(`d:${day}:recent`, 0, 60, { by: 'rank', reverse: true });
  const ids = recent.map((r) => r.member).filter((m) => m !== userId);
  if (!ids.length) return [];
  const s = (await places(st, dayOf(now))).of(day);
  const recs = await st.hMGet(`d:${day}:u`, ids);
  return recs
    .filter((r): r is string => !!r)
    .map((r) => JSON.parse(r) as PlayRec)
    .filter((p) => inHive(p.s, s, decodeStrokes(fromB64(p.k))))
    .slice(0, 12)
    .map((p) => ({ name: p.n, score: p.s, strokes: p.k }));
}

export async function archive(st: Store, now: number, userId: string | null): Promise<ArchiveItem[]> {
  const today = dayOf(now);
  const days = Array.from({ length: today }, (_, i) => today - i);
  const pl = await places(st, today);
  const items = await Promise.all(days.map(async (day) => {
    const [n, mine] = await Promise.all([st.get(`d:${day}:n`), userId ? st.hGet(`d:${day}:u`, userId) : Promise.resolve(null)]);
    const s = pl.of(day);
    return { day, label: labelOf(day), tier: tierOf(day), name: s.name, players: Number(n ?? 0), yourScore: mine ? (JSON.parse(mine) as PlayRec).s : null };
  }));
  return items;
}

export function shareText(day: number, state: DayState): string {
  const s = byId.get(state.shape.id)!;
  const you = state.you!;
  const mask = drawingMask(decodeStrokes(fromB64(you.strokes)), true) ?? new Uint8Array(CELLS);
  const streak = state.streak > 1 && day === state.today ? ` · ${state.streak}-day streak` : '';
  return [
    `Hive Atlas #${day}: I drew ${s.name} from memory`,
    '',
    ...emojiCompare(mask, targetMask(s), 14, s.w / s.h).split('\n').map((l) => l + '  '),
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
  const pl = await places(st, day);
  const picked = await pickedLine(st, day, pl);
  if (!n) return picked ? picked.join('\n') : null;
  const s = pl.of(prev);
  const [counts, topRaw] = await Promise.all([
    st.getCounts(`d:${prev}:hive`),
    st.zRange(`d:${prev}:lb`, 0, 2, { by: 'rank', reverse: true }),
  ]);
  const names = topRaw.length ? await st.hMGet(`d:${prev}:u`, topRaw.map((t) => t.member)) : [];
  const hn = await hiveCount(st, prev);
  if (!hn) {
    return [
      `Yesterday (#${prev}): ${n} ${n === 1 ? 'player' : 'players'} drew ${s.name} from memory, and none beat par (${parOf(s).par}%), so the hive stayed empty.`,
      '',
      ...(picked ?? ["Today's shape is in the post above: 30 seconds, one try."]),
    ].join('\n');
  }
  const mask = hiveMask(counts, hn);
  const hs = scoreOf(mask, targetMask(s));
  const p = parOf(s);
  // names without the u/ prefix, so the recap does not ping anyone
  const top = topRaw.map((t, i) => {
    const rec = names[i] ? (JSON.parse(names[i]!) as PlayRec) : null;
    return `${i + 1}. ${rec?.n ?? 'player'}: ${t.score}%`;
  });
  return [
    `Yesterday's hive (#${prev}): ${n} ${n === 1 ? 'player' : 'players'} drew ${s.name} from memory${hn < n ? `; ${n - hn} that did not beat par stayed out of the hive` : ''}. Where at least half of the hive drew:`,
    '',
    ...emojiCompare(mask, targetMask(s), 14, s.w / s.h).split('\n').map((l) => l + '  '),
    '',
    EMOJI_KEY,
    '',
    `The hive's drawing matches the real outline ${hs}% (par ${p.par}%).`,
    '',
    ...(top.length ? ['Best drawings:', '', ...top.map((t) => t + '  '), ''] : []),
    ...(picked ?? ["Today's shape is in the post above: 30 seconds, one try."]),
  ].join('\n');
}

/** How today's place was chosen, for the recap. */
async function pickedLine(st: Store, day: number, pl: Places): Promise<string[] | null> {
  if (day < VOTE_FROM) return null;
  const votes = await st.hGetAll(`v:${day}:n`);
  const total = Object.values(votes).reduce((a, v) => a + Number(v), 0);
  const s = pl.of(day);
  const tail = "Draw it in the post above (30 seconds, one try), then vote for tomorrow's place.";
  if (!total) return [`Today's place, ${s.name}, is the schedule's pick: nobody voted yesterday. ${tail}`];
  const n = Number(votes[s.id] ?? 0);
  return [`Today's place, ${s.name}, was picked by the players: ${n} of ${total} ${total === 1 ? 'vote' : 'votes'}. ${tail}`];
}

/** Re-score plays stored before the current scoring (v1: area only) from their saved strokes. Idempotent. */
/** A drawing that does not beat par (a plain oval or box) by more than NEAR_PAR points is scored but kept out of the hive, so junk cannot smear the crowd's map. Same line as the "beat par" badge. */
/** fewer corners than this (a triangle, a box, a 4-sided blob) never shapes the hive, whatever it scores */
export const MIN_CORNERS = 5;
export function hiveBlock(score: number, s: ShapeDef, strokes: Stroke[] | null): 'par' | 'simple' | null {
  if (score <= parOf(s).par + NEAR_PAR) return 'par';
  if (strokes && corners(strokes) < MIN_CORNERS) return 'simple';
  return null;
}
export function inHive(score: number, s: ShapeDef, strokes: Stroke[] | null = null): boolean {
  return hiveBlock(score, s, strokes) === null;
}

/** drawings stacked in a day's hive: every saved play except those that did not beat par */
async function hiveCount(st: Store, day: number): Promise<number> {
  const [n, out] = await Promise.all([st.get(`d:${day}:n`), st.get(`d:${day}:out`)]);
  return Math.max(0, Number(n ?? 0) - Number(out ?? 0));
}

export async function rescoreAll(st: Store, now: number): Promise<number> {
  const today = dayOf(now);
  const pl = await places(st, today);
  let n = 0;
  for (let day = 1; day <= today; day++) {
    const all = await st.hGetAll(`d:${day}:u`);
    const t = targetMask(pl.of(day));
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
