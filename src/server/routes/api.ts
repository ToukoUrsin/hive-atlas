import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import type { ArchiveResponse, ErrorResponse, FlairResponse, GalleryResponse, ShareResponse, StartResponse, SubmitResponse, VoteResponse } from '../../shared/api';
import { dayOf } from '../../shared/days';
import { archive, dayState, gallery, shareText, start, submit, tryOnly, validDay, vote } from '../core/game';
import { store } from '../core/store';

export const api = new Hono();

function postDay(): number | null {
  const d = (context.postData as { day?: unknown } | undefined)?.day;
  return typeof d === 'number' ? d : null;
}

async function who(): Promise<{ userId: string | null; username: string | null }> {
  const userId = context.userId ?? null;
  if (!userId) return { userId: null, username: null };
  const username = (await reddit.getCurrentUsername().catch(() => undefined)) ?? null;
  return { userId, username };
}

api.get('/state', async (c) => {
  const now = Date.now();
  const today = dayOf(now);
  const q = Number(c.req.query('day'));
  const day = validDay(q, today) ? q : Math.min(postDay() ?? today, today);
  const { userId, username } = await who();
  try {
    return c.json(await dayState(store, now, day, userId, username));
  } catch (e) {
    console.error('state', e);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not load the puzzle. Try again.' }, 500);
  }
});

api.post('/submit', async (c) => {
  const now = Date.now();
  const body = await c.req.json().catch(() => ({}));
  const { userId, username } = await who();
  try {
    const r = await submit(store, now, userId, username, body);
    if (!r.ok) return c.json<ErrorResponse>({ status: 'error', message: r.message }, r.status as 400);
    if (r.fresh && r.state.flair && username && context.subredditName && r.state.day === r.state.today) {
      await reddit
        .setUserFlair({ subredditName: context.subredditName, username, text: `Hive Atlas · ${r.state.streak}-day streak`, backgroundColor: '#f2b33d', textColor: 'dark' })
        .catch((e) => console.error('flair update', e));
    }
    return c.json<SubmitResponse>({ type: 'submit', state: r.state });
  } catch (e) {
    console.error('submit', e);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not save your drawing. Try again.' }, 500);
  }
});

api.post('/start', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { userId } = await who();
  const r = await start(store, Date.now(), userId, body);
  if (!r.ok) return c.json<ErrorResponse>({ status: 'error', message: r.message }, r.status as 400);
  return c.json<StartResponse>({ type: 'start', startedAgo: r.startedAgo });
});

api.post('/try', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const r = await tryOnly(store, Date.now(), body);
  if (!r.ok) return c.json<ErrorResponse>({ status: 'error', message: r.message }, r.status as 400);
  return c.json<SubmitResponse>({ type: 'submit', state: r.state });
});

api.post('/vote', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { userId } = await who();
  try {
    const r = await vote(store, Date.now(), userId, body);
    if (!r.ok) return c.json<ErrorResponse>({ status: 'error', message: r.message }, r.status as 400);
    return c.json<VoteResponse>({ type: 'vote', vote: r.vote, message: r.message });
  } catch (e) {
    console.error('vote', e);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not save your vote. Try again.' }, 500);
  }
});

api.get('/gallery', async (c) => {
  const today = dayOf(Date.now());
  const day = Number(c.req.query('day'));
  if (!validDay(day, today)) return c.json<ErrorResponse>({ status: 'error', message: 'bad day' }, 400);
  const { userId } = await who();
  if (!userId || !(await store.hGet(`d:${day}:u`, userId)))
    return c.json<ErrorResponse>({ status: 'error', message: 'Play first to see the others.' }, 403);
  return c.json<GalleryResponse>({ type: 'gallery', day, items: await gallery(store, day, userId) });
});

api.get('/archive', async (c) => {
  const { userId } = await who();
  return c.json<ArchiveResponse>({ type: 'archive', today: dayOf(Date.now()), items: await archive(store, Date.now(), userId) });
});

api.post('/share', async (c) => {
  const now = Date.now();
  const { day } = (await c.req.json().catch(() => ({}))) as { day?: unknown };
  const { userId, username } = await who();
  const today = dayOf(now);
  if (!userId || !validDay(day, today)) return c.json<ShareResponse>({ type: 'share', ok: false, message: 'Log in to comment.' }, 400);
  const state = await dayState(store, now, day, userId, username);
  if (!state.you) return c.json<ShareResponse>({ type: 'share', ok: false, message: 'Play first.' }, 400);
  if (state.reveal?.commented) return c.json<ShareResponse>({ type: 'share', ok: true, message: 'Already in the comments.' });
  const postId = context.postId;
  if (!postId) return c.json<ShareResponse>({ type: 'share', ok: false, message: 'No post to comment on.' }, 400);
  // Claim first so a double tap cannot post twice.
  if ((await store.hSetNX(`d:${day}:cm`, userId, 'pending')) !== 1)
    return c.json<ShareResponse>({ type: 'share', ok: true, message: 'Already in the comments.' });
  try {
    const comment = await reddit.submitComment({ id: postId as `t3_${string}`, text: shareText(day, state), runAs: 'USER' });
    await store.hSet(`d:${day}:cm`, { [userId]: comment.id });
    return c.json<ShareResponse>({ type: 'share', ok: true, message: 'Posted to the comments.' });
  } catch (e) {
    console.error('share', e);
    await redis.hDel(`d:${day}:cm`, [userId]);
    return c.json<ShareResponse>({ type: 'share', ok: false, message: 'Could not post the comment.' }, 500);
  }
});

api.post('/flair', async (c) => {
  const now = Date.now();
  const { on } = (await c.req.json().catch(() => ({}))) as { on?: unknown };
  const { userId, username } = await who();
  const sub = context.subredditName;
  if (!userId || !username || !sub) return c.json<FlairResponse>({ type: 'flair', ok: false, on: false, message: 'Log in first.' }, 400);
  const raw = await store.hGet('users', userId);
  const u = raw ? JSON.parse(raw) : { streak: 0, best: 0, last: 0, plays: 0 };
  const today = dayOf(now);
  const streak = u.last >= today - 1 ? u.streak : 0;
  try {
    if (on) {
      await reddit.setUserFlair({ subredditName: sub, username, text: `Hive Atlas · ${streak}-day streak`, backgroundColor: '#f2b33d', textColor: 'dark' });
    } else {
      await reddit.removeUserFlair(sub, username);
    }
    u.flair = !!on;
    await store.hSet('users', { [userId]: JSON.stringify(u) });
    return c.json<FlairResponse>({ type: 'flair', ok: true, on: !!on, message: on ? 'Streak flair on.' : 'Streak flair off.' });
  } catch (e) {
    console.error('flair', e);
    return c.json<FlairResponse>({ type: 'flair', ok: false, on: !!u.flair, message: 'This community does not allow app flair.' }, 500);
  }
});
