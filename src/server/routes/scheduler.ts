import { Hono } from 'hono';
import type { TaskResponse } from '@devvit/web/server';
import { dayOf } from '../../shared/days';
import { ensureDayPost, postRecap } from '../core/post';

export const scheduler = new Hono();

// 00:00 UTC every day: post the new puzzle.
scheduler.post('/daily', async (c) => {
  try {
    const id = await ensureDayPost();
    console.log(`daily post ${id}`);
    try {
      await postRecap(dayOf(Date.now()), id);
    } catch (e) {
      console.error('recap failed', e);
    }
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (e) {
    console.error('daily post failed', e);
    return c.json<TaskResponse>({ status: 'error' } as TaskResponse, 500);
  }
});
