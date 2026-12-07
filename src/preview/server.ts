// Web preview of Hive Atlas (the real game runs on Reddit as a Devvit app).
// Same game logic, in-memory storage, anonymous visitors identified by a cookie.
import { Hono, type Context } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { dayOf } from '../shared/days';
import { archive, dayState, gallery, start, submit, tryOnly, validDay, vote } from '../server/core/game';
import { memStore } from './memstore';

const store = memStore();
const app = new Hono();

function visitor(c: Context) {
  let id = getCookie(c, 'ha_visitor');
  if (!id || !/^v[0-9a-f]{8}$/.test(id)) {
    id = 'v' + Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    setCookie(c, 'ha_visitor', id, { path: '/', maxAge: 60 * 60 * 24 * 60, sameSite: 'Lax', httpOnly: true });
  }
  return { userId: id, username: `web-visitor-${id.slice(1, 5)}` };
}

// a drawing is a few KB; refuse big bodies before parsing so one request cannot exhaust the 256 MB machine
app.use('/api/*', bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ status: 'error', message: 'Request too large.' }, 413) }));

app.get('/healthz', (c) => c.text('ok'));

app.get('/api/state', async (c) => {
  const now = Date.now();
  const q = Number(c.req.query('day'));
  const day = validDay(q, dayOf(now)) ? q : dayOf(now);
  const v = visitor(c);
  const kept = unsaved.get(`${v.userId}:${day}`);
  if (kept) {
    const t = await tryOnly(store, now, kept);
    if (t.ok) return c.json(t.state);
  }
  return c.json(await dayState(store, now, day, v.userId, v.username));
});
// Visitors here are cookies, not accounts, so a fresh cookie could replay the outline revealed after a play.
// Each network address adds at most PER_IP drawings per puzzle per day to the hive and leaderboard; later ones are scored but not saved.
const PER_IP = 10;
const saved = new Map<string, number>();
// drawings over the limit, kept per visitor and day so a reload shows the same result instead of a fresh try
const unsaved = new Map<string, unknown>();
function ipOf(c: Context) {
  return c.req.header('fly-client-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
}
app.post('/api/submit', async (c) => {
  const v = visitor(c);
  const body = await c.req.json().catch(() => ({}));
  const now = Date.now();
  const key = `${dayOf(now)}:${String((body as { day?: unknown })?.day)}:${ipOf(c)}`;
  const mine = await store.hGet(`d:${(body as { day?: unknown })?.day}:u`, v.userId);
  if (!mine && (saved.get(key) ?? 0) >= PER_IP) {
    const t = await tryOnly(store, now, body);
    if (t.ok) unsaved.set(`${v.userId}:${t.state.day}`, body);
    if (!t.ok) return c.json({ status: 'error', message: t.message }, t.status as 400);
    return c.json({ type: 'submit', state: t.state, saved: false });
  }
  const r = await submit(store, now, v.userId, v.username, body);
  if (r.ok && r.fresh) saved.set(key, (saved.get(key) ?? 0) + 1);
  if (!r.ok) return c.json({ status: 'error', message: r.message }, r.status as 400);
  return c.json({ type: 'submit', state: r.state });
});
app.post('/api/start', async (c) => {
  const v = visitor(c);
  const r = await start(store, Date.now(), v.userId, await c.req.json().catch(() => ({})));
  if (!r.ok) return c.json({ status: 'error', message: r.message }, r.status as 400);
  return c.json({ type: 'start', startedAgo: r.startedAgo });
});
app.post('/api/vote', async (c) => {
  const v = visitor(c);
  const r = await vote(store, Date.now(), v.userId, await c.req.json().catch(() => ({})));
  if (!r.ok) return c.json({ status: 'error', message: r.message }, r.status as 400);
  return c.json({ type: 'vote', vote: r.vote, message: r.message });
});
app.get('/api/gallery', async (c) => {
  const v = visitor(c);
  const day = Number(c.req.query('day'));
  if (!validDay(day, dayOf(Date.now()))) return c.json({ status: 'error', message: 'bad day' }, 400);
  if (!(await store.hGet(`d:${day}:u`, v.userId))) return c.json({ status: 'error', message: 'Play first to see the others.' }, 403);
  return c.json({ type: 'gallery', day, items: await gallery(store, day, v.userId) });
});
app.get('/api/archive', async (c) => {
  const v = visitor(c);
  return c.json({ type: 'archive', today: dayOf(Date.now()), items: await archive(store, Date.now(), v.userId) });
});
app.post('/api/share', (c) => c.json({ type: 'share', ok: false, message: 'Sharing to comments works in the Reddit version.' }));
app.post('/api/flair', (c) => c.json({ type: 'flair', ok: false, on: false, message: 'Streak flair works in the Reddit version.' }));

app.use('/*', serveStatic({ root: './public' }));
app.get('/', serveStatic({ path: './public/index.html' }));

const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' });
console.log(`Hive Atlas preview on :${port}`);
